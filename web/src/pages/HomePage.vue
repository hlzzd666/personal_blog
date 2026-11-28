<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import HomeVoyageCompass from "../components/HomeVoyageCompass.vue";
import OceanIcon from "../components/OceanIcon.vue";
import { fetchAboutProfile, type AboutProfile } from "../api/about";
import { fetchArticles, type Article, type ArticleListStats } from "../api/articles";
import { fetchSiteSettings, type SiteSettings } from "../api/site-settings";
import { fetchVisitorLocation, type VisitorLocation } from "../api/visitor-location";
import { fetchNotes, fetchSeries, type Note, type Series } from "../api/content";
import { fetchGallery } from "../api/gallery";
import { fetchGuestbook, type GuestbookItem } from "../api/guestbook";
import { type IconName } from "../icons";

const fallbackSettings: SiteSettings = {
  site_subtitle: "自由、梦想、伙伴，这里记录我向前航行的每一步。",
  hero_image_url: "https://images.hdqwalls.com/download/one-piece-anime-artwork-i6-2560x1440.jpg",
  nav_brand: "某某某的个人空间",
  dashboard_show_entry: true,
  dashboard_years: [2024, 2025, 2026],
  icp_filing_number: null,
  police_filing_number: null,
  site_launched_on: "2026-01-01",
  owner_avatar_url: `${import.meta.env.BASE_URL}owner-avatar.jpg`,
  owner_location_name: "未设置站长地址",
  owner_latitude: null,
  owner_longitude: null,
  visual_assets: [],
  quotes: [
    {
      author: "路飞",
      text: "我是要成为海贼王的男人。",
    },
  ],
};

const fallbackProfile: AboutProfile = {
  id: 0,
  display_name: "站长",
  role: "全栈开发者 / 独立创作者",
  headline: "把复杂问题拆成清晰产品，也把沿途思考写成长期记录。",
  bio: "这里收纳技术实践、项目复盘、个人档案和正在建设中的博客系统。前台负责阅读体验，后台负责内容维护，后端负责把文章、资料和视觉资产稳定送达。",
  avatar_url: `${import.meta.env.BASE_URL}owner-avatar.jpg`,
  resume_url: "",
  resume_filename: "",
  status_text: "持续记录中，欢迎交流",
  email: null,
  location_name: "位置待维护",
  location_longitude: null,
  location_latitude: null,
  metrics: [],
  work_experiences: [],
  project_experiences: [],
  skills: [],
  social_links: [],
  interests: ["写作", "产品", "前端", "后端"],
  site_title: "关于本站",
  site_description: "",
  site_launched_at: "持续迭代中",
  site_stack: ["Vue 3", "TypeScript", "FastAPI", "SQLAlchemy", "MySQL"],
  site_repository_url: null,
  updated_at: new Date().toISOString(),
};

const fallbackArticleStats: ArticleListStats = {
  categories: [],
  tags: [],
  months: [],
};

const route = useRoute();
const isHome = computed(() => route.path === "/");
defineOptions({ name: "HomePage" });

const settings = ref<SiteSettings>(fallbackSettings);
const homeArticles = ref<Article[]>([]);
const homeArticleStats = ref<ArticleListStats>(fallbackArticleStats);
const homeArticleTotal = ref(0);
const homeArticlesLoading = ref(false);
const homeArticlesStatus = ref("最近文章");
const homeProfile = ref<AboutProfile>(fallbackProfile);
const homeSeries = ref<Series[]>([]);
const homeNotes = ref<Note[]>([]);
const homeGuestbook = ref<GuestbookItem[]>([]);
const homeGuestbookLoading = ref(true);
const homeGuestbookError = ref(false);
const homeGalleryEntryVisible = ref(true);
const homeDiscoveryRoot = ref<HTMLElement | null>(null);
const activeQuoteIndex = ref(0);
const typedCharacters = ref(0);
const scrollProgress = ref(0);
const heroParallax = ref(0);
const visitorLocation = ref<VisitorLocation | null>(null);
const visitorLocationStatus = ref("正在查询访客位置");
const clockNow = ref(new Date());
const featuredCoverFailed = ref(false);
const seriesCoverFailed = reactive<Record<number, boolean>>({});
const folioTilt = reactive({ rx: 0, ry: 0 });

const commandLinks = [
  {
    label: "全部文章",
    caption: "按时间回看全部记录",
    to: { path: "/articles", query: { view: "archive" } },
    tone: "brass",
    icon: "archive" as IconName,
  },
  {
    label: "文章大屏",
    caption: "查看全站航行数据",
    to: "/dashboard",
    tone: "tide",
    icon: "views" as IconName,
  },
  {
    label: "3D 展厅",
    caption: "漫游人物档案",
    to: "/gallery",
    tone: "sage",
    icon: "gallery" as IconName,
  },
  {
    label: "留言板",
    caption: "留下你的航海信号",
    to: "/guestbook",
    tone: "coral",
    icon: "comment" as IconName,
  },
];

let quoteTimer: number | undefined;
let switchTimer: number | undefined;
let clockTimer: number | undefined;
let scrollFrame: number | undefined;
let cardObserver: IntersectionObserver | undefined;
let discoveryObserver: IntersectionObserver | undefined;
let homeSession = 0;

const activeQuote = computed(
  () => settings.value.quotes[activeQuoteIndex.value] ?? fallbackSettings.quotes[0],
);
const ownerAvatarUrl = computed(
  () => settings.value.owner_avatar_url || fallbackSettings.owner_avatar_url,
);
const ownerLocationName = computed(
  () => settings.value.owner_location_name || fallbackSettings.owner_location_name,
);
const typedQuote = computed(() => activeQuote.value.text.slice(0, typedCharacters.value));
const featuredArticle = computed(() => homeArticles.value[0] ?? null);
const secondaryArticles = computed(() => homeArticles.value.slice(1, 6));
const articleCategories = computed(() => homeArticleStats.value.categories.slice(0, 6));
const maxCategoryCount = computed(() =>
  Math.max(1, ...articleCategories.value.map((item) => item.count)),
);
const articleTags = computed(() => homeArticleStats.value.tags.slice(0, 12));
const featuredSeries = computed(() => homeSeries.value.slice(0, 3));
const latestNotes = computed(() => homeNotes.value.slice(0, 3));
const homeProfileStack = computed(() => {
  const stack = homeProfile.value.site_stack?.filter(Boolean) ?? [];
  if (stack.length) return stack.slice(0, 5);
  return (homeProfile.value.interests ?? []).filter(Boolean).slice(0, 5);
});
const visibleCommandLinks = computed(() =>
  commandLinks.filter((command) => {
    if (command.to === "/gallery") return homeGalleryEntryVisible.value;
    if (command.to === "/dashboard") return settings.value.dashboard_show_entry;
    return true;
  }),
);
const currentTimeText = computed(() =>
  new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(clockNow.value),
);
const currentDateText = computed(() =>
  new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(clockNow.value),
);
const siteRunningDaysText = computed(() => {
  const [year, month, day] = settings.value.site_launched_on.split("-").map(Number);
  const launchedOn = Date.UTC(year, month - 1, day);
  const launchedDate = new Date(launchedOn);
  const validDate =
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    launchedDate.getUTCFullYear() === year &&
    launchedDate.getUTCMonth() === month - 1 &&
    launchedDate.getUTCDate() === day;

  if (!validDate) return "1";

  const today = Date.UTC(
    clockNow.value.getFullYear(),
    clockNow.value.getMonth(),
    clockNow.value.getDate(),
  );
  return String(Math.max(1, Math.floor((today - launchedOn) / 86_400_000) + 1));
});
const latestArticleDate = computed(() =>
  featuredArticle.value
    ? formatArticleDate(featuredArticle.value)
    : homeArticlesLoading.value
      ? "读取中"
      : "待更新",
);
const writingStatusText = computed(() => {
  if (homeArticleTotal.value > 0) return `已收录 ${homeArticleTotal.value} 篇航海日志`;
  if (homeArticlesLoading.value) return "正在整理最近内容";
  return "持续记录技术与生活";
});
const visitorLocationText = computed(() => {
  if (!visitorLocation.value?.location_available) {
    return visitorLocationStatus.value;
  }

  return [visitorLocation.value.city, visitorLocation.value.region, visitorLocation.value.country]
    .filter(Boolean)
    .join(" · ");
});
const visitorIpText = computed(() => visitorLocation.value?.ip ?? "IP 查询中");
const distanceText = computed(() => {
  const distance = visitorLocation.value?.distance_km;
  if (distance === null || distance === undefined) {
    return settings.value.owner_latitude === null ? "站长坐标待维护" : "距离测算中";
  }

  return distance >= 100
    ? `距离站长约 ${Math.round(distance)} km`
    : `距离站长约 ${distance.toFixed(1)} km`;
});
const featuredFolioStyle = computed(() => {
  if (folioTilt.rx === 0 && folioTilt.ry === 0) return undefined;
  return {
    transform: `perspective(1100px) rotateX(${folioTilt.rx.toFixed(2)}deg) rotateY(${folioTilt.ry.toFixed(2)}deg)`,
  };
});

