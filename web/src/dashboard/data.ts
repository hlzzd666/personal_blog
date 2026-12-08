import type { DashboardKpis, DashboardLengthStat } from "../api/dashboard";

export const chartColors = ["#2dd4bf", "#3bb5a4", "#5aa78a", "#e2bc74", "#4d9cad", "#ad986b", "#87d2c7", "#658a76"];
export const heatColors = ["#0d2533", "#2e7d82", "#52c7b8", "#f0c162", "#ff7868"];
export const lengthBuckets: Omit<DashboardLengthStat, "count">[] = [
  { bucket: "lt_1k", label: "1千字以下" },
  { bucket: "1k_3k", label: "1千—3千字" },
  { bucket: "3k_5k", label: "3千—5千字" },
  { bucket: "gte_5k", label: "5千字及以上" },
];

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const decimalFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });

export const formatNumber = (value: number) => numberFormat.format(value);
export const formatClock = (date: Date) => clockFormat.format(date);
export const formatDay = (date: Date) => dayFormat.format(date);
export const share = (value: number, total: number) => total > 0 ? value / total * 100 : 0;
export const formatShare = (value: number, total: number) => `${share(value, total).toFixed(1)}%`;

export function formatWords(value: number) {
  if (value >= 10000) return { value: decimalFormat.format(value / 10000), unit: "万字" };
  if (value >= 1000) return { value: decimalFormat.format(value / 1000), unit: "千字" };
  return { value: formatNumber(value), unit: "字" };
}

export function ecologyStatus(kpis: DashboardKpis) {
  const coverage = share(kpis.series_article_count, kpis.total_articles);
  const communityTotal = kpis.notes_count + kpis.guestbook_count;
  const galleryTotal = kpis.gallery_characters + kpis.gallery_chapters;
  return [
    { label: "专题收录率", value: formatShare(kpis.series_article_count, kpis.total_articles), progress: coverage, description: "收录文章占累计文章的比例" },
    { label: "展馆藏品", value: formatNumber(kpis.gallery_characters), progress: share(kpis.gallery_characters, galleryTotal), description: "藏品占展馆章节与藏品总数的比例" },
    { label: "短动态", value: formatNumber(kpis.notes_count), progress: share(kpis.notes_count, communityTotal), description: "短动态占短动态与留言总数的比例" },
    { label: "留言互动", value: formatNumber(kpis.guestbook_count), progress: share(kpis.guestbook_count, communityTotal), description: "留言占短动态与留言总数的比例" },
  ];
}
