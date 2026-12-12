<script setup lang="ts">
import { computed, ref } from 'vue';
import { Search, ArrowUpRight } from 'lucide-vue-next';
import type { GalleryCharacter, GalleryChapter } from '../../api/gallery';
import { artifacts, logoCredit, type MuseumArtifact } from '../../gallery/artifacts';
import GalleryPortrait from '../GalleryPortrait.vue';
const props = defineProps<{
  characters: GalleryCharacter[];
  chapters: GalleryChapter[];
  compact?: boolean;
  title?: string;
  initialChapter?: number;
}>();
defineEmits<{ character: [item: GalleryCharacter]; artifact: [item: MuseumArtifact] }>();
const query = ref(''),
  chapter = ref(props.initialChapter || 0),
  input = ref<HTMLInputElement>();
const records = computed(() =>
  props.characters
    .map((item, index) => ({ item, number: index + 1 }))
    .filter(
      ({ item }) =>
        (!chapter.value || item.chapter_id === chapter.value) &&
        [item.name, item.epithet, item.faction, item.ability]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()),
    ),
);
const credits = [
  logoCredit,
  ...artifacts.flatMap((item) => (item.modelCredit ? [item.modelCredit] : [])),
];
const base = import.meta.env.BASE_URL;
defineExpose({
  search() {
    chapter.value = 0;
    input.value?.focus();
    input.value?.select();
  },
});
</script>
<template>
  <section
    :class="compact ? 'gl-directory' : 'gl-reading'"
    :data-testid="compact ? undefined : 'gallery-archive'"
  >
    <header v-if="!compact" class="gl-banner">
      <small class="gl-kicker">GRAND LINE · CHARACTER ARCHIVE</small>
      <h1>{{ title?.replace(/^伟大航路[ ·]*/, '伟大航路\n') || '人物档案' }}</h1>
      <p>从东海到新世界，翻阅 {{ characters.length }} 份航海档案。</p>
    </header>
    <div class="gl-filters">
      <label class="gl-row"><Search :size="16" /><input
        ref="input"
        v-model="query"
        type="search"
        aria-label="搜索人物"
        placeholder="姓名、称号、阵营或能力"
      /></label>
      <select v-model="chapter" aria-label="章节筛选">
        <option :value="0">全部章节</option>
        <option v-for="part in chapters" :key="part.id" :value="part.id">{{ part.title }}</option>
      </select>
    </div>
    <div :class="compact ? 'gl-list' : 'gl-portraits'">
      <button
        v-for="{ item, number } in records"
        :key="item.id"
        :aria-label="(compact ? '前往' : '查阅') + item.name"
        @click="$emit('character', item)"
      >
        <span v-if="!compact" class="gl-frame"><GalleryPortrait :character="item" :record-number="number" /></span>
        <small>GL · {{ String(number).padStart(3, '0') }}</small><strong>{{ item.name }}</strong><span v-if="!compact">{{ item.epithet || item.faction }}</span><ArrowUpRight v-else :size="15" />
      </button>
    </div>
    <p v-if="!records.length" role="status">
      {{ characters.length ? '没有匹配的人物，请更换章节或关键词。' : '人物档案尚未入馆。' }}
    </p>
    <template v-if="!compact">
      <h2>航海信物</h2>
      <div class="gl-objects">
        <button v-for="(item, index) in artifacts" :key="item.id" @click="$emit('artifact', item)">
          <small>0{{ index + 1 }}</small><span><strong>{{ item.title }}</strong>{{ item.subtitle }}</span><ArrowUpRight :size="18" />
        </button>
      </div>
      <footer class="gl-sources">
        <h2>素材与署名</h2>
        <p v-for="credit in credits" :key="credit.modelUrl">
          <a :href="credit.modelUrl" target="_blank" rel="noreferrer">{{ credit.title }}</a> ·
          <a :href="credit.authorUrl" target="_blank" rel="noreferrer">{{ credit.author }}</a> ·
          <a :href="credit.licenseUrl" target="_blank" rel="noreferrer">{{ credit.license }}</a>。{{ credit.changes }}
        </p>
        <p>
          人物与章节插画为非官方同人作品。<a
            :href="base + 'gallery/ASSET_SOURCES.md'"
            target="_blank"
            rel="noreferrer"
          >建筑与插画来源</a>
          ·
          <a :href="base + 'gallery/artifacts/ASSET_SOURCES.md'" target="_blank" rel="noreferrer">道具来源与处理记录</a>
          · <a :href="base + 'models/ASSET_SOURCES.md'" target="_blank" rel="noreferrer">模型来源</a>
        </p>
      </footer>
    </template>
  </section>
</template>
