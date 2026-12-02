<template>
  <div class="panel fixed inset-x-0 bottom-16 z-20 mx-auto max-h-[72vh] max-w-lg space-y-3 overflow-y-auto rounded-t-xl p-4 text-sm shadow-xl">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h3 class="font-bold text-base">多角色選角工作台</h3>
        <p class="text-xs opacity-70">為每個角色指派專屬聲線，跨章節維持一致廣播劇體驗</p>
      </div>
      <label class="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
        <input v-model="store.settings.multiRoleEnabled" type="checkbox" @change="emit('tts')">
        啟用多角色
      </label>
    </div>

    <div class="flex flex-wrap gap-2">
      <button
        class="rounded-md px-3 py-1.5 text-xs font-medium transition"
        style="background: var(--accent); color: var(--accent-fg)"
        :disabled="scanning"
        @click="scanWithAi"
      >
        {{ scanning ? 'Gemini 分析前文角色中...' : '✨ AI 自動掃描角色' }}
      </button>
      <button
        class="rounded-md border px-2.5 py-1.5 text-xs"
        style="border-color: var(--border)"
        @click="adaptVoicesToProvider"
      >
        適配目前 TTS 音色 ({{ providerLabel }})
      </button>
    </div>

    <p v-if="castMessage" class="rounded p-2 text-xs" style="background: var(--bg)">{{ castMessage }}</p>
    <p v-if="castError" class="rounded bg-red-600/15 p-2 text-xs text-red-600">{{ castError }}</p>

    <!-- 角色清單 -->
    <ul class="space-y-2.5">
      <li
        v-for="ch in store.characters"
        :key="ch.id"
        class="rounded-lg border p-2.5 space-y-2"
        style="border-color: var(--border); background: var(--bg)"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="font-semibold">{{ ch.name }}</span>
              <span class="rounded px-1.5 py-0.5 text-[11px] opacity-75" style="background: var(--surface)">
                {{ genderText(ch.gender) }} · {{ ageText(ch.ageGroup) }}
              </span>
            </div>
            <p v-if="ch.personality" class="text-xs opacity-70 truncate">{{ ch.personality }}</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              class="rounded border px-2 py-0.5 text-xs"
              style="border-color: var(--border)"
              @click="preview(ch)"
            >
              ▶ 試聽
            </button>
            <button
              v-if="ch.id !== NARRATOR_ID"
              class="rounded px-1.5 py-0.5 text-xs text-red-600 hover:opacity-80"
              aria-label="刪除角色"
              @click="removeChar(ch.id)"
            >
              ✕
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label class="block text-xs">
            <span class="opacity-70">綁定聲線 ({{ providerLabel }})</span>
            <select
              v-model="ch.voiceConfig.voiceId"
              class="mt-0.5 w-full rounded border p-1 text-xs"
              @change="persistChar(ch)"
            >
              <option v-for="v in voiceOptions" :key="v.voiceId" :value="v.voiceId">{{ v.label }}</option>
              <option v-if="!voiceOptions.some(v => v.voiceId === ch.voiceConfig.voiceId)" :value="ch.voiceConfig.voiceId">
                {{ ch.voiceConfig.voiceId }}
              </option>
            </select>
          </label>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <label class="block">
              <span class="opacity-70">音高 {{ (ch.voiceConfig.defaultPitch ?? 0) >= 0 ? '+' : '' }}{{ ch.voiceConfig.defaultPitch ?? 0 }}%</span>
              <input
                v-model.number="ch.voiceConfig.defaultPitch"
                type="range" min="-20" max="20" step="2" class="mt-1 w-full"
                @change="persistChar(ch)"
              >
            </label>
            <label class="block">
              <span class="opacity-70">語速 {{ (ch.voiceConfig.defaultRate ?? 1).toFixed(2) }}x</span>
              <input
                v-model.number="ch.voiceConfig.defaultRate"
                type="range" min="0.8" max="1.2" step="0.05" class="mt-1 w-full"
                @change="persistChar(ch)"
              >
            </label>
          </div>
        </div>
      </li>
    </ul>

    <!-- 手動新增角色 -->
    <details class="rounded-lg border p-2.5" style="border-color: var(--border)">
      <summary class="cursor-pointer text-xs font-medium">＋ 手動新增角色</summary>
      <div class="mt-2 grid grid-cols-2 gap-2 text-xs">
        <input v-model="newName" placeholder="角色名稱" class="col-span-2 rounded border p-1.5">
        <select v-model="newGender" class="rounded border p-1">
          <option value="female">女</option>
          <option value="male">男</option>
          <option value="neutral">中性</option>
        </select>
        <select v-model="newAge" class="rounded border p-1">
          <option value="child">孩童</option>
          <option value="youth">青年</option>
          <option value="adult">成年</option>
          <option value="elder">長者</option>
        </select>
        <input v-model="newPersonality" placeholder="性格簡述（選填）" class="col-span-2 rounded border p-1.5">
        <button
          class="col-span-2 rounded py-1.5 font-medium"
          style="background: var(--accent); color: var(--accent-fg)"
          :disabled="!newName.trim()"
          @click="addManualCharacter"
        >
          加入角色並自動分配聲線
        </button>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useReaderStore } from '../stores/reader'
