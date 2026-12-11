<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowRight } from "lucide-vue-next";

import type { Article } from "../../api/articles";
import { articleCategoryColor, articleDate, articleNumber, formatArticleDate, getArticlePreview } from "../../utils/articleExcerpt";
import OceanIcon from "../OceanIcon.vue";

const props = defineProps<{ article: Article; monthId?: string }>();
const emit = defineEmits<{
  open: [article: Article];
  category: [name: string];
  tag: [name: string];
  showTags: [];
}>();

const date = computed(() => articleDate(props.article));
const dateLabel = computed(() => formatArticleDate(date.value));
const preview = computed(() => getArticlePreview(props.article, 200));
const cover = computed(() => props.article.cover_image_url?.trim());
const failedCover = ref("");
const hasCover = computed(() => cover.value && cover.value !== failedCover.value);
const tags = computed(() => props.article.tags ?? []);
const target = computed(() => `/articles/${encodeURIComponent(props.article.slug)}`);
</script>

<template>
  <article class="featured-lead" :class="{ 'lead-with-cover': hasCover }" :aria-labelledby="monthId || 'featured-lead-heading'">
    <div class="lead-body">
      <div class="lead-meta">
        <span class="lead-stamp">最新停靠</span>
        <span class="lead-number">LOG #{{ articleNumber(article.id) }}</span>
        <button
          v-if="article.category"
          class="lead-category"
          type="button"
          :style="{ '--category-color': articleCategoryColor(article.category) }"
          :aria-label="`分类：${article.category}`"
          @click="emit('category', article.category)"
        >
          {{ article.category }}
        </button>
        <span v-if="article.is_repost">转载</span>
        <time :datetime="date || undefined">{{ dateLabel }}</time>
        <span>约 {{ preview.readingMinutes }} 分钟</span>
      </div>

      <h2 :id="monthId || 'featured-lead-heading'" :tabindex="monthId ? -1 : undefined" class="lead-title">
        <RouterLink :to="target" @click="emit('open', article)">{{ article.title }}</RouterLink>
      </h2>
      <p v-if="preview.excerpt" class="lead-excerpt">{{ preview.excerpt }}</p>

      <div class="lead-footer">
        <span title="浏览数"><OceanIcon name="views" :size="16" />{{ article.views }}<span class="sr-only">次浏览</span></span>
        <span title="喜欢数"><OceanIcon name="like" :size="16" />{{ article.likes }}<span class="sr-only">次喜欢</span></span>
        <div v-if="tags.length" class="lead-tags" role="group" aria-label="文章标签">
          <button v-for="tag in tags.slice(0, 4)" :key="tag" type="button" @click="emit('tag', tag)">#{{ tag }}</button>
          <button
            v-if="tags.length > 4"
            type="button"
            :aria-label="`还有 ${tags.length - 4} 个标签，打开标签索引`"
            @click="emit('showTags')"
          >
            +{{ tags.length - 4 }}
          </button>
        </div>
      </div>
      <RouterLink class="lead-read" :to="target" :aria-label="`展卷细读：${article.title}`" @click="emit('open', article)">
        展卷细读<ArrowRight :size="16" aria-hidden="true" />
      </RouterLink>
    </div>
    <div v-if="hasCover" class="lead-frame">
      <img :src="cover" alt="" width="320" height="200" decoding="async" @error="failedCover = cover ?? ''">
    </div>
    <div v-else class="lead-postmark" aria-hidden="true">
      <span>领航篇</span>
      <time v-if="dateLabel !== '时间待定'" :datetime="date">{{ date.slice(0, 10).replace(/-/g, '.') }}</time>
    </div>
  </article>
</template>

