import json
import logging
import re
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from heapq import nlargest, nsmallest
from html import unescape
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import distinct, exists, func, select
from sqlalchemy.orm import Session, joinedload, load_only, raiseload, selectinload

from backend.app.models.article import Article, ArticleCategory, ArticleTag, ArticleTagLink
from backend.app.models.content import Note, Series
from backend.app.models.daily_learning import DailyLearningRun, DailyLearningSettings
from backend.app.models.gallery import GalleryChapter, GalleryCharacter
from backend.app.models.guestbook import GuestbookMessage
from backend.app.models.visitor_record import VisitorRecord
from backend.app.schemas.dashboard import (
    DashboardArticleBrief,
    DashboardArticleListResponse,
    DashboardArticleScope,
    DashboardCalendarPoint,
    DashboardCategoryStat,
    DashboardKpis,
    DashboardLengthBucket,
    DashboardLengthStat,
    DashboardViewsBucket,
    DashboardViewsStat,
    DashboardMeta,
    DashboardMonthlyPoint,
    DashboardOverviewResponse,
    DashboardSeriesStat,
    DashboardSignalItem,
    DashboardTagStat,
    DashboardVisitorDay,
    DashboardVisitorDevice,
    DashboardVisitorRegion,
)
from backend.app.schemas.site_settings import SiteSettings
from backend.app.services import site_settings
from backend.app.services.articles import _article_category_name, _article_tag_names

logger = logging.getLogger(__name__)

try:
    SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")
except ZoneInfoNotFoundError:
    SHANGHAI_TZ = timezone(timedelta(hours=8))

LENGTH_BUCKETS: dict[DashboardLengthBucket, str] = {
    "lt_1k": "1千字以下",
    "1k_3k": "1千—3千字",
    "3k_5k": "3千—5千字",
    "gte_5k": "5千字及以上",
}
VIEWS_BUCKETS: dict[DashboardViewsBucket, str] = {
    "v_0_20": "≤ 20 阅读",
    "v_21_30": "21–30",
    "v_31_50": "31–50",
    "v_51_80": "51–80",
    "v_81_100": "81–100",
    "v_100_plus": "> 100 阅读",
}
DEVICE_LABELS = {"desktop": "桌面端", "mobile": "移动端", "tablet": "平板", "bot": "爬虫"}
PUBLIC_GUESTBOOK = (GuestbookMessage.status == "approved", GuestbookMessage.deleted_at.is_(None))
PUBLISHED_AT = func.coalesce(Article.published_at, Article.created_at)

# 各分支的起始符与内容边界固定，未闭合的标签遇到下一个 < 即停止匹配。
_MARKUP = re.compile(
    r"(?P<fence>^ {0,3}(?:`{3,}|~{3,}))|(?P<ticks>`+)|\\[\\`<]"
    r"|<!--|-->|<(?P<closing>/)?(?P<tag>[A-Za-z][A-Za-z0-9:-]*)"
    r"""(?:\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?/?>""",
    re.MULTILINE,
)
_REFERENCE_DEFINITION = re.compile(r"^ {0,3}\[([^\[\]\r\n]{1,999})\]:[ \t]*\S[^\r\n]*", re.MULTILINE)
_LINK_DELIMITER = re.compile(r"\\[\\!\[\]()]|[\[\]()]")
_HTML_ENTITY = re.compile(r"&(?:#[xX][0-9A-Fa-f]{1,8}|#[0-9]{1,10}|[A-Za-z][A-Za-z0-9]{0,31});")
_WORD = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9]+")
_LINE_MARKER = re.compile(r"^ {0,3}(?:#{1,6}|>|[-+*]|[0-9]+[.)])(?:[ \t]+|$)", re.MULTILINE)
_INLINE_MARKER = re.compile(r"[*_~`\[\]]")


