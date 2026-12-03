<template>
  <div class="panel fixed inset-x-0 bottom-16 z-20 mx-auto max-h-[72vh] max-w-md space-y-3 overflow-y-auto rounded-t-xl p-4 text-sm shadow-xl">
    <!-- 1. 語音引擎與 BYOK -->
    <label class="block">語音引擎
      <select v-model="s.ttsEngine" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
        <option value="webspeech">瀏覽器內建 (Web Speech · 離線免費)</option>
        <option value="cloud">雲端神經語音 (Edge 多角色 / OpenAI / Azure / ElevenLabs)</option>
      </select>
    </label>

    <fieldset v-if="s.ttsEngine === 'cloud'" class="space-y-2 rounded border p-2.5" style="border-color: var(--border)">
      <label class="block">雲端 TTS 服務商（支援 BYOK）
        <select v-model="s.cloud.provider" class="mt-0.5 w-full rounded border p-1" @change="onProviderChange">
          <option value="proxy">免費 Edge-TTS 多角色（透過本 App 後端代理）</option>
          <option value="openai">OpenAI TTS（BYOK · 支援情感指令）</option>
          <option value="azure">Azure Neural TTS（BYOK · 支援 SSML 情緒）</option>
          <option value="elevenlabs">ElevenLabs（BYOK · 高擬真多語）</option>
          <option value="custom">自訂 HTTP 端點（進階範本）</option>
        </select>
      </label>

      <template v-if="s.cloud.provider === 'proxy'">
        <div class="rounded p-2 text-xs space-y-1" style="background: var(--bg)">
          <div class="flex items-center justify-between gap-2">
            <span class="opacity-75">後端代理：<code>{{ apiBase }}</code></span>
            <button class="rounded border px-1.5 py-0.5 text-[11px]" style="border-color: var(--border)" @click="checkBackend">
              測試連線
            </button>
          </div>
          <p v-if="backendStatus" class="text-[11px] opacity-85">{{ backendStatus }}</p>
        </div>
      </template>

      <template v-else-if="s.cloud.provider === 'openai'">
        <label class="block text-xs">OpenAI API Key（僅存於本機瀏覽器）
          <input v-model="s.cloud.apiKey" type="password" placeholder="sk-..." autocomplete="off" class="mt-0.5 w-full rounded border p-1">
        </label>
        <label class="block text-xs">模型
          <select v-model="s.cloud.openaiModel" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
            <option value="gpt-4o-mini-tts">gpt-4o-mini-tts（支援情緒指令）</option>
            <option value="tts-1">tts-1（低延遲）</option>
            <option value="tts-1-hd">tts-1-hd（高音質）</option>
          </select>
        </label>
      </template>

      <template v-else-if="s.cloud.provider === 'azure'">
        <label class="block text-xs">Azure Speech Subscription Key（僅存於本機）
          <input v-model="s.cloud.apiKey" type="password" autocomplete="off" class="mt-0.5 w-full rounded border p-1">
        </label>
        <label class="block text-xs">Azure 區域（Region）
          <input v-model="s.cloud.azureRegion" placeholder="eastasia" class="mt-0.5 w-full rounded border p-1">
        </label>
      </template>

      <template v-else-if="s.cloud.provider === 'elevenlabs'">
        <label class="block text-xs">ElevenLabs API Key（僅存於本機）
          <input v-model="s.cloud.apiKey" type="password" autocomplete="off" class="mt-0.5 w-full rounded border p-1">
        </label>
        <label class="block text-xs">模型 ID
          <input v-model="s.cloud.elevenlabsModel" placeholder="eleven_multilingual_v2" class="mt-0.5 w-full rounded border p-1">
        </label>
      </template>

      <template v-else-if="s.cloud.provider === 'custom'">
        <label class="block text-xs">端點 URL (POST，回傳音訊)
          <input v-model="s.cloud.endpoint" type="url" placeholder="https://..." class="mt-0.5 w-full rounded border p-1">
        </label>
        <label class="block text-xs">API Key (以 Bearer 傳送，僅存於本機)
          <input v-model="s.cloud.apiKey" type="password" autocomplete="off" class="mt-0.5 w-full rounded border p-1">
        </label>
        <label class="block text-xs">請求內容模板 (JSON，可用 <code v-pre>{{text}} {{voice}} {{rate}} {{pitch}}</code>)
          <textarea v-model="s.cloud.bodyTemplate" rows="2" class="mt-0.5 w-full rounded border p-1 font-mono text-xs" />
        </label>
        <label class="block text-xs">額外 Header (JSON，選填)
          <input v-model="s.cloud.extraHeaders" placeholder='{"x-api-key":"..."}' class="mt-0.5 w-full rounded border p-1 font-mono text-xs">
        </label>
      </template>

      <label class="block text-xs">預設語音名稱 / ID (留空則依服務商預設)
        <input v-model="s.cloud.voice" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
      </label>
      <div class="grid grid-cols-2 gap-2 text-xs">
        <label class="block">女聲語音 ID
          <input v-model="s.cloud.voiceFemale" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
        </label>
        <label class="block">男聲語音 ID
          <input v-model="s.cloud.voiceMale" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
        </label>
      </div>
    </fieldset>

    <!-- 2. 多角色廣播劇（Gemini 導演） -->
    <details class="rounded border p-2.5" style="border-color: var(--border)" :open="s.multiRoleEnabled">
      <summary class="cursor-pointer font-medium">🎭 多角色廣播劇（Gemini 導演）</summary>
      <div class="mt-2 space-y-2 text-xs">
        <label class="flex items-center gap-2">
          <input v-model="s.multiRoleEnabled" type="checkbox" @change="emit('tts')">
          啟用 3+1 滑動視窗多角色演繹（自動辨識對話角色與情緒）
        </label>
        <label class="flex items-center gap-2">
          <input v-model="s.llm.useProxy" type="checkbox">
          透過後端代理（未填 Key 時用伺服器端 GEMINI_API_KEY）
        </label>
        <label class="block">Gemini API Key（BYOK，僅存本機瀏覽器）
          <input v-model="s.llm.apiKey" type="password" placeholder="AIza..." autocomplete="off" class="mt-0.5 w-full rounded border p-1">
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="block">模型
            <select v-model="s.llm.model" class="mt-0.5 w-full rounded border p-1">
              <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite（預設最省）</option>
              <option value="gemini-3.5-flash">gemini-3.5-flash（高精準）</option>
              <option value="gemini-2.5-flash">gemini-2.5-flash</option>
            </select>
          </label>
          <label class="block">超時降級 {{ s.llm.timeoutMs }}ms
            <input v-model.number="s.llm.timeoutMs" type="range" min="800" max="5000" step="100" class="mt-1.5 w-full">
          </label>
        </div>
      </div>
    </details>

    <!-- 3. 聲音與語氣 -->
    <label class="block">聲音性別（單聲線模式）
      <select v-model="s.voiceGender" class="mt-0.5 w-full rounded border p-1" @change="emit('tts')">
        <option value="any">不限</option><option value="female">女聲</option><option value="male">男聲</option>
      </select>
    </label>
    <label class="flex items-center gap-2"><input v-model="s.expressive" type="checkbox" @change="emit('tts')"> 情感語調（依問句、驚嘆、對話調整語氣與停頓）</label>

    <!-- 4. 發音修正 -->
    <details class="rounded border p-2" style="border-color: var(--border)">
      <summary class="cursor-pointer">發音修正（破音字）</summary>
      <p class="mt-2 text-xs opacity-70">每行一條：<code>原文=讀成</code>。朗讀時把原文換成較容易讀對的同音字，畫面上的文字不變。<code>#</code> 開頭為註解，越長的詞優先套用。不確定讀音時可到<a href="https://www.moedict.tw/" target="_blank" rel="noopener" class="underline">萌典</a>查詢該詞的注音。</p>
      <label class="mt-2 flex items-center gap-2"><input v-model="s.builtinPronunciations" type="checkbox" @change="emit('tts')"> 使用內建字典（收錄「行」「長」「了」「著」）</label>
      <textarea v-model="s.pronunciationRules" rows="5" spellcheck="false" class="mt-2 w-full rounded border p-1 font-mono text-xs"
                placeholder="# 例：&#10;某詞=同音字詞" @change="emit('tts')" />
    </details>

    <!-- 5. 語速 / 音調 / Web Speech 語音 -->
    <label class="block">語速 {{ s.ttsRate.toFixed(1) }}x
      <input v-model.number="s.ttsRate" type="range" min="0.5" max="2.5" step="0.1" class="w-full" @change="emit('tts')">
    </label>
    <label v-if="s.ttsEngine === 'webspeech'" class="block">音調 {{ s.ttsPitch.toFixed(1) }}
      <input v-model.number="s.ttsPitch" type="range" min="0.8" max="1.2" step="0.1" class="w-full" @change="emit('tts')">
    </label>
    <label v-if="s.ttsEngine === 'webspeech'" class="block">語音（{{ genderLabel }}專用，各性別可分別指定）
      <select v-model="s.voiceMap[s.voiceGender]" class="w-full rounded border p-1" @change="emit('tts')">
        <option value="">預設 (zh-TW 優先)</option>
        <option v-for="v in shownVoices" :key="v.voiceURI" :value="v.voiceURI">{{ v.name }} ({{ v.lang }})</option>
      </select>
    </label>

    <!-- 6. 離線音訊快取 -->
    <details class="rounded border p-2" style="border-color: var(--border)" @toggle="refreshCacheStats">
      <summary class="cursor-pointer">💾 離線音訊快取（IndexedDB）</summary>
      <div class="mt-2 space-y-2 text-xs">
        <p class="opacity-80">已快取 {{ cacheStats.count }} 段音訊（{{ formatMb(cacheStats.totalBytes) }}），重聽或離線時 0 API 消耗。</p>
        <div class="flex gap-2">
          <button v-if="store.currentBookId" class="rounded border px-2 py-1" style="border-color: var(--border)" @click="clearCurrentBookCache">
            清除本書快取
          </button>
          <button class="rounded border px-2 py-1 text-red-600" style="border-color: var(--border)" @click="clearAllCache">
            清除全部快取
          </button>
        </div>
      </div>
    </details>

    <!-- 7. 外觀與排版 -->
    <div class="space-y-1">主題
      <div class="flex gap-2">
        <button v-for="t in themes" :key="t.v" class="swatch" :class="{ on: s.theme === t.v }"
                :style="{ background: t.bg, color: t.fg }" @click="s.theme = t.v">{{ t.label }}</button>
      </div>
    </div>
    <label class="block">字級 {{ s.fontSize }}px
      <input v-model.number="s.fontSize" type="range" min="14" max="28" step="1" class="w-full">
    </label>
    <label class="block">行距 {{ s.lineHeight.toFixed(1) }}
      <input v-model.number="s.lineHeight" type="range" min="1.5" max="2.2" step="0.1" class="w-full">
    </label>
    <div class="space-y-1">字體
      <div class="seg">
        <button v-for="o in fonts" :key="o.v" :class="{ on: s.fontFamily === o.v }" @click="s.fontFamily = o.v">{{ o.label }}</button>
      </div>
    </div>
    <div class="space-y-1">邊距
      <div class="seg">
        <button v-for="o in widths" :key="o.v" :class="{ on: s.pageWidth === o.v }" @click="s.pageWidth = o.v">{{ o.label }}</button>
      </div>
    </div>
    <label class="flex items-center gap-2"><input v-model="s.autoScroll" type="checkbox"> 自動捲動</label>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useReaderStore } from '../stores/reader'
