<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { Sunrise, Sunset, MoonStar } from 'lucide-vue-next';
import { fetchGallery, type GalleryCharacter, type GalleryResponse } from '../api/gallery';
import type {
  GalleryScene,
  NavigationState,
  GallerySceneCallbacks,
  TourMode,
} from '../gallery/GalleryScene';
import type { MuseumArtifact } from '../gallery/artifacts';
import GalleryTopbar, { type GalleryView } from '../components/gallery/GalleryTopbar.vue';
import GalleryArchiveView from '../components/gallery/GalleryArchiveView.vue';
import GalleryDialogs from '../components/gallery/GalleryDialogs.vue';
import GalleryEditorialView from '../components/gallery/GalleryEditorialView.vue';
import GalleryGuideDrawer from '../components/gallery/GalleryGuideDrawer.vue';
import GalleryInspectPanel from '../components/gallery/GalleryInspectPanel.vue';
import GalleryLandingOverlay from '../components/gallery/GalleryLandingOverlay.vue';
import GalleryTourHud from '../components/gallery/GalleryTourHud.vue';
const desktop = matchMedia('(min-width: 1024px) and (pointer: fine)'),
  motion = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = ref(motion.matches),
  supported = ref(false),
  failed = ref(false),
  drawer = ref(false);
const gallery = shallowRef<GalleryResponse>(),
  scene = shallowRef<GalleryScene>(),
  nav = shallowRef<NavigationState>();
const sceneRoot = ref<HTMLElement>(),
  archive = ref<InstanceType<typeof GalleryArchiveView>>();
const view = ref<GalleryView>('archive'),
  mode = ref<TourMode>('landing'),
  chapter = ref(0);
const characters = computed(() =>
  (gallery.value?.characters ?? [])
    .filter((item) => item.is_visible !== false)
    .sort((left, right) => left.sort_order - right.sort_order),
);
const title = computed(() => gallery.value?.settings.hall_name || '伟大航路 · 浮海星穹典藏馆');
const artifact = shallowRef<MuseumArtifact | null>(null),
  character = shallowRef<GalleryCharacter | null>(null),
  inspected = shallowRef<MuseumArtifact | null>(null);
const selection = shallowRef<GalleryCharacter | MuseumArtifact | null>(null);
const progress = ref(0),
  label = ref('布置展厅');
const skies = {
  morning: ['晨曦', Sunrise],
  sunset: ['落日', Sunset],
  night: ['星夜', MoonStar],
} as const;
let generation = 0,
  disposed = false;
