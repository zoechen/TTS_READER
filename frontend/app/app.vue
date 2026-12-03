<template>
  <div class="app-root min-h-screen transition-colors" :data-theme="store.settings.theme"
       @dragover.prevent @drop.prevent="onDrop">
    <!-- Library / empty state -->
    <main v-if="!store.chapters.length" class="mx-auto max-w-2xl p-8">
      <h1 class="mb-2 text-3xl font-bold">Web Audio Reader</h1>
      <p class="mb-6 opacity-70">拖入或選擇 .acsm / .epub / .pdf / .txt / .md 檔案，一鍵升級多角色有聲書</p>
      <label class="flex h-40 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed">
        <input type="file" class="hidden" accept=".acsm,.epub,.pdf,.txt,.md" @change="onPick">
        <span>{{ lib.status.value || '點擊或拖放檔案到此' }}</span>
      </label>
      <p v-if="lib.error.value" class="mt-3 text-red-600">{{ lib.error.value }}</p>
      <ul class="mt-8 space-y-2">
        <li v-for="b in lib.books.value" :key="b.id" class="flex items-center justify-between rounded border p-3">
          <button class="text-left" @click="lib.openSaved(b.id)">
            <div class="font-semibold">{{ b.title }}</div>
            <div class="text-xs opacity-60">{{ b.author }} · {{ b.format }}</div>
          </button>
          <span class="flex items-center gap-3">
            <button class="text-xs opacity-70 hover:opacity-100" @click="lib.download(b.id)">下載</button>
            <button class="text-xs text-red-600" @click="lib.remove(b.id)">刪除</button>
          </span>
        </li>
      </ul>
    </main>

    <!-- Reader -->
    <template v-else>
      <!-- Header 收合時保留最頂端 3px 進度條，展開按鈕靠右上角不遮擋正文 -->
      <div v-if="!showHeader" class="fixed inset-x-0 top-0 z-20 pointer-events-none">
        <div class="progress"><div class="progress-fill" :style="{ width: store.percentage + '%' }" /></div>
        <button
          class="chrome-tab pointer-events-auto fixed top-2 right-2.5 rounded-full px-2.5 py-1 text-xs shadow-sm"
          aria-label="展開頂部工具列"
          title="展開頂部工具列 (H)"
          @click="showHeader = true"
        >
          ⌄ {{ store.percentage }}%
        </button>
      </div>

      <header
        class="ui-bar fixed inset-x-0 top-0 z-20 border-b"
        :class="{ 'ui-bar-top-hidden': !showHeader }"
        :aria-hidden="!showHeader"
      >
        <div class="mx-auto flex max-w-3xl items-center gap-1.5 px-3 py-2">
          <button class="ui-btn" aria-label="返回書庫" @click="closeBook">‹ 書庫</button>
          <div class="min-w-0 flex-1 text-center">
            <div class="truncate text-xs opacity-60">{{ store.bookTitle }}</div>
            <select class="ui-select max-w-full truncate text-sm font-medium" :value="store.chapterIndex"
                    aria-label="章節" @change="jumpChapter(+($event.target as HTMLSelectElement).value)">
              <option v-for="(c, i) in store.chapters" :key="c.id" :value="i">{{ c.title }}</option>
            </select>
          </div>
          <span class="w-9 text-right text-xs tabular-nums opacity-70">{{ store.percentage }}%</span>
          <button
            class="ui-btn text-xs"
            aria-label="收合頂部工具列"
            title="收合頂部工具列 (H 切換全部)"
            @click="showHeader = false"
          >
            ⌃
          </button>
        </div>
        <div class="progress"><div class="progress-fill" :style="{ width: store.percentage + '%' }" /></div>
      </header>

      <ReaderView
        :header-visible="showHeader"
        @seek="i => reader.seekTo(i)"
        @toggle-chrome="toggleAllChrome"
      />

      <template v-if="showSettings">
        <div class="fixed inset-0 z-10" @click="showSettings = false" />
        <SettingsPanel :voices="reader.voices.value" @tts="reader.refresh" />
      </template>

      <template v-if="showCast">
        <div class="fixed inset-0 z-10" @click="showCast = false" />
        <CharacterCastPanel
          @tts="reader.refresh"
          @preview="p => reader.previewVoice(p.text, p.voiceId, p.pitchPct, p.rateMul)"
        />
      </template>

      <!-- Footer 收合時置於右下角邊緣（不擋中央正文），含快捷播放/暫停與展開 -->
      <div
        v-if="!showFooter"
        class="chrome-tab fixed right-2.5 bottom-3 z-20 flex items-center gap-1 rounded-full px-2 py-1 shadow-sm"
      >
        <button
          class="rounded-full px-1.5 py-0.5 text-xs font-medium"
          :aria-label="store.playbackStatus === 'PLAYING' ? '暫停' : '播放'"
          :title="store.playbackStatus === 'PLAYING' ? '暫停' : '播放'"
          @click="reader.toggle()"
        >
          {{ store.playbackStatus === 'PLAYING' ? '❚❚' : '▶' }}
        </button>
        <span class="opacity-30">|</span>
        <button
          class="rounded-full px-1.5 py-0.5 text-xs"
          aria-label="展開底部控制列"
          title="展開底部控制列 (H)"
          @click="showFooter = true"
        >
          ⌃
        </button>
      </div>

      <footer
        class="ui-bar fixed inset-x-0 bottom-0 z-20 border-t"
        :class="{ 'ui-bar-bottom-hidden': !showFooter }"
        :aria-hidden="!showFooter"
      >
        <div class="mx-auto flex max-w-md items-center justify-center gap-1 p-2">
          <button class="ui-btn" aria-label="上一章" :disabled="store.chapterIndex === 0" @click="jumpChapter(store.chapterIndex - 1)">⏮︎</button>
          <button class="ui-btn text-lg" aria-label="上一句" @click="reader.prev()">◀</button>
          <button class="play-btn" :aria-label="store.playbackStatus === 'PLAYING' ? '暫停' : '播放'" @click="reader.toggle()">
            {{ store.playbackStatus === 'PLAYING' ? '❚❚' : '▶' }}
          </button>
          <button class="ui-btn text-lg" aria-label="下一句" @click="reader.next()">▶</button>
          <button class="ui-btn" aria-label="下一章" :disabled="store.chapterIndex >= store.chapters.length - 1" @click="jumpChapter(store.chapterIndex + 1)">⏭︎</button>
          <button
            class="ui-btn ml-1"
            :class="{ 'ui-btn-on': showCast || store.settings.multiRoleEnabled }"
            aria-label="角色選角"
            title="多角色選角工作台"
            @click="toggleCast"
          >
            🎭
          </button>
          <button class="ui-btn" :class="{ 'ui-btn-on': showSettings }" aria-label="設定" @click="toggleSettings">Aa</button>
          <button
            class="ui-btn text-xs"
            aria-label="收合底部控制列"
            title="收合底部控制列 (H 切換全部)"
            @click="collapseFooter"
          >
            ⌄
          </button>
        </div>
      </footer>

      <p v-if="reader.fallbackNotice.value"
         class="fixed inset-x-0 z-30 bg-amber-600/95 p-1.5 text-center text-xs text-white transition-[top] duration-200"
         :class="showHeader ? 'top-14' : 'top-1'">
        {{ reader.fallbackNotice.value }}
      </p>
      <p v-if="reader.lastError.value || (!reader.supported && store.settings.ttsEngine === 'webspeech')"
         class="fixed inset-x-0 z-30 bg-red-600 p-2 text-center text-sm text-white transition-[top] duration-200"
         :class="showHeader ? 'top-16' : 'top-2'">
        {{ reader.lastError.value || '此瀏覽器不支援 Web Speech API，請改用雲端 TTS' }}
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useReaderStore } from './stores/reader'
import { useSpeechReader } from './composables/useSpeechReader'
import { useDeviceControls } from './composables/useDeviceControls'
import { useLibrary } from './composables/useLibrary'

