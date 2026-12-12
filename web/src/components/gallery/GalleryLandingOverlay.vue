<script setup lang="ts">
import { ArrowRight, Compass, Play } from 'lucide-vue-next';
import type { GalleryScene } from '../../gallery/GalleryScene';
defineProps<{ scene: GalleryScene; title: string; progress: number; label: string }>();
defineEmits<{ archive: [] }>();
</script>
<template>
  <section data-testid="gallery-landing" class="gl-landing">
    <div class="gl-copy">
      <small class="gl-kicker">GRAND LINE · CELESTIAL ROTUNDA</small>
      <h1>{{ title.replace(/^伟大航路[ ·]*/, '伟大航路\n') }}</h1>
      <p>海风穿过穹顶，潮声停在画框之间。<br />循着一顶草帽，重访他们启航的那一天。</p>
      <div class="gl-row">
        <button
          class="gl-brass"
          data-testid="btn-enter-exhibition"
          @click="scene.enterExhibition('drag')"
        >
          <Compass :size="19" />步入 3D 展馆<ArrowRight :size="17" />
        </button>
        <button
          class="gl-secondary gl-glass"
          data-testid="btn-start-cruise"
          @click="scene.setAutoCruise(true)"
        >
          <Play :size="15" />自动巡展
        </button>
      </div>
      <button class="gl-link" @click="$emit('archive')">
        浏览二维人物档案 <ArrowRight :size="16" />
      </button>
      <div role="status" class="gl-progress" :class="{ done: progress >= 1 }">
        <progress :value="progress" max="1" aria-label="展品加载进度" />{{ label }} ·
        {{ Math.round(progress * 100) }}%
      </div>
    </div>
    <slot />
  </section>
</template>
