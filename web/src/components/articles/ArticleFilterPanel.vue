<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowRight, ChevronDown } from "lucide-vue-next";

import type { ArticleListStats } from "../../api/articles";
import { articleCategoryColor, formatArticleMonth } from "../../utils/articleExcerpt";
import OceanIcon from "../OceanIcon.vue";

const props = defineProps<{
  mode: "sidebar" | "categories" | "tags";
  stats: ArticleListStats;
  total: number;
  category: string;
  tag: string;
  monthNotice?: string;
}>();

const emit = defineEmits<{
  category: [name: string];
  tag: [name: string];
  month: [key: string];
}>();

const tagsExpanded = ref(false);
const mobileExpanded = ref(false);
const visibleTags = computed(() => tagsExpanded.value ? props.stats.tags : props.stats.tags.slice(0, 16));
const recentMonths = computed(() => props.stats.months.slice(0, 12));
const maxMonthCount = computed(() => Math.max(1, ...props.stats.months.map((month) => month.count)));

function share(count: number) {
  return props.total ? Math.round(count * 1000 / props.total) / 10 : 0;
}
</script>

<template>
  <aside v-if="mode === 'sidebar'" class="filter-panel sidebar-panel" aria-label="文章索引">
    <section class="filter-section category-section" aria-labelledby="archive-category-heading">
      <h2 id="archive-category-heading"><OceanIcon name="toc" :size="16" />航向分类</h2>
      <div class="category-rail">
        <button type="button" :aria-pressed="!category" @click="emit('category', '')">
          <span class="category-label">全部分类</span><span class="index-count">{{ total }}</span>
        </button>
        <button
          v-for="item in stats.categories"
          :key="item.name"
          type="button"
          :aria-pressed="category === item.name"
          :style="{ '--category-color': articleCategoryColor(item.name) }"
          @click="emit('category', item.name)"
        >
          <span class="category-label">{{ item.name }}</span><span class="index-count">{{ item.count }}</span>
        </button>
      </div>
    </section>

    <button
      class="mobile-toggle"
      type="button"
      :aria-expanded="mobileExpanded"
      aria-controls="archive-index-details"
      @click="mobileExpanded = !mobileExpanded"
    >
      标签与月份<ChevronDown :size="16" aria-hidden="true" />
    </button>

    <div id="archive-index-details" :class="{ 'mobile-expanded': mobileExpanded }">
      <section v-if="stats.tags.length" class="filter-section" aria-labelledby="archive-popular-tags">
        <h2 id="archive-popular-tags"><OceanIcon name="tag" :size="16" />锚点标签</h2>
        <div id="archive-sidebar-tags" class="tag-index">
          <button
            v-for="item in visibleTags"
            :key="item.name"
            type="button"
            :aria-pressed="tag === item.name"
            @click="emit('tag', item.name)"
          >
            <span>#{{ item.name }}</span><span class="index-count">{{ item.count }}</span>
          </button>
        </div>
        <button
          v-if="stats.tags.length > 16"
          class="expand-tags"
          type="button"
          :aria-expanded="tagsExpanded"
          aria-controls="archive-sidebar-tags"
          @click="tagsExpanded = !tagsExpanded"
        >
          {{ tagsExpanded ? '收起' : `展开全部 ${stats.tags.length} 个` }}<ChevronDown :size="14" aria-hidden="true" />
        </button>
      </section>

      <section v-if="recentMonths.length" class="filter-section" aria-labelledby="archive-month-index">
        <h2 id="archive-month-index"><OceanIcon name="archive" :size="16" />月度潮汐</h2>
        <div class="month-index">
          <button
            v-for="month in recentMonths"
            :key="month.key"
            type="button"
            :aria-label="`${formatArticleMonth(month.key)}，${month.count} 篇`"
            @click="emit('month', month.key)"
          >
            <time :datetime="month.key">{{ month.key.replace('-', '.') }}</time>
            <span class="tide-track" aria-hidden="true"><span :style="{ width: `${month.count / maxMonthCount * 100}%` }"></span></span>
            <span class="index-count">{{ month.count }}</span>
          </button>
        </div>
      </section>
      <p v-if="monthNotice" class="month-notice" role="status">{{ monthNotice }}</p>
      <RouterLink class="series-note" to="/series">
        <OceanIcon name="series" :size="16" />前往专题航线<ArrowRight :size="14" aria-hidden="true" />
      </RouterLink>
    </div>
  </aside>

  <section v-else-if="mode === 'categories'" class="filter-panel directory-panel" aria-labelledby="archive-category-directory">
    <h2 id="archive-category-directory">分类目录</h2>
    <div class="category-directory">
      <button
        v-for="item in stats.categories"
        :key="item.name"
        type="button"
        :aria-pressed="category === item.name"
        :style="{ '--category-color': articleCategoryColor(item.name) }"
        @click="emit('category', item.name)"
      >
        <span class="category-label category-name">{{ item.name }}</span>
        <span class="index-count">{{ item.count }} 篇</span>
        <span class="category-share" :title="`占全部文章 ${share(item.count)}%`">
          <span class="share-track" aria-hidden="true"><span :style="{ width: `${share(item.count)}%` }"></span></span>
          <span class="index-count">{{ share(item.count) }}%</span>
        </span>
      </button>
    </div>
  </section>

  <section v-else class="filter-panel directory-panel" aria-labelledby="archive-tag-directory">
    <h2 id="archive-tag-directory">标签索引 <span class="index-count">{{ stats.tags.length }} 个</span></h2>
    <div class="tag-index full-tag-index">
      <button
        v-for="item in stats.tags"
        :key="item.name"
        type="button"
        :aria-pressed="tag === item.name"
        @click="emit('tag', item.name)"
      >
        <span>#{{ item.name }}</span><span class="index-count">{{ item.count }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.filter-panel {
  min-width: 0;
  border: 1px solid var(--archive-line);
  border-radius: 6px;
  background: var(--archive-panel);
}

