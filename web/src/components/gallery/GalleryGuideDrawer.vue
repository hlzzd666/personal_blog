<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { X, ArrowRight } from 'lucide-vue-next';
import type { GalleryScene } from '../../gallery/GalleryScene';
import type { GalleryCharacter, GalleryChapter } from '../../api/gallery';
import { artifacts } from '../../gallery/artifacts';
import GalleryArchiveView from './GalleryArchiveView.vue';
defineProps<{ scene: GalleryScene; characters: GalleryCharacter[]; chapters: GalleryChapter[] }>();
defineEmits<{ close: [] }>();
const zones = { overview: '星穹全景', rotunda: '中央海穹圆厅', portraits: '伟大航路人物弧廊' };
const drawer = ref<HTMLDialogElement>();
onMounted(() => drawer.value?.showModal());
</script>
<template>
  <dialog
    ref="drawer"
    data-testid="guide-drawer"
    role="dialog"
    class="gl-drawer gl-glass"
    aria-label="导览目录"
    @close="$emit('close')"
    @click.self="drawer?.close()"
  >
    <div>
      <div class="gl-between">
        <h2>导览目录</h2>
        <button aria-label="关闭导览目录" @click="drawer?.close()"><X /></button>
      </div>
      <h3>01 空间区域</h3>
      <button
        v-for="(label, key) in zones"
        :key="key"
        class="gl-between"
        @click="
          drawer?.close();
          scene.teleportToZone(key);
        "
      >
        {{ label }}<ArrowRight :size="16" />
      </button>
      <h3>02 航海信物</h3>
      <div v-for="item in artifacts" :key="item.id" class="gl-line">
        <span>{{ item.title }}</span><button
          @click="
            drawer?.close();
            scene.teleportToArtifact(item.id);
          "
        >
          前往
        </button><button
          @click="
            drawer?.close();
            scene.enterInspect(item.id);
          "
        >
          3D 端详
        </button>
      </div>
      <h3>03 人物档案</h3>
      <GalleryArchiveView
        compact
        :characters="characters.slice(0, 40)"
        :chapters="chapters"
        @character="
          drawer?.close();
          scene.teleportToCharacter($event.id);
        "
      />
    </div>
  </dialog>
</template>