const store = useReaderStore()
const reader = useSpeechReader()
const lib = useLibrary()
const showSettings = ref(false)
const showCast = ref(false)
const showHeader = ref(true)
const showFooter = ref(true)

function toggleSettings() {
  showSettings.value = !showSettings.value
  if (showSettings.value) {
    showCast.value = false
    showFooter.value = true
  }
}
function toggleCast() {
  showCast.value = !showCast.value
  if (showCast.value) {
    showSettings.value = false
    showFooter.value = true
  }
}
function collapseFooter() {
  showFooter.value = false
  showSettings.value = false
  showCast.value = false
}
function toggleAllChrome() {
  if (showSettings.value || showCast.value) {
    showSettings.value = false
    showCast.value = false
    return
  }
  const anyVisible = showHeader.value || showFooter.value
  showHeader.value = !anyVisible
  showFooter.value = !anyVisible
}

function onKeydown(e: KeyboardEvent) {
  if (!store.chapters.length) return
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.key === 'h' || e.key === 'H') {
    toggleAllChrome()
  } else if (e.key === 'Escape') {
    if (showSettings.value || showCast.value) {
      showSettings.value = false
      showCast.value = false
    } else if (showHeader.value || showFooter.value) {
      showHeader.value = false
      showFooter.value = false
    }
  }
}

function onPick(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (f) lib.importFile(f)
}
function onDrop(e: DragEvent) {
  const f = e.dataTransfer?.files?.[0]
  if (f) lib.importFile(f)
}
function jumpChapter(i: number) {
  reader.stop()
  store.setPosition(i, 0)
}
async function closeBook() {
  reader.stop()
  await lib.saveProgress()
  showSettings.value = false
  showCast.value = false
  showHeader.value = true
  showFooter.value = true
  store.chapters = []
  store.currentBookId = null
  store.setCharacters([])
}

onMounted(() => {
  store.loadSettings()
  lib.refresh()
  window.addEventListener('keydown', onKeydown)
  useDeviceControls({
    play: reader.play,
    pause: reader.pause,
    stop: reader.stop,
    next: reader.next,
    prev: reader.prev
  })
  // PWA Service Worker 註冊（離線殼層快取）
  if (import.meta.client && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

watch(() => store.settings, () => store.saveSettings(), { deep: true })

// 儲存閱讀進度（防抖）
let t: ReturnType<typeof setTimeout> | undefined
watch(() => [store.chapterIndex, store.sentenceIndex], () => {
  clearTimeout(t)
  t = setTimeout(() => lib.saveProgress(), 800)
})
</script>
