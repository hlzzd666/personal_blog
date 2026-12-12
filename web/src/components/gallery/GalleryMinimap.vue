<script setup lang="ts">
import { computed, ref } from 'vue';
import type { NavigationState } from '../../gallery/types';
import type { GalleryScene } from '../../gallery/GalleryScene';
const props = defineProps<{
  nav: NavigationState;
  scene: GalleryScene;
  artifact?: string;
  character?: number;
}>();
const hall = computed(() => props.nav.hall);
const hint = ref('');
const bounds = computed(() => {
  const { rotundaRadius, minZ, maxZ } = hall.value;
  return [-rotundaRadius - 2, minZ - 2, 2 * rotundaRadius + 4, maxZ - minZ + 4].join(' ');
});
function travel(event: MouseEvent) {
  const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  props.scene.teleportToWorldPoint(point.x, point.y);
}
</script>
<template>
  <aside class="gl-map gl-glass" data-testid="gallery-minimap" aria-label="建筑平面航图">
    <div class="gl-between"><span>平面航图</span><small>↑ N</small></div>
    <svg :viewBox="bounds" aria-label="点击展位或地面前往" @click="travel">
      <g fill="#16343e" stroke="#ccaf77" stroke-width=".16">
        <circle :cy="hall.rotundaCenterZ" :r="hall.rotundaRadius" />
        <rect
          :x="-hall.corridorHalfWidth"
          :y="hall.corridorStartZ"
          :width="hall.corridorHalfWidth * 2"
          :height="hall.maxZ - hall.corridorStartZ"
        />
        <circle
          :cy="hall.rotundaCenterZ"
          :r="hall.rotundaRadius - 1.1"
          stroke-dasharray=".25 .68"
          fill="none"
        />
        <path :d="'M0 ' + hall.corridorStartZ + ' V' + hall.maxZ" stroke-dasharray=".5 .6" />
      </g>
      <g
        v-for="item in nav.artifacts"
        :key="item.id"
        :transform="'translate(' + item.x + ' ' + item.z + ')'"
        role="button"
        tabindex="0"
        :data-artifact-id="item.id"
        :aria-label="item.title"
        :class="{ near: Math.hypot(item.x - nav.x, item.z - nav.z) < 4, active: artifact === item.id }"
        @mouseenter="hint = item.title"
        @mouseleave="hint = ''"
        @focus="hint = item.title"
        @blur="hint = ''"
        @click.stop="scene.teleportToArtifact(item.id)"
        @keydown.enter.space.prevent="scene.teleportToArtifact(item.id)"
      >
        <circle r="1.7" fill="transparent" />
        <path d="M0 -1.05L1.05 0 0 1.05 -1.05 0Z" fill="currentColor" />
      </g>
      <circle
        v-for="marker in nav.markers"
        :key="marker.characterId"
        role="button"
        tabindex="0"
        :aria-label="marker.name"
        :data-character-id="marker.characterId"
        :cx="marker.x"
        :cy="marker.z"
        r=".83"
        fill="currentColor"
        stroke="transparent"
        stroke-width="1.8"
        :class="{ near: marker.near, active: character === marker.characterId }"
        @mouseenter="hint = marker.name"
        @mouseleave="hint = ''"
        @focus="hint = marker.name"
        @blur="hint = ''"
        @click.stop="scene.teleportToCharacter(marker.characterId)"
        @keydown.enter.space.prevent="scene.teleportToCharacter(marker.characterId)"
      />
      <g
        pointer-events="none"
        :transform="
          'translate(' + nav.x + ' ' + nav.z + ') rotate(' + (nav.heading * 180) / Math.PI + ')'
        "
      >
        <path d="M0 0L-3 -4Q0 -6 3 -4Z" fill="#8bfff7" opacity=".45" />
        <circle r=".72" fill="#98fff5" stroke="#081921" stroke-width=".25" />
      </g>
    </svg>
    <footer>{{ hint || nav.x.toFixed(1) + ' / ' + nav.z.toFixed(1) }}</footer>
  </aside>
</template>