<style scoped>
.featured-lead {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 1.5rem;
  min-width: 0;
  padding: 1.5rem;
  border: 1px solid #c9b58c;
  border-radius: 5px;
  background:
    repeating-linear-gradient(0deg, rgba(81, 61, 30, 0.045) 0 1px, transparent 1px 5px),
    linear-gradient(126deg, #fbf4e3, var(--archive-paper) 54%, #ede0c3);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.2), inset 0 0 0 4px rgba(255, 250, 235, 0.53);
  color: var(--archive-paper-ink);
  transition: transform 180ms ease, box-shadow 180ms ease;
}
.featured-lead:hover,
.featured-lead:focus-within {
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.25), inset 0 0 0 4px #fff8e6;
}
@media (hover: hover) {
  .featured-lead:hover { transform: translateY(-2px); }
}
.featured-lead :is(a, button, h2):focus-visible { outline: 2px solid #8c382c; outline-offset: 2px; }
.lead-with-cover { grid-template-columns: minmax(0, 1fr) minmax(12rem, 34%); }
.lead-body { min-width: 0; }
.lead-meta, .lead-footer, .lead-footer > span, .lead-tags, .lead-read {
  display: flex;
  align-items: center;
}
.lead-meta, .lead-footer { flex-wrap: wrap; gap: 0.35rem 0.62rem; }
.lead-meta { color: var(--archive-paper-muted); font: 500 0.74rem/1.4 var(--archive-mono); }
.lead-stamp {
  padding: 0.2rem 0.46rem;
  border: 1px solid #a05042;
  border-radius: 2px;
  color: #933b30;
  font: 800 0.75rem/1.25 var(--archive-sans);
  transform: rotate(-2deg);
}
.lead-number { color: #655437; }
.lead-category {
  max-width: 100%;
  padding: 0.13rem 0.4rem;
  border: 1px solid color-mix(in srgb, var(--category-color), #5a4f39 42%);
  border-radius: 3px;
  background: color-mix(in srgb, var(--category-color) 30%, var(--archive-paper));
  color: var(--archive-paper-ink);
  font: 700 0.73rem/1.4 var(--archive-sans);
  overflow-wrap: anywhere;
}
.lead-category:hover { border-color: #8c382c; color: #8c382c; }
.lead-title { margin: 0.75rem 0 0.34rem; font-size: 1.45rem; font-weight: 800; line-height: 1.35; overflow-wrap: anywhere; scroll-margin-top: 5.4rem; }
.lead-title a, .lead-read { color: inherit; text-decoration: none; }
.lead-title a:hover, .lead-read:hover { color: #8c382c; text-decoration: underline; text-underline-offset: 0.18em; }
.lead-excerpt {
  display: -webkit-box;
  overflow: hidden;
  margin: 0;
  color: var(--archive-paper-muted);
  font-size: 0.9rem;
  line-height: 1.65;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.lead-footer { margin-top: 0.64rem; color: var(--archive-paper-muted); font: 500 0.75rem/1.4 var(--archive-mono); }
.lead-footer > span { gap: 0.25rem; }
.lead-tags { flex-wrap: wrap; gap: 0.12rem 0.22rem; }
.lead-tags button { max-width: 100%; padding: 0.16rem 0.27rem; border-radius: 3px; color: #395969; overflow-wrap: anywhere; }
.lead-tags button:hover { background: #e6d9ba; color: #8c382c; }
.lead-read { width: fit-content; gap: 0.42rem; margin-top: 0.58rem; color: #8c382c; font-size: 0.82rem; font-weight: 750; }
.lead-frame {
  position: relative;
  padding: 0.32rem;
  border: 1px solid #b9a77e;
  background: #fcf5e4;
}
.lead-frame img { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; }
.lead-frame::before, .lead-frame::after {
  position: absolute;
  width: 14px;
  height: 14px;
  border: solid #896d37;
  content: "";
  pointer-events: none;
}
.lead-frame::before { top: 2px; left: 2px; border-width: 1px 0 0 1px; }
.lead-frame::after { right: 2px; bottom: 2px; border-width: 0 1px 1px 0; }
.lead-postmark {
  display: grid;
  width: 6.5rem;
  aspect-ratio: 1;
  place-content: center;
  justify-items: center;
  gap: 0.2rem;
  margin-inline: 0.5rem;
  outline: 1px dashed currentColor;
  outline-offset: -5px;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: #866c49;
  font-size: 0.83rem;
  font-weight: 700;
  transform: rotate(9deg);
}
.lead-postmark time { font: 500 0.65rem/1.35 var(--archive-mono); }

@media (max-width: 980px) {
  .lead-title { scroll-margin-top: 7.2rem; }
}
@media (max-width: 680px) {
  .featured-lead { gap: 0.9rem; padding: 1rem; }
  .lead-with-cover { grid-template-columns: minmax(0, 1fr); }
  .lead-frame { width: min(100%, 23rem); }
  .lead-postmark { width: 4.7rem; margin-inline: 0; font-size: 0.74rem; }
  .lead-postmark time { font-size: 0.56rem; }
}
@media (max-width: 390px) {
  .featured-lead:not(.lead-with-cover) { align-items: start; gap: 0.6rem; }
  .lead-postmark { width: 3.9rem; margin-top: 0.18rem; }
}
@media (prefers-reduced-motion: reduce) {
  .featured-lead { transition: none; }
  .featured-lead:hover { transform: none; }
}
</style>
