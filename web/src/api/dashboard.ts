import { request } from "./http";

export interface DashboardMeta {
  year: number;
  available_years: number[];
  cutoff_date: string;
  site_launched_on: string;
  voyage_days: number;
  owner_location_name: string;
  refreshed_at: string;
}

export interface DashboardKpis {
  total_articles: number;
  annual_articles: number;
  total_words: number;
  avg_words: number;
  total_views: number;
  avg_views: number;
  total_likes: number;
  avg_likes: number;
  series_count: number;
  series_article_count: number;
  notes_count: number;
  guestbook_count: number;
  gallery_chapters: number;
  gallery_characters: number;
  total_visits: number;
  today_visits: number;
  unique_visitors: number;
  recent_14d_visits: number;
}

export interface DashboardMonthlyPoint {
  month: number;
  label: string;
  articles: number;
  words: number;
  views: number;
}

export interface DashboardCategoryStat {
  name: string;
  articles: number;
  views: number;
}

export interface DashboardTagStat {
  name: string;
  count: number;
}

export interface DashboardSeriesStat {
  id: number;
  slug: string;
  title: string;
  articles: number;
  views: number;
}

export type LengthBucket = "lt_1k" | "1k_3k" | "3k_5k" | "gte_5k";
export type ViewsBucket = "v_0_500" | "v_500_1k" | "v_1k_1500" | "v_1500_2k" | "v_2k_2500" | "v_2500_3k" | "v_3k_plus";

export interface DashboardLengthStat {
  bucket: LengthBucket;
  label: string;
  count: number;
}

export interface DashboardViewsStat {
  bucket: ViewsBucket;
  label: string;
  count: number;
}

export interface DashboardCalendarPoint {
  date: string;
  count: number;
  views?: number;
}

export interface DashboardVisitorDay {
  date: string;
  visits: number;
  unique_ips: number;
}

export interface DashboardVisitorDevice {
  device: string;
  label: string;
  count: number;
}

export interface DashboardVisitorRegion {
  name: string;
  count: number;
}

export interface DashboardArticleBrief {
  id: number;
  slug: string;
  title: string;
  category: string;
  published: string;
  updated: string;
  words: number;
  views: number;
  likes: number;
  is_revision: boolean;
}

export interface DashboardSignalItem {
  kind: "note" | "guestbook";
  title: string;
  subtitle: string;
  date: string;
  target_path: string;
}

export interface DashboardOverview {
  meta: DashboardMeta;
  kpis: DashboardKpis;
  monthly_trend: DashboardMonthlyPoint[];
  categories: DashboardCategoryStat[];
  tags: DashboardTagStat[];
  series_progress: DashboardSeriesStat[];
  length_distribution: DashboardLengthStat[];
  views_distribution: DashboardViewsStat[];
  publishing_calendar: DashboardCalendarPoint[];
  visitor_trend: DashboardVisitorDay[];
  visitor_devices: DashboardVisitorDevice[];
  visitor_regions: DashboardVisitorRegion[];
  top_articles: DashboardArticleBrief[];
  recent_articles: DashboardArticleBrief[];
  recent_signals: DashboardSignalItem[];
}

export interface DashboardArticleQuery {
  year?: number;
  scope?: "cumulative" | "annual";
  month?: number;
  category?: string;
  tag?: string;
  series_id?: number;
  series_only?: boolean;
  length_bucket?: LengthBucket;
  views_bucket?: ViewsBucket;
  date?: string;
  q?: string;
}

export function fetchDashboardOverview(year?: number, signal?: AbortSignal) {
  return request<DashboardOverview>({ url: "/dashboard/overview", method: "GET", params: { year }, signal });
}

export function fetchDashboardArticles(params: DashboardArticleQuery, signal?: AbortSignal) {
  return request<{ items: DashboardArticleBrief[]; total: number }>({
    url: "/dashboard/articles",
    method: "GET",
    params,
    signal,
  });
}
