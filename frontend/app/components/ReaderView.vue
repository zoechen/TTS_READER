<template>
  <article
    class="reader-text mx-auto px-6 pb-40 transition-[padding] duration-200"
    :class="headerVisible ? 'pt-20' : 'pt-10'"
    :style="{ maxWidth: widths[store.settings.pageWidth], fontSize: store.settings.fontSize + 'px', lineHeight: store.settings.lineHeight, fontFamily }"
    @click="onArticleClick"
  >
    <div
      v-if="store.activeSpeakerName && store.playbackStatus === 'PLAYING'"
      class="sticky z-10 mb-4 flex justify-center pointer-events-none transition-[top] duration-200"
      :class="headerVisible ? 'top-16' : 'top-3'"
    >
      <span class="rounded-full px-3 py-1 text-xs font-medium shadow-sm" style="background: var(--surface); border: 1px solid var(--border)">
        🎙 {{ store.activeSpeakerName }}<template v-if="emotionLabel"> · {{ emotionLabel }}</template>
      </span>
    </div>
    <h2 class="mb-8 text-center text-2xl font-bold leading-snug">{{ store.chapter?.title }}</h2>
    <p v-for="(para, pi) in paragraphs" :key="pi" class="para">
      <template v-for="x in para" :key="x.s.id">
        <span
          :id="x.s.id"
          class="sentence"
          :class="{ 'reading-active-sentence': x.i === store.sentenceIndex }"
          @click.stop="emit('seek', x.i)"
        >{{ x.s.text }}</span>{{ ' ' }}
      </template>
    </p>
  </article>
</template>

<script setup lang="ts">
import { computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import type { SentenceItem } from '../types/reader'
import { useReaderStore } from '../stores/reader'

withDefaults(defineProps<{ headerVisible?: boolean }>(), { headerVisible: true })
const emit = defineEmits<{ seek: [index: number]; toggleChrome: [] }>()
const store = useReaderStore()

function onArticleClick() {
  // 若使用者正在反白選取文字，不觸發收合/展開
  if (window.getSelection()?.toString().trim()) return
  emit('toggleChrome')
}

const EMOTION_LABELS: Record<string, string> = {
  sad: '低沉',
  angry: '激昂',
  excited: '興奮',
  whisper: '低語',
  nervous: '緊張',
  sarcastic: '諷刺',
  tender: '溫柔'
}
const emotionLabel = computed(() => (store.activeEmotion ? EMOTION_LABELS[store.activeEmotion] ?? '' : ''))

const paragraphs = computed(() => {
  const out: { s: SentenceItem, i: number }[][] = []
  store.sentences.forEach((s, i) => {
    if (!out.length || s.paraStart) out.push([])
    out[out.length - 1]!.push({ s, i })
  })
  return out
})
const widths = { narrow: '36rem', normal: '46rem', wide: '60rem' }
const fontFamily = computed(() => ({
  serif: 'Georgia, "Noto Serif TC", "Songti TC", serif',
  sans: 'system-ui, "Noto Sans TC", "PingFang TC", sans-serif',
  kai: '"Kaiti TC", "BiauKai", "DFKai-SB", serif'
}[store.settings.fontFamily]))

// 捲動鎖定：手動捲動後 4 秒內暫停自動捲動
let lockedUntil = 0
const lock = () => { lockedUntil = Date.now() + 4000 }
const events = ['wheel', 'touchmove', 'keydown'] as const
onMounted(() => events.forEach(e => window.addEventListener(e, lock, { passive: true })))
onBeforeUnmount(() => events.forEach(e => window.removeEventListener(e, lock)))

async function scrollToActive() {
  await nextTick()
  const s = store.currentSentence
  if (!s) return
  document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

watch(() => [store.chapterIndex, store.sentenceIndex], () => {
  if (store.settings.autoScroll && Date.now() >= lockedUntil) scrollToActive()
})
// 跳章節或開啟書籍時一律捲動
watch(() => store.chapterIndex, () => { lockedUntil = 0; scrollToActive() })
</script>
