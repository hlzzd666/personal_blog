<script setup lang="ts">
import { Search, ArrowLeft, ShipWheel } from 'lucide-vue-next';
const views = { '3d': '3D 展馆', archive: '人物档案', story: '航海图志', moments: '经典时刻' };
export type GalleryView = keyof typeof views;
defineProps<{ view: GalleryView; supported: boolean }>();
defineEmits<{ navigate: [view: GalleryView]; search: [] }>();
</script>
<template>
  <header class="gl-bar gl-glass">
    <ShipWheel class="gl-wheel" :size="29" />
    <nav aria-label="展馆导航">
      <template v-for="(label, key) in views" :key="key">
        <button
          v-if="supported || key !== '3d'"
          :data-testid="key === 'archive' ? 'btn-open-archive' : undefined"
          :aria-current="view === key ? 'page' : undefined"
          @click="$emit('navigate', key)"
        >
          {{ label }}
        </button>
      </template><RouterLink to="/about">关于本站</RouterLink>
    </nav>
    <button title="搜索人物" aria-label="搜索人物" @click="$emit('search')">
      <Search :size="18" />
    </button>
    <RouterLink to="/" aria-label="返回航海日志">
      <ArrowLeft :size="17" /><span>返回航海日志</span>
    </RouterLink>
  </header>
</template>