def _strip_code_and_html(markdown: str) -> str:
    tokens = list(_MARKUP.finditer(markdown))
    next_ticks: dict[int, int] = {}
    code_ends: dict[int, int] = {}
    # 预先定位等长反引号，避免每个未闭合的行内代码标记都向后扫描。
    for token in reversed(tokens):
        marker = token.group().lstrip(" ")
        if marker.startswith("`"):
            width = len(marker)
            if width in next_ticks:
                code_ends[token.start()] = next_ticks[width]
            next_ticks[width] = token.end()

    parts: list[str] = []
    cursor = 0
    fence = ""
    raw_end = ""
    for token in tokens:
        start, end = token.span()
        if start < cursor:
            continue
        tag = (token["tag"] or "").lower()
        if raw_end:
            if (tag == raw_end and token["closing"]) or (raw_end == "-->" and token.group() == "-->"):
                raw_end = ""
                cursor = end
            continue
        marker = token["fence"]
        if marker:
            marker = marker.lstrip(" ")
            line_end = markdown.find("\n", end)
            line_end = len(markdown) if line_end < 0 else line_end
            info = markdown[end:line_end]
            if fence:
                if marker[0] == fence[0] and len(marker) >= len(fence) and not info.strip():
                    fence = ""
                    cursor = min(line_end + 1, len(markdown))
                continue
            if marker[0] == "~" or "`" not in info:
                parts.extend((markdown[cursor:start], " "))
                fence = marker
                cursor = end
                continue
        if fence:
            continue
        if tag or token.group() == "<!--":
            parts.extend((markdown[cursor:start], " "))
            cursor = end
            if token.group() == "<!--":
                raw_end = "-->"
            elif tag in {"script", "style"} and not token["closing"] and not token.group().endswith("/>"):
                raw_end = tag
        elif start in code_ends:
            parts.extend((markdown[cursor:start], " "))
            cursor = code_ends[start]
    if not fence and not raw_end:
        parts.append(markdown[cursor:])
    return "".join(parts)


def _strip_link_destinations(text: str) -> str:
    references: set[str] = set()

    def remove_definition(match: re.Match[str]) -> str:
        references.add(" ".join(match[1].split()).casefold())
        return " "

    text = _REFERENCE_DEFINITION.sub(remove_definition, text)
    brackets: list[int] = []
    parentheses: list[int] = []
    label_ends: dict[int, int] = {}
    destination_ends: dict[int, int] = {}
    for token in _LINK_DELIMITER.finditer(text):
        delimiter, offset = token.group(), token.start()
        if delimiter == "[":
            brackets.append(offset)
        elif delimiter == "]" and brackets:
            label_ends[brackets.pop()] = offset
        elif delimiter == "(":
            parentheses.append(offset)
        elif delimiter == ")" and parentheses:
            destination_ends[parentheses.pop()] = offset

    link_starts: set[int] = set()
    link_ends: dict[int, int] = {}
    for start, end in label_ends.items():
        next_offset = end + 1
        destination_end = destination_ends.get(next_offset)
        reference_end = label_ends.get(next_offset)
        if destination_end is None and references and reference_end is not None:
            ref_start = next_offset + 1
            ref_end = reference_end
            if ref_start == ref_end:
                ref_start, ref_end = start + 1, end
            if ref_end - ref_start <= 999:
                name = " ".join(text[ref_start:ref_end].split()).casefold()
                if name in references:
                    destination_end = reference_end
        if destination_end is not None:
            link_starts.add(start - 1 if start and text[start - 1] == "!" else start)
            link_ends[end] = destination_end

    parts: list[str] = []
    cursor = 0
    # 依原文顺序拼接，可保留链接文字中的图片替代文本。
    for token in _LINK_DELIMITER.finditer(text):
        offset = token.start()
        if offset < cursor:
            continue
        start = offset - 1 if offset and text[offset - 1] == "!" else offset
        if token.group() == "[" and start in link_starts:
            parts.append(text[cursor:max(start, cursor)])
            cursor = token.end()
        elif offset in link_ends:
            parts.append(text[cursor:offset])
            cursor = link_ends[offset] + 1
    parts.append(text[cursor:])
    return "".join(parts)