import { getVoicePool } from '../utils/voicePool'
import { castBookWithGemini } from '../utils/llmClient'
import {
  deleteBookCharacter,
  mergeDiscoveredCharacters,
  reassignVoicesForProvider,
  saveBookCharacter
} from '../utils/characterRegistry'
import {
  NARRATOR_ID,
  type BookCharacter,
  type CharacterAgeGroup,
  type CharacterGender,
  type TtsProviderId
} from '../types/character'

const emit = defineEmits<{
  tts: []
  preview: [payload: { text: string; voiceId: string; pitchPct: number; rateMul: number }]
}>()

const store = useReaderStore()
const apiBase = useRuntimeConfig().public.acsmApiBase

const scanning = ref(false)
const castMessage = ref('')
const castError = ref('')

const newName = ref('')
const newGender = ref<CharacterGender>('female')
const newAge = ref<CharacterAgeGroup>('adult')
const newPersonality = ref('')

const activeProvider = computed<TtsProviderId>(() =>
  store.settings.ttsEngine === 'cloud' ? store.settings.cloud.provider : 'proxy'
)
const providerLabel = computed(() => ({
  proxy: 'Edge 多角色',
  openai: 'OpenAI',
  azure: 'Azure Neural',
  elevenlabs: 'ElevenLabs',
  custom: '自訂',
  webspeech: '本機語音'
}[activeProvider.value]))
const voiceOptions = computed(() => getVoicePool(activeProvider.value))

const genderText = (g: CharacterGender) => ({ male: '男', female: '女', neutral: '中性' }[g])
const ageText = (a: CharacterAgeGroup) => ({ child: '孩童', youth: '青年', adult: '成年', elder: '長者' }[a])

async function persistChar(ch: BookCharacter) {
  ch.voiceConfig.provider = activeProvider.value
  await saveBookCharacter({ ...ch, voiceConfig: { ...ch.voiceConfig } })
  emit('tts')
}

async function removeChar(id: string) {
  if (!store.currentBookId || id === NARRATOR_ID) return
  await deleteBookCharacter(store.currentBookId, id)
  store.setCharacters(store.characters.filter(c => c.id !== id))
}

function preview(ch: BookCharacter) {
  const sample = ch.id === NARRATOR_ID
    ? `你好，我是本書的旁白，將為你朗讀《${store.bookTitle}》。`
    : `你好，我是${ch.name}。很高興能在這本書裡與你相遇。`
  emit('preview', {
    text: sample,
    voiceId: ch.voiceConfig.voiceId,
    pitchPct: ch.voiceConfig.defaultPitch ?? 0,
    rateMul: ch.voiceConfig.defaultRate ?? 1.0
  })
}

async function scanWithAi() {
  if (!store.currentBookId || !store.chapters.length) return
  scanning.value = true
  castError.value = ''
  castMessage.value = ''
  try {
    // 擷取前 3 章共最多 ~4500 字供 Gemini 掃描主要角色
    const sample = store.chapters
      .slice(0, 3)
      .map(c => c.sentences.map(s => s.text).join(' '))
      .join('\n\n')
      .slice(0, 4500)
    const res = await castBookWithGemini({
      apiBase,
      llm: store.settings.llm,
      sampleText: sample
    })
    const merged = await mergeDiscoveredCharacters(
      store.currentBookId,
      store.characters,
      res.characters,
      activeProvider.value
    )
    store.setCharacters(merged)
    if (res.characters.length) {
      store.settings.multiRoleEnabled = true
      if (store.settings.ttsEngine === 'webspeech') store.settings.ttsEngine = 'cloud'
      castMessage.value = `已識別 ${res.characters.length} 位主要角色並自動分配聲線（模型：${res.model}），已為你開啟多角色廣播劇模式。`
    } else {
      castMessage.value = '前段內容未偵測到明顯對話角色，將以旁白為主；後續章節遇到新角色時仍會自動配音。'
    }
  } catch (e: any) {
    castError.value = `AI 掃描失敗：${e?.message ?? String(e)}（請確認已在設定中填入 Gemini API Key 或於後端設定 GEMINI_API_KEY）`
  } finally {
    scanning.value = false
  }
}

async function adaptVoicesToProvider() {
  if (!store.currentBookId) return
  const updated = await reassignVoicesForProvider(store.currentBookId, store.characters, activeProvider.value)
  store.setCharacters(updated)
  castMessage.value = `已將全部 ${updated.length} 個角色切換為「${providerLabel.value}」聲線池。`
  emit('tts')
}

async function addManualCharacter() {
  if (!store.currentBookId || !newName.value.trim()) return
  const id = `char_${Date.now().toString(36)}`
  const merged = await mergeDiscoveredCharacters(
    store.currentBookId,
    store.characters,
    [{
      id,
      name: newName.value.trim(),
      gender: newGender.value,
      ageGroup: newAge.value,
      personality: newPersonality.value.trim()
    }],
    activeProvider.value
  )
  store.setCharacters(merged)
  newName.value = ''
  newPersonality.value = ''
}
</script>
