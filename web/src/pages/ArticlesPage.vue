<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import { ArrowRight, Images, LayoutGrid, List, RefreshCw, X } from "lucide-vue-next";

import { fetchArticles, type Article, type ArticleListStats } from "../api/articles";
import { fetchSiteSettings, type SiteSettings } from "../api/site-settings";
import ArticleEntryCard from "../components/articles/ArticleEntryCard.vue";
import ArticleFeaturedLead from "../components/articles/ArticleFeaturedLead.vue";
import ArticleFilterPanel from "../components/articles/ArticleFilterPanel.vue";
import OceanIcon from "../components/OceanIcon.vue";
import { readArticleReturnContext, saveArticleReturnContext } from "../composables/useArticleReturnContext";
import { useSeo } from "../composables/useSeo";
import { articleDate, articleMonthStamp, formatArticleMonth, parseCalendarDate } from "../utils/articleExcerpt";

defineOptions({ name: "ArticlesPage" });

const views = {
  archive: { label: "全部文章", title: "全部文章", description: "按发表时间归档，查找感兴趣的文章。" },
  categories: { label: "分类", title: "分类目录", description: "按内容方向浏览文章，可以继续叠加标签和关键词。" },
  tags: { label: "标签", title: "标签索引", description: "浏览全部主题标签，找到相关的文章记录。" },
};
type ArticleView = keyof typeof views;
type LayoutMode = "ledger" | "grid";

const pageSize = 20;
const layoutKey = "articles-layout-mode";
const returnPathKey = "article-list-return-path";
const navigationResetKey = "articles-navigation-reset";
const route = useRoute();
const router = useRouter();
const { applySeo } = useSeo();

const articles = shallowRef<Article[]>([]);
const stats = shallowRef<ArticleListStats>({ categories: [], tags: [], months: [] });
const total = ref(0);
const currentPage = ref(0);
const isActive = ref(false);
const loading = ref(true);
const loadingMore = ref(false);
const errorText = ref("");
const loadMoreError = ref("");
const monthNotice = ref("");
const showBackToTop = ref(false);
const root = ref<HTMLElement>();
const sentinel = ref<HTMLElement>();
const settings = shallowRef<SiteSettings>();
const backgroundIndex = ref(0);
const quoteIndex = ref(0);
const failedBackgrounds = ref<string[]>([]);
const failedAvatar = ref("");
const today = ref(new Date());
const searchDraft = ref("");
const layout = ref<LayoutMode>("ledger");

let requestToken = 0;
let loadedFilterKey: string | undefined;
let searchTimer: number | undefined;
let restoreFrame: number | undefined;
let savedScrollY = 0;
let savedScrollPath = "";
let hasBeenDeactivated = false;

function queryValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

const currentView = computed<ArticleView>(() => {
  const view = route.query.view;
  return view === "categories" || view === "tags" ? view : "archive";
});
const viewInfo = computed(() => views[currentView.value]);
const activeCategory = computed(() => queryValue(route.query.category));
const activeTag = computed(() => queryValue(route.query.tag));
const searchQuery = computed(() => queryValue(route.query.q));
const filterKey = computed(() => JSON.stringify([activeCategory.value, activeTag.value, searchQuery.value]));
const hasFilters = computed(() => Boolean(activeCategory.value || activeTag.value || searchQuery.value));
const hasMore = computed(() => currentPage.value > 0 && currentPage.value * pageSize < total.value);
const catalogTotal = computed(() => stats.value.categories.reduce((sum, item) => sum + item.count, 0));
const backgrounds = computed(() => {
  const urls = settings.value?.visual_assets
    ?.filter((asset) => asset.enabled && asset.usage === "background")
    .map((asset) => asset.image_url?.trim())
    .filter((url): url is string => Boolean(url)) ?? [];
  return [...new Set(urls)].filter((url) => !failedBackgrounds.value.includes(url));
});
const background = computed(() => backgrounds.value[backgroundIndex.value % (backgrounds.value.length || 1)]);
const quotes = computed(() => settings.value?.quotes?.filter((quote) => quote.text?.trim()) ?? []);
const quote = computed(() => quotes.value[quoteIndex.value % (quotes.value.length || 1)]);
const avatar = computed(() => settings.value?.owner_avatar_url?.trim());
const brand = computed(() => settings.value?.nav_brand?.trim());
const port = computed(() => settings.value?.owner_location_name?.trim());
const voyageDay = computed(() => {
  const launch = parseCalendarDate(settings.value?.site_launched_on?.trim() ?? "");
  if (!launch) return undefined;
  const now = today.value;
  const date = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = (date - launch.getTime()) / 86_400_000;
  return days >= 0 ? days + 1 : undefined;
});
const featuredArticle = computed(() =>
  !hasFilters.value && currentView.value === "archive" && layout.value === "ledger" ? articles.value[0] : undefined,
);
const featuredMonth = computed(() => featuredArticle.value ? articleMonthKey(featuredArticle.value) : "");
const filterChips = computed(() => [
  { key: "category", label: "分类", value: activeCategory.value },
  { key: "tag", label: "标签", value: activeTag.value },
  { key: "q", label: "搜索", value: searchQuery.value },
].filter((chip) => chip.value));