function navigate(target: GalleryView, part = 0) {
  drawer.value = false;
  view.value = target;
  chapter.value = part;
  scene.value?.setRunning(target === '3d');
  window.scrollTo(0, 0);
}
async function search() {
  navigate('archive');
  await nextTick();
  archive.value?.search();
}
function travel(id: number) {
  selection.value = null;
  navigate('3d');
  scene.value?.teleportToCharacter(id);
}
function open(item: GalleryCharacter | MuseumArtifact | null) {
  if (!item) return;
  scene.value?.unlock();
  selection.value = item;
}
function shortcut(event: KeyboardEvent) {
  if (
    view.value !== '3d' ||
    selection.value ||
    drawer.value ||
    !['guided', 'explore'].includes(mode.value) ||
    event.code !== 'KeyE' ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey
  )
    return;
  event.stopPropagation();
  if (!event.repeat) open(artifact.value ?? character.value);
}
function release() {
  generation++;
  scene.value?.dispose();
  scene.value = undefined;
  nav.value = undefined;
  drawer.value = false;
  mode.value = 'landing';
  artifact.value = character.value = inspected.value = null;
  progress.value = 0;
  label.value = '布置展厅';
}
function fallback() {
  release();
  supported.value = false;
  if (view.value === '3d') navigate('archive');
}
async function prepare() {
  release();
  reduced.value = motion.matches;
  if (!desktop.matches || !gallery.value) return fallback();
  const token = generation;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return fallback();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const { GalleryScene: Scene } = await import('../gallery/GalleryScene');
    if (token !== generation || !sceneRoot.value) return;
    const callbacks: GallerySceneCallbacks = {
      onActiveCharacter: (item) => (character.value = item),
      onActiveArtifact: (item) => (artifact.value = item),
      onOpenCharacter: open,
      onOpenArtifact: (item) => scene.value?.enterInspect(item.id),
      onLockChange: () => {},
      onNavigation: (state) => (nav.value = state),
      onModeChange: (value) => (mode.value = value),
      onInspectChange: (item) => (inspected.value = item),
      onUnavailable: fallback,
      onLoadProgress: (value, text) => {
        if (token === generation) {
          progress.value = value;
          label.value = text;
        }
      },
    };
    const instance = new Scene(
      sceneRoot.value,
      characters.value,
      reduced.value,
      callbacks,
      gallery.value.chapters,
    );
    scene.value = instance;
    supported.value = true;
    instance.setRunning(view.value === '3d');
    await instance.ready;
    if (token === generation) progress.value = 1;
  } catch {
    if (token === generation) fallback();
  }
}
function resize() {
  void prepare();
}
async function load(refresh = false) {
  failed.value = false;
  try {
    const data = await fetchGallery(refresh);
    if (disposed) return;
    if (desktop.matches && view.value === 'archive') view.value = '3d';
    gallery.value = data;
    await nextTick();
    if (!disposed) await prepare();
  } catch {
    failed.value = true;
  }
}
onMounted(() => {
  desktop.addEventListener('change', resize);
  motion.addEventListener('change', resize);
  window.addEventListener('keydown', shortcut, true);
  void load();
});
onBeforeUnmount(() => {
  disposed = true;
  desktop.removeEventListener('change', resize);
  motion.removeEventListener('change', resize);
  window.removeEventListener('keydown', shortcut, true);
  release();
});
</script>
<template>
  <main class="gallery-page" :class="{ 'gl-live': view === '3d' }">
    <GalleryTopbar :view="view" :supported="supported" @navigate="navigate" @search="search" />
    <div v-if="!gallery || (view === '3d' && !scene)" class="gl-state" role="status">
      <template v-if="failed">
        暂时无法读取展馆资料。<button class="gl-brass" @click="load(true)">重新读取</button>
      </template><template v-else>正在翻开馆藏目录…</template>
    </div>
    <div v-show="view === '3d'" ref="sceneRoot" class="gallery-scene-root"></div>
    <template v-if="gallery">
      <template v-if="view === '3d' && scene">
        <component
          :is="mode === 'landing' ? GalleryLandingOverlay : GalleryTourHud"
          v-if="mode === 'landing' || (mode !== 'inspect' && nav)"
          :scene="scene"
          v-bind="
            mode === 'landing'
              ? { title, progress, label }
              : {
                nav: nav!,
                artifact,
                character,
                slotNumber: character ? characters.indexOf(character) + 1 : 0,
              }
          "
          v-on="mode === 'landing' ? {archive: () => navigate('archive')} : {guide: () => drawer = true, open: () => open(artifact ?? character)}"
        >
          <div class="gl-group gl-skies" role="group" aria-label="天光时刻">
            <button
              v-for="([name, icon], key) in skies"
              :key="key"
              :data-testid="'atmosphere-' + key"
              :aria-pressed="(nav?.atmosphere ?? 'sunset') === key"
              @click="scene?.setAtmosphere(key)"
            >
              <component :is="icon" :size="16" />{{ name }}
            </button>
          </div>
        </component>
        <GalleryInspectPanel
          v-if="mode === 'inspect' && inspected && nav"
          :scene="scene"
          :nav="nav"
          :item="inspected"
          :reduced="reduced"
        />
        <GalleryGuideDrawer
          v-if="drawer"
          :scene="scene"
          :characters="characters"
          :chapters="gallery.chapters"
          @close="drawer = false"
        />
      </template>
      <GalleryArchiveView
        v-else-if="view === 'archive'"
        ref="archive"
        :characters="characters"
        :chapters="gallery.chapters"
        :initial-chapter="chapter"
        :title="supported ? undefined : title"
        @character="open"
        @artifact="open"
      />
      <GalleryEditorialView
        v-else-if="view === 'story' || view === 'moments'"
        :story="view === 'story'"
        :characters="characters"
        :chapters="gallery.chapters"
        @character="open"
        @archive="navigate('archive', $event)"
      />
      <GalleryDialogs
        v-if="selection"
        :selection="selection"
        :characters="characters"
        :can-travel="supported && view === 'archive'"
        @close="selection = null"
        @travel="travel"
      />
    </template>
  </main>
</template>
<style src="../gallery/gallery-page.css"></style>
