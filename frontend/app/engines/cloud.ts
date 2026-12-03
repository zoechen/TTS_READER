import type { SpeakHandlers, SpeakOptions, TTSEngine } from './types'
import { buildTtsRequest, isTtsConfigSupported, renderBody, type TtsRequestConfig } from './ttsProviders'
import { WebAudioPlayer, type GaplessAudioPlayer } from './webAudioPlayer'
import { ConcurrencyPool } from '../utils/concurrencyPool'
import { audioCache, buildAudioCacheKey, type AudioCacheStore } from '../utils/audioCache'
import type { CloudProviderPreset } from '../types/reader'

export { renderBody }

export interface CloudTtsConfig {
  /** 雲端 TTS 服務類型（未填預設 custom，向下相容） */
  provider?: CloudProviderPreset
  /** TTS HTTP 端點的完整 URL，回傳音訊位元組（mp3/wav/ogg） */
  endpoint: string
  /** 非空時以 Authorization / Provider Key Header 送出 */
  apiKey: string
  /** JSON 請求 body 範本，含 {{text}}、{{voice}}、{{rate}}、{{pitch}} 佔位符 */
  bodyTemplate: string
  /** 額外標頭，JSON 物件字串，例如 {"x-api-key":"..."}（選填） */
  extraHeaders: string
  openaiModel?: string
  azureRegion?: string
  elevenlabsModel?: string
}

export const defaultCloudConfig = (): CloudTtsConfig => ({
  provider: 'custom',
  endpoint: '',
  apiKey: '',
  bodyTemplate: '{"input":{{text}},"voice":{{voice}}}',
  extraHeaders: '',
  openaiModel: 'gpt-4o-mini-tts',
  azureRegion: 'eastasia',
  elevenlabsModel: 'eleven_multilingual_v2'
})

export interface CloudDeps {
  fetch: typeof fetch
  createAudio: () => HTMLAudioElement
  createObjectURL: (b: Blob) => string
  revokeObjectURL: (u: string) => void
  /** 可選：Web Audio API 前瞻播放器（瀏覽器預設自動啟用） */
  audioPlayer?: GaplessAudioPlayer
  /** 可選：IndexedDB 持久化音訊快取（瀏覽器預設自動啟用） */
  cacheStore?: AudioCacheStore
  /** 最大並發 TTS 請求數，預設 3 */
  maxConcurrency?: number
}

const browserDeps = (): CloudDeps => ({
  fetch: (...a) => fetch(...a),
  createAudio: () => new Audio(),
  createObjectURL: b => URL.createObjectURL(b),
  revokeObjectURL: u => URL.revokeObjectURL(u),
  audioPlayer: new WebAudioPlayer(),
  cacheStore: audioCache,
  maxConcurrency: 3
})

/**
 * 雲端 TTS 引擎（Phase 1 + Phase 2 升級版）
 *
 * 特性：
 * - 多 Provider 支援：伺服器代理（Edge-TTS 多角色）/ OpenAI BYOK / Azure SSML BYOK / ElevenLabs BYOK / 自訂範本
 * - 雙層快取：記憶體 LRU (Promise<Blob>) + IndexedDB 持久化快取（重聽與離線 0 API 消耗）
 * - 並發合成池：預設 maxConcurrency = 3，避免預載多句時觸發速率限制
 * - 無縫播放：優先使用 Web Audio API 前瞻排程（AudioContext + nextStartTime），不支援環境自動退回 <audio>
 */