function articleMonthKey(article: Article) {
  const date = articleDate(article).slice(0, 10);
  return parseCalendarDate(date) ? date.slice(0, 7) : "";
}

const archiveGroups = computed(() => {
  const groups = new Map<string, Article[]>();
  const sorted = articles.value.slice(featuredArticle.value ? 1 : 0).sort((a, b) =>
    (Date.parse(articleDate(b)) || 0) - (Date.parse(articleDate(a)) || 0) || b.id - a.id,
  );
  for (const article of sorted) {
    const key = articleMonthKey(article);
    const entries = groups.get(key);
    if (entries) entries.push(article);
    else groups.set(key, [article]);
  }
  const counts = new Map(stats.value.months.map((month) => [month.key, month.count]));
  return [...groups].map(([key, entries]) => ({
    key,
    entries,
    stamp: articleMonthStamp(key),
    count: counts.get(key) ?? entries.length + Number(Boolean(featuredArticle.value && key === featuredMonth.value)),
  }));
});
const featuredMonthId = computed(() => featuredMonth.value && !archiveGroups.value.some(({ key }) => key === featuredMonth.value)
  ? `archive-month-${featuredMonth.value}`
  : undefined);

function updateQuery(patch: LocationQueryRaw) {
  return router.replace({ path: "/articles", query: { ...route.query, ...patch } });
}

function selectView(view: ArticleView) {
  if (currentView.value === view) return;
  void router.push({ path: "/articles", query: { ...route.query, view } });
}

function selectCategory(category: string) {
  void updateQuery({ category: category && category !== activeCategory.value ? category : undefined });
}

function selectTag(tag: string) {
  void updateQuery({ tag: tag && tag !== activeTag.value ? tag : undefined });
}

function cancelSearch() {
  window.clearTimeout(searchTimer);
  searchTimer = undefined;
}

function submitSearch() {
  cancelSearch();
  const keyword = searchDraft.value.trim();
  searchDraft.value = keyword;
  if (keyword !== searchQuery.value) void updateQuery({ q: keyword || undefined });
}

function scheduleSearch(event: Event) {
  cancelSearch();
  if (!(event as InputEvent).isComposing) searchTimer = window.setTimeout(submitSearch, 300);
}

function clearSearch() {
  searchDraft.value = "";
  submitSearch();
}

function removeFilter(key: string) {
  if (key === "q") clearSearch();
  else void updateQuery({ [key]: undefined });
}

function clearFilters() {
  cancelSearch();
  searchDraft.value = "";
  void updateQuery({ category: undefined, tag: undefined, q: undefined });
}

function setLayout(mode: LayoutMode) {
  layout.value = mode;
  try { localStorage.setItem(layoutKey, mode); } catch { /* 存储受限时保留本次选择。 */ }
}

function openRandomArticle() {
  const article = articles.value[Math.floor(Math.random() * articles.value.length)];
  if (article) void router.push(`/articles/${encodeURIComponent(article.slug)}`);
}

