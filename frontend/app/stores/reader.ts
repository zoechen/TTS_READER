import { defineStore } from 'pinia'
import type { Chapter, CloudProviderPreset, ReaderSettings, SentenceItem } from '../types/reader'
import type { BookCharacter } from '../types/character'
import type { EmotionType } from '../types/script'

export type PlaybackStatus = 'IDLE' | 'LOADING' | 'PLAYING' | 'PAUSED'

const SETTINGS_KEY = 'tts-reader-settings'

export const defaultSettings = (): ReaderSettings => ({
  ttsEngine: 'webspeech',
  cloud: {
    provider: 'proxy',
    useProxy: true,
    endpoint: '',
    apiKey: '',
    voice: '',
    voiceFemale: 'zh-TW-HsiaoChenNeural',
    voiceMale: 'zh-CN-YunxiNeural',
    bodyTemplate: '{"input":{{text}},"voice":{{voice}}}',
    extraHeaders: '',
    openaiModel: 'gpt-4o-mini-tts',
    azureRegion: 'eastasia',
    elevenlabsModel: 'eleven_multilingual_v2'
  },
  multiRoleEnabled: false,
  llm: {
    useProxy: true,
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    timeoutMs: 1500
  },
  ttsRate: 1.0,
  ttsPitch: 1.0,
  voiceMap: { any: 'Shelley (中文（台灣）)', female: 'Google 國語（臺灣）', male: 'Rocko (中文（台灣）)' },
  voiceGender: 'any',
  theme: 'sepia',
  fontSize: 18,
  lineHeight: 1.8,
  fontFamily: 'serif',
  autoScroll: true,
  expressive: true,
  pronunciationRules: '',
  builtinPronunciations: true,
  pageWidth: 'normal'
})

export const useReaderStore = defineStore('reader', {
  state: () => ({
    currentBookId: null as string | null,
    bookTitle: '',
    bookAuthor: '',
    chapters: [] as Chapter[],
    chapterIndex: 0,
    sentenceIndex: 0,
    playbackStatus: 'IDLE' as PlaybackStatus,
    characters: [] as BookCharacter[],
    activeSpeakerId: null as string | null,
    activeEmotion: null as EmotionType | null,
    settings: defaultSettings()
  }),
  getters: {
    chapter(s): Chapter | null { return s.chapters[s.chapterIndex] ?? null },
    sentences(): SentenceItem[] { return this.chapter?.sentences ?? [] },
    currentSentence(): SentenceItem | null { return this.sentences[this.sentenceIndex] ?? null },
    activeSpeakerName(s): string {
      if (!s.activeSpeakerId) return ''
      return s.characters.find(c => c.id === s.activeSpeakerId)?.name ?? ''
    },
    percentage(s): number {
      if (!s.chapters.length) return 0
      const within = this.sentences.length ? this.sentenceIndex / this.sentences.length : 0
      return Math.round(((s.chapterIndex + within) / s.chapters.length) * 100)
    }
  },
  actions: {
    loadSettings() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY)
        if (raw) {
          const saved = JSON.parse(raw)
          const d = defaultSettings()
          const cloudSaved = saved.cloud ?? {}
          // 向下相容舊設定：只有舊設定真的填過自訂 endpoint 才切到 custom，否則一律預設免費 Edge 代理
          const hasCustomEndpoint = cloudSaved.useProxy === false && Boolean(String(cloudSaved.endpoint ?? '').trim())
          const inferredProvider: CloudProviderPreset =
            cloudSaved.provider || (hasCustomEndpoint ? 'custom' : 'proxy')
          const llmSaved = { ...d.llm, ...(saved.llm ?? {}) }
          if (llmSaved.model === 'gemini-2.5-flash-lite') llmSaved.model = 'gemini-3.5-flash-lite'
          this.settings = {
            ...d,
            ...saved,
            cloud: {
              ...d.cloud,
              ...cloudSaved,
              provider: inferredProvider,
              useProxy: inferredProvider === 'proxy'
            },
            llm: llmSaved,
            voiceMap: { ...d.voiceMap, ...(saved.voiceMap ?? {}) }
          }
        }
      } catch { /* ignore */ }
    },
    saveSettings() {
      try {
        this.settings.cloud.useProxy = this.settings.cloud.provider === 'proxy'
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings))
      } catch { /* ignore */ }
    },
    openBook(id: string, title: string, author: string, chapters: Chapter[], chapterIndex = 0, sentenceIndex = 0) {
      this.currentBookId = id
      this.bookTitle = title
      this.bookAuthor = author
      this.chapters = chapters
      this.playbackStatus = 'IDLE'
      this.activeSpeakerId = null
      this.activeEmotion = null
      this.setPosition(chapterIndex, sentenceIndex)
    },
    setCharacters(list: BookCharacter[]) {
      this.characters = list
    },
    setActiveSpeaker(speakerId: string | null, emotion: EmotionType | null = null) {
      this.activeSpeakerId = speakerId
      this.activeEmotion = emotion
    },
    setPosition(chapterIndex: number, sentenceIndex = 0) {
      const ci = Math.min(Math.max(chapterIndex, 0), Math.max(this.chapters.length - 1, 0))
      this.chapterIndex = ci
      const len = this.chapters[ci]?.sentences.length ?? 0
      this.sentenceIndex = Math.min(Math.max(sentenceIndex, 0), Math.max(len - 1, 0))
    },
    setPlaybackStatus(status: PlaybackStatus) {
      this.playbackStatus = status
      if (status === 'IDLE') {
        this.activeSpeakerId = null
        this.activeEmotion = null
      }
    },
    /** 前進一句，可跨章節。到全書結尾時回傳 false。 */
    next(): boolean {
      if (this.sentenceIndex < this.sentences.length - 1) { this.sentenceIndex++; return true }
      for (let c = this.chapterIndex + 1; c < this.chapters.length; c++) {
        if (this.chapters[c]!.sentences.length) { this.setPosition(c, 0); return true }
      }
      return false
    },
    prev(): boolean {
      if (this.sentenceIndex > 0) { this.sentenceIndex--; return true }
      for (let c = this.chapterIndex - 1; c >= 0; c--) {
        const n = this.chapters[c]!.sentences.length
        if (n) { this.setPosition(c, n - 1); return true }
      }
      return false
    }
  }
})