export class CloudEngine implements TTSEngine {
  readonly id = 'cloud' as const
  private audio: HTMLAudioElement | null = null
  private playing = false
  private gen = 0
  /** 記憶體內進行中／近期完成的請求快取 */
  private memCache = new Map<string, Promise<{ blob: Blob; serverProsody: boolean }>>()
  private pool: ConcurrencyPool
  private pauseTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private getConfig: () => CloudTtsConfig, private deps: CloudDeps = browserDeps()) {
    this.pool = new ConcurrencyPool(deps.maxConcurrency ?? 3)
  }

  private normalizeConfig(): TtsRequestConfig {
    const raw = this.getConfig()
    return {
      provider: raw.provider ?? 'custom',
      endpoint: raw.endpoint ?? '',
      apiKey: raw.apiKey ?? '',
      bodyTemplate: raw.bodyTemplate ?? '{"input":{{text}},"voice":{{voice}}}',
      extraHeaders: raw.extraHeaders ?? '',
      openaiModel: raw.openaiModel,
      azureRegion: raw.azureRegion,
      elevenlabsModel: raw.elevenlabsModel
    }
  }

  isSupported() {
    return isTtsConfigSupported(this.normalizeConfig())
  }

  /** 為 true 時由伺服器在合成時套用語速/音調（Edge provider），playbackRate 維持 1。 */
  serverProsody = false

  /** 告訴呼叫端目前是否由 Web Audio API 自行接管 pauseAfterMs 停頓排程 */
  get handlesPauseInternally(): boolean {
    return !!(this.deps.audioPlayer && this.deps.audioPlayer.isSupported())
  }

  private cacheKey(cfg: TtsRequestConfig, text: string, o: SpeakOptions): string {
    return buildAudioCacheKey({
      provider: `${cfg.provider}:${cfg.openaiModel ?? ''}:${cfg.elevenlabsModel ?? ''}`,
      voice: o.voice,
      rate: o.rate,
      pitchPct: o.pitchPct ?? 0,
      emotion: o.emotion,
      intensity: o.intensity,
      text
    })
  }

  private fetchAudio(text: string, o: SpeakOptions): Promise<{ blob: Blob; serverProsody: boolean }> {
    const cfg = this.normalizeConfig()
    const k = this.cacheKey(cfg, text, o)
    const hit = this.memCache.get(k)
    if (hit) return hit

    // 先同步建出請求，讓格式錯誤（如非法 extraHeaders JSON）即時在 Promise 鏈上拋出
    const built = buildTtsRequest(
      cfg,
      {
        text,
        voice: o.voice,
        rate: o.rate,
        pitchPct: o.pitchPct ?? 0,
        emotion: o.emotion,
        intensity: o.intensity
      },
      this.serverProsody
    )

    const doNetworkFetch = () =>
      this.pool.run(async () => {
        const res = await this.deps.fetch(built.url, {
          method: 'POST',
          headers: built.headers,
          body: built.body
        })
        if (!res.ok) {
          let detail = ''
          try {
            const j: any = await res.json()
            detail = j?.error?.message || j?.detail?.message || (typeof j?.detail === 'string' ? j.detail : '')
          } catch { /* non-JSON body */ }
          throw new Error(detail ? `TTS HTTP ${res.status}: ${String(detail).slice(0, 140)}` : `TTS HTTP ${res.status}`)
        }
        const b = await res.blob()
        if (!b.size) throw new Error('TTS returned empty audio')
        return b
      })

    const p: Promise<{ blob: Blob; serverProsody: boolean }> = this.deps.cacheStore
      ? (async () => {
          // 1. 先查 IndexedDB 持久化快取（離線／重聽 0 API 消耗）
          const stored = await this.deps.cacheStore!.get(k)
          if (stored?.audioBlob && stored.audioBlob.size > 0) {
            return { blob: stored.audioBlob, serverProsody: built.serverProsody || this.serverProsody }
          }
          // 2. 透過並發池（max = 3）向雲端 TTS 合成
          const blob = await doNetworkFetch()
          // 3. 寫入 IndexedDB 持久化快取
          this.deps.cacheStore!.put({
            id: k,
            bookId: o.bookId ?? 'global',
            segmentId: o.segmentId ?? '',
            audioBlob: blob,
            durationMs: 0,
            sizeBytes: blob.size,
            status: 'ready',
            updatedAt: Date.now()
          }).catch(() => {})
          return { blob, serverProsody: built.serverProsody || this.serverProsody }
        })()
      : doNetworkFetch().then(blob => ({ blob, serverProsody: built.serverProsody || this.serverProsody }))

    p.catch(() => this.memCache.delete(k)) // 失敗不快取
    this.memCache.set(k, p)
    while (this.memCache.size > 12) this.memCache.delete(this.memCache.keys().next().value!)
    return p
  }

  speak(text: string, opts: SpeakOptions, h: SpeakHandlers) {
    this.cancel()
    const myGen = ++this.gen
    this.playing = true

    Promise.resolve()
      .then(() => this.fetchAudio(text, opts))
      .then(async ({ blob, serverProsody }) => {
        if (myGen !== this.gen) return
        const playbackRate = serverProsody ? 1 : opts.rate

        // 優先使用 Web Audio API 前瞻排程（無縫拼接）
        if (this.deps.audioPlayer && this.deps.audioPlayer.isSupported()) {
          try {
            await this.deps.audioPlayer.playBlob(
              blob,
              { playbackRate, pauseAfterMs: opts.pauseAfterMs ?? 0 },
              {
                onStart: () => { if (myGen === this.gen) h.onStart?.() },
                onActivity: () => { if (myGen === this.gen) h.onActivity?.() },
                onEnd: () => {
                  if (myGen !== this.gen) return
                  this.playing = false
                  h.onEnd()
                },
                onError: (msg) => {
                  if (myGen !== this.gen) return
                  this.playing = false
                  h.onError(msg)
                }
              }
            )
            return
          } catch {
            // 若解碼失敗（例如特殊編碼），退回原生 <audio> 標籤再試一次
            if (myGen !== this.gen) return
          }
        }

        // Fallback：<audio> 播放
        const url = this.deps.createObjectURL(blob)
        const audio = this.audio ?? (this.audio = this.deps.createAudio())
        const done = () => {
          audio.onended = audio.onerror = audio.onplaying = audio.ontimeupdate = null
          this.deps.revokeObjectURL(url)
        }
        audio.src = url
        audio.playbackRate = playbackRate
        ;(audio as any).preservesPitch = true
        audio.onplaying = () => { h.onStart?.(); h.onActivity?.() }
        audio.ontimeupdate = () => h.onActivity?.()
        audio.onended = () => {
          if (myGen !== this.gen) return
          done()
          this.playing = false
          h.onEnd()
        }
        audio.onerror = () => {
          if (myGen !== this.gen) return
          done()
          this.playing = false
          h.onError('audio playback failed')
        }
        return audio.play()
      })
      .catch(e => {
        if (myGen !== this.gen) return
        this.playing = false
        h.onError(e?.message ?? String(e))
      })
  }

  prefetch(text: string, opts: SpeakOptions) {
    if (!this.isSupported()) return
    try {
      this.fetchAudio(text, opts).catch(() => {})
    } catch { /* ignore invalid config during background prefetch */ }
  }

  cancel() {
    this.gen++
    this.playing = false
    if (this.pauseTimer) { clearTimeout(this.pauseTimer); this.pauseTimer = null }
    this.deps.audioPlayer?.cancel()
    if (this.audio) {
      this.audio.onended = this.audio.onerror = this.audio.onplaying = this.audio.ontimeupdate = null
      this.audio.pause()
    }
  }

  isActive() {
    return this.playing || !!this.deps.audioPlayer?.isActive()
  }
}