async function loadPage(page: number) {
  const first = page === 1;
  const key = filterKey.value;
  if (!isActive.value || route.path !== "/articles") return;
  if (!first && (key !== loadedFilterKey || loadingMore.value || !hasMore.value)) return;

  const token = ++requestToken;
  const isCurrent = () => token === requestToken && route.path === "/articles" && key === filterKey.value;
  if (first) {
    loadedFilterKey = undefined;
    loading.value = true;
    errorText.value = "";
    currentPage.value = 0;
    articles.value = [];
    total.value = 0;
    loadingMore.value = false;
    monthNotice.value = "";
    stats.value = { ...stats.value, months: [] };
  } else {
    loadingMore.value = true;
  }
  loadMoreError.value = "";

  try {
    const result = await fetchArticles({
      page,
      page_size: pageSize,
      category: activeCategory.value || undefined,
      tag: activeTag.value || undefined,
      search: searchQuery.value || undefined,
    });
    if (!isCurrent()) return;

    const seen = new Set(articles.value.map((item) => item.id));
    const entries = result.items.filter((item) => !seen.has(item.id));
    articles.value = [...articles.value, ...entries];
    total.value = result.total;
    currentPage.value = entries.length ? result.page : 0;
    stats.value = result.stats;
    loadedFilterKey = key;
  } catch {
    if (!isCurrent()) return;
    if (first) errorText.value = "文章暂时无法加载，请重试。";
    else loadMoreError.value = "加载更多失败，请重试。";
  } finally {
    if (isCurrent()) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}

function scrollBehavior(): "instant" | "smooth" {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

function jumpToMonth(key: string) {
  const target = root.value?.querySelector<HTMLElement>(`#archive-month-${key}`);
  if (!target) {
    monthNotice.value = `${formatArticleMonth(key)}的文章尚未显示。可在列表底部加载更多。`;
    return;
  }
  monthNotice.value = "";
  target.focus({ preventScroll: true });
  target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
}

function updateBackToTop() {
  showBackToTop.value = window.scrollY > window.innerHeight;
}

function scrollToTop() {
  root.value?.querySelector("h1")?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}

function rememberReturn(slug: string) {
  savedScrollY = window.scrollY;
  savedScrollPath = route.fullPath;
  sessionStorage.setItem(returnPathKey, savedScrollPath);
  saveArticleReturnContext({ source: "articles", path: savedScrollPath, scrollY: savedScrollY, articleSlug: slug });
}

onBeforeRouteLeave((to) => {
  if (to.path.startsWith("/articles/") && typeof to.params.slug === "string") rememberReturn(to.params.slug);
});

watch([isActive, filterKey], ([active, key]) => {
  if (active && route.path === "/articles" && key !== loadedFilterKey) void loadPage(1);
});

watch([isActive, searchQuery], ([active, keyword]) => {
  if (!active || route.path !== "/articles") return;
  cancelSearch();
  searchDraft.value = keyword;
}, { flush: "sync" });

watch([isActive, () => route.fullPath], ([active, path]) => {
  if (!active || route.path !== "/articles") return;
  sessionStorage.setItem(returnPathKey, path);
  const filters = filterChips.value.map((chip) => chip.value).join(" · ");
  applySeo({
    title: filters ? `${viewInfo.value.title} · ${filters}` : viewInfo.value.title,
    description: viewInfo.value.description,
    canonicalPath: router.resolve({
      path: "/articles",
      query: {
        view: currentView.value === "archive" ? undefined : currentView.value,
        category: activeCategory.value || undefined,
        tag: activeTag.value || undefined,
        q: searchQuery.value || undefined,
      },
    }).fullPath,
  });
}, { flush: "post" });

watch([isActive, sentinel, hasMore, loadingMore, loadMoreError], ([active, element, more, busy, failure], _, onCleanup) => {
  if (!active || !element || !more || busy || failure || typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) void loadPage(currentPage.value + 1);
  }, { rootMargin: "0px 0px 900px" });
  observer.observe(element);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });

onActivated(async () => {
  isActive.value = true;
  today.value = new Date();
  try { layout.value = localStorage.getItem(layoutKey) === "grid" ? "grid" : "ledger"; } catch { /* 沿用内存中的版式。 */ }
  if (!settings.value) {
    void fetchSiteSettings().then((value) => {
      settings.value = value;
    }).catch(() => { /* 设置请求失败时仍可浏览文章。 */ });
  }

  window.addEventListener("scroll", updateBackToTop, { passive: true });
  window.addEventListener("resize", updateBackToTop);
  const reset = sessionStorage.getItem(navigationResetKey) === "1";
  if (reset) sessionStorage.removeItem(navigationResetKey);
  const path = route.fullPath;
  const context = hasBeenDeactivated && !reset ? readArticleReturnContext() : null;
  const y = context?.source === "articles" && context.path === path
    ? context.scrollY
    : hasBeenDeactivated && !reset && savedScrollPath === path ? savedScrollY : 0;

  await nextTick();
  if (!isActive.value || route.fullPath !== path || route.hash) return;
  restoreFrame = window.requestAnimationFrame(() => {
    restoreFrame = undefined;
    window.scrollTo({ top: y, left: 0, behavior: "instant" });
    updateBackToTop();
  });
});

