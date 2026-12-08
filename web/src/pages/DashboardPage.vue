<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Activity, ArrowLeft, ArrowUpRight, BarChart3, BookOpen, CalendarDays, Check, ChevronDown, Crown, Eye, FileText, Heart,
  Layers3, LocateFixed, Maximize, Minimize, Pencil, PieChart, Radio, RefreshCw, Route, Search, Tags, X,
} from "lucide-vue-next";
import DashboardAmbientCanvas from "../components/DashboardAmbientCanvas.vue";
import DashboardChart, { type ChartSelection } from "../components/DashboardChart.vue";
import DashboardMerry from "../components/DashboardMerry.vue";
import { fetchDashboardArticles, fetchDashboardOverview } from "../api/dashboard";
import type { DashboardArticleBrief, DashboardArticleQuery, DashboardOverview } from "../api/dashboard";
import { chartColors, dashboardChartOptions } from "../dashboard/charts";
import { formatClock, formatNumber, formatShare, formatWords, share } from "../dashboard/data";
import "../dashboard/dashboard.css";

const root = ref<HTMLElement>();
const overview = ref<DashboardOverview>();
const year = ref<number>();
const yearPicker = ref<HTMLElement>();
const yearTrigger = ref<HTMLButtonElement>();
const yearList = ref<HTMLElement>();
const yearMenuOpen = ref(false);
const yearOptions = computed(() => overview.value?.meta.available_years ?? []);
const loading = ref(true);
const error = ref("");
const fullscreenError = ref("");
const fullscreen = ref(false);
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
const reducedMotion = ref(motion.matches);
const clock = ref(new Date());
let clockTimer: number | undefined;
let overviewRequest: AbortController | undefined;

const options = computed(() => overview.value && dashboardChartOptions(overview.value, reducedMotion.value));
const visitorActive = computed(() => overview.value?.visitor_trend.some(({ visits }) => visits > 0));
const rightChartMode = ref<"views" | "visitors">("views");
const distMode = ref<"views" | "length">("views");
const writingMode = ref<"writingRose" | "weekdays">("writingRose");
const lengthMax = computed(() => Math.max(0, ...(overview.value?.length_distribution.map(({ count }) => count) ?? [])));
const viewsMax = computed(() => Math.max(0, ...(overview.value?.views_distribution?.map(({ count }) => count) ?? [])));
const dayMs = 86_400_000;
const monthDay = (date: string) => date.slice(5).replace("-", ".");
const writingLog = computed(() => {
  const data = overview.value;
  if (!data?.publishing_calendar.length) return;

  const days = [...data.publishing_calendar].sort((a, b) => a.date.localeCompare(b.date));
  const first = days[0]!;
  const last = days[days.length - 1]!;
  let streakStart = first.date;
  let streak = 0;
  let longest = { count: 0, start: first.date, end: first.date };
  let busiest = first;
  let previousDay: number | undefined;

  for (const day of days) {
    const currentDay = Date.parse(day.date);
    if (previousDay === undefined || currentDay - previousDay !== dayMs) {
      streakStart = day.date;
      streak = 0;
    }
    streak++;
    if (streak > longest.count) longest = { count: streak, start: streakStart, end: day.date };
    if (day.count > busiest.count) busiest = day;
    previousDay = currentDay;
  }

  const cutoff = Date.parse(data.meta.cutoff_date);
  const elapsedDays = (cutoff - Date.UTC(data.meta.year, 0, 1)) / dayMs + 1;
  return {
    active: days.length,
    activeShare: `占全年 ${formatShare(days.length, elapsedDays)}`,
    longest: longest.count,
    streakDates: `${monthDay(longest.start)}–${monthDay(longest.end)}`,
    busiest: busiest.count,
    busiestDate: monthDay(busiest.date),
    latestDate: monthDay(last.date),
    sinceLatest: `距今 ${(cutoff - Date.parse(last.date)) / dayMs} 天`,
  };
});
const logReadings = computed(() => {
  const log = writingLog.value;
  return [
    { label: "活跃天数", value: log?.active, unit: "天", detail: log?.activeShare },
    { label: "最长连更", value: log?.longest, unit: "天", detail: log?.streakDates },
    { label: "单日最多", value: log?.busiest, unit: "篇", detail: log?.busiestDate },
    { label: "最近停靠", value: log?.latestDate, detail: log?.sinceLatest },
  ];
});
const metrics = computed(() => {
  const data = overview.value;
  const kpi = data?.kpis;
  const words = kpi && formatWords(kpi.total_words);
  return [
    { icon: FileText, label: "文章总数", value: kpi && formatNumber(kpi.total_articles), sub: data && `截至 ${data.meta.cutoff_date}`, fill: 100 },
    { icon: CalendarDays, label: "年度发文", value: kpi && formatNumber(kpi.annual_articles), sub: data && `${data.meta.year} 年发布`, fill: kpi ? Math.min(100, share(kpi.annual_articles, Math.max(1, kpi.total_articles))) : 0 },
    { icon: Route, label: "专题航线", value: kpi && formatNumber(kpi.series_count), sub: kpi && `收录 ${formatNumber(kpi.series_article_count)} 篇`, fill: kpi ? Math.min(100, Math.max(18, kpi.series_count * 20)) : 0 },
    { icon: Pencil, label: "累计字数", value: words?.value, unit: words?.unit, sub: kpi && `篇均 ${formatNumber(kpi.avg_words)} 字`, fill: 76 },
    { icon: Eye, label: "累计阅读", value: kpi && formatNumber(kpi.total_views), sub: kpi && `篇均 ${formatNumber(kpi.avg_views)} 次`, fill: 88 },
    { icon: Heart, label: "累计获赞", value: kpi && formatNumber(kpi.total_likes), sub: kpi && `篇均 ${formatNumber(kpi.avg_likes)} 次`, fill: 68 },
  ];
});
const tabs = ["热门航标", "最新日志", "航港动态"];
const crownColors = ["#f0c162", "#c8dce0", "#d69362"];
const activeTab = ref(0);
const ranking = computed(() => {
  const data = overview.value;
  if (!data) return [];
  if (activeTab.value === 2) {
    return data.recent_signals.map((signal, index) => ({
      key: index, title: signal.title, to: signal.target_path, kind: signal.kind === "note" ? "动态" : "留言",
      meta: signal.date.slice(5, 10).replace("-", "."),
    }));
  }
  return (activeTab.value === 0 ? data.top_articles : data.recent_articles).map((article) => ({
    key: article.id, title: article.title, to: articlePath(article.slug),
    kind: activeTab.value === 0 ? article.category : article.is_revision ? "修订" : "新文",
    meta: activeTab.value === 0 ? `${formatNumber(article.views)} 阅读` : article.updated.slice(5, 10).replace("-", "."),
  }));
});

