import unittest
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.app.core.database import get_db_session
from backend.app.main import app
from backend.app.models.article import Article, ArticleCategory, ArticleTag, ArticleTagLink
from backend.app.models.base import Base
from backend.app.models.content import Note, Series
from backend.app.models.daily_learning import DailyLearningRun, DailyLearningSettings
from backend.app.models.guestbook import GuestbookMessage
from backend.app.models.visitor_record import VisitorRecord
from backend.app.services.dashboard import SHANGHAI_TZ


OVERVIEW_URL = "/api/v1/dashboard/overview"
ARTICLES_URL = "/api/v1/dashboard/articles"
NOW = datetime(2026, 6, 15, 12, tzinfo=SHANGHAI_TZ)


class DashboardOverviewTest(unittest.TestCase):
    def setUp(self) -> None:
        engine = create_engine(
            "sqlite+pysqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.session = self.enterContext(Session(engine))
        self.enterContext(patch.dict(app.dependency_overrides, {get_db_session: lambda: self.session}))
        self.client = self.enterContext(TestClient(app))

        directory = self.enterContext(TemporaryDirectory())
        self.enterContext(patch("backend.app.services.site_settings.SETTINGS_PATH", Path(directory) / "settings.json"))
        clock = self.enterContext(patch("backend.app.services.dashboard.datetime", wraps=datetime))
        clock.now.return_value = NOW

    def get_data(self, url: str, **params) -> dict:
        response = self.client.get(url, params=params)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["data"]

    def seed_articles(self) -> tuple[int, int]:
        guide = Series(slug="guide", title="实践指南")
        archive = Series(slug="archive", title="归档专题")
        frontend = ArticleCategory(name="前端")
        self.session.add_all([guide, archive, frontend])
        self.session.flush()

        legacy_date = datetime(2024, 12, 31, 23, 59)
        february = datetime(2025, 2, 14)
        year_end = datetime(2025, 12, 31, 23, 59)
        cutoff = datetime(2026, 6, 15, 23, 59)
        tomorrow = datetime(2026, 6, 16)
        step = Article(
            slug="step", title="Vue 入门", summary="", content_markdown="字" * 1000,
            published_at=february, updated_at=february, views=20, likes=1,
            category="旧分类", category_ref=frontend, series_id=guide.id,
            tags=["旧标签"],
            tag_links=[ArticleTagLink(tag=ArticleTag(name="vue")), ArticleTagLink(tag=ArticleTag(name="shared"))],
        )
        self.session.add_all([
            Article(
                slug="legacy", title="旧笔记", summary="", content_markdown="字" * 999,
                created_at=legacy_date, updated_at=datetime(2025, 12, 31), views=90, likes=3,
                category="后端", tags=["zeta", "shared", "shared"], series_id=guide.id,
            ),
            step,
            Article(
                slug="deep", title="Vue 进阶", summary="", content_markdown="字" * 3000,
                published_at=february, updated_at=february, views=90, likes=5,
                category="前端", tags=["shared", "vue-router"],
            ),
            Article(
                slug="year-end", title="年度总结", summary="", content_markdown="字" * 5000,
                published_at=year_end, updated_at=year_end, views=10, likes=1,
                category="后端", tags=["alpha"], series_id=archive.id,
            ),
            Article(
                slug="current", title="当年文章", summary="", content_markdown="字",
                published_at=cutoff, updated_at=cutoff, views=7,
            ),
            Article(
                slug="future", title="未来文章", summary="", content_markdown="字",
                published_at=tomorrow, updated_at=tomorrow, views=999,
            ),
        ])
        self.session.commit()
        return guide.id, archive.id

    def test_empty_dashboard(self) -> None:
        data = self.get_data(OVERVIEW_URL)
        self.assertEqual(data["meta"]["year"], 2026)
        self.assertEqual(data["meta"]["cutoff_date"], "2026-06-15")
        self.assertTrue(all(value == 0 for value in data["kpis"].values()))
        self.assertEqual(data["monthly_trend"], [
            {"month": month, "label": f"{month}月", "articles": 0, "words": 0, "views": 0}
            for month in range(1, 7)
        ])
        self.assertEqual([item["count"] for item in data["length_distribution"]], [0, 0, 0, 0])
        for key in (
            "categories", "tags", "series_progress", "publishing_calendar", "visitor_devices",
            "visitor_regions", "top_articles", "recent_articles", "recent_signals",
        ):
            self.assertEqual(data[key], [], key)
        self.assertEqual(len(data["visitor_trend"]), 14)
        self.assertTrue(all(day["visits"] == day["unique_ips"] == 0 for day in data["visitor_trend"]))
        self.assertEqual(self.get_data(ARTICLES_URL), {"items": [], "total": 0})

    def test_article_overview_aggregates_by_year_and_ranks_articles(self) -> None:
        guide_id, archive_id = self.seed_articles()
        data = self.get_data(OVERVIEW_URL, year=2025)
        self.assertEqual(data["meta"]["available_years"], [2024, 2025, 2026])
        self.assertEqual(data["meta"]["cutoff_date"], "2025-12-31")
        kpis = data["kpis"]
        self.assertEqual((kpis["total_articles"], kpis["annual_articles"]), (4, 3))
        self.assertEqual((kpis["total_words"], kpis["avg_words"]), (9999, 2500))
        self.assertEqual((kpis["total_views"], kpis["avg_views"]), (210, 53))
        self.assertEqual((kpis["total_likes"], kpis["avg_likes"]), (10, 2.5))
        self.assertEqual((kpis["series_count"], kpis["series_article_count"]), (2, 3))
        self.assertEqual([point["month"] for point in data["monthly_trend"]], list(range(1, 13)))
        self.assertEqual([point for point in data["monthly_trend"] if point["articles"]], [
            {"month": 2, "label": "2月", "articles": 2, "words": 4000, "views": 110},
            {"month": 12, "label": "12月", "articles": 1, "words": 5000, "views": 10},
        ])
        self.assertEqual(data["categories"], [
            {"name": "前端", "articles": 2, "views": 110},
            {"name": "后端", "articles": 2, "views": 100},
        ])
        self.assertEqual(data["tags"], [
            {"name": "shared", "count": 3},
            {"name": "alpha", "count": 1},
            {"name": "vue", "count": 1},
            {"name": "vue-router", "count": 1},
            {"name": "zeta", "count": 1},
        ])
        self.assertEqual(data["series_progress"], [
            {"id": guide_id, "slug": "guide", "title": "实践指南", "articles": 2, "views": 110},
            {"id": archive_id, "slug": "archive", "title": "归档专题", "articles": 1, "views": 10},
        ])
        self.assertEqual([(item["bucket"], item["count"]) for item in data["length_distribution"]], [
            ("lt_1k", 1), ("1k_3k", 1), ("3k_5k", 1), ("gte_5k", 1),
        ])
        self.assertEqual(data["publishing_calendar"], [
            {"date": "2025-02-14", "count": 2, "views": 110}, {"date": "2025-12-31", "count": 1, "views": 10},
        ])
        self.assertEqual([item["slug"] for item in data["top_articles"]], ["deep", "legacy", "step", "year-end"])
        self.assertEqual([item["slug"] for item in data["recent_articles"]], ["year-end", "legacy", "deep", "step"])
        revised = data["recent_articles"][1]
        self.assertEqual((revised["published"], revised["updated"], revised["is_revision"]),
                         ("2024-12-31", "2025-12-31", True))
        self.assertFalse(data["recent_articles"][0]["is_revision"])

        older = self.get_data(OVERVIEW_URL, year=2024)
        self.assertEqual(older["meta"]["cutoff_date"], "2024-12-31")
        self.assertEqual((older["kpis"]["total_articles"], older["kpis"]["annual_articles"]), (1, 1))
        self.assertEqual(older["publishing_calendar"], [{"date": "2024-12-31", "count": 1, "views": 90}])
        current = self.get_data(OVERVIEW_URL, year=2026)
        self.assertEqual(current["meta"]["cutoff_date"], "2026-06-15")
        self.assertEqual((current["kpis"]["total_articles"], current["kpis"]["annual_articles"]), (5, 1))
        self.assertEqual(current["publishing_calendar"], [{"date": "2026-06-15", "count": 1, "views": 7}])

    def test_views_distribution_and_drilldown_at_bucket_boundaries(self) -> None:
        buckets = (
            ("v_0_20", "≤ 20 阅读", (0, 20)),
            ("v_21_30", "21–30", (21, 30)),
            ("v_31_50", "31–50", (31, 50)),
            ("v_51_80", "51–80", (51, 80)),
            ("v_81_100", "81–100", (81, 100)),
            ("v_100_plus", "> 100 阅读", (101,)),
        )
        published_at = datetime(2025, 6, 15)
        self.session.add_all([
            Article(
                slug=f"views-{views}", title=f"阅读量 {views}", summary="", content_markdown="正文",
                published_at=published_at, updated_at=published_at, views=views,
            )
            for _, _, values in buckets
            for views in values
        ])
        self.session.commit()

        overview = self.get_data(OVERVIEW_URL, year=2025)
        self.assertEqual(overview["views_distribution"], [
            {"bucket": bucket, "label": label, "count": len(values)}
            for bucket, label, values in buckets
        ])
        for bucket, _, values in buckets:
            with self.subTest(bucket=bucket):
                data = self.get_data(ARTICLES_URL, year=2025, views_bucket=bucket)
                self.assertCountEqual([item["views"] for item in data["items"]], values)
                self.assertEqual(data["total"], len(values))

    def test_dashboard_excludes_daily_learning_articles_and_series(self) -> None:
        self.seed_articles()
        expected_overview = self.get_data(OVERVIEW_URL, year=2025)
        expected_articles = self.get_data(ARTICLES_URL, year=2025)

        default_series = Series(slug="daily-learning", title="定时问答")
        custom_series = Series(slug="custom-learning", title="自定义问答专题")
        learning_category = ArticleCategory(name="AI 问答")
        self.session.add_all([default_series, custom_series, learning_category])
        self.session.flush()
        published_at = datetime(2025, 12, 30)
        generated_articles = [
            Article(
                slug=slug, title=slug, summary="", content_markdown="字" * 6000,
                published_at=published_at, updated_at=published_at, views=4000, likes=100,
                category="问答分类", tags=["问答标签"], series_id=series_id,
            )
            for slug, series_id in (
                ("default-learning-article", default_series.id),
                ("custom-learning-article", custom_series.id),
                ("historical-learning-article", None),
            )
        ]
        category_only_article = Article(
            slug="category-only-learning-article", title="仅关联问答分类", summary="", content_markdown="正文",
            published_at=published_at, updated_at=published_at, views=37,
            category=learning_category.name, category_ref=learning_category,
            tag_links=[ArticleTagLink(tag=ArticleTag(name="定时问答"))],
        )
        self.session.add_all(generated_articles)
        self.session.add(category_only_article)
        self.session.flush()
        self.session.add_all([
            DailyLearningSettings(series_id=custom_series.id, category_id=learning_category.id),
            DailyLearningRun(
                run_date=published_at.date(), scheduled_for=published_at,
                status="succeeded", article_id=generated_articles[-1].id,
            ),
        ])
        self.session.commit()

        self.assertEqual(self.get_data(OVERVIEW_URL, year=2025), expected_overview)
        self.assertEqual(self.get_data(ARTICLES_URL, year=2025), expected_articles)
        for params in ({"category": "AI 问答"}, {"tag": "定时问答"}, {"views_bucket": "v_31_50"}):
            with self.subTest(params=params):
                self.assertEqual(
                    self.get_data(ARTICLES_URL, year=2025, **params), {"items": [], "total": 0},
                )
        for excluded_series in (default_series, custom_series):
            with self.subTest(series=excluded_series.slug):
                self.assertEqual(
                    self.get_data(ARTICLES_URL, year=2025, series_id=excluded_series.id),
                    {"items": [], "total": 0},
                )

    def test_overview_includes_notes_and_public_guestbook_signals(self) -> None:
        self.session.add(Note(
            slug="update", content_markdown="# **航海日志** `private()`", created_at=datetime(2026, 6, 12),
        ))
        for status, day, deleted_at in (
            ("approved", 13, None), ("pending", 14, None), ("approved", 15, datetime(2026, 6, 15)),
        ):
            self.session.add(GuestbookMessage(
                nickname="访客", content="路过留言", status=status, visitor_hash="visitor",
                content_hash=f"message-{day}", created_at=datetime(2026, 6, day), deleted_at=deleted_at,
            ))
        self.session.commit()

        data = self.get_data(OVERVIEW_URL, year=2025)
        self.assertEqual((data["kpis"]["notes_count"], data["kpis"]["guestbook_count"]), (1, 1))
        self.assertEqual(data["recent_signals"], [
            {"kind": "guestbook", "title": "路过留言", "subtitle": "留言板", "date": "2026-06-13",
             "target_path": "/guestbook"},
            {"kind": "note", "title": "航海日志", "subtitle": "短动态", "date": "2026-06-12",
             "target_path": "/notes/update"},
        ])

    def test_overview_visitors_cover_last_14_days_devices_and_region_fallbacks(self) -> None:
        for day, ip, device, region, city, country in (
            (1, "192.0.2.1", "desktop", " 浙江 ", "杭州", "中国"),
            (2, "192.0.2.1", "desktop", "浙江", "杭州", "中国"),
            (2, "192.0.2.1", "mobile", "浙江", "杭州", "中国"),
            (8, "192.0.2.2", "tablet", " ", "上海", "中国"),
            (15, "192.0.2.2", "mobile", None, None, "中国"),
            (15, "192.0.2.3", "bot", None, None, None),
            (15, "192.0.2.4", "unknown", "", " ", None),
        ):
            self.session.add(VisitorRecord(
                visited_at=datetime(2026, 6, day), ip=ip, device_type=device, page_path="/",
                region=region, city=city, country=country,
            ))
        self.session.commit()

        data = self.get_data(OVERVIEW_URL, year=2025)
        kpis = data["kpis"]
        self.assertEqual((kpis["total_visits"], kpis["unique_visitors"]), (7, 4))
        self.assertEqual((kpis["today_visits"], kpis["recent_14d_visits"]), (3, 6))
        counts = {2: (2, 1), 8: (1, 1), 15: (3, 3)}
        expected_trend = []
        for offset in range(13, -1, -1):
            day = NOW.date() - timedelta(days=offset)
            visits, unique_ips = counts.get(day.day, (0, 0))
            expected_trend.append({"date": day.isoformat(), "visits": visits, "unique_ips": unique_ips})
        self.assertEqual(data["visitor_trend"], expected_trend)
        self.assertEqual(data["visitor_devices"], [
            {"device": "desktop", "label": "桌面端", "count": 2},
            {"device": "mobile", "label": "移动端", "count": 2},
            {"device": "bot", "label": "爬虫", "count": 1},
            {"device": "tablet", "label": "平板", "count": 1},
        ])
        self.assertEqual(data["visitor_regions"], [
            {"name": "浙江", "count": 3}, {"name": "上海", "count": 1}, {"name": "中国", "count": 1},
        ])

    def test_article_filters(self) -> None:
        guide_id, archive_id = self.seed_articles()
        for params, expected in (
            ({}, ["current", "year-end", "deep", "step", "legacy"]),
            ({"year": 2024}, ["legacy"]),
            ({"year": 2025, "scope": "cumulative"}, ["year-end", "deep", "step", "legacy"]),
            ({"year": 2025, "scope": "annual"}, ["year-end", "deep", "step"]),
            ({"year": 2025, "month": 12}, ["year-end"]),
            ({"category": "前端"}, ["deep", "step"]),
            ({"category": "旧分类"}, []),
            ({"tag": "vue"}, ["step"]),
            ({"tag": "shared"}, ["deep", "step", "legacy"]),
            ({"series_id": guide_id}, ["step", "legacy"]),
            ({"series_only": True}, ["year-end", "step", "legacy"]),
            ({"series_only": True, "series_id": archive_id}, ["year-end"]),
            ({"series_only": False}, ["current", "year-end", "deep", "step", "legacy"]),
            ({"length_bucket": "lt_1k"}, ["current", "legacy"]),
            ({"length_bucket": "1k_3k"}, ["step"]),
            ({"length_bucket": "3k_5k"}, ["deep"]),
            ({"length_bucket": "gte_5k"}, ["year-end"]),
            ({"date": "2024-12-31"}, ["legacy"]),
            ({"date": "2025-02-14"}, ["deep", "step"]),
            ({"year": 2025, "scope": "annual", "date": "2024-12-31"}, []),
            ({"date": "2026-06-16"}, []),
            ({"q": "vUE"}, ["deep", "step"]),
            ({"year": 2025, "month": 2, "category": "前端", "tag": "shared", "q": "进阶"}, ["deep"]),
            ({"year": 2025, "month": 2, "date": "2025-12-31"}, []),
        ):
            with self.subTest(params=params):
                data = self.get_data(ARTICLES_URL, **params)
                self.assertEqual([item["slug"] for item in data["items"]], expected)
                self.assertEqual(data["total"], len(expected))

    def test_invalid_article_year_and_date_return_422(self) -> None:
        for params in (
            {"year": 1969}, {"year": 2101}, {"year": "invalid"},
            {"date": "2025-2-14"}, {"date": "2025-02-29"}, {"date": "2026-06-31"},
        ):
            with self.subTest(params=params):
                response = self.client.get(ARTICLES_URL, params=params)
                self.assertEqual(response.status_code, 422, response.text)