.sidebar-panel {
  position: sticky;
  top: 5.2rem;
  max-height: calc(100dvh - 6.2rem);
  overflow: auto;
  border-top-color: rgba(240, 193, 98, 0.67);
  background: linear-gradient(150deg, rgba(240, 193, 98, 0.055), transparent 14rem), var(--archive-panel);
  scrollbar-color: rgba(240, 193, 98, 0.22) transparent;
  scrollbar-width: thin;
}

.filter-section { padding: 0.8rem 0.8rem; }
#archive-index-details .filter-section { border-top: 1px dashed var(--archive-line); }

.filter-panel h2 {
  display: flex;
  align-items: center;
  gap: 0.39rem;
  margin: 0 0 0.62rem;
  color: var(--archive-ink);
  font-size: 0.82rem;
  font-weight: 700;
  line-height: 1.4;
}

.category-rail,
.month-index { display: grid; gap: 0.15rem; }

.category-rail button,
.month-index button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.55rem;
  min-width: 0;
  padding: 0.35rem 0.52rem;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--archive-muted);
  font-size: 0.78rem;
  text-align: start;
  overflow-wrap: anywhere;
}

.index-count {
  flex: none;
  color: var(--archive-quiet);
  font: 600 0.72rem/1.4 var(--archive-mono);
  text-align: end;
}

.category-rail .index-count,
.month-index .index-count { min-width: 3ch; }

.category-label { display: flex; align-items: baseline; gap: 0.45rem; min-width: 0; }
.category-label::before {
  flex: 0 0 6px;
  width: 6px;
  height: 6px;
  align-self: center;
  border-radius: 50%;
  background: var(--category-color, var(--archive-brass));
  content: "";
}
.category-rail button[aria-pressed="true"] {
  box-shadow: inset 2px 0 var(--archive-brass);
  font-weight: 700;
}

.category-rail button:hover,
.month-index button:hover,
.category-rail button[aria-pressed="true"],
.tag-index button[aria-pressed="true"],
.category-directory button[aria-pressed="true"] {
  background: rgba(240, 193, 98, 0.09);
  color: var(--archive-brass);
}

button[aria-pressed="true"] > .index-count { color: var(--archive-brass); }
.month-index time { font-family: var(--archive-mono); }
.month-index button { gap: 0.42rem; }
.tide-track {
  flex: 1;
  min-width: 1rem;
  height: 3px;
  border-radius: 2px;
  background: rgba(135, 210, 199, 0.11);
}
.tide-track > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #65a69f, #a7d5bf);
}