function articlePath(slug: string) {
  return `/articles/${encodeURIComponent(slug)}`;
}

function selectTab(index: number) {
  activeTab.value = index;
}

function tabKey(event: KeyboardEvent) {
  const last = tabs.length - 1;
  const indexes: Record<string, number> = {
    ArrowLeft: (activeTab.value + last) % tabs.length,
    ArrowRight: (activeTab.value + 1) % tabs.length,
    Home: 0,
    End: last,
  };
  const index = indexes[event.key];
  if (index === undefined) return;
  event.preventDefault();
  selectTab(index);
  document.getElementById(`dashboard-tab-${index}`)?.focus();
}

function focusYearOption(index: number) {
  yearList.value?.querySelectorAll<HTMLElement>("[role='option']")[index]?.focus();
}

function openYearMenu(fallbackIndex = 0) {
  if (!yearOptions.value.length) return;
  const selectedIndex = yearOptions.value.findIndex((value) => value === year.value);
  yearMenuOpen.value = true;
  void nextTick(() => focusYearOption(selectedIndex < 0 ? fallbackIndex : selectedIndex));
}

function closeYearMenu(restoreFocus = false) {
  yearMenuOpen.value = false;
  if (restoreFocus) yearTrigger.value?.focus();
}

function dismissYearMenu(target: EventTarget | null) {
  if (yearMenuOpen.value && !(target instanceof Node && yearPicker.value?.contains(target))) {
    closeYearMenu();
  }
}

function onYearPointerDown(event: PointerEvent) {
  dismissYearMenu(event.target);
}

function chooseYear(value: number) {
  closeYearMenu(true);
  if (value === year.value) return;
  year.value = value;
  void refresh();
}

function onYearOptionKeydown(event: KeyboardEvent, index: number, value: number) {
  const last = yearOptions.value.length - 1;
  switch (event.key) {
    case "ArrowUp": event.preventDefault(); focusYearOption(Math.max(0, index - 1)); break;
    case "ArrowDown": event.preventDefault(); focusYearOption(Math.min(last, index + 1)); break;
    case "Home": event.preventDefault(); focusYearOption(0); break;
    case "End": event.preventDefault(); focusYearOption(last); break;
    case "Enter":
    case " ": event.preventDefault(); chooseYear(value); break;
    case "Tab":
      if (event.shiftKey) {
        event.preventDefault();
        closeYearMenu(true);
      }
      break;
  }
}

