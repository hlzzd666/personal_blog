<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { ArrowLeft, ArrowRight, X } from 'lucide-vue-next';
import GalleryPortrait from '../GalleryPortrait.vue';
import { artifacts, type MuseumArtifact } from '../../gallery/artifacts';
import type { GalleryCharacter } from '../../api/gallery';
const props = defineProps<{
  characters: GalleryCharacter[];
  selection: GalleryCharacter | MuseumArtifact;
  canTravel: boolean;
}>();
defineEmits<{ close: []; travel: [id: number] }>();
const dialog = ref<HTMLDialogElement>();
const index = ref('epithet' in props.selection ? props.characters.indexOf(props.selection) : -1);
const character = computed(() => props.characters[index.value]);
const artifact = computed(() => ('features' in props.selection ? props.selection : null));
function turn(delta: number) {
  index.value = (index.value + props.characters.length + delta) % props.characters.length;
  dialog.value?.scrollTo(0, 0);
}
onMounted(() => dialog.value?.showModal());
</script>
<template>
  <dialog
    ref="dialog"
    role="dialog"
    class="gl-paper"
    :data-testid="character ? 'character-dialog' : 'artifact-dialog'"
    :aria-labelledby="character ? 'character-title' : 'artifact-title'"
    @close="$emit('close')"
    @click.self="dialog?.close()"
  >
    <div>
      <button class="gl-close" aria-label="关闭" autofocus @click="dialog?.close()"><X /></button>
      <article v-if="character" class="gl-record">
        <div class="gl-frame"><GalleryPortrait :character="character" :record-number="index + 1" /></div>
        <div>
          <small>GL · {{ String(index + 1).padStart(3, '0') }}</small>
          <h2 id="character-title" aria-live="polite">{{ character.name }}</h2>
          <em>{{ [character.epithet, character.faction].filter(Boolean).join(' / ') }}</em>
          <dl>
            <div>
              <dt>悬赏金</dt>
              <dd>{{ character.bounty || '未公开' }}</dd>
            </div>
            <div>
              <dt>能力档案</dt>
              <dd>{{ character.ability || '未公开' }}</dd>
            </div>
          </dl>
          <p>{{ character.description || '人物履历正在整理。' }}</p>
          <blockquote v-if="character.quote">“{{ character.quote }}”</blockquote>
          <button
            v-if="canTravel && index < 40"
            class="gl-travel"
            @click="$emit('travel', character.id)"
          >
            前往 3D 长廊观赏<ArrowRight :size="16" />
          </button>
          <div v-if="characters.length > 1" class="gl-between">
            <button @click="turn(-1)"><ArrowLeft :size="16" />上一份</button><button @click="turn(1)">下一份<ArrowRight :size="16" /></button>
          </div>
        </div>
      </article>
      <article v-else-if="artifact">
        <small>OBJECT · 0{{ artifacts.indexOf(artifact) + 1 }}</small>
        <h2 id="artifact-title">{{ artifact.title }}</h2>
        <em>{{ artifact.subtitle }}</em>
        <p>{{ artifact.description }}</p>
        <ul>
          <li v-for="feature in artifact.features" :key="feature">{{ feature }}</li>
        </ul>
        <a :href="artifact.source" target="_blank" rel="noreferrer">查看设定参考</a>
      </article>
    </div>
  </dialog>
</template>
