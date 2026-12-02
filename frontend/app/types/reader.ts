import type { TtsProviderId } from './character'

export type BookFormat = 'epub' | 'pdf' | 'txt' | 'md' | 'acsm'

export interface BookMetadata {
  id: string
  title: string
  author: string
  coverBlob?: Blob
  format: BookFormat
  fileSize: number
  totalChapters: number
  createdAt: number
  lastReadAt: number
}

export interface SentenceItem {
  id: string
  order: number
  text: string
  chapterId: string
  /** 這一句是新段落的開頭時為 true */
  paraStart?: boolean
  domSelector?: string
}

export interface Chapter {
  id: string
  title: string
  order: number
  sentences: SentenceItem[]
  rawContent?: string
}

export interface ReadProgress {
  bookId: string
  chapterId: string
  sentenceIndex: number
  percentage: number
  updatedAt: number
}

export type CloudProviderPreset = Exclude<TtsProviderId, 'webspeech'>

export interface CloudSettings {
  /** 雲端 TTS 服務類型：proxy (免費 Edge / 伺服器代理) | openai | azure | elevenlabs | custom */
  provider: CloudProviderPreset
  /** true：呼叫本 App 後端的 /api/v1/tts 代理（與 provider === 'proxy' 同步保留相容） */
  useProxy: boolean
  endpoint: string
  apiKey: string
  voice: string
  /** 性別選女聲/男聲時使用的語音（留空則退回 `voice`） */
  voiceFemale: string
  voiceMale: string
  bodyTemplate: string
  extraHeaders: string
  /** OpenAI BYOK 模型（例如 gpt-4o-mini-tts / tts-1） */
  openaiModel: string
  /** Azure Neural TTS 區域（例如 eastasia / westus） */
  azureRegion: string
  /** ElevenLabs BYOK 模型（例如 eleven_multilingual_v2） */
  elevenlabsModel: string
}

export interface LlmSettings {
  /** true：透過後端 /api/v1/llm/*（使用伺服器 Key 或轉發 BYOK Header）；false：瀏覽器直連 Gemini API */
  useProxy: boolean
  /** BYOK Gemini API Key（僅存於本機瀏覽器 localStorage） */
  apiKey: string
  /** Gemini 模型名稱，預設 gemini-2.5-flash-lite */
  model: string
  /** 導演推理超時（毫秒），超過自動降級旁白避免阻塞播放 */
  timeoutMs: number
}

export interface ReaderSettings {
  ttsEngine: 'webspeech' | 'cloud'
  cloud: CloudSettings
  /** 啟用 Gemini 多角色廣播劇導演模式 */
  multiRoleEnabled: boolean
  llm: LlmSettings
  ttsRate: number
  ttsPitch: number
  /** 各性別偏好所使用的 Web Speech 語音（voiceURI 或名稱） */
  voiceMap: Record<'any' | 'female' | 'male', string>
  voiceGender: 'any' | 'female' | 'male'
  theme: 'light' | 'sepia' | 'dark'
  fontSize: number
  lineHeight: number
  fontFamily: 'sans' | 'serif' | 'kai'
  autoScroll: boolean
  /** 依每句內容調整語速/音調/停頓（問句、驚嘆、對話、段落結尾） */
  expressive: boolean
  /** Pronunciation fixes, one `原文=讀成` per line (see utils/pronounce.ts) */
  pronunciationRules: string
  /** 同時套用內建字典（utils/defaultPronunciations.ts） */
  builtinPronunciations: boolean
  /** 閱讀欄寬 */
  pageWidth: 'narrow' | 'normal' | 'wide'
}
