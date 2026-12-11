<script setup lang="ts">
import { computed, ref } from "vue";

import type { Article } from "../../api/articles";
import { articleCategoryColor, articleDate, articleNumber, formatArticleDate, getArticlePreview } from "../../utils/articleExcerpt";
import OceanIcon from "../OceanIcon.vue";

const props = withDefaults(defineProps<{
  article: Article;
  layout: "ledger" | "grid";
  activeCategory: string;
  activeTag: string;
  eager?: boolean;
}>(), { eager: false });

const emit = defineEmits<{
  open: [article: Article];
  category: [name: string];
  tag: [name: string];
  showTags: [];
}>();

const date = computed(() => articleDate(props.article));
const dateLabel = computed(() => formatArticleDate(date.value));
const day = computed(() => dateLabel.value === "时间待定" ? "—" : date.value.slice(8, 10));
const month = computed(() => day.value === "—" ? "" : date.value.slice(5, 7));
const preview = computed(() => getArticlePreview(props.article, props.layout === "grid" ? 210 : 120));
const cover = computed(() => props.article.cover_image_url?.trim());
const failedCover = ref("");
const hasCover = computed(() => Boolean(cover.value && cover.value !== failedCover.value));
const tags = computed(() => props.article.tags ?? []);
</script>

<template>
  <article
    class="article-entry"
    :class="[`article-entry--${layout}`, { 'article-entry--no-cover': layout === 'grid' && !hasCover }]"
    :style="{ '--category-color': articleCategoryColor(article.category ?? '') }"
  >
    <time v-if="layout === 'ledger'" class="entry-day" :datetime="date || undefined" aria-hidden="true">
      <span>{{ day }}</span><small v-if="month">{{ month }}月</small>
    </time>
    <div class="entry-body">
      <div class="entry-meta">
        <span class="entry-number">NO.{{ articleNumber(article.id) }}</span>
        <button
          v-if="article.category"
          class="entry-category"
          type="button"
          :aria-label="`分类：${article.category}`"
          :aria-pressed="activeCategory === article.category"
          @click="emit('category', article.category)"
        >
          {{ article.category }}
        </button>
        <span v-if="article.is_repost" class="entry-repost">转载</span>
        <time :datetime="date || undefined">{{ dateLabel }}</time>
        <span>约 {{ preview.readingMinutes }} 分钟</span>
      </div>
      <h3 class="entry-title">
        <RouterLink :to="`/articles/${encodeURIComponent(article.slug)}`" @click="emit('open', article)">
          {{ article.title }}
        </RouterLink>
      </h3>
      <p v-if="preview.excerpt" class="entry-excerpt">{{ preview.excerpt }}</p>
      <footer class="entry-footer">
        <div class="entry-counts">
          <span title="浏览数"><OceanIcon name="views" :size="16" />{{ article.views }}<span class="sr-only">次浏览</span></span>
          <span title="喜欢数"><OceanIcon name="like" :size="16" />{{ article.likes }}<span class="sr-only">次喜欢</span></span>
        </div>
        <div v-if="tags.length" class="entry-tags" role="group" aria-label="文章标签">
          <button
            v-for="tag in tags.slice(0, 4)"
            :key="tag"
            type="button"
            :aria-pressed="activeTag === tag"
            @click="emit('tag', tag)"
          >
            #{{ tag }}
          </button>
          <button
            v-if="tags.length > 4"
            type="button"
            :aria-label="`还有 ${tags.length - 4} 个标签，打开标签索引`"
            title="打开标签索引"
            @click="emit('showTags')"
          >
            +{{ tags.length - 4 }}
          </button>
        </div>
      </footer>
    </div>
    <img
      v-if="hasCover"
      class="entry-cover"
      :src="cover"
      alt=""
      width="148"
      height="94"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      @error="failedCover = cover ?? ''"
    >
  </article>
</template>

<style scoped>
.article-entry {
  min-width: 0;
  color: var(--archive-ink);
}

.article-entry--ledger {
  position: relative;
  display: grid;
  grid-template-columns: var(--date-ticket) minmax(0, 1fr) auto;
  align-items: start;
  padding: 1rem 1.1rem 0.92rem 0;
}