async function refresh() {
  overviewRequest?.abort();
  const request = new AbortController();
  overviewRequest = request;
  error.value = "";
  loading.value = true;
  try {
    const result = await fetchDashboardOverview(year.value, request.signal);
    if (request.signal.aborted) return;
    overview.value = result;
    year.value = result.meta.year;
  } catch (reason) {
    if (request.signal.aborted) return;
    console.error("文章航行数据加载失败", reason);
    year.value = overview.value?.meta.year ?? year.value;
    error.value = "航行数据加载失败";
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}

async function toggleFullscreen() {
  fullscreenError.value = "";
  try {
    if (document.fullscreenElement === root.value) await document.exitFullscreen();
    else if (root.value?.requestFullscreen) await root.value.requestFullscreen();
    else fullscreenError.value = "当前浏览器不支持网页全屏。";
  } catch {
    fullscreenError.value = "全屏请求未获浏览器允许。";
  }
}
const updateFullscreen = () => { fullscreen.value = document.fullscreenElement === root.value; };
const updateMotion = () => { reducedMotion.value = motion.matches; };
const updateClock = () => { clock.value = new Date(); };

const dialog = ref<HTMLDialogElement>();
const searchInput = ref<HTMLInputElement>();
const detailTitle = ref("");
const detailQuery = ref<DashboardArticleQuery>();
const detailSearch = ref("");
const detailArticles = ref<DashboardArticleBrief[]>([]);
const detailTotal = ref(0);
const detailLoading = ref(false);
const detailError = ref(false);
let detailLoadId = 0;
let detailRequest: AbortController | undefined;
let detailTimer: number | undefined;
let restoreFocus: HTMLElement | null = null;

function cancelDetailLoad() {
  detailLoadId++;
  detailRequest?.abort();
  window.clearTimeout(detailTimer);
}

async function loadDetails() {
  if (!detailQuery.value || !dialog.value?.open) return;
  cancelDetailLoad();
  const current = detailLoadId;
  detailRequest = new AbortController();
  detailLoading.value = true;
  detailError.value = false;
  try {
    const result = await fetchDashboardArticles(
      { ...detailQuery.value, q: detailSearch.value.trim() || undefined },
      detailRequest.signal,
    );
    if (current !== detailLoadId) return;
    detailArticles.value = result.items;
    detailTotal.value = result.total;
  } catch (reason) {
    if (current !== detailLoadId) return;
    console.error("文章明细加载失败", reason);
    detailError.value = true;
  } finally {
    if (current === detailLoadId) detailLoading.value = false;
  }
}

function showDetails(title: string, query: DashboardArticleQuery, fallback?: HTMLElement) {
  if (!dialog.value || !overview.value || dialog.value.open) return;
  const active = document.activeElement;
  restoreFocus = fallback ?? (active instanceof HTMLElement && root.value?.contains(active) ? active : null);
  detailTitle.value = title;
  detailQuery.value = { year: overview.value.meta.year, ...query };
  detailSearch.value = "";
  detailTotal.value = 0;
  detailArticles.value = [];
  dialog.value.showModal();
  void nextTick(() => searchInput.value?.focus());
  void loadDetails();
}

function afterDetailClose() {
  if (dialog.value?.open) return;
  cancelDetailLoad();
  restoreFocus?.focus();
  restoreFocus = null;
}

watch(detailSearch, () => {
  if (!dialog.value?.open) return;
  cancelDetailLoad();
  detailLoading.value = true;
  detailError.value = false;
  detailTimer = window.setTimeout(loadDetails, 220);
}, { flush: "sync" });

const monthlyTrigger = ref<HTMLButtonElement>();
const categoryTrigger = ref<HTMLButtonElement>();
const tagTrigger = ref<HTMLButtonElement>();
const writingTrigger = ref<HTMLButtonElement>();

function selectMonth(selection: ChartSelection, trigger = monthlyTrigger.value) {
  const month = Number.parseInt(selection.name, 10);
  if (month >= 1 && month <= 12) {
    showDetails(`${overview.value?.meta.year} 年 ${month} 月发布`, { scope: "annual", month }, trigger);
  }
}

onMounted(() => {
  void refresh();
  updateClock();
  clockTimer = window.setInterval(updateClock, 1000);
  document.addEventListener("pointerdown", onYearPointerDown, true);
  document.addEventListener("fullscreenchange", updateFullscreen);
  motion.addEventListener("change", updateMotion);
});

onBeforeUnmount(() => {
  overviewRequest?.abort();
  cancelDetailLoad();
  window.clearInterval(clockTimer);
  document.removeEventListener("pointerdown", onYearPointerDown, true);
  document.removeEventListener("fullscreenchange", updateFullscreen);
  motion.removeEventListener("change", updateMotion);
});
</script>

<template>
  <main ref="root" class="article-dashboard">
    <DashboardAmbientCanvas :reduced-motion="reducedMotion" />
    <header class="dashboard-header">
      <div class="dashboard-heading">
        <RouterLink class="dashboard-home" to="/" aria-label="返回首页" title="返回首页">
          <svg class="dashboard-brand-compass" viewBox="0 0 80 80" aria-hidden="true">
            <defs>
              <radialGradient id="dashboard-compass-halo">
                <stop stop-color="#f0c162" stop-opacity=".32" />
                <stop offset="1" stop-color="#f0c162" stop-opacity="0" />
              </radialGradient>
              <linearGradient id="dashboard-compass-brass" x2=".72" y2="1">
                <stop stop-color="#fff6d6" />
                <stop offset=".48" stop-color="#ffd875" />
                <stop offset="1" stop-color="#a87028" />
              </linearGradient>
              <g id="dashboard-compass-rose" stroke="#f0c162" stroke-width=".65" stroke-linejoin="round">
                <path d="M40 13 45 35 67 40 45 45 40 67 35 45 13 40 35 35Z" fill="url(#dashboard-compass-brass)" />
                <path d="M40 13v27l5-5zm27 27H40l5 5zM40 67V40l-5 5zM13 40h27l-5-5z" fill="#674720" />
                <path d="m40 40-14-14 8 13 6 1 14-14-13 8-1 6 14 14-8-13-6-1-14 14 13-8z" fill="#e2bc74" />
                <circle cx="40" cy="40" r="2.3" fill="#fff6d6" />
              </g>
            </defs>
            <circle cx="40" cy="40" r="38" fill="url(#dashboard-compass-halo)" />
            <g class="dashboard-compass-dial" fill="none" stroke="url(#dashboard-compass-brass)">
              <circle cx="40" cy="40" r="29.5" stroke-width="1" />
              <circle cx="40" cy="40" r="25.5" stroke-width=".9" pathLength="48" stroke-dasharray=".26 .74" />
              <path d="M40 10v6m30 24h-6M40 70v-6M10 40h6m2.8-21.2 4 4m38.4-4-4 4m4 38.4-4-4m-38.4 4 4-4" />
            </g>
            <use href="#dashboard-compass-rose" />
            <g class="dashboard-compass-cardinals" text-anchor="middle">
              <text x="40" y="9">N</text><text x="75" y="43">E</text>
              <text x="40" y="78">S</text><text x="5" y="43">W</text>
            </g>
          </svg>
          <span><ArrowLeft :size="12" /> 首页</span>
        </RouterLink>
        <div>
          <h1>文章航行总览</h1>
          <p lang="en">GOING MERRY <span> / </span> VOYAGE DASHBOARD</p>
        </div>
      </div>
      <div class="dashboard-bridge-center" role="group" aria-label="航行遥测">
        <span class="dashboard-bridge-wing" aria-hidden="true"></span>
        <div v-if="overview" class="dashboard-bridge-status">
          <span>
            <i class="dashboard-beacon" aria-hidden="true"></i>
            <span>航行第 <b class="dashboard-num">{{ overview.meta.voyage_days }}</b> 天</span>
          </span>
          <span class="dashboard-bridge-port" :title="overview.meta.owner_location_name">
            <LocateFixed :size="13" aria-hidden="true" />
            <span>{{ overview.meta.owner_location_name }}</span>
          </span>
          <span>总访客 <b class="dashboard-num">{{ formatNumber(overview.kpis.total_visits) }}</b> · 今日 <b class="dashboard-num">+{{ formatNumber(overview.kpis.today_visits) }}</b></span>
        </div>
        <span class="dashboard-bridge-wing" aria-hidden="true"></span>
      </div>
      <div class="dashboard-header-actions">
        <time class="dashboard-clock" :datetime="clock.toISOString()">
          <i class="dashboard-beacon" aria-hidden="true"></i><span>东八区</span><strong class="dashboard-num">{{ formatClock(clock) }}</strong>
        </time>
        <div ref="yearPicker" class="dashboard-year" @focusout="dismissYearMenu($event.relatedTarget)">
          <span>年度</span>
          <button
            ref="yearTrigger" class="dashboard-year-trigger" type="button" :disabled="!yearOptions.length"
            :aria-label="year === undefined ? '统计年度' : `统计年度：${year} 年`" aria-haspopup="listbox"
            :aria-expanded="yearMenuOpen" aria-controls="dashboard-year-options"
            @click="yearMenuOpen ? closeYearMenu() : openYearMenu()"
            @keydown.down.prevent="openYearMenu()" @keydown.up.prevent="openYearMenu(yearOptions.length - 1)"
            @keydown.esc="yearMenuOpen && closeYearMenu(true)"
          >
            <span class="dashboard-num">{{ year ?? '—' }}</span><ChevronDown :size="14" aria-hidden="true" />
          </button>
          <div
            v-show="yearMenuOpen" id="dashboard-year-options" ref="yearList" class="dashboard-year-options"
            role="listbox" aria-label="统计年度" @keydown.esc.stop.prevent="closeYearMenu(true)"
          >
            <div
              v-for="(value, index) in yearOptions" :key="value" class="dashboard-year-option"
              role="option" :aria-selected="year === value" tabindex="-1"
              @click="chooseYear(value)" @keydown="onYearOptionKeydown($event, index, value)"
            >
              <span><span class="dashboard-num">{{ value }}</span> 年</span>
              <Check v-if="year === value" :size="14" aria-hidden="true" />
            </div>
          </div>
        </div>
        <button class="dashboard-tool" :disabled="loading" title="刷新数据" aria-label="刷新数据" @click="refresh">
          <RefreshCw :size="16" :class="{ 'dashboard-spin': loading }" /><span>刷新</span>
        </button>
        <button class="dashboard-tool" :title="fullscreen ? '退出全屏' : '全屏'" :aria-label="fullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
          <Minimize v-if="fullscreen" :size="16" /><Maximize v-else :size="16" /><span>{{ fullscreen ? '退出全屏' : '全屏' }}</span>
        </button>
        <nav class="dashboard-shortcuts" aria-label="快速入口">
          <RouterLink to="/articles"><BookOpen :size="16" /> 文章</RouterLink>
          <RouterLink to="/gallery"><Layers3 :size="16" /> 展厅</RouterLink>
        </nav>
      </div>
    </header>

    <section class="dashboard-metrics" aria-label="文章核心指标" :aria-busy="loading">
      <div v-for="metric in metrics" :key="metric.label" class="dashboard-metric">
        <h2><span class="dashboard-metric-icon"><component :is="metric.icon" :size="15" /></span>{{ metric.label }}</h2>
        <strong class="dashboard-num">{{ metric.value ?? '—' }}<small v-if="metric.unit">{{ metric.unit }}</small></strong>
        <span class="dashboard-metric-sub"><i v-if="metric.sub" aria-hidden="true"></i>{{ metric.sub ?? '—' }}</span>
        <span class="dashboard-metric-bar" aria-hidden="true"><i :style="{ width: metric.fill + '%' }"></i></span>
      </div>
    </section>

    <div class="dashboard-main dashboard-columns">
      <div class="dashboard-stack dashboard-port">
        <section class="dashboard-panel">
          <header class="dashboard-panel-head">
            <h2>
              <button ref="monthlyTrigger" :disabled="!overview" @click="showDetails(year + ' 年发布', { scope: 'annual' })">
                <BarChart3 /> 月度发文与阅读
              </button>
            </h2>
            <small>{{ overview?.meta.year ?? '—' }} 年</small>
          </header>
          <div class="dashboard-keys"><span><i></i>发文 · 左轴</span><span><i></i>阅读 · 右轴</span></div>
          <DashboardChart :option="options?.monthly" label="月度发文数量与阅读双轴趋势图" @select="selectMonth" />
        </section>

        <section class="dashboard-panel">
          <header class="dashboard-panel-head">
            <h2><button ref="categoryTrigger" :disabled="!overview" @click="showDetails('文章分类', {})"><PieChart /> 文章分类</button></h2>
            <small>累计分布</small>
          </header>
          <div v-if="overview?.categories.length" class="dashboard-category-body">
            <div class="dashboard-donut">
              <DashboardChart
                :option="options?.categories" label="文章分类环形图"
                @select="showDetails($event.name, { category: $event.name }, categoryTrigger)"
              />
              <div class="dashboard-donut-total">
                <svg viewBox="10 10 60 60" aria-hidden="true">
                  <circle cx="40" cy="40" r="22" fill="none" stroke="#f0c162" stroke-width="2" />
                  <use href="#dashboard-compass-rose" />
                </svg>
                <strong class="dashboard-num">{{ formatNumber(overview.kpis.total_articles) }}</strong><span>文章总数</span>
              </div>
            </div>
            <div class="dashboard-category-list">
              <div class="dashboard-category-head"><span>分类</span><span>篇数</span><span>占比</span></div>
              <div class="dashboard-ledger">
                <button
                  v-for="(item, index) in overview.categories" :key="item.name" class="dashboard-category-row"
                  :title="item.name" @click="showDetails(item.name, { category: item.name })"
                >
                  <span><i :style="{ background: chartColors[index % chartColors.length] }"></i>{{ item.name }}</span>
                  <b class="dashboard-num">{{ formatNumber(item.articles) }}</b>
                  <span class="dashboard-num">{{ formatShare(item.articles, overview.kpis.total_articles) }}</span>
                </button>
              </div>
            </div>
          </div>
          <p v-else class="dashboard-empty">{{ loading ? '正在加载' : '暂无分类记录' }}</p>
        </section>
      </div>

      <div class="dashboard-stack dashboard-center">
        <DashboardMerry :meta="overview?.meta" :kpis="overview?.kpis" :reduced-motion="reducedMotion" />
        <div v-if="overview" class="dashboard-harbor-strip" aria-label="站内生态遥测">
          <button type="button" class="harbor-pill" @click="showDetails('专题文章', { series_only: true })">
            <span>专题航线</span>
            <strong class="dashboard-num">{{ formatNumber(overview.kpis.series_count) }}<small>收录 {{ overview.kpis.series_article_count }} 篇</small></strong>
          </button>
          <RouterLink class="harbor-pill" to="/notes">
            <span>航海短动态</span>
            <strong class="dashboard-num">{{ formatNumber(overview.kpis.notes_count) }}<small>条记录</small></strong>
          </RouterLink>
          <RouterLink class="harbor-pill" to="/guestbook">
            <span>留言互动</span>
            <strong class="dashboard-num">{{ formatNumber(overview.kpis.guestbook_count) }}<small>条公开</small></strong>
          </RouterLink>
          <RouterLink class="harbor-pill" to="/gallery">
            <span>3D 展馆藏品</span>
            <strong class="dashboard-num">{{ formatNumber(overview.kpis.gallery_characters) }}<small>{{ overview.kpis.gallery_chapters }} 章节</small></strong>
          </RouterLink>
        </div>
      </div>

      <div class="dashboard-stack dashboard-starboard">
        <section class="dashboard-panel">
          <header class="dashboard-panel-head">
            <h2><button ref="tagTrigger" :disabled="!overview" @click="showDetails('技术文章', {})"><Tags /> 技术标签矩树图</button></h2>
            <small>Top 10 · 占比与篇数</small>
          </header>
          <DashboardChart
            v-if="overview?.tags.length" :option="options?.tags" label="技术标签文章数矩形树图"
            @select="showDetails($event.name, { tag: $event.name }, tagTrigger)"
          />
          <p v-else class="dashboard-empty">{{ loading ? '正在加载' : '暂无技术标签' }}</p>
        </section>

        <section class="dashboard-panel">
          <header class="dashboard-panel-head">
            <h2><Activity /> {{ rightChartMode === 'views' ? '累计阅读航迹' : '访客脉冲趋势' }}</h2>
            <div class="dashboard-mini-switch" role="group" aria-label="右侧趋势切换">
              <button type="button" :class="{ active: rightChartMode === 'views' }" @click="rightChartMode = 'views'">阅读航迹</button>
              <button type="button" :class="{ active: rightChartMode === 'visitors' }" @click="rightChartMode = 'visitors'">访客脉冲</button>
            </div>
          </header>
          <DashboardChart v-if="rightChartMode === 'views'" :option="options?.viewsGrowth" label="年度累计阅读增长面积图" />
          <DashboardChart v-else-if="visitorActive" :option="options?.visitors" label="近十四日访客访问面积图" />
          <div v-else class="dashboard-empty dashboard-visitor-empty"><Activity :size="24" /><span>{{ loading ? '正在加载' : '近 14 日暂无访问记录' }}</span></div>
          <div v-if="overview" class="dashboard-visitor-meta">
            <div>
              <span>总访客 <b class="dashboard-num">{{ formatNumber(overview.kpis.total_visits) }}</b></span>
              <span v-for="item in overview.visitor_devices.slice(0, 2)" :key="item.device" class="dashboard-micro">{{ item.label }} <b class="dashboard-num">{{ formatNumber(item.count) }}</b></span>
              <span v-for="item in overview.visitor_regions.slice(0, 1)" :key="item.name" class="dashboard-micro" :title="item.name">{{ item.name }} <b class="dashboard-num">{{ formatNumber(item.count) }}</b></span>
            </div>
          </div>
        </section>
      </div>
    </div>

    <div class="dashboard-bottom dashboard-columns">
      <section class="dashboard-panel">
        <header class="dashboard-panel-head">
          <h2><FileText /> {{ distMode === 'views' ? '阅读热度分布' : '文章篇幅分布' }}</h2>
          <div class="dashboard-mini-switch" role="group" aria-label="分布维度切换">
            <button type="button" :class="{ active: distMode === 'views' }" @click="distMode = 'views'">热度</button>
            <button type="button" :class="{ active: distMode === 'length' }" @click="distMode = 'length'">字数</button>
          </div>
        </header>
        <div v-if="distMode === 'views' && overview?.views_distribution?.length" class="dashboard-lengths dashboard-views-lengths">
          <div class="dashboard-length-head"><span>阅读区间</span><span>篇数</span><span>占比</span></div>
          <div class="dashboard-ledger">
            <button
              v-for="item in overview.views_distribution" :key="item.bucket" class="dashboard-length-row dashboard-length-compact"
              :class="{ 'dashboard-length-peak': viewsMax > 0 && item.count === viewsMax }"
              @click="showDetails(item.label, { views_bucket: item.bucket })"
            >
              <span>{{ item.label }}</span>
              <span class="dashboard-track" aria-hidden="true"><i :style="{ width: share(item.count, Math.max(1, viewsMax)) + '%' }"></i></span>
              <b class="dashboard-num">{{ formatNumber(item.count) }}</b>
              <span class="dashboard-num">{{ formatShare(item.count, overview.kpis.total_articles) }}</span>
            </button>
          </div>
        </div>
        <div v-else-if="overview?.length_distribution.length" class="dashboard-lengths">
          <div class="dashboard-length-head"><span>字数区间</span><span>篇数</span><span>占比</span></div>
          <div class="dashboard-ledger">
            <button
              v-for="item in overview.length_distribution" :key="item.bucket" class="dashboard-length-row"
              :class="{ 'dashboard-length-peak': lengthMax > 0 && item.count === lengthMax }"
              @click="showDetails(item.label, { length_bucket: item.bucket })"
            >
              <span>{{ item.label }}</span>
              <span class="dashboard-track" aria-hidden="true"><i :style="{ width: share(item.count, overview.kpis.total_articles) + '%' }"></i></span>
              <b class="dashboard-num">{{ formatNumber(item.count) }}</b>
              <span class="dashboard-num">{{ formatShare(item.count, overview.kpis.total_articles) }}</span>
            </button>
          </div>
        </div>
        <p v-else class="dashboard-empty">{{ loading ? '正在加载' : '暂无分布记录' }}</p>
      </section>

      <section class="dashboard-panel dashboard-writing">
        <header class="dashboard-panel-head">
          <h2>
            <button ref="writingTrigger" type="button" :disabled="!overview" @click="showDetails(year + ' 年发布', { scope: 'annual' })">
              <CalendarDays /> 航海日志 · 写作风玫瑰
            </button>
          </h2>
          <div class="dashboard-mini-switch" role="group" aria-label="年度发布视图">
            <button type="button" :class="{ active: writingMode === 'writingRose' }" :aria-pressed="writingMode === 'writingRose'" @click="writingMode = 'writingRose'">风玫瑰</button>
            <button type="button" :class="{ active: writingMode === 'weekdays' }" :aria-pressed="writingMode === 'weekdays'" @click="writingMode = 'weekdays'">周节奏</button>
          </div>
        </header>
        <div v-if="writingMode === 'writingRose'" class="dashboard-writing-body">
          <div class="dashboard-writing-rose">
            <DashboardChart :option="options?.writingRose" label="月度活跃写作天数风玫瑰图" @select="selectMonth($event, writingTrigger)" />
            <div class="dashboard-writing-total" aria-hidden="true">
              <strong class="dashboard-num">{{ writingLog?.active ?? '—' }}</strong>
              <span>活跃天</span>
            </div>
          </div>
          <dl class="dashboard-writing-log">
            <div v-for="reading in logReadings" :key="reading.label" class="dashboard-writing-reading">
              <dt>{{ reading.label }}</dt>
              <dd>
                <div class="dashboard-writing-value">
                  <strong class="dashboard-num">{{ reading.value ?? '—' }}</strong>
                  <small v-if="reading.value !== undefined && reading.unit">{{ reading.unit }}</small>
                </div>
                <span>{{ reading.detail ?? '暂无记录' }}</span>
              </dd>
            </div>
          </dl>
        </div>
        <DashboardChart v-else :option="options?.weekdays" label="周一至周日发文篇数" />
      </section>

      <section class="dashboard-panel">
        <header class="dashboard-panel-head"><h2><Radio /> 舰桥动态榜</h2></header>
        <div class="dashboard-tabs" role="tablist" aria-label="舰桥动态榜" @keydown="tabKey">
          <button
            v-for="(tab, index) in tabs" :id="'dashboard-tab-' + index" :key="tab" type="button" role="tab"
            :aria-selected="activeTab === index" :tabindex="activeTab === index ? 0 : -1"
            :aria-controls="'dashboard-rank-' + index" @click="selectTab(index)"
          >
            {{ tab }}
          </button>
        </div>
        <div
          v-for="(_, index) in tabs" v-show="activeTab === index" :id="'dashboard-rank-' + index" :key="index"
          class="dashboard-rank dashboard-ledger" role="tabpanel" :aria-labelledby="'dashboard-tab-' + index"
        >
          <template v-if="activeTab === index">
            <RouterLink v-for="(item, position) in ranking" :key="item.key" :to="item.to" :title="item.title">
              <span class="dashboard-rank-order">
                <Crown v-if="position < 3" :size="13" :style="{ color: crownColors[position] }" aria-hidden="true" />
                {{ String(position + 1).padStart(2, '0') }}
              </span>
              <span class="dashboard-rank-title">{{ item.title }}</span>
              <span class="dashboard-rank-kind">{{ item.kind }}</span>
              <span class="dashboard-num">{{ item.meta }}</span>
            </RouterLink>
            <p v-if="!ranking.length" class="dashboard-empty">{{ loading ? '正在加载' : '暂无记录' }}</p>
          </template>
        </div>
      </section>
    </div>

    <div v-if="loading || error || fullscreenError" class="dashboard-notice">
      <p v-if="loading" role="status"><RefreshCw :size="16" class="dashboard-spin" />正在加载航行数据</p>
      <p v-if="error" role="alert">{{ error }} <button class="dashboard-tool" @click="refresh">重试</button></p>
      <p v-if="fullscreenError" role="alert">{{ fullscreenError }} <button class="dashboard-tool" aria-label="关闭提示" @click="fullscreenError = ''"><X :size="16" /></button></p>
    </div>

    <dialog
      ref="dialog" class="dashboard-dialog" aria-labelledby="dashboard-detail-title"
      @click.self="dialog?.close()" @keydown.esc.stop.prevent="dialog?.close()" @close="afterDetailClose"
    >
      <header>
        <div><h2 id="dashboard-detail-title">{{ detailTitle }}</h2><p aria-live="polite">{{ detailLoading ? '正在查询' : detailError ? '查询失败' : formatNumber(detailTotal) + ' 篇文章' }}</p></div>
        <button class="dashboard-tool" aria-label="关闭文章明细" @click="dialog?.close()"><X :size="20" /></button>
      </header>
      <label class="dashboard-search">
        <Search :size="17" /><input
          ref="searchInput" v-model="detailSearch" type="search" maxlength="120"
          aria-label="搜索文章标题" placeholder="搜索文章标题"
        />
      </label>
      <div class="dashboard-detail-list" :aria-busy="detailLoading">
        <p v-if="detailLoading" class="dashboard-empty">正在加载文章明细</p>
        <p v-else-if="detailError" class="dashboard-empty">明细加载失败 <button class="dashboard-tool" @click="loadDetails">重试</button></p>
        <p v-else-if="!detailArticles.length" class="dashboard-empty">没有符合条件的文章</p>
        <article v-for="article in detailLoading || detailError ? [] : detailArticles" :key="article.id">
          <div>
            <RouterLink :to="articlePath(article.slug)" @click="dialog?.close()">{{ article.title }} <ArrowUpRight :size="14" /></RouterLink>
            <p>{{ article.category }} · {{ article.published }} · {{ formatNumber(article.words) }} 字</p>
          </div>
          <span class="dashboard-num">{{ formatNumber(article.views) }} 阅读<br />{{ formatNumber(article.likes) }} 获赞</span>
        </article>
      </div>
      <footer><RouterLink to="/articles" @click="dialog?.close()">浏览全部文章 <ArrowUpRight :size="15" /></RouterLink></footer>
    </dialog>
  </main>
</template>