watch(
  () => featuredArticle.value?.cover_image_url,
  () => {
    featuredCoverFailed.value = false;
  },
);

function handleFolioMove(event: PointerEvent) {
  if (event.pointerType === "touch") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const nx = (event.clientX - rect.left) / rect.width - 0.5;
  const ny = (event.clientY - rect.top) / rect.height - 0.5;
  folioTilt.ry = nx * 3.2;
  folioTilt.rx = -ny * 2.6;
}

function handleFolioLeave() {
  folioTilt.rx = 0;
  folioTilt.ry = 0;
}

function stripMarkdownText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/[>*_`~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function articleExcerpt(article: Article, maxLength = 120) {
  const summary = (article.summary ?? "").trim();
  if (summary && summary !== article.title.trim()) {
    return summary.length > maxLength ? `${summary.slice(0, maxLength)}…` : summary;
  }
  const plain = stripMarkdownText(article.content_markdown ?? "").replace(article.title.trim(), "").trim();
  if (!plain) return "打开文章查看完整记录与实践细节。";
  return plain.length > maxLength ? `${plain.slice(0, maxLength)}…` : plain;
}

function noteExcerpt(markdown: string) {
  const plain = stripMarkdownText(markdown);
  if (!plain) return "记录了一段图文动态";
  return plain.length > 76 ? `${plain.slice(0, 76)}…` : plain;
}

function formatArticleDate(article: Article) {
  const value = article.published_at ?? article.created_at;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date(value))
    .replace("/", ".");
}

function formatFullDate(value: string | null) {
  if (!value) return "时间待定";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function createEmptyArticleStats(): ArticleListStats {
  return {
    categories: [],
    tags: [],
    months: [],
  };
}

async function loadSettings() {
  try {
    settings.value = await fetchSiteSettings();
  } catch {
    settings.value = fallbackSettings;
  }
}

async function loadHomeArticles(session: number) {
  homeArticlesLoading.value = true;
  homeArticlesStatus.value = "最近文章";
  try {
    const result = await fetchArticles({ page: 1, page_size: 6 });
    if (session !== homeSession || !isHome.value) return;
    homeArticles.value = result.items;
    homeArticleStats.value = result.stats;
    homeArticleTotal.value = result.total;
    homeArticlesStatus.value = result.total ? "最近文章" : "等待第一篇文章";
  } catch {
    if (session !== homeSession || !isHome.value) return;
    homeArticles.value = [];
    homeArticleStats.value = createEmptyArticleStats();
    homeArticleTotal.value = 0;
    homeArticlesStatus.value = "最近文章";
  } finally {
    if (session === homeSession && isHome.value) {
      homeArticlesLoading.value = false;
    }
  }
}

async function loadHomeProfile(session: number) {
  try {
    const profile = await fetchAboutProfile();
    if (session !== homeSession || !isHome.value) return;
    homeProfile.value = profile;
  } catch {
    if (session !== homeSession || !isHome.value) return;
    homeProfile.value = fallbackProfile;
  }
}

async function loadHomeDiscovery(session: number) {
  homeGuestbookLoading.value = true;
  homeGuestbookError.value = false;
  const [seriesResult, notesResult, guestbookResult] = await Promise.allSettled([
    fetchSeries(),
    fetchNotes({ page: 1, page_size: 3 }),
    fetchGuestbook(1, 3),
  ]);
  if (session !== homeSession || !isHome.value) return;
  homeSeries.value = seriesResult.status === "fulfilled" ? seriesResult.value.items : [];
  homeNotes.value = notesResult.status === "fulfilled" ? notesResult.value.items : [];
  homeGuestbook.value = guestbookResult.status === "fulfilled" ? guestbookResult.value.items : [];
  homeGuestbookError.value = guestbookResult.status === "rejected";
  homeGuestbookLoading.value = false;
}

async function loadHomeContent(session: number) {
  await Promise.allSettled([
    loadHomeArticles(session),
    loadHomeProfile(session),
    loadHomeGalleryVisibility(session),
  ]);
}

async function loadHomeGalleryVisibility(session: number) {
  try {
    const result = await fetchGallery();
    if (session === homeSession && isHome.value) {
      homeGalleryEntryVisible.value = result.settings.show_entry;
    }
  } catch {
    homeGalleryEntryVisible.value = true;
  }
}

function observeHomeDiscovery(session: number) {
  discoveryObserver?.disconnect();
  if (!homeDiscoveryRoot.value || typeof IntersectionObserver === "undefined") {
    void loadHomeDiscovery(session);
    return;
  }
  discoveryObserver = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      discoveryObserver?.disconnect();
      void loadHomeDiscovery(session).then(async () => {
        await nextTick();
        if (session === homeSession && isHome.value) observeCards();
      });
    },
    { rootMargin: "320px 0px" },
  );
  discoveryObserver.observe(homeDiscoveryRoot.value);
}

async function loadVisitorLocation() {
  try {
    visitorLocation.value = await fetchVisitorLocation();
    visitorLocationStatus.value = visitorLocation.value.location_available
      ? "位置已同步"
      : "位置暂不可用";
  } catch {
    visitorLocationStatus.value = "位置查询失败";
  }
}

function startTypingCycle() {
  window.clearInterval(quoteTimer);
  window.clearTimeout(switchTimer);

  typedCharacters.value = 0;
  quoteTimer = window.setInterval(() => {
    if (typedCharacters.value >= activeQuote.value.text.length) {
      window.clearInterval(quoteTimer);
      switchTimer = window.setTimeout(() => {
        activeQuoteIndex.value = (activeQuoteIndex.value + 1) % settings.value.quotes.length;
        startTypingCycle();
      }, 2600);
      return;
    }
    typedCharacters.value += 1;
  }, 130);
}

function startClock() {
  clockNow.value = new Date();
  window.clearInterval(clockTimer);
  clockTimer = window.setInterval(() => {
    clockNow.value = new Date();
  }, 1000);
}

function handleScroll() {
  const currentY = window.scrollY;
  if (scrollFrame !== undefined) {
    return;
  }

  scrollFrame = window.requestAnimationFrame(() => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    scrollProgress.value = scrollableHeight > 0 ? Math.min(currentY / scrollableHeight, 1) : 0;
    heroParallax.value = Math.min(currentY * 0.08, 64);
    scrollFrame = undefined;
  });
}

function observeCards() {
  const board = document.querySelector<HTMLElement>(".deck-flow");
  if (!board) return;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    board.querySelectorAll<HTMLElement>(".deck-reveal").forEach((item) => {
      item.classList.add("is-visible");
    });
    return;
  }

  board.classList.add("deck-motion-ready");
  cardObserver ??= new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const el = entry.target as HTMLElement;
        if (!entry.isIntersecting || el.classList.contains("is-visible")) return;
        el.classList.add("is-visible");
        cardObserver?.unobserve(el);
      });
    },
    { threshold: 0.1, rootMargin: "0px 0px -4% 0px" },
  );

  board
    .querySelectorAll<HTMLElement>(".deck-reveal:not([data-reveal-observed])")
    .forEach((item, index) => {
      item.dataset.revealObserved = "true";
      item.style.setProperty("--reveal-delay", `${(index % 4) * 55}ms`);
      cardObserver?.observe(item);
    });
}

async function initializeHome() {
  const session = ++homeSession;
  await loadSettings();
  if (session !== homeSession || !isHome.value) return;

  void loadVisitorLocation();
  void loadHomeContent(session).then(async () => {
    await nextTick();
    if (session === homeSession && isHome.value) {
      observeCards();
    }
  });
  startClock();
  startTypingCycle();
  await nextTick();
  if (session !== homeSession || !isHome.value) return;

  observeCards();
  observeHomeDiscovery(session);
  window.addEventListener("scroll", handleScroll, { passive: true });
  handleScroll();
}

function disposeHome() {
  homeSession += 1;
  window.removeEventListener("scroll", handleScroll);
  window.clearInterval(quoteTimer);
  window.clearTimeout(switchTimer);
  window.clearInterval(clockTimer);
  quoteTimer = undefined;
  switchTimer = undefined;
  clockTimer = undefined;
  if (scrollFrame !== undefined) {
    window.cancelAnimationFrame(scrollFrame);
    scrollFrame = undefined;
  }
  cardObserver?.disconnect();
  cardObserver = undefined;
  discoveryObserver?.disconnect();
  discoveryObserver = undefined;
}

onMounted(() => {
  if (isHome.value) {
    void initializeHome();
  }
});

watch(isHome, (home) => {
  disposeHome();
  if (home) {
    void initializeHome();
  }
});

onBeforeUnmount(() => {
  disposeHome();
});
</script>

<template>
  <div
    v-if="isHome"
    class="page-shell"
    :style="{ '--home-background-image': `url(${settings.hero_image_url})` }"
  >
    <section id="hero" class="hero">
      <div class="hero-overlay">
        <div class="hero-copy" :style="{ transform: `translate3d(0, ${heroParallax}px, 0)` }">
          <p class="hero-subtitle">{{ settings.site_subtitle }}</p>
          <div class="quote-box">
            <p class="quote-line">{{ typedQuote }}<span class="cursor">|</span></p>
            <p class="quote-author">{{ activeQuote.author }}</p>
          </div>
        </div>
        <a class="scroll-indicator" href="#articles" aria-label="继续往下看" title="继续往下看">
          <span class="scroll-arrow" aria-hidden="true"></span>
        </a>
      </div>
    </section>

    <main class="content-shell">
      <div class="horizon-blend" aria-hidden="true"></div>

      <section id="articles" class="deck-section">
        <header class="deck-header">
          <h2>航海日志</h2>
          <p class="deck-telemetry">
            <span>{{ homeArticlesStatus }}</span>
            <i></i>
            <span>{{ homeArticleTotal }} 篇记录</span>
            <i></i>
            <span>驻泊 · {{ ownerLocationName }}</span>
          </p>
        </header>

        <div class="deck-flow">
          <!-- 第一乐章：帆布纸面头版日志 + 实时 3D 交互罗盘仪 -->
          <div class="deck-lead-band">
            <RouterLink
              v-if="featuredArticle"
              class="featured-folio deck-reveal"
              :style="featuredFolioStyle"
              :to="{ path: `/articles/${featuredArticle.slug}` }"
              @pointermove="handleFolioMove"
              @pointerleave="handleFolioLeave"
            >
              <div class="folio-top-bar">
                <div class="folio-badges">
                  <span class="folio-stamp">头版日志</span>
                  <span v-if="featuredArticle.category" class="folio-category">{{ featuredArticle.category }}</span>
                </div>
                <time class="folio-date">
                  <OceanIcon name="time" :size="18" />
                  {{ formatFullDate(featuredArticle.published_at ?? featuredArticle.created_at) }}
                </time>
              </div>

              <div
                class="folio-body"
                :class="{ 'has-cover': Boolean(featuredArticle.cover_image_url) && !featuredCoverFailed }"
              >
                <div class="folio-copy">
                  <h3>{{ featuredArticle.title }}</h3>
                  <p class="folio-excerpt">{{ articleExcerpt(featuredArticle, 140) }}</p>
                  <div v-if="featuredArticle.tags.length" class="folio-tags">
                    <span v-for="tag in featuredArticle.tags.slice(0, 4)" :key="tag">#{{ tag }}</span>
                  </div>
                </div>

                <figure
                  v-if="featuredArticle.cover_image_url && !featuredCoverFailed"
                  class="folio-cover"
                >
                  <img
                    :src="featuredArticle.cover_image_url"
                    :alt="featuredArticle.title"
                    loading="lazy"
                    @error="featuredCoverFailed = true"
                  />
                </figure>
              </div>

              <div class="folio-footer">
                <span class="folio-metrics">
                  <OceanIcon name="views" :size="18" />
                  {{ featuredArticle.views }} 阅读
                  <i aria-hidden="true"></i>
                  {{ featuredArticle.likes }} 喜欢
                </span>
                <span class="folio-cta">
                  展开阅读
                  <OceanIcon name="next" :size="18" />
                </span>
              </div>
            </RouterLink>

            <article v-else class="featured-folio featured-folio-empty deck-reveal">
              <div class="folio-top-bar">
                <span class="folio-stamp">头版日志</span>
              </div>
              <div class="folio-copy">
                <h3>{{ homeArticlesLoading ? "正在整理最近内容" : homeArticlesStatus }}</h3>
                <p class="folio-excerpt">有新文章发布时会停泊在这里，等待你的翻阅。</p>
              </div>
              <div class="folio-footer">
                <RouterLink class="folio-cta" :to="{ path: '/articles', query: { view: 'archive' } }">
                  进入全部文章
                  <OceanIcon name="next" :size="18" />
                </RouterLink>
              </div>
            </article>

            <aside class="voyage-instrument deck-reveal" aria-label="航行状态与 3D 罗盘">
              <HomeVoyageCompass :heading-label="ownerLocationName" />

              <div class="instrument-clock-block">
                <div class="instrument-status-row">
                  <span class="signal-light" aria-hidden="true"></span>
                  <span class="instrument-status-text">{{ writingStatusText }}</span>
                </div>
                <div class="instrument-time-row">
                  <strong class="ship-clock">{{ currentTimeText }}</strong>
                  <span class="ship-date">{{ currentDateText }}</span>
                </div>
              </div>

              <div class="instrument-stats">
                <div>
                  <b>{{ siteRunningDaysText }}</b>
                  <span>天运行</span>
                </div>
                <div>
                  <b>{{ homeArticleTotal }}</b>
                  <span>篇记录</span>
                </div>
                <div>
                  <b>{{ latestArticleDate }}</b>
                  <span>最近更新</span>
                </div>
              </div>

              <div class="instrument-visitor">
                <span class="visitor-port">
                  <OceanIcon name="location" :size="18" />
                  欢迎靠岸 · {{ visitorLocationText }}
                </span>
                <small>{{ distanceText }} · {{ visitorIpText }}</small>
              </div>
            </aside>
          </div>

          <!-- 第二乐章：航线导览带 -->
          <nav class="waypoint-rail deck-reveal" aria-labelledby="home-next-stops-title">
            <div class="waypoint-intro">
              <h3 id="home-next-stops-title">下一站</h3>
              <p>选择你的阅读与探索方式</p>
            </div>
            <div class="waypoint-track">
              <RouterLink
                v-for="command in visibleCommandLinks"
                :key="command.label"
                class="waypoint-node"
                :class="`tone-${command.tone}`"
                :to="command.to"
              >
                <span class="waypoint-medallion">
                  <OceanIcon :name="command.icon" :size="30" />
                </span>
                <span class="waypoint-copy">
                  <strong>{{ command.label }}</strong>
                  <small>{{ command.caption }}</small>
                </span>
              </RouterLink>
            </div>
          </nav>

          <!-- 第三乐章：最近记录账册 + 分类分布与标签 -->
          <div class="editorial-split">
            <section class="log-ledger deck-reveal" aria-labelledby="home-reading-title">
              <div class="section-bar">
                <h3 id="home-reading-title">最近记录</h3>
                <RouterLink :to="{ path: '/articles', query: { view: 'archive' } }">
                  全部文章
                  <OceanIcon name="next" :size="16" />
                </RouterLink>
              </div>

              <div v-if="secondaryArticles.length" class="ledger-list">
                <RouterLink
                  v-for="article in secondaryArticles"
                  :key="article.id"
                  class="ledger-row"
                  :to="{ path: `/articles/${article.slug}` }"
                >
                  <time class="ledger-date">{{ formatArticleDate(article) }}</time>
                  <div class="ledger-main">
                    <div class="ledger-title-line">
                      <strong>{{ article.title }}</strong>
                      <span v-if="article.category" class="ledger-cat">{{ article.category }}</span>
                    </div>
                    <p>{{ articleExcerpt(article, 74) }}</p>
                  </div>
                  <div class="ledger-stats">
                    <span>{{ article.views }} 阅</span>
                    <span>{{ article.likes }} 赞</span>
                  </div>
                </RouterLink>
              </div>
              <p v-else class="deck-empty">更多文章正在靠岸。</p>
            </section>

            <aside class="chart-index deck-reveal" aria-label="文章分类与标签索引">
              <div class="section-bar">
                <h3>分类与标签</h3>
                <RouterLink :to="{ path: '/articles', query: { view: 'categories' } }">
                  全部分类
                  <OceanIcon name="next" :size="16" />
                </RouterLink>
              </div>

              <div v-if="articleCategories.length" class="category-meter-list">
                <RouterLink
                  v-for="category in articleCategories"
                  :key="category.name"
                  class="category-meter"
                  :to="{ path: '/articles', query: { view: 'categories', category: category.name } }"
                >
                  <div class="category-meter-head">
                    <span>{{ category.name }}</span>
                    <b>{{ category.count }}</b>
                  </div>
                  <div class="category-meter-rail" aria-hidden="true">
                    <span
                      class="category-meter-fill"
                      :style="{ width: `${Math.max(10, Math.round((category.count / maxCategoryCount) * 100))}%` }"
                    ></span>
                  </div>
                </RouterLink>
              </div>
              <p v-else class="deck-empty">分类等待文章写入。</p>

              <div v-if="articleTags.length" class="tag-atlas">
                <RouterLink
                  v-for="tag in articleTags"
                  :key="tag.name"
                  :to="{ path: '/articles', query: { view: 'tags', tag: tag.name } }"
                >
                  #{{ tag.name }}
                </RouterLink>
              </div>
            </aside>
          </div>

          <!-- 第四乐章：专题航线 + 短动态电报 + 帆布纸面留言航标 -->
          <div ref="homeDiscoveryRoot" class="harbor-deck">
            <div class="harbor-left-stack">
              <section class="series-showcase deck-reveal" aria-labelledby="home-series-title">
                <div class="section-bar">
                  <h3 id="home-series-title">专题航线</h3>
                  <RouterLink to="/series">
                    全部专题
                    <OceanIcon name="next" :size="16" />
                  </RouterLink>
                </div>

                <div v-if="featuredSeries.length" class="series-list">
                  <RouterLink
                    v-for="series in featuredSeries"
                    :key="series.id"
                    class="series-row"
                    :to="`/series/${series.slug}`"
                  >
                    <div class="series-thumb">
                      <img
                        v-if="series.cover_image_url && !seriesCoverFailed[series.id]"
                        :src="series.cover_image_url"
                        :alt="series.title"
                        loading="lazy"
                        @error="seriesCoverFailed[series.id] = true"
                      />
                      <span v-else class="series-thumb-fallback" aria-hidden="true">
                        <OceanIcon name="series" :size="28" />
                      </span>
                    </div>
                    <div class="series-copy">
                      <strong>{{ series.title }}</strong>
                      <p>{{ series.description || "进入专题连续阅读" }}</p>
                    </div>
                    <span class="series-count">{{ series.article_count }} 篇</span>
                  </RouterLink>
                </div>
                <p v-else class="deck-empty">专题航线正在整理中。</p>
              </section>

              <section class="notes-telegram deck-reveal" aria-labelledby="home-notes-title">
                <div class="section-bar">
                  <h3 id="home-notes-title">最近动态</h3>
                  <RouterLink to="/notes">
                    全部动态
                    <OceanIcon name="next" :size="16" />
                  </RouterLink>
                </div>

                <ol v-if="latestNotes.length" class="notes-timeline">
                  <li v-for="note in latestNotes" :key="note.id">
                    <RouterLink :to="`/notes/${note.slug}`">
                      <span class="note-node" aria-hidden="true"></span>
                      <div class="note-content">
                        <time>{{ formatFullDate(note.published_at ?? note.created_at) }}</time>
                        <p>{{ noteExcerpt(note.content_markdown) }}</p>
                      </div>
                    </RouterLink>
                  </li>
                </ol>
                <p v-else class="deck-empty">最近还没有新的动态信号。</p>
              </section>
            </div>

            <section
              class="guestbook-folio deck-reveal"
              aria-labelledby="home-guestbook-title"
              :aria-busy="homeGuestbookLoading"
            >
              <div class="section-bar section-bar-ink">
                <h3 id="home-guestbook-title">留言航标</h3>
                <RouterLink to="/guestbook">
                  进入留言板
                  <OceanIcon name="next" :size="16" />
                </RouterLink>
              </div>

              <p v-if="homeGuestbookLoading" class="folio-empty" role="status">正在读取留言……</p>
              <div v-else-if="homeGuestbookError" class="folio-error">
                <p role="alert">留言读取失败，请重试。</p>
                <button
                  class="folio-retry-btn"
                  type="button"
                  @click="loadHomeDiscovery(homeSession)"
                >
                  重新读取
                </button>
              </div>
              <ol v-else-if="homeGuestbook.length" class="guestbook-entries">
                <li v-for="message in homeGuestbook" :key="message.id">
                  <div class="guestbook-entry-head">
                    <strong>{{ message.nickname }}</strong>
                    <time :datetime="message.created_at">{{ formatFullDate(message.created_at) }}</time>
                  </div>
                  <p>{{ message.content }}</p>
                </li>
              </ol>
              <p v-else class="folio-empty">还没有公开留言，审核通过后会显示在这里。</p>

              <div class="guestbook-footer">
                <p class="guestbook-prompt">海风经过这里，留下一句信号给下一位航行者。</p>
                <RouterLink class="guestbook-cta" to="/guestbook">
                  <OceanIcon name="comment" :size="22" />
                  <span>写下你的航海信号</span>
                </RouterLink>
              </div>
            </section>
          </div>

          <!-- 第五乐章：船长档案尾带 -->
          <RouterLink class="captain-dossier deck-reveal" to="/about">
            <span class="captain-avatar">
              <img :src="ownerAvatarUrl" alt="站长头像" />
            </span>

            <div class="captain-identity">
              <div class="captain-title-row">
                <strong>{{ homeProfile.display_name }}</strong>
                <span>{{ homeProfile.role }}</span>
              </div>
              <p>{{ homeProfile.headline }}</p>
            </div>

            <div class="captain-meta">
              <div v-if="homeProfileStack.length" class="captain-stack">
                <span v-for="item in homeProfileStack" :key="item">{{ item }}</span>
              </div>
              <small>驻泊地 · {{ ownerLocationName }} · {{ settings.nav_brand }}</small>
            </div>

            <span class="captain-action">
              查看档案
              <OceanIcon name="next" :size="16" />
            </span>
          </RouterLink>
        </div>
      </section>
    </main>
  </div>
</template>

<style scoped>
/* =========================
   首屏 Hero 区域（完整保留）
   ========================= */
.page-shell {
  color: #f6ebd4;
  background:
    linear-gradient(rgba(7, 18, 29, 0.4), rgba(7, 18, 29, 0.86)),
    var(--home-background-image);
  background-attachment: fixed;
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
}

.hero {
  position: relative;
  overflow: hidden;
  min-height: 100vh;
  background-position: center;
  background-repeat: no-repeat;
  background-size: cover;
}

.hero-overlay {
  position: relative;
  z-index: 1;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 6.5rem 1.5rem 3rem;
  text-align: center;
}

.hero-copy {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.3rem;
  width: 100%;
  transition: transform 0.12s linear;
  will-change: transform;
}

.hero-copy > * {
  animation: hero-rise 0.9s both;
}

.hero-copy > :nth-child(1) {
  animation-delay: 0.1s;
}

.hero-copy > :nth-child(2) {
  animation-delay: 0.22s;
}

.hero-subtitle {
  margin: 0;
  max-width: 40rem;
  font-size: 1.35rem;
  line-height: 1.8;
  color: rgba(255, 248, 233, 0.9);
  text-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.28);
}

.quote-box {
  min-height: 5.4rem;
  padding: 1rem 1.4rem;
  border-block: 1px solid rgba(255, 249, 239, 0.16);
  background: linear-gradient(90deg, transparent, rgba(7, 19, 31, 0.34), transparent);
}

.quote-line {
  margin: 0;
  font-size: 1.65rem;
  font-weight: 600;
  line-height: 1.55;
  text-shadow: 0 0.45rem 1.2rem rgba(0, 0, 0, 0.35);
}

.cursor {
  display: inline-block;
  margin-left: 0.2rem;
  animation: blink 0.95s steps(1) infinite;
}

.quote-author {
  display: inline-block;
  margin-top: 0.65rem;
  color: #ffd36f;
  font-size: 0.95rem;
}

.scroll-indicator {
  display: inline-grid;
  place-items: center;
  margin-top: 0;
  margin-bottom: 6rem;
  color: #ffffff;
  text-decoration: none;
  animation: hero-rise 0.9s both;
  transition: color 0.25s ease;
}

.scroll-indicator:hover {
  color: #ffd36f;
}

.scroll-arrow {
  margin-top: 0;
  width: 0.7rem;
  height: 0.7rem;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  transform: translateY(-0.28rem) rotate(45deg);
  animation: arrow-settle 0.8s cubic-bezier(0.22, 1, 0.36, 1) 1.4s both;
}

/* ===================================================
   首屏下方重构：夜航日志与罗盘甲板（Captain's Chart Table）
   =================================================== */
.content-shell {
  --deck-bg: #061520;
  --deck-surface: #0a202f;
  --deck-surface-deep: #071925;
  --deck-paper: #f3ecda;
  --deck-paper-warm: #ebe1c8;
  --deck-ink: #123247;
  --deck-ink-muted: #4b6570;
  --deck-canvas-ink: #f6ebd4;
  --deck-muted: #b4c6c4;
  --deck-soft: #859ea2;
  --deck-brass: #f0c162;
  --deck-brass-dark: #754a08;
  --deck-coral: #e66f52;
  --deck-coral-dark: #a92f2a;
  --deck-tide: #87d2c7;
  --deck-line: rgba(135, 210, 199, 0.16);
  --deck-line-brass: rgba(240, 193, 98, 0.26);
  --deck-paper-line: rgba(18, 50, 71, 0.15);
  --deck-ease: cubic-bezier(0.22, 1, 0.36, 1);

  position: relative;
  isolation: isolate;
  color: var(--deck-canvas-ink);
  font-family: "Noto Sans SC", sans-serif;
  background:
    radial-gradient(ellipse 75% 42% at 84% 12%, rgba(240, 193, 98, 0.08), transparent 65%),
    radial-gradient(ellipse 65% 45% at 12% 58%, rgba(135, 210, 199, 0.06), transparent 62%),
    repeating-linear-gradient(
      90deg,
      rgba(135, 210, 199, 0.025) 0 1px,
      transparent 1px 6rem
    ),
    repeating-linear-gradient(
      0deg,
      rgba(135, 210, 199, 0.025) 0 1px,
      transparent 1px 5rem
    ),
    linear-gradient(180deg, rgba(6, 21, 32, 0.94) 0%, #061520 14rem, #071b28 65%, #05121b 100%);
}

.horizon-blend {
  position: absolute;
  top: -7.5rem;
  left: 0;
  right: 0;
  height: 7.6rem;
  pointer-events: none;
  background: linear-gradient(180deg, transparent 0%, rgba(6, 21, 32, 0.62) 55%, rgba(6, 21, 32, 0.96) 100%);
}

.deck-section {
  position: relative;
  z-index: 1;
  max-width: 1240px;
  margin: 0 auto;
  padding: clamp(2.8rem, 5vw, 4.4rem) clamp(1rem, 3vw, 2rem) clamp(4rem, 7vw, 6rem);
}

.deck-header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  margin-bottom: 1.85rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--deck-line-brass);
}

.deck-header h2 {
  margin: 0;
  font-family: var(--display-font);
  font-size: clamp(2rem, 3.6vw, 2.85rem);
  font-weight: 400;
  line-height: 1.08;
  color: var(--deck-canvas-ink);
}

.deck-telemetry {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  margin: 0;
  color: var(--deck-muted);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.78rem;
  font-weight: 600;
}

.deck-telemetry i {
  display: inline-block;
  width: 0.28rem;
  height: 0.28rem;
  border-radius: 50%;
  background: var(--deck-brass);
}

.deck-flow {
  display: grid;
  gap: clamp(1.6rem, 3vw, 2.4rem);
}

/* 渐进显现（默认可见，仅在 JS 标记后启用入场） */
.deck-reveal {
  opacity: 1;
  transform: none;
}

.deck-motion-ready .deck-reveal:not(.is-visible) {
  opacity: 0;
  transform: translate3d(0, 1.15rem, 0);
}

.deck-motion-ready .deck-reveal.is-visible {
  transition:
    opacity 540ms var(--deck-ease) var(--reveal-delay, 0ms),
    transform 620ms var(--deck-ease) var(--reveal-delay, 0ms);
}

/* =========================
   第一乐章：头版日志 + 3D 罗盘
   ========================= */
.deck-lead-band {
  display: grid;
  grid-template-columns: minmax(0, 1.42fr) minmax(20rem, 0.82fr);
  gap: 1.4rem;
  align-items: stretch;
}

.featured-folio {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1.4rem;
  min-width: 0;
  padding: clamp(1.5rem, 3vw, 2.4rem);
  border: 1px solid rgba(18, 50, 71, 0.16);
  border-radius: 6px;
  color: var(--deck-ink);
  text-decoration: none;
  background:
    radial-gradient(circle at 92% 10%, rgba(240, 193, 98, 0.24), transparent 46%),
    repeating-linear-gradient(
      0deg,
      rgba(18, 50, 71, 0.025) 0 1px,
      transparent 1px 2.1rem
    ),
    linear-gradient(155deg, #f7f1e1 0%, var(--deck-paper) 58%, var(--deck-paper-warm) 100%);
  box-shadow:
    0 1.6rem 3.4rem rgba(0, 0, 0, 0.34),
    inset 0 1px 0 rgba(255, 255, 255, 0.72);
  transition:
    transform 260ms var(--deck-ease),
    box-shadow 260ms ease;
  will-change: transform;
}

.featured-folio:focus-visible {
  outline: 3px solid var(--deck-coral-dark);
  outline-offset: 4px;
}

.folio-top-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--deck-paper-line);
}

.folio-badges {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}

.folio-stamp {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.6rem;
  border-radius: 4px;
  background: var(--deck-ink);
  color: var(--deck-paper);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.folio-category {
  padding: 0.18rem 0.55rem;
  border: 1px solid rgba(117, 74, 8, 0.32);
  border-radius: 4px;
  color: var(--deck-brass-dark);
  font-size: 0.75rem;
  font-weight: 700;
}

.folio-date {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--deck-ink-muted);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.76rem;
  font-weight: 600;
}

.folio-body {
  display: grid;
  gap: 1.4rem;
  align-items: center;
  flex: 1;
}

.folio-body.has-cover {
  grid-template-columns: minmax(0, 1.15fr) minmax(13rem, 0.85fr);
}

.folio-copy {
  display: grid;
  gap: 0.9rem;
  align-content: start;
  min-width: 0;
}

.folio-copy h3 {
  margin: 0;
  color: var(--deck-ink);
  font-family: var(--display-font);
  font-size: clamp(2rem, 3.6vw, 3.15rem);
  font-weight: 400;
  line-height: 1.12;
  text-wrap: balance;
}

.folio-excerpt {
  margin: 0;
  color: var(--deck-ink-muted);
  font-size: 0.98rem;
  line-height: 1.8;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.folio-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.folio-tags span {
  padding: 0.16rem 0.5rem;
  border-radius: 4px;
  background: rgba(18, 50, 71, 0.08);
  color: var(--deck-ink);
  font-size: 0.75rem;
  font-weight: 600;
}

.folio-cover {
  margin: 0;
  position: relative;
  overflow: hidden;
  border-radius: 5px;
  border: 1px solid rgba(18, 50, 71, 0.2);
  aspect-ratio: 16 / 10;
  background: #102b3c;
  box-shadow: 0 0.85rem 1.8rem rgba(18, 50, 71, 0.18);
}

.folio-cover img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 420ms var(--deck-ease);
}

.featured-folio:hover .folio-cover img {
  transform: scale(1.04);
}

.folio-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.8rem;
  padding-top: 1rem;
  border-top: 1px solid var(--deck-paper-line);
}

.folio-metrics {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--deck-ink-muted);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.78rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.folio-metrics i {
  width: 1.6rem;
  height: 1px;
  background: var(--deck-coral-dark);
}

.folio-cta {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.48rem 0.95rem;
  border-radius: 4px;
  background: var(--deck-ink);
  color: var(--deck-paper);
  font-size: 0.84rem;
  font-weight: 700;
  text-decoration: none;
  transition: background-color 180ms ease, transform 200ms var(--deck-ease);
}

.featured-folio:hover .folio-cta {
  background: var(--deck-coral-dark);
  transform: translateX(0.18rem);
}

/* 右侧 3D 罗盘航行仪面板 */
.voyage-instrument {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  padding: 1.15rem;
  border: 1px solid var(--deck-line-brass);
  border-radius: 6px;
  background:
    linear-gradient(165deg, rgba(14, 41, 56, 0.94), rgba(6, 21, 32, 0.98));
  box-shadow: 0 1.5rem 3.2rem rgba(0, 0, 0, 0.32);
}

.instrument-clock-block {
  display: grid;
  gap: 0.45rem;
}

.instrument-status-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}

.signal-light {
  display: inline-block;
  width: 0.48rem;
  height: 0.48rem;
  border-radius: 50%;
  background: var(--deck-brass);
  box-shadow: 0 0 0 0.28rem rgba(240, 193, 98, 0.14);
  animation: signal-pulse 2.7s ease-in-out infinite;
}

.instrument-status-text {
  color: var(--deck-muted);
  font-size: 0.82rem;
  font-weight: 700;
}

.instrument-time-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.4rem 0.8rem;
}

.ship-clock {
  color: var(--deck-canvas-ink);
  font-family: "IBM Plex Mono", monospace;
  font-size: clamp(1.55rem, 2.4vw, 2rem);
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
}

.ship-date {
  color: var(--deck-soft);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.74rem;
}

.instrument-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--deck-line);
  border-bottom: 1px solid var(--deck-line);
  padding: 0.8rem 0;
}

.instrument-stats > div {
  display: grid;
  gap: 0.18rem;
  padding: 0 0.6rem;
  border-left: 1px solid var(--deck-line);
}

.instrument-stats > div:first-child {
  padding-left: 0;
  border-left: 0;
}

.instrument-stats b {
  color: var(--deck-brass);
  font-family: "IBM Plex Mono", monospace;
  font-size: 1.08rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.instrument-stats span {
  color: var(--deck-soft);
  font-size: 0.74rem;
}

.instrument-visitor {
  display: grid;
  gap: 0.2rem;
  margin-top: auto;
}

.visitor-port {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--deck-tide);
  font-size: 0.8rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.instrument-visitor small {
  color: var(--deck-soft);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.72rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* =========================
   第二乐章：航线导览带
   ========================= */
.waypoint-rail {
  display: grid;
  grid-template-columns: minmax(11rem, 0.55fr) minmax(0, 2fr);
  gap: 1.25rem;
  align-items: center;
  padding: 1.15rem 1.4rem;
  border-top: 1px solid var(--deck-line-brass);
  border-bottom: 1px solid var(--deck-line);
  background: rgba(10, 32, 47, 0.55);
  border-radius: 6px;
}

.waypoint-intro h3 {
  margin: 0;
  font-family: var(--display-font);
  font-size: 1.4rem;
  font-weight: 400;
  color: var(--deck-canvas-ink);
}

.waypoint-intro p {
  margin: 0.25rem 0 0;
  color: var(--deck-soft);
  font-size: 0.78rem;
}

.waypoint-track {
  position: relative;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  gap: 0.85rem;
}

.waypoint-track::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 2rem;
  right: 2rem;
  height: 1px;
  border-top: 1px dashed rgba(240, 193, 98, 0.26);
  pointer-events: none;
}

.waypoint-node {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.72rem 0.9rem;
  border: 1px solid var(--deck-line);
  border-radius: 6px;
  background: var(--deck-surface-deep);
  color: var(--deck-canvas-ink);
  text-decoration: none;
  transition:
    transform 220ms var(--deck-ease),
    border-color 200ms ease,
    background-color 200ms ease;
}

.waypoint-medallion {
  display: grid;
  place-items: center;
  width: 2.8rem;
  height: 2.8rem;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1px solid rgba(240, 193, 98, 0.34);
  background: radial-gradient(circle at 35% 30%, rgba(240, 193, 98, 0.14), rgba(6, 21, 32, 0.9));
}

.waypoint-node.tone-coral .waypoint-medallion {
  border-color: rgba(230, 111, 82, 0.42);
}

.waypoint-node.tone-tide .waypoint-medallion {
  border-color: rgba(135, 210, 199, 0.42);
}

.waypoint-copy {
  display: grid;
  gap: 0.16rem;
  min-width: 0;
}

.waypoint-copy strong {
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--deck-canvas-ink);
}

.waypoint-copy small {
  color: var(--deck-muted);
  font-size: 0.74rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* =========================
   第三乐章：编辑式账册 + 分类分布
   ========================= */
.editorial-split {
  display: grid;
  grid-template-columns: minmax(0, 1.52fr) minmax(18rem, 0.74fr);
  gap: 2.2rem;
  align-items: start;
}

.section-bar {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.85rem;
  border-bottom: 1px solid var(--deck-line-brass);
}

.section-bar h3 {
  margin: 0;
  font-family: var(--display-font);
  font-size: 1.55rem;
  font-weight: 400;
  color: var(--deck-canvas-ink);
}

.section-bar > a {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  color: var(--deck-brass);
  font-size: 0.8rem;
  font-weight: 700;
  text-decoration: none;
  transition: color 180ms ease, transform 180ms var(--deck-ease);
}

.section-bar-ink {
  border-bottom-color: var(--deck-paper-line);
}

.section-bar-ink h3 {
  color: var(--deck-ink);
}

.section-bar-ink > a {
  color: var(--deck-brass-dark);
}

.ledger-list {
  display: grid;
}

.ledger-row {
  position: relative;
  display: grid;
  grid-template-columns: 3.8rem minmax(0, 1fr) auto;
  gap: 1rem;
  align-items: center;
  padding: 1.05rem 0.6rem;
  border-bottom: 1px solid var(--deck-line);
  color: var(--deck-canvas-ink);
  text-decoration: none;
  transition:
    background-color 180ms ease,
    transform 220ms var(--deck-ease);
}

.ledger-date {
  color: var(--deck-brass);
  font-family: "IBM Plex Mono", monospace;
  font-size: 0.8rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.ledger-main {
  display: grid;
  gap: 0.3rem;
  min-width: 0;
}

.ledger-title-line {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.ledger-title-line strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.04rem;
  font-weight: 700;
  color: var(--deck-canvas-ink);
}

.ledger-cat {
  flex: 0 0 auto;
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
  border: 1px solid rgba(135, 210, 199, 0.26);
  color: var(--deck-tide);
  font-size: 0.7rem;
  font-weight: 600;
}

.ledger-main p {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--deck-muted);
  font-size: 0.84rem;
}

.ledger-stats {
  display: grid;
  justify-items: end;
  gap: 0.18rem;
  color: var(--deck-soft);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 分类比例尺与标签图谱 */
.chart-index {
  display: grid;
  gap: 1.25rem;
  padding: 1.35rem;
  border: 1px solid var(--deck-line);
  border-radius: 6px;
  background: rgba(10, 32, 47, 0.72);
}

.category-meter-list {
  display: grid;
  gap: 0.8rem;
}

.category-meter {
  display: grid;
  gap: 0.35rem;
  color: var(--deck-canvas-ink);
  text-decoration: none;
}

.category-meter-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.75rem;
  font-size: 0.86rem;
}

.category-meter-head span {
  color: var(--deck-muted);
  transition: color 180ms ease;
}

.category-meter-head b {
  color: var(--deck-brass);
  font-family: "IBM Plex Mono", monospace;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}

.category-meter-rail {
  height: 4px;
  border-radius: 2px;
  background: rgba(135, 210, 199, 0.14);
  overflow: hidden;
}

.category-meter-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--deck-tide), var(--deck-brass));
  transition: transform 260ms var(--deck-ease);
  transform-origin: left center;
}

.tag-atlas {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  padding-top: 1rem;
  border-top: 1px solid var(--deck-line);
}

.tag-atlas a {
  padding: 0.28rem 0.6rem;
  border: 1px solid rgba(135, 210, 199, 0.24);
  border-radius: 4px;
  background: rgba(135, 210, 199, 0.06);
  color: var(--deck-tide);
  font-size: 0.76rem;
  font-weight: 600;
  text-decoration: none;
  transition: border-color 180ms ease, background-color 180ms ease, color 180ms ease;
}

/* =========================
   第四乐章：专题 + 动态 + 纸面留言航标
   ========================= */
.harbor-deck {
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(19rem, 0.88fr);
  gap: 1.5rem;
  align-items: stretch;
}

.harbor-left-stack {
  display: grid;
  gap: 1.5rem;
  align-content: start;
}

.series-showcase,
.notes-telegram {
  padding: 1.35rem 1.45rem;
  border: 1px solid var(--deck-line);
  border-radius: 6px;
  background: rgba(10, 32, 47, 0.72);
}

.series-list {
  display: grid;
  gap: 0.8rem;
  margin-top: 1rem;
}

.series-row {
  display: grid;
  grid-template-columns: 4.8rem minmax(0, 1fr) auto;
  gap: 0.95rem;
  align-items: center;
  padding: 0.65rem;
  border: 1px solid rgba(135, 210, 199, 0.12);
  border-radius: 5px;
  background: rgba(6, 21, 32, 0.56);
  color: var(--deck-canvas-ink);
  text-decoration: none;
  transition: border-color 180ms ease, transform 200ms var(--deck-ease), background-color 180ms ease;
}

.series-thumb {
  width: 4.8rem;
  height: 3.3rem;
  overflow: hidden;
  border-radius: 4px;
  border: 1px solid var(--deck-line-brass);
  background:
    repeating-linear-gradient(45deg, rgba(240, 193, 98, 0.08) 0 4px, transparent 4px 10px),
    #0a2232;
  display: grid;
  place-items: center;
}

.series-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.series-copy {
  display: grid;
  gap: 0.22rem;
  min-width: 0;
}

.series-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.96rem;
  color: var(--deck-canvas-ink);
}

.series-copy p {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--deck-muted);
  font-size: 0.8rem;
}

.series-count {
  padding: 0.18rem 0.52rem;
  border-radius: 4px;
  background: rgba(240, 193, 98, 0.14);
  color: var(--deck-brass);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
}

/* 动态电报时间线 */
.notes-timeline {
  position: relative;
  margin: 1rem 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 0.2rem;
}

.notes-timeline::before {
  content: "";
  position: absolute;
  top: 0.8rem;
  bottom: 0.8rem;
  left: 0.34rem;
  width: 1px;
  background: rgba(240, 193, 98, 0.28);
}

.notes-timeline a {
  display: grid;
  grid-template-columns: 0.75rem minmax(0, 1fr);
  gap: 0.85rem;
  align-items: start;
  padding: 0.65rem 0.5rem 0.65rem 0;
  border-radius: 4px;
  color: var(--deck-canvas-ink);
  text-decoration: none;
  transition: background-color 180ms ease, transform 200ms var(--deck-ease);
}

.note-node {
  position: relative;
  z-index: 1;
  margin-top: 0.32rem;
  width: 0.68rem;
  height: 0.68rem;
  border-radius: 50%;
  border: 2px solid var(--deck-brass);
  background: var(--deck-bg);
}

.note-content {
  display: grid;
  gap: 0.22rem;
  min-width: 0;
}

.note-content time {
  color: var(--deck-soft);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.72rem;
}

.note-content p {
  margin: 0;
  color: var(--deck-canvas-ink);
  font-size: 0.88rem;
  line-height: 1.65;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

/* 帆布纸面留言航标（与头版日志对角呼应） */
.guestbook-folio {
  display: flex;
  flex-direction: column;
  padding: 1.45rem 1.55rem;
  border: 1px solid rgba(18, 50, 71, 0.18);
  border-radius: 6px;
  color: var(--deck-ink);
  background:
    radial-gradient(circle at 10% 94%, rgba(230, 111, 82, 0.14), transparent 46%),
    linear-gradient(160deg, #f6efe0 0%, var(--deck-paper) 65%, var(--deck-paper-warm) 100%);
  box-shadow: 0 1.4rem 3rem rgba(0, 0, 0, 0.28);
}

.guestbook-folio a:focus-visible,
.guestbook-folio button:focus-visible {
  outline: 3px solid var(--deck-coral-dark);
  outline-offset: 3px;
}

.guestbook-entries {
  margin: 0.75rem 0 1.25rem;
  padding: 0;
  list-style: none;
  flex: 1;
}

.guestbook-entries li {
  padding: 0.82rem 0;
  border-bottom: 1px solid var(--deck-paper-line);
}

.guestbook-entries li:last-child {
  border-bottom: 0;
}

.guestbook-entry-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
}

.guestbook-entry-head strong {
  color: var(--deck-ink);
  font-size: 0.88rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guestbook-entry-head time {
  flex-shrink: 0;
  color: var(--deck-ink-muted);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.72rem;
}

.guestbook-entries p {
  margin: 0.35rem 0 0;
  color: var(--deck-ink-muted);
  font-size: 0.86rem;
  line-height: 1.7;
  white-space: pre-line;
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.folio-empty,
.folio-error p {
  margin: 1rem 0;
  color: var(--deck-ink-muted);
  font-size: 0.86rem;
  line-height: 1.7;
}

.folio-retry-btn {
  margin-bottom: 1rem;
  padding: 0.42rem 0.85rem;
  border: 1px solid var(--deck-ink);
  border-radius: 4px;
  background: transparent;
  color: var(--deck-ink);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
}

.guestbook-footer {
  margin-top: auto;
  display: grid;
  gap: 0.85rem;
  padding-top: 1rem;
  border-top: 1px dashed var(--deck-paper-line);
}

.guestbook-prompt {
  margin: 0;
  color: var(--deck-ink-muted);
  font-size: 0.82rem;
  line-height: 1.6;
}

.guestbook-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  padding: 0.72rem 1.1rem;
  border-radius: 4px;
  background: var(--deck-ink);
  color: var(--deck-paper);
  font-size: 0.88rem;
  font-weight: 700;
  text-decoration: none;
  transition: background-color 180ms ease, transform 200ms var(--deck-ease);
}

/* =========================
   第五乐章：船长档案尾带
   ========================= */
.captain-dossier {
  display: grid;
  grid-template-columns: auto minmax(0, 1.2fr) minmax(0, 1fr) auto;
  gap: 1.25rem;
  align-items: center;
  padding: 1.35rem 1.6rem;
  border: 1px solid var(--deck-line-brass);
  border-radius: 6px;
  background:
    radial-gradient(circle at 6% 50%, rgba(240, 193, 98, 0.12), transparent 36%),
    rgba(10, 32, 47, 0.82);
  color: var(--deck-canvas-ink);
  text-decoration: none;
  transition: border-color 200ms ease, transform 220ms var(--deck-ease), box-shadow 220ms ease;
}

.captain-avatar {
  display: grid;
  place-items: center;
  width: 3.6rem;
  height: 3.6rem;
  padding: 0.18rem;
  border: 1px solid rgba(240, 193, 98, 0.65);
  border-radius: 50%;
  background: rgba(6, 21, 32, 0.9);
  overflow: hidden;
  flex: 0 0 auto;
}

.captain-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}

.captain-identity {
  display: grid;
  gap: 0.3rem;
  min-width: 0;
}

.captain-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.55rem;
}

.captain-title-row strong {
  font-family: var(--display-font);
  font-size: 1.35rem;
  font-weight: 400;
  color: var(--deck-canvas-ink);
}

.captain-title-row span {
  color: var(--deck-brass);
  font-size: 0.8rem;
  font-weight: 700;
}

.captain-identity p {
  margin: 0;
  color: var(--deck-muted);
  font-size: 0.86rem;
  line-height: 1.6;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.captain-meta {
  display: grid;
  gap: 0.45rem;
  min-width: 0;
}

.captain-stack {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.captain-stack span {
  padding: 0.16rem 0.48rem;
  border-radius: 4px;
  border: 1px solid var(--deck-line);
  background: rgba(6, 21, 32, 0.65);
  color: var(--deck-tide);
  font-family: "IBM Plex Mono", "Noto Sans SC", monospace;
  font-size: 0.7rem;
  font-weight: 600;
}

.captain-meta small {
  color: var(--deck-soft);
  font-size: 0.76rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.captain-action {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.52rem 0.95rem;
  border: 1px solid var(--deck-line-brass);
  border-radius: 4px;
  color: var(--deck-brass);
  font-size: 0.82rem;
  font-weight: 700;
  white-space: nowrap;
  transition: background-color 180ms ease, color 180ms ease, transform 200ms var(--deck-ease);
}

.deck-empty {
  margin: 1rem 0 0;
  color: var(--deck-soft);
  font-size: 0.84rem;
}

/* =========================
   精细指针悬停反馈
   ========================= */
@media (hover: hover) and (pointer: fine) {
  .waypoint-node:hover,
  .waypoint-node:focus-visible {
    border-color: var(--deck-line-brass);
    background: rgba(14, 41, 56, 0.94);
    transform: translateY(-0.18rem);
  }

  .section-bar > a:hover,
  .section-bar > a:focus-visible {
    transform: translateX(0.16rem);
  }

  .ledger-row:hover,
  .ledger-row:focus-visible {
    background: rgba(135, 210, 199, 0.06);
    transform: translateX(0.28rem);
  }

  .category-meter:hover .category-meter-head span,
  .category-meter:focus-visible .category-meter-head span {
    color: var(--deck-canvas-ink);
  }

  .category-meter:hover .category-meter-fill {
    transform: scaleX(1.03);
  }

  .tag-atlas a:hover,
  .tag-atlas a:focus-visible {
    border-color: rgba(240, 193, 98, 0.55);
    background: rgba(240, 193, 98, 0.12);
    color: var(--deck-brass);
  }

  .series-row:hover,
  .series-row:focus-visible {
    border-color: var(--deck-line-brass);
    background: rgba(14, 41, 56, 0.85);
    transform: translateX(0.22rem);
  }

  .notes-timeline a:hover,
  .notes-timeline a:focus-visible {
    background: rgba(135, 210, 199, 0.06);
    transform: translateX(0.22rem);
  }

  .guestbook-cta:hover,
  .guestbook-cta:focus-visible {
    background: var(--deck-coral-dark);
    transform: translateY(-0.12rem);
  }

  .captain-dossier:hover,
  .captain-dossier:focus-visible {
    border-color: rgba(240, 193, 98, 0.56);
    box-shadow: 0 1.3rem 2.8rem rgba(0, 0, 0, 0.3);
    transform: translateY(-0.16rem);
  }

  .captain-dossier:hover .captain-action,
  .captain-dossier:focus-visible .captain-action {
    background: var(--deck-brass);
    color: #061520;
  }
}

/* =========================
   动画关键帧
   ========================= */
@keyframes hero-rise {
  from {
    opacity: 0;
    transform: translateY(1.2rem);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes arrow-settle {
  from {
    transform: translateY(-0.35rem) rotate(45deg);
  }
  to {
    transform: translateY(0) rotate(45deg);
  }
}

@keyframes signal-pulse {
  0%,
  100% {
    opacity: 0.65;
    box-shadow: 0 0 0 0.2rem rgba(240, 193, 98, 0.1);
  }
  50% {
    opacity: 1;
    box-shadow: 0 0 0 0.42rem rgba(240, 193, 98, 0.22);
  }
}

@keyframes blink {
  0%,
  50% {
    opacity: 1;
  }
  50.01%,
  100% {
    opacity: 0;
  }
}

/* =========================
   响应式断点
   ========================= */
@media (max-width: 1080px) {
  .deck-lead-band,
  .editorial-split,
  .harbor-deck {
    grid-template-columns: minmax(0, 1fr);
  }

  .waypoint-rail {
    grid-template-columns: minmax(0, 1fr);
  }

  .captain-dossier {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }

  .captain-meta {
    grid-column: 1 / -1;
    padding-top: 0.9rem;
    border-top: 1px solid var(--deck-line);
  }
}

@media (max-width: 980px) {
  .hero-subtitle {
    font-size: 1.1rem;
  }

  .quote-line {
    font-size: 1.25rem;
  }
}

@media (max-width: 760px) {
  .folio-body.has-cover {
    grid-template-columns: minmax(0, 1fr);
  }

  .waypoint-track::before {
    display: none;
  }

  .ledger-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.35rem 0.75rem;
    padding: 0.95rem 0.25rem;
  }

  .ledger-date {
    grid-column: 1;
    grid-row: 1;
  }

  .ledger-stats {
    grid-column: 2;
    grid-row: 1;
    display: flex;
    gap: 0.6rem;
  }

  .ledger-main {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .series-row {
    grid-template-columns: 4rem minmax(0, 1fr);
  }

  .series-count {
    grid-column: 2;
    justify-self: start;
  }

  .captain-dossier {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .captain-identity p {
    white-space: normal;
  }

  .captain-action {
    grid-column: 1 / -1;
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-copy > *,
  .scroll-arrow,
  .signal-light {
    animation: none;
  }

  .hero-copy > * {
    opacity: 1;
  }

  .scroll-indicator,
  .deck-motion-ready .deck-reveal.is-visible,
  .featured-folio,
  .folio-cover img,
  .folio-cta,
  .waypoint-node,
  .section-bar > a,
  .ledger-row,
  .category-meter-fill,
  .tag-atlas a,
  .series-row,
  .notes-timeline a,
  .guestbook-cta,
  .captain-dossier,
  .captain-action {
    transition: none;
  }
}
</style>