import { audioCache } from '../utils/audioCache'

const themes = [
  { v: 'light', label: '明亮', bg: 'rgb(241, 241, 241)', fg: 'rgb(64, 64, 64)' },
  { v: 'sepia', label: '護眼', bg: '#fbf0d9', fg: '#5f4b32' },
  { v: 'dark', label: '深色', bg: '#111827', fg: '#e5e7eb' }
] as const
const fonts = [{ v: 'serif', label: '襯線' }, { v: 'sans', label: '黑體' }, { v: 'kai', label: '楷體' }] as const
const widths = [{ v: 'wide', label: '窄邊距' }, { v: 'normal', label: '標準' }, { v: 'narrow', label: '寬邊距' }] as const
const props = defineProps<{ voices: readonly SpeechSynthesisVoice[] }>()
const emit = defineEmits<{ tts: [] }>()
const store = useReaderStore()
const apiBase = useRuntimeConfig().public.acsmApiBase
const s = computed(() => store.settings)
const genderLabel = computed(() => ({ any: '不限', female: '女聲', male: '男聲' }[s.value.voiceGender]))
const shownVoices = computed(() =>
  [...props.voices].sort((a, b) => Number(b.lang.startsWith('zh')) - Number(a.lang.startsWith('zh'))))

const cacheStats = ref({ count: 0, totalBytes: 0 })
const backendStatus = ref('')