def _visible_markdown(markdown: str) -> str:
    text = _strip_link_destinations(_strip_code_and_html(markdown))
    return _HTML_ENTITY.sub(lambda match: unescape(match.group()), text)


def count_markdown_words(markdown: str) -> int:
    return sum(1 for _ in _WORD.finditer(_visible_markdown(markdown)))


def _signal_title(content: str, fallback: str) -> str:
    text = _LINE_MARKER.sub("", _visible_markdown(content))
    text = _INLINE_MARKER.sub("", text)
    return " ".join(text.split())[:60] or fallback


def _read_dashboard_settings() -> tuple[list[int], str, str]:
    defaults = site_settings.DEFAULT_SITE_SETTINGS
    # 直接读同一份配置，避免首次访问时由 get_site_settings 写入默认文件。
    try:
        with site_settings.SETTINGS_PATH.open("r", encoding="utf-8") as file:
            payload = json.load(file)
    except FileNotFoundError:
        return defaults.dashboard_years, defaults.site_launched_on.isoformat(), defaults.owner_location_name

    launched = str(payload.get("site_launched_on", defaults.site_launched_on))
    years = payload.get("dashboard_years", defaults.dashboard_years)
    settings = SiteSettings.model_validate({
        **payload,
        "site_launched_on": defaults.site_launched_on,
        "dashboard_years": defaults.dashboard_years if years == [] else years,
    })
    return ([] if years == [] else settings.dashboard_years), launched, settings.owner_location_name


def _dashboard_period(year: int | None, years: list[int], today: date) -> tuple[int, date]:
    if year is None:
        year = years[-1] if years else today.year
    cutoff = date(year, 12, 31) if year < today.year else today
    return year, cutoff


def _article_query(cutoff: date, *, include_tags: bool):
    tag_loading = (
        selectinload(Article.tag_links)
        .load_only(ArticleTagLink.tag_id)
        .joinedload(ArticleTagLink.tag)
        .load_only(ArticleTag.name)
        if include_tags
        else raiseload(Article.tag_links)
    )
    return (
        select(Article)
        .options(
            load_only(
                Article.id, Article.slug, Article.title, Article.category, Article.category_id,
                Article.published_at, Article.created_at, Article.updated_at,
                Article.content_markdown, Article.views, Article.likes, Article.tags, Article.series_id,
                raiseload=True,
            ),
            joinedload(Article.category_ref).load_only(ArticleCategory.name),
            tag_loading,
        )
        .where(
            PUBLISHED_AT < datetime.combine(cutoff + timedelta(days=1), time.min),
            ~exists(select(Series.id).where(
                Series.id == Article.series_id, Series.slug == "daily-learning",
            )),
            ~exists(select(DailyLearningSettings.id).where(
                DailyLearningSettings.series_id.is_not(None),
                DailyLearningSettings.series_id == Article.series_id,
            )),
            ~exists(select(DailyLearningSettings.id).where(
                DailyLearningSettings.category_id.is_not(None),
                DailyLearningSettings.category_id == Article.category_id,
            )),
            ~exists(select(DailyLearningRun.id).where(DailyLearningRun.article_id == Article.id)),
        )
    )


def _category_name(article: Article) -> str:
    return _article_category_name(article) or article.category or "未分类"


def _article_brief(article: Article, category: str, published: date) -> DashboardArticleBrief:
    updated = (article.updated_at or article.published_at or article.created_at).date()
    return DashboardArticleBrief(
        id=article.id,
        slug=article.slug,
        title=article.title,
        category=category,
        published=published.isoformat(),
        updated=updated.isoformat(),
        words=count_markdown_words(article.content_markdown or ""),
        views=max(0, article.views or 0),
        likes=max(0, article.likes or 0),
        is_revision=updated > published,
    )