function stopPage() {
  isActive.value = false;
  requestToken++;
  loadingMore.value = false;
  cancelSearch();
  if (restoreFrame !== undefined) window.cancelAnimationFrame(restoreFrame);
  restoreFrame = undefined;
  window.removeEventListener("scroll", updateBackToTop);
  window.removeEventListener("resize", updateBackToTop);
}

onDeactivated(() => {
  hasBeenDeactivated = true;
  stopPage();
});
onBeforeUnmount(stopPage);
</script>

<template>
  <main ref="root" class="articles-page">
    <header class="archive-header">
      <img
        v-if="background"
        :key="background"
        class="header-texture"
        :src="background"
        alt=""
        aria-hidden="true"
        decoding="async"
        @error="failedBackgrounds = [...failedBackgrounds, background]"
      >
      <div class="archive-container">
        <div class="masthead-top">
          <RouterLink class="return-home" to="/"><OceanIcon name="home" :size="16" />返回首页</RouterLink>
          <button
            v-if="backgrounds.length > 1"
            class="cover-switch"
            type="button"
            @click="backgroundIndex++"
          >
            <Images :size="15" aria-hidden="true" />切换封面氛围
          </button>
        </div>
        <div class="masthead">
          <div class="masthead-copy">
            <p class="logbook-mark">CAPTAIN'S LOGBOOK<span v-if="voyageDay"> · 航行第 {{ voyageDay }} 天</span></p>
            <h1 tabindex="-1">{{ viewInfo.title }}<OceanIcon name="articles" :size="28" /></h1>
            <div v-if="quote" class="quote-bookmark">
              <div aria-live="polite" aria-atomic="true">
                <blockquote>「{{ quote.text.trim() }}」</blockquote>
                <span v-if="quote.author?.trim()" class="quote-author">{{ quote.author.trim() }}</span>
              </div>
              <button v-if="quotes.length > 1" type="button" @click="quoteIndex++">
                <RefreshCw :size="13" aria-hidden="true" />换一句
              </button>
            </div>
          </div>
          <div class="captain-card">
            <div class="captain-profile">
              <div class="captain-avatar">
                <img v-if="avatar && avatar !== failedAvatar" :src="avatar" width="44" height="44" alt="" @error="failedAvatar = avatar">
                <OceanIcon v-else name="about" :size="25" />
              </div>
              <div>
                <p class="captain-name">{{ brand || '船长手札' }}</p>
                <p v-if="port" class="captain-port"><OceanIcon name="location" :size="14" />{{ port }}</p>
              </div>
            </div>
            <div class="captain-readings">
              <span v-if="!loading && !errorText">{{ catalogTotal }} 篇日志 · {{ stats.months.length }} {{ hasFilters ? '个匹配月份' : '个月' }} · {{ stats.categories.length }} 个航向</span>
              <button type="button" :disabled="!articles.length" @click="openRandomArticle">
                <OceanIcon name="series" :size="17" />随手翻一篇<ArrowRight :size="14" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>

    <div class="archive-container">
      <div class="command-bar">
        <div class="view-switch" role="group" aria-label="文章视图">
          <button v-for="(view, key) in views" :key="key" type="button" :aria-pressed="currentView === key" @click="selectView(key)">
            {{ view.label }}
          </button>
        </div>

        <form class="archive-search" role="search" aria-label="搜索文章" @submit.prevent="submitSearch" @input="scheduleSearch">
          <OceanIcon name="search" :size="16" />
          <input
            v-model="searchDraft"
            type="search"
            placeholder="搜索标题或正文"
            aria-label="搜索标题或正文"
            @compositionend="scheduleSearch"
          >
          <button v-if="searchDraft" type="button" title="清空搜索" aria-label="清空搜索" @click="clearSearch">
            <X :size="16" aria-hidden="true" />
          </button>
        </form>

        <div class="layout-switch" role="group" aria-label="文章版式">
          <button type="button" :aria-pressed="layout === 'ledger'" @click="setLayout('ledger')"><List :size="16" aria-hidden="true" />账册列表</button>
          <button type="button" :aria-pressed="layout === 'grid'" @click="setLayout('grid')"><LayoutGrid :size="16" aria-hidden="true" />双列卡片</button>
        </div>
      </div>

      <div v-if="hasFilters" class="active-filters" role="group" aria-label="当前筛选">
        <span class="match-count" role="status">
          <template v-if="loading">正在筛选…</template>
          <template v-else-if="errorText">匹配篇数暂不可用</template>
          <template v-else>匹配 <b>{{ total }}</b> 篇</template>
        </span>
        <button
          v-for="chip in filterChips"
          :key="chip.key"
          class="filter-chip"
          type="button"
          :aria-label="`移除${chip.label}筛选：${chip.value}`"
          @click="removeFilter(chip.key)"
        >
          <span>{{ chip.label }} · {{ chip.value }}</span><X :size="14" aria-hidden="true" />
        </button>
        <button class="clear-filters" type="button" @click="clearFilters">清空全部筛选</button>
      </div>

      <div class="archive-workspace">
        <ArticleFilterPanel
          mode="sidebar" :stats="stats" :total="catalogTotal" :category="activeCategory" :tag="activeTag" :month-notice="monthNotice"
          @category="selectCategory" @tag="selectTag" @month="jumpToMonth"
        />

        <section class="archive-results" aria-label="文章记录" :aria-busy="loading">
          <ArticleFilterPanel
            v-if="(currentView === 'categories' && stats.categories.length) || (currentView === 'tags' && stats.tags.length)"
            :mode="currentView" :stats="stats" :total="catalogTotal" :category="activeCategory" :tag="activeTag"
            @category="selectCategory" @tag="selectTag"
          />

          <template v-if="loading">
            <span class="sr-only" role="status">正在加载文章</span>
            <div class="archive-skeleton" aria-hidden="true">
              <div v-for="row in 4" :key="row" class="skeleton-row"><i></i><i></i><i></i></div>
            </div>
          </template>
          <div v-else-if="errorText" class="archive-state" role="alert">
            <OceanIcon name="warning" :size="24" />
            <p>{{ errorText }}</p>
            <button class="action-button" type="button" @click="loadPage(1)">重新加载</button>
          </div>
          <div v-else-if="!articles.length" class="archive-state">
            <OceanIcon name="archive" :size="24" />
            <p>{{ hasFilters ? '当前筛选条件下没有匹配文章' : '暂无文章' }}</p>
            <button v-if="hasFilters" class="action-button" type="button" @click="clearFilters">清除筛选条件</button>
          </div>
          <template v-else>
            <ArticleFeaturedLead
              v-if="featuredArticle" :article="featuredArticle" :month-id="featuredMonthId"
              @open="rememberReturn($event.slug)" @category="selectCategory" @tag="selectTag" @show-tags="selectView('tags')"
            />
            <section v-for="(group, groupIndex) in archiveGroups" :key="group.key" class="month-group" :aria-labelledby="`archive-month-${group.key}`">
              <div class="month-ruler">
                <h2 :id="`archive-month-${group.key}`" tabindex="-1" :aria-label="formatArticleMonth(group.key)">
                  <span v-if="group.stamp.year" class="chapter-year">{{ group.stamp.year }} 年</span>
                  <span class="chapter-month">{{ group.stamp.month }}</span>
                  <span v-if="group.stamp.short" class="chapter-short" aria-hidden="true">{{ group.stamp.short }}</span>
                </h2>
                <span class="month-line" aria-hidden="true"></span>
                <span class="month-count">收帆 {{ group.count }} 篇</span>
              </div>
              <div :class="layout === 'ledger' ? 'month-ledger' : 'month-grid'">
                <ArticleEntryCard
                  v-for="(article, entryIndex) in group.entries" :key="article.id" :article="article" :layout="layout"
                  :eager="groupIndex === 0 && entryIndex < 4"
                  :active-category="activeCategory" :active-tag="activeTag"
                  @open="rememberReturn($event.slug)" @category="selectCategory" @tag="selectTag" @show-tags="selectView('tags')"
                />
              </div>
            </section>

            <div class="archive-pagination">
              <p role="status">已显示 <b>{{ articles.length }} / {{ total }}</b> 篇</p>
              <button
                v-if="hasMore" class="action-button" type="button" :disabled="loadingMore"
                @click="loadPage(currentPage + 1)"
              >
                {{ loadingMore ? '正在加载…' : loadMoreError ? '重试加载更多' : '加载更多文章' }}
              </button>
              <p v-if="loadMoreError" class="pagination-error" role="alert">{{ loadMoreError }}</p>
              <div v-if="hasMore" ref="sentinel" class="load-sentinel" aria-hidden="true"></div>
            </div>
          </template>
        </section>
      </div>
    </div>

    <button v-if="showBackToTop" class="back-to-top" type="button" title="回到顶部" aria-label="回到顶部" @click="scrollToTop">
      <OceanIcon name="top" :size="20" />
    </button>
  </main>