.article-entry--ledger::before,
.article-entry--ledger::after {
  position: absolute;
  inset-block: 0;
  pointer-events: none;
  content: "";
}
.article-entry--ledger::before { inset-inline-start: 0.62rem; border-inline-start: 1px dashed rgba(240, 193, 98, 0.28); }
.article-entry--ledger::after { inset-inline: var(--date-ticket) 0; border-bottom: 1px solid var(--archive-line); }
.article-entry--ledger:last-child::after { border-bottom: 0; }

.article-entry--ledger:hover,
.article-entry--ledger:focus-within {
  box-shadow: inset 1px 0 var(--archive-brass);
  background: linear-gradient(90deg, rgba(240, 193, 98, 0.105), rgba(240, 193, 98, 0.025) 70%, transparent);
}

.entry-day {
  display: grid;
  justify-items: center;
  width: fit-content;
  margin: 0.12rem 0 0 1.2rem;
  padding: 0.27rem 0.41rem;
  border: 1px solid rgba(240, 193, 98, 0.19);
  border-radius: 3px;
  background: rgba(240, 193, 98, 0.055);
  color: var(--archive-brass);
  font: 500 1.29rem/1 var(--archive-mono);
}

.entry-day::before {
  position: absolute;
  top: 1.75rem;
  left: calc(0.62rem - 3px);
  width: 7px;
  height: 7px;
  border: 1px solid var(--archive-brass);
  border-radius: 50%;
  background: var(--archive-base);
  content: "";
}

.article-entry--ledger:is(:hover, :focus-within) .entry-day::before {
  background: var(--archive-brass);
  box-shadow: 0 0 8px rgba(240, 193, 98, 0.62);
}
.entry-day small { margin-top: 0.25rem; color: var(--archive-muted); font: 500 0.64rem/1.1 var(--archive-mono); }
.entry-body { min-width: 0; }

.entry-meta,
.entry-footer,
.entry-counts,
.entry-counts > span,
.entry-tags {
  display: flex;
  align-items: center;
}

.entry-meta {
  flex-wrap: wrap;
  column-gap: 0.7rem;
  row-gap: 0.2rem;
  color: var(--archive-quiet);
  font: 400 0.74rem/1.5 var(--archive-mono);
}

.entry-meta time::after {
  margin-inline-start: 0.7rem;
  color: var(--archive-glass);
  content: "·";
}

.entry-number { color: var(--archive-quiet); font-size: 0.71rem; }

.entry-category,
.entry-tags button {
  max-width: 100%;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  overflow-wrap: anywhere;
}

.entry-category {
  padding: 0.1rem 0.38rem;
  border-color: color-mix(in srgb, var(--category-color) 30%, transparent);
  background: color-mix(in srgb, var(--category-color) 9%, var(--archive-base));
  color: var(--category-color);
  font: 700 0.72rem/1.45 var(--archive-sans);
}

.entry-repost {
  padding: 0.07rem 0.32rem;
  border: 1px solid var(--archive-line);
  border-radius: 4px;
  color: var(--archive-muted);
  font-family: var(--archive-sans);
}

.entry-title {
  margin: 0.32rem 0 0.26rem;
  font-size: 1.2rem;
  font-weight: 750;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.entry-title a { color: inherit; text-decoration: none; }
.entry-title a:hover { color: var(--archive-brass); }

.entry-excerpt {
  display: -webkit-box;
  overflow: hidden;
  margin: 0;
  color: var(--archive-muted);
  font-size: 0.86rem;
  line-height: 1.65;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.entry-footer {
  justify-content: space-between;
  gap: 0.2rem 0.75rem;
  flex-wrap: wrap;
  margin-top: 0.45rem;
  font-size: 0.74rem;
}

.entry-counts { gap: 0.85rem; color: var(--archive-quiet); font-family: var(--archive-mono); }
.entry-counts > span { gap: 0.3rem; }
.entry-tags { flex-wrap: wrap; gap: 0.14rem 0.25rem; }

.entry-tags button {
  padding: 0.13rem 0.25rem;
  color: var(--archive-muted);
  line-height: 1.35;
}

.entry-category:hover,
.entry-tags button:hover,
.entry-category[aria-pressed="true"],
.entry-tags button[aria-pressed="true"] {
  border-color: rgba(240, 193, 98, 0.25);
  background: rgba(240, 193, 98, 0.07);
  color: var(--archive-brass);
}

.entry-cover {
  display: block;
  width: 148px;
  height: 94px;
  align-self: center;
  margin-inline-start: 1.2rem;
  border-radius: 4px;
  background: var(--archive-panel-alt);
  object-fit: cover;
}

.article-entry--grid {
  position: relative;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--archive-line);
  border-radius: 6px;
  background: var(--archive-panel);
}

.article-entry--grid:hover,
.article-entry--grid:focus-within { border-color: color-mix(in srgb, var(--category-color) 48%, transparent); }

.article-entry--grid .entry-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 0.85rem 1rem;
}