def _length_bucket(words: int) -> DashboardLengthBucket:
    if words < 1000:
        return "lt_1k"
    if words < 3000:
        return "1k_3k"
    if words < 5000:
        return "3k_5k"
    return "gte_5k"


def _views_bucket(views: int) -> DashboardViewsBucket:
    if views <= 20:
        return "v_0_20"
    if views <= 30:
        return "v_21_30"
    if views <= 50:
        return "v_31_50"
    if views <= 80:
        return "v_51_80"
    if views <= 100:
        return "v_81_100"
    return "v_100_plus"


def _rounded_average(total: int, count: int, *, scale: int = 1) -> int:
    return (2 * scale * total + count) // (2 * count) if count else 0


def _visitor_trend(session: Session, today: date) -> list[DashboardVisitorDay]:
    start = today - timedelta(days=13)
    day_column = func.date(VisitorRecord.visited_at)
    rows = session.execute(
        select(day_column, func.count(), func.count(distinct(VisitorRecord.ip)))
        .where(
            VisitorRecord.visited_at >= datetime.combine(start, time.min),
            VisitorRecord.visited_at < datetime.combine(today + timedelta(days=1), time.min),
        )
        .group_by(day_column)
    )
    counts = {str(day): (visits, unique_ips) for day, visits, unique_ips in rows}
    trend = []
    for offset in range(14):
        day = (start + timedelta(days=offset)).isoformat()
        visits, unique_ips = counts.get(day, (0, 0))
        trend.append(DashboardVisitorDay(date=day, visits=visits, unique_ips=unique_ips))
    return trend


def _visitor_devices(session: Session) -> list[DashboardVisitorDevice]:
    count = func.count()
    rows = session.execute(
        select(VisitorRecord.device_type, count)
        .where(VisitorRecord.device_type.in_(DEVICE_LABELS))
        .group_by(VisitorRecord.device_type)
        .order_by(count.desc(), VisitorRecord.device_type)
    )
    return [DashboardVisitorDevice(device=device, label=DEVICE_LABELS[device], count=count) for device, count in rows]


def _visitor_regions(session: Session) -> list[DashboardVisitorRegion]:
    region = func.coalesce(
        func.nullif(func.trim(VisitorRecord.region), ""),
        func.nullif(func.trim(VisitorRecord.city), ""),
        func.nullif(func.trim(VisitorRecord.country), ""),
    )
    count = func.count()
    rows = session.execute(
        select(region, count).where(region.is_not(None)).group_by(region).order_by(count.desc(), region).limit(8)
    )
    return [DashboardVisitorRegion(name=name, count=count) for name, count in rows]


def _recent_signals(session: Session) -> list[DashboardSignalItem]:
    note_time = func.coalesce(Note.published_at, Note.created_at)
    notes = session.execute(
        select(Note.slug, Note.content_markdown, Note.published_at, Note.created_at)
        .order_by(note_time.desc(), Note.id.desc())
        .limit(4)
    )
    messages = session.execute(
        select(GuestbookMessage.content, GuestbookMessage.created_at)
        .where(*PUBLIC_GUESTBOOK)
        .order_by(GuestbookMessage.created_at.desc(), GuestbookMessage.id.desc())
        .limit(4)
    )
    signals: list[tuple[datetime, DashboardSignalItem]] = []
    for slug, content, published_at, created_at in notes:
        timestamp = published_at or created_at
        signals.append((timestamp, DashboardSignalItem(
            kind="note",
            title=_signal_title(content, "短动态"),
            subtitle="短动态",
            date=timestamp.date().isoformat(),
            target_path=f"/notes/{slug}",
        )))
    for content, timestamp in messages:
        signals.append((timestamp, DashboardSignalItem(
            kind="guestbook",
            title=_signal_title(content, "留言板"),
            subtitle="留言板",
            date=timestamp.date().isoformat(),
            target_path="/guestbook",
        )))
    return [item for _, item in nlargest(6, signals, key=lambda signal: signal[0])]


