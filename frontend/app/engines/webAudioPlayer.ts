/**
 * Web Audio API 前瞻排程播放器（Lookahead Scheduler）
 *
 * 目標：
 * 1. 將音訊 Blob 解碼為 AudioBuffer，透過 AudioContext 的 nextStartTime 游標微秒級精準排程，
 *    消除傳統 <audio> 逐句切換 src 時 50～150ms 的硬體解碼卡頓。
 * 2. 支援行動端鎖屏保活（透過極小靜音 WAV <audio> 軌道，維持 iOS/Android 背景音訊 session 與 Media Session 控制列）。
 */

export interface AudioPlayCallbacks {
  onStart?: () => void
  onActivity?: () => void
  onEnd: () => void
  onError: (message: string) => void
}

export interface GaplessAudioPlayer {
  isSupported(): boolean
  playBlob(
    blob: Blob,
    opts: { playbackRate?: number; pauseAfterMs?: number },
    callbacks: AudioPlayCallbacks
  ): Promise<number>
  cancel(): void
  isActive(): boolean
}

/** 100ms 靜音 8kHz mono WAV（base64）用於行動端背景保活 */
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

export class WebAudioPlayer implements GaplessAudioPlayer {
  private ctx: AudioContext | null = null
  private activeSources = new Set<AudioBufferSourceNode>()
  private nextStartTime = 0
  private gen = 0
  private active = false
  private keepAliveAudio: HTMLAudioElement | null = null
  private activityTimer: ReturnType<typeof setInterval> | null = null
  private pauseTimer: ReturnType<typeof setTimeout> | null = null
  private startTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly createAudioContext?: () => AudioContext) {}

  isSupported(): boolean {
    if (this.createAudioContext) return true
    return typeof window !== 'undefined' && (
      typeof window.AudioContext !== 'undefined' ||
      typeof (window as any).webkitAudioContext !== 'undefined'
    )
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      if (this.createAudioContext) {
        this.ctx = this.createAudioContext()
      } else {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext
        this.ctx = new Ctor()
      }
    }
    return this.ctx
  }

  private startKeepAlive() {
    if (typeof Audio === 'undefined') return
    try {
      if (!this.keepAliveAudio) {
        const a = new Audio(SILENT_WAV_DATA_URI)
        a.loop = true
        a.volume = 0.001
        ;(a as any).playsInline = true
        this.keepAliveAudio = a
      }
      this.keepAliveAudio.play().catch(() => {})
    } catch {
      // 忽略無 DOM / 自動播放限制環境
    }
  }

  private stopKeepAlive() {
    try {
      this.keepAliveAudio?.pause()
    } catch { /* ignore */ }
  }

  private clearTimers() {
    if (this.activityTimer) { clearInterval(this.activityTimer); this.activityTimer = null }
    if (this.pauseTimer) { clearTimeout(this.pauseTimer); this.pauseTimer = null }
    if (this.startTimer) { clearTimeout(this.startTimer); this.startTimer = null }
  }

  async playBlob(
    blob: Blob,
    opts: { playbackRate?: number; pauseAfterMs?: number },
    callbacks: AudioPlayCallbacks
  ): Promise<number> {
    const myGen = ++this.gen
    this.stopCurrentSourcesOnly()
    this.active = true
    const ctx = this.ensureContext()
    if (ctx.state === 'suspended') {
      await ctx.resume()
    }
    if (myGen !== this.gen) return 0

    const buf = await blob.arrayBuffer()
    if (myGen !== this.gen) return 0

    const audioBuffer = await ctx.decodeAudioData(buf.slice(0))
    if (myGen !== this.gen) return 0

    const rate = opts.playbackRate && opts.playbackRate > 0 ? opts.playbackRate : 1
    const pauseSec = Math.max(0, (opts.pauseAfterMs ?? 0) / 1000)
    const durationSec = audioBuffer.duration / rate
    const durationMs = Math.round(durationSec * 1000)

    const source = ctx.createBufferSource()
    source.buffer = audioBuffer
    source.playbackRate.value = rate
    source.connect(ctx.destination)

    const now = ctx.currentTime
    // 若排程游標已經落後現在時間，對齊至現在+極小緩衝；否則精準接續前一句尾端
    const startAt = this.nextStartTime > now + 0.005 ? this.nextStartTime : now + 0.01
    this.nextStartTime = startAt + durationSec + pauseSec

    this.activeSources.add(source)
    this.startKeepAlive()

    const delayToStartMs = Math.max(0, Math.round((startAt - now) * 1000))
    if (delayToStartMs <= 15) {
      callbacks.onStart?.()
      callbacks.onActivity?.()
    } else {
      this.startTimer = setTimeout(() => {
        if (myGen !== this.gen) return
        callbacks.onStart?.()
        callbacks.onActivity?.()
      }, delayToStartMs)
    }

    // 定期回報心跳活動，避免超長句子觸發保活重播
    this.activityTimer = setInterval(() => {
      if (myGen === this.gen && this.active) callbacks.onActivity?.()
    }, 2000)

    source.onended = () => {
      this.activeSources.delete(source)
      if (myGen !== this.gen) return
      this.clearTimers()
      const finish = () => {
        if (myGen !== this.gen) return
        this.active = false
        callbacks.onEnd()
      }
      // 句尾停頓納入排程（讓 UI 高亮與下句啟動時間軸對齊）
      const remainingPauseMs = Math.max(0, Math.round((this.nextStartTime - ctx.currentTime) * 1000))
      if (remainingPauseMs > 20) {
        this.pauseTimer = setTimeout(finish, remainingPauseMs)
      } else {
        finish()
      }
    }

    source.start(startAt)
    return durationMs
  }

  private stopCurrentSourcesOnly() {
    this.clearTimers()
    for (const src of this.activeSources) {
      src.onended = null
      try { src.stop() } catch { /* already stopped */ }
      try { src.disconnect() } catch { /* ignore */ }
    }
    this.activeSources.clear()
  }

  cancel(): void {
    this.gen++
    this.active = false
    this.nextStartTime = 0
    this.stopCurrentSourcesOnly()
    this.stopKeepAlive()
  }

  isActive(): boolean {
    return this.active
  }
}