.tag-index { display: flex; flex-wrap: wrap; gap: 0.3rem; }

.tag-index button {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35rem;
  max-width: 100%;
  padding: 0.28rem 0.38rem;
  border: 1px solid var(--archive-line);
  border-radius: 4px;
  background: transparent;
  color: var(--archive-muted);
  font-size: 0.74rem;
  text-align: start;
  overflow-wrap: anywhere;
}

.tag-index button:hover,
.tag-index button[aria-pressed="true"] { border-color: rgba(240, 193, 98, 0.28); color: var(--archive-brass); }

.expand-tags,
.mobile-toggle {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--archive-glass);
  font-size: 0.78rem;
  font-weight: 700;
}

.expand-tags { margin-top: 0.55rem; padding: 0.25rem 0; }
.expand-tags:hover, .mobile-toggle:hover { color: var(--archive-brass); }
.expand-tags[aria-expanded="true"] svg, .mobile-toggle[aria-expanded="true"] svg { rotate: 180deg; }
.mobile-toggle { display: none; }
.month-notice { margin: 0 0.85rem 0.8rem; color: var(--archive-muted); font-size: 0.76rem; line-height: 1.55; }
.series-note {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.7rem 0.85rem;
  border-top: 1px dashed var(--archive-line);
  color: var(--archive-brass);
  font-size: 0.78rem;
  text-decoration: none;
}
.series-note:hover { text-decoration: underline; text-underline-offset: 0.2em; }
.sidebar-panel :is(button, a):focus-visible { outline-offset: -2px; }

.directory-panel { padding: 0.85rem 1rem; }
.directory-panel h2 { font-size: 0.94rem; }
.directory-panel h2 .index-count { margin-inline-start: 0.35rem; font-weight: 400; }
.full-tag-index { gap: 0.45rem; }
.full-tag-index button { padding: 0.4rem 0.58rem; background: rgba(135, 210, 199, 0.035); }

.category-directory {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid var(--archive-line);
  border-radius: 4px;
  background: var(--archive-panel-alt);
}

.category-directory button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.62rem 0.68rem;
  border: 0;
  background: var(--archive-panel);
  color: var(--archive-muted);
  text-align: start;
}

.category-directory button:hover { color: var(--archive-brass); }
.category-directory button:focus-visible { position: relative; }
.category-name { font-size: 0.8rem; font-weight: 700; overflow-wrap: anywhere; }
.category-share { grid-column: 1 / -1; display: flex; align-items: center; gap: 0.5rem; }
.share-track { flex: 1; height: 3px; border-radius: 4px; background: rgba(184, 201, 199, 0.10); }
.share-track > span { display: block; height: 100%; border-radius: inherit; background: var(--category-color); }
.category-directory button[aria-pressed="true"] .share-track > span { background: var(--archive-brass); }

@media (width > 980px) {
  .sidebar-panel .filter-section { padding: 0.62rem 0.78rem; }
  .sidebar-panel h2 { margin-bottom: 0.45rem; }
  .category-rail button { padding: 0.28rem 0.5rem; }
}

@media (max-width: 980px) {
  .sidebar-panel { position: static; max-height: none; overflow: visible; }
  .category-section { padding: 0.25rem 0.45rem 0; }
  .category-section h2 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .category-rail {
    display: flex;
    gap: 0.18rem;
    padding: 0.3rem 0.24rem 0.4rem;
    overflow-x: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }
  .category-rail::-webkit-scrollbar { display: none; }
  .category-rail button { flex: none; min-height: 2.1rem; white-space: nowrap; }
  .category-rail button[aria-pressed="true"] { box-shadow: inset 0 -2px var(--archive-brass); }
  .mobile-toggle { display: flex; justify-content: space-between; width: 100%; padding: 0.6rem 0.85rem; border-top: 1px solid var(--archive-line); }
  #archive-index-details:not(.mobile-expanded) { display: none; }
  .month-index { grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr)); }
}

@media (max-width: 680px) {
  .category-directory { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