def get_dashboard_overview(session: Session, *, year: int | None) -> DashboardOverviewResponse:
    now = datetime.now(SHANGHAI_TZ)
    today = now.date()
    years, launched_on, owner = _read_dashboard_settings()
    year, cutoff = _dashboard_period(year, years, today)
    try:
        voyage_days = max(1, (today - date.fromisoformat(launched_on)).days + 1)
    except ValueError:
        logger.warning("大屏建站日期格式无效，航行天数按 1 计算")
        voyage_days = 1

    months = [
        DashboardMonthlyPoint(month=month, label=f"{month}月", articles=0, words=0, views=0)
        for month in range(1, (today.month if year == today.year else 12) + 1)
    ]
    items: list[DashboardArticleBrief] = []
    categories: dict[str, DashboardCategoryStat] = {}
    series_counts: Counter[int] = Counter()
    series_views: Counter[int] = Counter()
    tags: Counter[str] = Counter()
    lengths: Counter[DashboardLengthBucket] = Counter()
    views_counts: Counter[DashboardViewsBucket] = Counter()
    calendar: Counter[str] = Counter()
    calendar_views: Counter[str] = Counter()
    total_words = total_views = total_likes = 0
    for article in session.scalars(_article_query(cutoff, include_tags=True)):
        published = (article.published_at or article.created_at).date()
        item = _article_brief(article, _category_name(article), published)
        items.append(item)
        total_words += item.words
        total_views += item.views
        total_likes += item.likes
        if item.category not in categories:
            categories[item.category] = DashboardCategoryStat(name=item.category, articles=0, views=0)
        categories[item.category].articles += 1
        categories[item.category].views += item.views
        if article.series_id is not None:
            series_counts[article.series_id] += 1
            series_views[article.series_id] += item.views
        tags.update(set(_article_tag_names(article)))
        lengths[_length_bucket(item.words)] += 1
        views_counts[_views_bucket(item.views)] += 1
        if published.year == year:
            month = months[published.month - 1]
            month.articles += 1
            month.words += item.words
            month.views += item.views
            calendar[item.published] += 1
            calendar_views[item.published] += item.views

    series = session.execute(
        select(Series.id, Series.slug, Series.title).where(
            Series.slug != "daily-learning",
            ~exists(select(DailyLearningSettings.id).where(
                DailyLearningSettings.series_id.is_not(None),
                DailyLearningSettings.series_id == Series.id,
            )),
        )
    ).all()
    series_progress = [
        DashboardSeriesStat(id=series_id, slug=slug, title=title, articles=series_counts[series_id],
                            views=series_views[series_id])
        for series_id, slug, title in series if series_id in series_counts
    ]
    notes, guestbook, chapters, characters = session.execute(select(
        select(func.count()).select_from(Note).scalar_subquery(),
        select(func.count()).select_from(GuestbookMessage).where(*PUBLIC_GUESTBOOK).scalar_subquery(),
        select(func.count()).select_from(GalleryChapter).where(GalleryChapter.is_visible.is_(True)).scalar_subquery(),
        select(func.count()).select_from(GalleryCharacter).where(GalleryCharacter.is_visible.is_(True)).scalar_subquery(),
    )).one()
    total_visits, unique_visitors = session.execute(
        select(func.count(), func.count(distinct(VisitorRecord.ip))).select_from(VisitorRecord)
    ).one()
    visitor_trend = _visitor_trend(session, today)
    article_count = len(items)

    return DashboardOverviewResponse(
        meta=DashboardMeta(
            year=year,
            available_years=years,
            cutoff_date=cutoff.isoformat(),
            site_launched_on=launched_on,
            voyage_days=voyage_days,
            owner_location_name=owner,
            refreshed_at=now.isoformat(),
        ),
        kpis=DashboardKpis(
            total_articles=article_count,
            annual_articles=sum(calendar.values()),
            total_words=total_words,
            avg_words=_rounded_average(total_words, article_count),
            total_views=total_views,
            avg_views=_rounded_average(total_views, article_count),
            total_likes=total_likes,
            avg_likes=_rounded_average(total_likes, article_count, scale=10) / 10,
            series_count=len(series),
            series_article_count=sum(series_counts.values()),
            notes_count=notes,
            guestbook_count=guestbook,
            gallery_chapters=chapters,
            gallery_characters=characters,
            total_visits=total_visits,
            today_visits=visitor_trend[-1].visits,
            unique_visitors=unique_visitors,
            recent_14d_visits=sum(day.visits for day in visitor_trend),
        ),
        monthly_trend=months,
        categories=sorted(categories.values(), key=lambda item: (-item.articles, -item.views, item.name)),
        tags=[
            DashboardTagStat(name=name, count=count)
            for name, count in nsmallest(16, tags.items(), key=lambda item: (-item[1], item[0]))
        ],
        series_progress=nlargest(8, series_progress, key=lambda item: (item.articles, item.views, -item.id)),
        length_distribution=[
            DashboardLengthStat(bucket=bucket, label=label, count=lengths[bucket])
            for bucket, label in LENGTH_BUCKETS.items()
        ],
        views_distribution=[
            DashboardViewsStat(bucket=bucket, label=label, count=views_counts[bucket])
            for bucket, label in VIEWS_BUCKETS.items()
        ],
        publishing_calendar=[
            DashboardCalendarPoint(date=day, count=count, views=calendar_views[day])
            for day, count in sorted(calendar.items())
        ],
        visitor_trend=visitor_trend,
        visitor_devices=_visitor_devices(session),
        visitor_regions=_visitor_regions(session),
        top_articles=nlargest(6, items, key=lambda item: (item.views, item.likes, item.published, item.id)),
        recent_articles=nlargest(6, items, key=lambda item: (item.updated, item.id)),
        recent_signals=_recent_signals(session),
    )