async function checkBackend() {
  backendStatus.value = '連線檢查中...'
  try {
    const [ttsRes, llmRes] = await Promise.all([
      fetch(`${apiBase}/api/v1/tts/config`).then(r => r.json()),
      fetch(`${apiBase}/api/v1/llm/config`).then(r => r.json())
    ])
    const ttsText = ttsRes?.enabled ? `TTS 正常 (${ttsRes.provider})` : 'TTS 未設定'
    const llmText = llmRes?.enabled ? `Gemini 已就緒 (${llmRes.defaultModel})` : 'Gemini 請填下方 BYOK Key'
    backendStatus.value = `✓ ${ttsText} · ${llmText}`
  } catch {
    backendStatus.value = `✕ 無法連線至 ${apiBase}（請確認 Docker 後端已啟動）`
  }
}

const PROVIDER_DEFAULT_VOICES = {
  proxy: { female: 'zh-TW-HsiaoChenNeural', male: 'zh-CN-YunxiNeural' },
  azure: { female: 'zh-TW-HsiaoChenNeural', male: 'zh-CN-YunxiNeural' },
  openai: { female: 'nova', male: 'onyx' },
  elevenlabs: { female: 'EXAVITQu4vr4xnSDxMaL', male: 'TxGEqnHWrfWFTfGW9XjX' },
  custom: { female: '', male: '' }
} as const

function onProviderChange() {
  const p = s.value.cloud.provider
  s.value.cloud.useProxy = p === 'proxy'
  // 切換服務商時自動重設為對應合法聲線，避免把 Edge 語音名稱送給 OpenAI/ElevenLabs 導致 HTTP 400
  const defaults = PROVIDER_DEFAULT_VOICES[p]
  s.value.cloud.voice = ''
  s.value.cloud.voiceFemale = defaults.female
  s.value.cloud.voiceMale = defaults.male
  if (p === 'proxy') checkBackend()
  emit('tts')
}

async function refreshCacheStats() {
  cacheStats.value = await audioCache.stats()
}

async function clearCurrentBookCache() {
  if (!store.currentBookId) return
  await audioCache.clearBook(store.currentBookId)
  await refreshCacheStats()
}

async function clearAllCache() {
  await audioCache.clearAll()
  await refreshCacheStats()
}

function formatMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

onMounted(() => {
  refreshCacheStats()
  if (s.value.ttsEngine === 'cloud' && s.value.cloud.provider === 'proxy') checkBackend()
})
</script>