</template>

<style scoped>
.articles-page {
  --archive-base: #07141f;
  --archive-panel: #0c2230;
  --archive-panel-alt: #0e2938;
  --archive-ink: #f6ebd4;
  --archive-muted: #b8c9c7;
  --archive-quiet: #9aafaf;
  --archive-line: rgba(246, 235, 212, 0.13);
  --archive-glass: #87d2c7;
  --archive-brass: #f0c162;
  --archive-coral: #ff7868;
  --archive-paper: #f3ecda;
  --archive-paper-ink: #123247;
  --archive-paper-muted: #4f6670;
  --archive-sans: "Noto Sans SC", "Microsoft YaHei", sans-serif;
  --archive-mono: "IBM Plex Mono", "Noto Sans SC", monospace;
  min-height: 100vh;
  padding-bottom: 3rem;
  background:
    linear-gradient(rgba(135, 210, 199, 0.028) 1px, transparent 1px) 50% 0 / 36px 36px,
    linear-gradient(90deg, rgba(135, 210, 199, 0.028) 1px, transparent 1px) 50% 0 / 36px 36px,
    var(--archive-base);
  color: var(--archive-ink);
  color-scheme: dark;
  font-family: var(--archive-sans);
  font-variant-numeric: tabular-nums;
}

.articles-page :deep(button:not(:disabled)) { cursor: pointer; }
.articles-page :deep(:focus-visible) { outline: 2px solid #ffd36f; outline-offset: 2px; }
.articles-page :deep(::selection) { background: var(--archive-brass); color: #071c29; }

.archive-container {
  width: 100%;
  max-width: 1240px;
  margin-inline: auto;
  padding-inline: clamp(1rem, 3.5vw, 2.5rem);
}

.archive-header {
  position: relative;
  isolation: isolate;
  padding-block: 5.8rem 1.65rem;
  background: linear-gradient(168deg, #122a35, #102530 44%, var(--archive-base) 94%);
}

.header-texture {
  position: absolute;
  z-index: -1;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 43%;
  opacity: 0.26;
  mask-image: linear-gradient(90deg, transparent 3%, #000 55%),
    linear-gradient(180deg, #000 0 35%, transparent 100%);
  mask-composite: intersect;
  pointer-events: none;
}

.masthead-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  margin-bottom: 0.85rem;
}

.masthead {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
  align-items: center;
  gap: 2rem;
}

.return-home,
.cover-switch {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 1.9rem;
  color: var(--archive-muted);
  font-size: 0.78rem;
  text-decoration: none;
}

.cover-switch { padding-inline: 0.55rem; border: 1px solid var(--archive-line); border-radius: 4px; }
.return-home:hover, .cover-switch:hover { color: var(--archive-brass); }

.logbook-mark {
  margin: 0;
  color: var(--archive-brass);
  font: 500 0.75rem/1.45 var(--archive-mono);
}

.masthead h1 {
  display: flex;
  align-items: center;
  gap: 0.68rem;
  margin: 0.32rem 0 0.78rem;
  font: 400 3.65rem/1.05 var(--display-font);
  scroll-margin-top: 5.4rem;
}

.quote-bookmark {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem 0.75rem;
  max-width: 43rem;
  padding: 0.35rem 0.55rem;
  border-inline-start: 1px solid var(--archive-brass);
  background: linear-gradient(90deg, rgba(240, 193, 98, 0.075), transparent);
  color: var(--archive-ink);
  font-size: 0.9rem;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.quote-bookmark blockquote { display: inline; margin: 0; }
.quote-author { color: var(--archive-muted); font-size: 0.77rem; white-space: nowrap; }
.quote-author::before { content: "—— "; }
.quote-bookmark button {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.3rem;
  min-height: 1.75rem;
  padding-inline: 0.35rem;
  border-radius: 4px;
  color: var(--archive-brass);
  font-size: 0.75rem;
}
.quote-bookmark button:hover { background: rgba(240, 193, 98, 0.1); }

.captain-card {
  min-width: 0;
  padding: 0.9rem 1rem 0.7rem;
  border: 1px solid rgba(240, 193, 98, 0.25);
  border-radius: 5px;
  background: linear-gradient(125deg, rgba(207, 159, 86, 0.09), transparent 62%), rgba(7, 22, 31, 0.84);
}
.captain-profile { display: flex; align-items: center; gap: 0.75rem; }
.captain-avatar {
  display: grid;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--archive-brass);
  border-radius: 50%;
  background: var(--archive-panel-alt);
}
.captain-avatar > img:not(.ocean-icon) { width: 100%; height: 100%; object-fit: cover; }
.captain-name { margin: 0; font-size: 0.99rem; font-weight: 750; line-height: 1.45; overflow-wrap: anywhere; }
.captain-port { display: flex; align-items: center; gap: 0.25rem; margin: 0.23rem 0 0; color: var(--archive-muted); font-size: 0.75rem; overflow-wrap: anywhere; }
.captain-readings {
  display: grid;
  justify-items: start;
  gap: 0.25rem;
  margin-top: 0.6rem;
  padding-top: 0.48rem;
  border-top: 1px dashed rgba(240, 193, 98, 0.22);
  color: var(--archive-muted);
  font: 500 0.73rem/1.5 var(--archive-mono);
}
.captain-readings button { display: inline-flex; align-items: center; gap: 0.36rem; min-height: 1.95rem; color: var(--archive-brass); font: 700 0.8rem var(--archive-sans); }
.captain-readings button:not(:disabled):hover { text-decoration: underline; text-underline-offset: 0.22em; }
.captain-readings button:disabled { color: var(--archive-quiet); opacity: 0.64; }

.command-bar {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.42rem;
  border: 1px solid var(--archive-line);
  border-radius: 8px;
  background: var(--archive-panel);
}

.view-switch,
.layout-switch {
  display: flex;
  flex: none;
  gap: 0.15rem;
  padding: 0.17rem;
  border: 1px solid var(--archive-line);
  border-radius: 6px;
  background: var(--archive-base);
}

.view-switch button,
.layout-switch button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.34rem;
  min-height: 2.15rem;
  padding: 0.38rem 0.68rem;
  border-radius: 4px;
  color: var(--archive-muted);
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
}

.view-switch button:hover,
.layout-switch button:hover { color: var(--archive-brass); }
.view-switch button[aria-pressed="true"] { background: var(--archive-brass); color: #071c29; }
.layout-switch button[aria-pressed="true"] { background: var(--archive-panel-alt); color: var(--archive-ink); }
.layout-switch button[aria-pressed="true"] svg { color: var(--archive-brass); }

.archive-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.56rem;
  min-width: 8rem;
  min-height: 2.55rem;
  padding-inline: 0.63rem 0.25rem;
  border: 1px solid var(--archive-line);
  border-radius: 4px;
  background: var(--archive-base);
}

.archive-search:focus-within { border-color: var(--archive-glass); }
.archive-search input { min-width: 0; width: 100%; min-height: 2rem; color: var(--archive-ink); font-size: 0.84rem; }
.archive-search input::placeholder { color: var(--archive-quiet); }
.archive-search input::-webkit-search-cancel-button { appearance: none; }
.archive-search button { display: grid; flex: none; width: 1.9rem; height: 1.9rem; place-items: center; border-radius: 4px; color: var(--archive-muted); }
.archive-search button:hover { color: var(--archive-coral); }

.active-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 0.42rem; padding-top: 0.7rem; font-size: 0.77rem; }
.match-count { margin-inline-end: 0.25rem; color: var(--archive-muted); }
.match-count b, .archive-pagination b { color: var(--archive-ink); font-family: var(--archive-mono); }
.filter-chip, .clear-filters { min-height: 1.9rem; border-radius: 4px; }
.filter-chip { display: inline-flex; align-items: center; gap: 0.42rem; max-width: 100%; padding: 0.25rem 0.47rem; border: 1px solid var(--archive-line); background: var(--archive-panel); color: var(--archive-glass); text-align: start; }
.filter-chip span { overflow-wrap: anywhere; }
.filter-chip svg { flex: none; }
.filter-chip:hover { border-color: var(--archive-coral); color: var(--archive-coral); }
.clear-filters { margin-inline-start: auto; padding: 0.25rem 0.4rem; color: var(--archive-coral); }
.clear-filters:hover { text-decoration: underline; text-underline-offset: 0.2em; }

.archive-workspace { display: grid; grid-template-columns: 238px minmax(0, 1fr); align-items: start; gap: 1.55rem; margin-top: 1.35rem; }
.archive-results { display: grid; min-width: 0; gap: 1.65rem; }
.month-ruler { display: flex; align-items: center; gap: 0.86rem; margin-bottom: 0.62rem; }
.month-ruler h2 {
  display: flex;
  align-items: baseline;
  gap: 0.48rem;
  margin: 0;
  color: var(--archive-ink);
  line-height: 1.2;
  scroll-margin-top: 5.4rem;
}
.chapter-year { align-self: start; margin-top: 0.2rem; color: var(--archive-muted); font: 500 0.72rem/1.4 var(--archive-mono); }
.chapter-month { font: 400 1.85rem/1.05 var(--display-font); }
.chapter-short { color: var(--archive-brass); font: 500 0.73rem/1.4 var(--archive-mono); }
.month-line { flex: 1; min-width: 0.4rem; border-top: 1px dashed rgba(240, 193, 98, 0.35); }
.month-count {
  padding: 0.28rem 0.55rem;
  border: 1px solid rgba(240, 193, 98, 0.34);
  border-radius: 3px;
  color: var(--archive-brass);
  font: 500 0.74rem/1.3 var(--archive-mono);
  white-space: nowrap;
}
.month-ledger { --date-ticket: 4.65rem; border-block: 1px solid var(--archive-line); background: rgba(12, 34, 48, 0.43); }
.month-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem; }

.archive-skeleton, .archive-state { border: 1px solid var(--archive-line); border-radius: 6px; background: var(--archive-panel); }
.skeleton-row { display: grid; gap: 0.62rem; padding: 1.05rem 1.2rem 1.05rem clamp(1.2rem, 7vw, 4.6rem); }
.skeleton-row + .skeleton-row { border-top: 1px solid var(--archive-line); }
.skeleton-row i { width: 38%; height: 0.58rem; border-radius: 4px; background: rgba(135, 210, 199, 0.15); animation: breathe 1.25s ease-in-out infinite alternate; }
.skeleton-row i:nth-child(2) { width: 66%; height: 0.82rem; }
.skeleton-row i:nth-child(3) { width: 82%; }
@keyframes breathe { to { opacity: 0.42; } }

.archive-state { display: grid; justify-items: center; gap: 0.62rem; padding: 2.2rem 1rem; text-align: center; }
.archive-state p { margin: 0; color: var(--archive-muted); font-size: 0.87rem; }
.action-button { padding: 0.48rem 0.78rem; border: 1px solid rgba(135, 210, 199, 0.23); border-radius: 4px; background: var(--archive-panel); color: var(--archive-glass); font-size: 0.81rem; font-weight: 700; }
.action-button:hover:not(:disabled) { border-color: var(--archive-brass); color: var(--archive-brass); }
.action-button:disabled { opacity: 0.66; }
.archive-pagination { display: flex; position: relative; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.55rem 0.8rem; padding-block: 0.5rem; color: var(--archive-muted); font-size: 0.8rem; }
.archive-pagination p { margin: 0; }
.pagination-error { flex-basis: 100%; color: var(--archive-coral); text-align: center; }
.load-sentinel { position: absolute; inset: auto 0 0; height: 1px; pointer-events: none; }

.back-to-top { position: fixed; z-index: 5; right: clamp(0.85rem, 2.5vw, 2rem); bottom: max(1.25rem, env(safe-area-inset-bottom)); display: grid; width: 2.55rem; height: 2.55rem; place-items: center; border: 1px solid rgba(135, 210, 199, 0.3); border-radius: 6px; background: var(--archive-panel-alt); }
.back-to-top:hover { border-color: var(--archive-brass); }

@media (max-width: 980px) {
  .archive-header { padding-top: 7.4rem; }
  .masthead h1,
  .month-ruler h2 { scroll-margin-top: 7.2rem; }
  .archive-workspace { grid-template-columns: minmax(0, 1fr); gap: 0.85rem; margin-top: 0.85rem; }
}

@media (max-width: 680px) {
  .archive-header { padding-bottom: 1rem; }
  .masthead { grid-template-columns: minmax(0, 1fr); gap: 0.9rem; }
  .masthead h1 { margin-bottom: 0.55rem; font-size: 2.65rem; }
  .masthead-top { margin-bottom: 0.65rem; }
  .captain-card { padding: 0.65rem 0.75rem 0.45rem; }
  .captain-readings { margin-top: 0.48rem; }
  .command-bar { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.42rem; }
  .view-switch button, .layout-switch button { flex: 1; }
  .archive-search { min-width: 0; min-height: 2.5rem; }
  .month-grid { grid-template-columns: minmax(0, 1fr); }
  .archive-results { gap: 1.3rem; }
  .month-ledger { --date-ticket: 3.25rem; }
}

@media (prefers-reduced-motion: reduce) {
  .skeleton-row i { animation: none; }
}
</style>