def get_dashboard_articles(
    session: Session,
    *,
    year: int | None,
    scope: DashboardArticleScope,
    month: int | None,
    category: str | None,
    tag: str | None,
    series_id: int | None,
    series_only: bool,
    length_bucket: DashboardLengthBucket | None,
    views_bucket: DashboardViewsBucket | None = None,
    published_date: date | None,
    q: str | None,
) -> DashboardArticleListResponse:
    years, _, _ = _read_dashboard_settings()
    year, cutoff = _dashboard_period(year, years, datetime.now(SHANGHAI_TZ).date())
    lower = date(year, 1, 1) if scope == "annual" else date.min
    upper = cutoff
    if month is not None:
        lower = date(year, month, 1)
        following_month = date(year + (month == 12), month % 12 + 1, 1)
        upper = min(upper, following_month - timedelta(days=1))
    if published_date is not None:
        lower, upper = max(lower, published_date), min(upper, published_date)
    if lower > upper:
        return DashboardArticleListResponse(items=[], total=0)

    query = _article_query(upper, include_tags=tag is not None)
    if lower > date.min:
        query = query.where(PUBLISHED_AT >= datetime.combine(lower, time.min))
    if series_id is not None:
        query = query.where(Article.series_id == series_id)
    elif series_only:
        query = query.where(Article.series_id.is_not(None))
    keyword = q.casefold() if q is not None else None
    items: list[DashboardArticleBrief] = []
    for article in session.scalars(query):
        name = _category_name(article)
        if category is not None and name != category:
            continue
        if tag is not None and tag not in _article_tag_names(article):
            continue
        if keyword is not None and keyword not in article.title.casefold():
            continue
        item = _article_brief(article, name, (article.published_at or article.created_at).date())
        if length_bucket is not None and _length_bucket(item.words) != length_bucket:
            continue
        if views_bucket is not None and _views_bucket(item.views) != views_bucket:
            continue
        items.append(item)

    items.sort(key=lambda item: (item.published, item.id), reverse=True)
    return DashboardArticleListResponse(items=items, total=len(items))
