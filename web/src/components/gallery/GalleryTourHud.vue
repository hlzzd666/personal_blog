<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import {
  Map,
  Maximize,
  Minimize,
  CircleHelp,
  AudioLines,
  VolumeX,
  RotateCcw,
  Play,
  Pause,
} from 'lucide-vue-next';
import type { GalleryScene, NavigationState } from '../../gallery/GalleryScene';
import type { GalleryCharacter } from '../../api/gallery';
import { artifacts, type MuseumArtifact } from '../../gallery/artifacts';
import GalleryCompass from '../GalleryCompass.vue';
import GalleryMinimap from './GalleryMinimap.vue';
const props = defineProps<{
  scene: GalleryScene;
  nav: NavigationState;
  artifact: MuseumArtifact | null;
  character: GalleryCharacter | null;
  slotNumber: number;
}>();
defineEmits<{ guide: []; open: [] }>();
const quality = { high: '极致', balanced: '均衡', performance: '流畅' };
const help = ref(false),
  full = ref(!!document.fullscreenElement),
  notice = ref('');
function sync() {
  full.value = !!document.fullscreenElement;
}
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notice.value = '浏览器未允许全屏';
  }
}
async function sound() {
  const enable = !props.nav.soundEnabled;
  const result = await props.scene.setSoundEnabled(enable);
  notice.value = enable && !result ? '无法播放环境音，请检查浏览器权限' : '';
}
function control(mode: 'drag' | 'pointer') {
  props.scene.setAutoCruise(false);
  props.scene.setControlMode(mode);
}
function shortcut(event: KeyboardEvent) {
  if (document.querySelector('.gallery-page dialog[open]')) return;
  if (event.key === '?') help.value = !help.value;
  if (event.key === 'Escape') help.value = false;
}
onMounted(() => {
  document.addEventListener('fullscreenchange', sync);
  window.addEventListener('keydown', shortcut);
});
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', sync);
  window.removeEventListener('keydown', shortcut);
});
</script>
<template>
  <div class="gl-position gl-glass gl-row">
    <GalleryCompass :heading="(-nav.heading * 180) / Math.PI" />
    <div>
      <h2>{{ nav.zone }}</h2>
      <p>
        {{
          artifact?.title ||
            character?.name ||
            (nav.autoCruise
              ? '自动巡展中'
              : nav.controlMode === 'pointer'
                ? '准星瞄准 · WASD 行走'
                : '拖拽环顾 · 点击地面行走')
        }}
      </p>
    </div>
  </div>
  <GalleryMinimap :scene="scene" :nav="nav" :artifact="artifact?.id" :character="character?.id" />
  <span v-if="nav.controlMode === 'pointer'" class="gl-reticle"></span>
  <div v-if="artifact || character" class="gl-focus gl-glass gl-row">
    <template v-if="artifact">
      <strong>0{{ artifacts.indexOf(artifact) + 1 }} · {{ artifact.title }}</strong><button class="gl-brass" @click="scene.enterInspect(artifact.id)">3D 端详 (F)</button>
    </template><strong v-else>GL · {{ String(slotNumber).padStart(3, '0') }} · {{ character?.name }}</strong><button @click="$emit('open')">{{ artifact ? '查看展签' : '查阅档案' }} (E)</button>
  </div>
  <div class="gl-dock gl-glass" role="group" aria-label="展馆控制">
    <button data-testid="btn-guide-drawer" aria-haspopup="dialog" @click="$emit('guide')">
      <Map :size="16" />导览目录
    </button>
    <div class="gl-group" role="group" aria-label="视角模式">
      <button
        v-for="(label, key) in { drag: '自由拖拽', pointer: '第一人称' }"
        :key="key"
        :data-testid="'control-' + key"
        :aria-pressed="!nav.autoCruise && nav.controlMode === key"
        @click="control(key)"
      >
        {{ label }}
      </button>
      <button
        data-testid="btn-start-cruise"
        :aria-pressed="nav.autoCruise"
        @click="scene.setAutoCruise(!nav.autoCruise)"
      >
        <component :is="nav.autoCruise ? Pause : Play" :size="13" />自动巡展
      </button>
    </div>
    <slot />
    <div class="gl-group" role="group" aria-label="画质">
      <button
        v-for="(label, key) in quality"
        :key="key"
        :data-testid="'quality-' + key"
        :aria-pressed="nav.quality === key"
        @click="scene.setQuality(key)"
      >
        {{ label }}
      </button>
    </div>
    <div class="gl-group">
      <button
        title="海风环境音"
        aria-label="海风环境音"
        :aria-pressed="nav.soundEnabled"
        data-testid="btn-sound-toggle"
        @click="sound"
      >
        <AudioLines v-if="nav.soundEnabled" class="gl-wave" /><VolumeX v-else />
      </button>
      <button title="返回全景" aria-label="返回全景" @click="scene.returnToLanding()">
        <RotateCcw />
      </button>
      <button
        :title="full ? '退出全屏' : '全屏'"
        :aria-label="full ? '退出全屏' : '全屏'"
        @click="fullscreen"
      >
        <Minimize v-if="full" /><Maximize v-else />
      </button>
      <button title="快捷键说明 (?)" aria-label="快捷键说明" :aria-expanded="help" @click="help = !help">
        <CircleHelp />
      </button>
    </div>
    <div v-if="help" class="gl-help gl-glass">
      W A S D / 方向键 行走<br />Shift 加速 · 1 至 6 选展品<br />F 端详 · E 展签或档案<br />Esc 退出端详或释放鼠标
    </div>
    <button v-else-if="notice" role="status" class="gl-help gl-glass" @click="notice = ''">
      {{ notice }} ×
    </button>
  </div>
</template>
