from typing import Literal

from pydantic import BaseModel


DashboardArticleScope = Literal["cumulative", "annual"]
DashboardLengthBucket = Literal["lt_1k", "1k_3k", "3k_5k", "gte_5k"]
DashboardViewsBucket = Literal["v_0_500", "v_500_1k", "v_1k_1500", "v_1500_2k", "v_2k_2500", "v_2500_3k", "v_3k_plus"]


class DashboardMeta(BaseModel):
    year: int
    available_years: list[int]
    cutoff_date: str
    site_launched_on: str
    voyage_days: int
    owner_location_name: str
    refreshed_at: str


class DashboardKpis(BaseModel):
    total_articles: int
    annual_articles: int
    total_words: int
    avg_words: int
    total_views: int
    avg_views: int
    total_likes: int
    avg_likes: float
    series_count: int
    series_article_count: int
    notes_count: int
    guestbook_count: int
    gallery_chapters: int
    gallery_characters: int
    total_visits: int
    today_visits: int
    unique_visitors: int
    recent_14d_visits: int


class DashboardMonthlyPoint(BaseModel):
    month: int
    label: str
    articles: int
    words: int
    views: int


class DashboardCategoryStat(BaseModel):
    name: str
    articles: int
    views: int


class DashboardTagStat(BaseModel):
    name: str
    count: int


class DashboardSeriesStat(BaseModel):
    id: int
    slug: str
    title: str
    articles: int
    views: int


class DashboardLengthStat(BaseModel):
    bucket: DashboardLengthBucket
    label: str
    count: int


class DashboardViewsStat(BaseModel):
    bucket: DashboardViewsBucket
    label: str
    count: int


class DashboardCalendarPoint(BaseModel):
    date: str
    count: int
    views: int = 0


class DashboardVisitorDay(BaseModel):
    date: str
    visits: int
    unique_ips: int


class DashboardVisitorDevice(BaseModel):
    device: str
    label: str
    count: int


class DashboardVisitorRegion(BaseModel):
    name: str
    count: int


class DashboardArticleBrief(BaseModel):
    id: int
    slug: str
    title: str
    category: str
    published: str
    updated: str
    words: int
    views: int
    likes: int
    is_revision: bool = False


class DashboardSignalItem(BaseModel):
    kind: Literal["note", "guestbook"]
    title: str
    subtitle: str
    date: str
    target_path: str


class DashboardOverviewResponse(BaseModel):
    meta: DashboardMeta
    kpis: DashboardKpis
    monthly_trend: list[DashboardMonthlyPoint]
    categories: list[DashboardCategoryStat]
    tags: list[DashboardTagStat]
    series_progress: list[DashboardSeriesStat]
    length_distribution: list[DashboardLengthStat]
    views_distribution: list[DashboardViewsStat]
    publishing_calendar: list[DashboardCalendarPoint]
    visitor_trend: list[DashboardVisitorDay]
    visitor_devices: list[DashboardVisitorDevice]
    visitor_regions: list[DashboardVisitorRegion]
    top_articles: list[DashboardArticleBrief]
    recent_articles: list[DashboardArticleBrief]
    recent_signals: list[DashboardSignalItem]


class DashboardArticleListResponse(BaseModel):
    items: list[DashboardArticleBrief]
    total: int
