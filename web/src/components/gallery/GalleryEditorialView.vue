<script setup lang="ts">
import { ref, computed } from 'vue';
import { ArrowRight } from 'lucide-vue-next';
import { entryChapter } from '../../gallery/curation';
import type { GalleryChapter, GalleryCharacter } from '../../api/gallery';
import GalleryPortrait from '../GalleryPortrait.vue';
const props = defineProps<{
  story: boolean;
  characters: GalleryCharacter[];
  chapters: GalleryChapter[];
}>();
defineEmits<{ archive: [chapter: number]; character: [item: GalleryCharacter] }>();
const parts = computed(() => [entryChapter, ...props.chapters]);
const index = ref(props.chapters.length ? 1 : 0),
  part = computed(() => parts.value[index.value] ?? entryChapter);
const quotes = computed(() => props.characters.filter((item) => item.quote?.trim()));
</script>
<template>
  <section class="gl-reading gl-editorial">
    <small class="gl-kicker">GRAND LINE · {{ story ? 'VOYAGE ATLAS' : 'VOICES AT SEA' }}</small>
    <h1>{{ story ? '航海图志' : '经典时刻' }}</h1>
    <template v-if="story">
      <nav aria-label="阅读章节">
        <button
          v-for="(chapter, position) in parts"
          :key="chapter.id"
          :aria-pressed="index === position"
          @click="index = position"
        >
          {{ chapter.title }}
        </button>
      </nav>
      <article class="gl-spread">
        <div
          class="gl-art"
          role="img"
          :aria-label="part.title + '插画'"
          :style="{
            backgroundPosition:
              (part.artwork_index % 2) * 100 + '% ' + Math.floor(part.artwork_index / 2) * 100 + '%',
          }"
        ></div>
        <div>
          <small>{{ part.label }}</small>
          <h2>{{ part.heading || part.title }}</h2>
          <em>{{ part.subtitle }}</em>
          <p>{{ part.story || part.description || '本章故事正在整理。' }}</p>
          <button @click="$emit('archive', part.id)">查阅本章人物<ArrowRight :size="17" /></button>
        </div>
      </article>
    </template>
    <template v-else>
      <article v-for="item in quotes" :key="item.id" class="gl-quote">
        <button :aria-label="'查看' + item.name + '档案'" @click="$emit('character', item)">
          <GalleryPortrait :record-number="characters.indexOf(item) + 1" :character="item" />
        </button>
        <div>
          <small>GL · {{ String(characters.indexOf(item) + 1).padStart(3, '0') }}</small>
          <blockquote>“{{ item.quote }}”</blockquote>
          <button @click="$emit('character', item)">{{ item.name }}<ArrowRight :size="16" /></button>
        </div>
      </article>
      <p v-if="!quotes.length">馆藏语录正在整理。</p>
    </template>
  </section>
</template>
