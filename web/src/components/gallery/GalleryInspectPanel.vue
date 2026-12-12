<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ArrowLeft, ArrowRight, X, RotateCcw, Sun } from 'lucide-vue-next';
import { artifacts, type MuseumArtifact } from '../../gallery/artifacts';
import type { GalleryScene, NavigationState } from '../../gallery/GalleryScene';
const props = defineProps<{
  scene: GalleryScene;
  nav: NavigationState;
  item: MuseumArtifact;
  reduced: boolean;
}>();
const index = computed(() => artifacts.findIndex((record) => record.id === props.item.id));
const credit = computed(() => props.item.modelCredit);
const close = ref<HTMLButtonElement>();
onMounted(() => close.value?.focus());
function step(delta: number) {
  props.scene.enterInspect(artifacts[(index.value + delta + artifacts.length) % artifacts.length]!.id);
}
</script>
<template>
  <aside
    class="gl-inspect gl-glass"
    data-testid="inspect-panel"
    aria-label="展品端详"
    @keydown.esc.stop="scene.exitInspect()"
  >
    <div class="gl-between">
      <small class="gl-kicker">OBJECT 0{{ index + 1 }} / 0{{ artifacts.length }}</small><button ref="close" data-testid="btn-exit-inspect" @click="scene.exitInspect()">
        <X :size="16" />退出端详 (Esc)
      </button>
    </div>
    <h2 aria-live="polite">{{ item.title }}</h2>
    <em>{{ item.subtitle }}</em>
    <p>{{ item.description }}</p>
    <ul>
      <li v-for="feature in item.features" :key="feature">{{ feature }}</li>
    </ul>
    <div class="gl-tools">
      <label class="gl-row"><Sun :size="16" />补光角度<input
        type="range"
        data-testid="inspect-light-slider"
        min="0"
        :max="2 * Math.PI"
        step="any"
        :value="nav.inspectLightAngle"
        @input="scene.setInspectLightAngle(($event.target as HTMLInputElement).valueAsNumber)"
      />{{ Math.round((nav.inspectLightAngle * 180) / Math.PI) }}°</label>
      <div class="gl-between">
        <label><input
          type="checkbox"
          :disabled="reduced"
          :checked="nav.inspectAutoRotate"
          @change="scene.setInspectAutoRotate(($event.target as HTMLInputElement).checked)"
        />
          自动环绕{{ reduced ? '（已停用）' : '' }}</label><button @click="scene.resetInspectView()"><RotateCcw :size="15" />重置视角</button>
      </div>
    </div>
    <div class="gl-between">
      <button @click="step(-1)"><ArrowLeft :size="16" />上一件</button><button @click="step(1)">下一件<ArrowRight :size="16" /></button>
    </div>
    <p v-if="credit" class="gl-credit">
      <a :href="credit.modelUrl" target="_blank" rel="noreferrer">{{ credit.title }}</a> ·
      <a :href="credit.authorUrl" target="_blank" rel="noreferrer">{{ credit.author }}</a> ·
      <a :href="credit.licenseUrl" target="_blank" rel="noreferrer">{{ credit.license }}</a><br />{{ credit.changes }}
    </p>
  </aside>
</template>