.article-entry--grid .entry-cover {
  order: -1;
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
  margin: 0;
  border-radius: 5px 5px 0 0;
}

.article-entry--grid:not(.article-entry--no-cover)::before {
  position: absolute;
  inset: 0 0 auto;
  aspect-ratio: 16 / 9;
  border-radius: 5px 5px 0 0;
  background: linear-gradient(0deg, rgba(7, 20, 31, 0.34), transparent 38%);
  pointer-events: none;
  content: "";
}
.article-entry--grid:not(.article-entry--no-cover) .entry-category {
  position: absolute;
  top: 0.72rem;
  left: 0.72rem;
  max-width: calc(100% - 1.44rem);
  padding: 0.24rem 0.5rem;
  border-color: color-mix(in srgb, var(--category-color) 68%, #675333);
  background: color-mix(in srgb, var(--category-color) 26%, var(--archive-paper));
  color: var(--archive-paper-ink);
}
.article-entry--grid:not(.article-entry--no-cover) .entry-category:is(:hover, [aria-pressed="true"]) { background: var(--category-color); }
.article-entry--grid:not(.article-entry--no-cover) .entry-category:focus-visible { outline-color: #8c382c; outline-offset: -3px; }

.article-entry--grid .entry-footer { margin-top: auto; padding-top: 0.65rem; }

.article-entry--no-cover {
  --archive-ink: var(--archive-paper-ink);
  --archive-muted: var(--archive-paper-muted);
  --archive-quiet: #5b6260;
  --archive-brass: #7d431f;
  --archive-line: rgba(79, 102, 112, 0.26);
  border-color: #cbb894;
  border-top: 3px solid var(--category-color);
  background: repeating-linear-gradient(0deg, rgba(68, 55, 32, 0.048) 0 1px, transparent 1px 24px),
    linear-gradient(135deg, #f8f0dd, #eaddc0);
}

.article-entry--no-cover:is(:hover, :focus-within) { border-color: #a38054; border-top-color: var(--category-color); }
.article-entry--no-cover .entry-body { padding: 1.05rem 1.1rem; }
.article-entry--no-cover .entry-number { padding: 0.13rem 0.27rem; border: 1px dashed #9d8460; border-radius: 2px; color: #665435; }
.article-entry--no-cover .entry-category {
  border-color: color-mix(in srgb, var(--category-color), #5a4f39 42%);
  background: color-mix(in srgb, var(--category-color) 30%, var(--archive-paper));
  color: var(--archive-paper-ink);
}
.article-entry--no-cover :is(.entry-category, .entry-tags button):is(:hover, [aria-pressed="true"]) { border-color: #91683c; color: var(--archive-brass); }
.article-entry--no-cover :is(a, button):focus-visible { outline: 2px solid #8c382c; outline-offset: 2px; }
.article-entry--no-cover .entry-title { margin-block: 0.74rem 0.48rem; font-size: 1.28rem; }

.article-entry--no-cover .entry-excerpt {
  line-height: 1.75;
  -webkit-line-clamp: 5;
}

@media (max-width: 680px) {
  .article-entry--ledger { padding: 0.82rem 0.58rem 0.74rem 0; }
  .article-entry--ledger::before { inset-inline-start: 0.35rem; }
  .entry-day { margin-inline-start: 0.72rem; padding-inline: 0.29rem; font-size: 1.12rem; }
  .entry-day::before { left: calc(0.35rem - 3px); top: 1.5rem; }
  .entry-cover { width: 76px; height: 54px; margin-inline-start: 0.65rem; }
  .entry-title { font-size: 1.15rem; }
}
</style>
