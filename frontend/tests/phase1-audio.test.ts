import { describe, it, expect, vi } from 'vitest'
import { ConcurrencyPool } from '../app/utils/concurrencyPool'
import { WebAudioPlayer } from '../app/engines/webAudioPlayer'
import { CloudEngine, defaultCloudConfig } from '../app/engines/cloud'
import { buildAzureSsml, buildTtsRequest, emotionToParams } from '../app/engines/ttsProviders'
import type { AudioCacheStore } from '../app/utils/audioCache'
import type { AudioChunk } from '../app/types/audio'

describe('ConcurrencyPool', () => {
  it('caps concurrent in-flight tasks at maxConcurrency', async () => {
    const pool = new ConcurrencyPool(3)
    let current = 0
    let peak = 0
    const runOne = (ms: number) =>
      pool.run(async () => {
        current++
        peak = Math.max(peak, current)
        await new Promise(r => setTimeout(r, ms))
        current--
        return ms
      })

    const results = await Promise.all([runOne(15), runOne(15), runOne(15), runOne(15), runOne(15), runOne(15)])
    expect(peak).toBe(3)
    expect(results).toHaveLength(6)
  })
})

describe('WebAudioPlayer', () => {
  it('schedules AudioBufferSourceNode with lookahead nextStartTime and pauseAfterMs', async () => {
    const starts: number[] = []
    const sources: any[] = []
    let currentTime = 1.0

    const fakeCtx: any = {
      get currentTime() { return currentTime },
      state: 'running',
      destination: {},
      resume: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async () => ({ duration: 2.0 })),
      createBufferSource: vi.fn(() => {
        const src: any = {
          buffer: null,
          playbackRate: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
          stop: vi.fn(),
          start: vi.fn((when: number) => starts.push(when)),
          onended: null
        }
        sources.push(src)
        return src
      })
    }

    const player = new WebAudioPlayer(() => fakeCtx)
    const onEnd1 = vi.fn()
    const dur1 = await player.playBlob(new Blob(['fake']), { playbackRate: 1, pauseAfterMs: 400 }, {
      onEnd: onEnd1, onError: vi.fn()
    })
    expect(dur1).toBe(2000)
    expect(starts[0]).toBeCloseTo(1.01, 2)

    // Simulate second clip scheduled right after first clip's audio + 400ms pause
    currentTime = 3.0
    const onEnd2 = vi.fn()
    await player.playBlob(new Blob(['fake2']), { playbackRate: 1, pauseAfterMs: 0 }, {
      onEnd: onEnd2, onError: vi.fn()
    })
    // First clip started at 1.01, duration 2.0, pause 0.4 -> nextStartTime = 3.41
    expect(starts[1]).toBeCloseTo(3.41, 2)

    player.cancel()
    expect(player.isActive()).toBe(false)
  })
})

describe('CloudEngine with IndexedDB AudioCacheStore', () => {
  it('serves cached AudioBlob on replay with zero network fetches', async () => {
    const storeMap = new Map<string, AudioChunk>()
    const cacheStore: AudioCacheStore = {
      get: async k => storeMap.get(k),
      put: async c => { storeMap.set(c.id, c) },
      clearBook: async () => {},
      clearAll: async () => { storeMap.clear() },
      stats: async () => ({ count: storeMap.size, totalBytes: 0 })
    }

    const fetchMock = vi.fn(async () => new Response(new Blob(['mp3bytes']), { status: 200 }))
    const audio: any = { play: vi.fn(async () => { audio.onplaying?.() }), pause: vi.fn() }
    const makeEngine = () =>
      new CloudEngine(
        () => ({ ...defaultCloudConfig(), provider: 'custom', endpoint: 'https://tts.example/v1' }),
        {
          fetch: fetchMock,
          createAudio: () => audio,
          createObjectURL: () => 'blob:u',
          revokeObjectURL: vi.fn(),
          cacheStore
        }
      )

    const eng1 = makeEngine()
    await new Promise<void>(resolve => {
      eng1.speak('重聽這一句', { rate: 1, pitch: 1, voice: 'v1', bookId: 'b1' }, {
        onStart: () => { audio.onended() },
        onEnd: resolve,
        onError: vi.fn()
      })
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(storeMap.size).toBe(1)

    // New engine instance (simulates page reload / offline replay) -> 0 network fetches!
    const eng2 = makeEngine()
    await new Promise<void>(resolve => {
      eng2.speak('重聽這一句', { rate: 1, pitch: 1, voice: 'v1', bookId: 'b1' }, {
        onStart: () => { audio.onended() },
        onEnd: resolve,
        onError: vi.fn()
      })
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('ttsProviders (OpenAI / Azure SSML / ElevenLabs BYOK)', () => {
  it('builds OpenAI gpt-4o-mini-tts request with emotion instructions', () => {
    const req = buildTtsRequest(
      {
        provider: 'openai',
        endpoint: '',
        apiKey: 'sk-test',
        bodyTemplate: '',
        extraHeaders: '',
        openaiModel: 'gpt-4o-mini-tts'
      },
      { text: '小聲點！', voice: 'nova', rate: 1.1, pitchPct: 0, emotion: 'whisper', intensity: 2 },
      false
    )
    expect(req.url).toBe('https://api.openai.com/v1/audio/speech')
    expect(req.headers.Authorization).toBe('Bearer sk-test')
    const parsed = JSON.parse(req.body)
    expect(parsed.model).toBe('gpt-4o-mini-tts')
    expect(parsed.voice).toBe('nova')
    expect(parsed.instructions).toContain('whisper')
  })

  it('builds Azure SSML with express-as only for supported voices and sanitizes mismatched OpenAI voices', () => {
    const ssmlCn = buildAzureSsml({
      text: '你好 & 再見',
      voice: 'zh-CN-XiaoxiaoNeural',
      rate: 1.2,
      pitchPct: -6,
      emotion: 'sad',
      intensity: 2
    })
    expect(ssmlCn).toContain('xml:lang="zh-CN"')
    expect(ssmlCn).toContain('<mstts:express-as style="sad"')
    expect(ssmlCn).toContain('rate="+20%" pitch="-6%"')
    expect(ssmlCn).toContain('你好 &amp; 再見')

    // zh-TW voices do not support mstts:express-as (would trigger Azure HTTP 400)
    const ssmlTw = buildAzureSsml({
      text: '台灣語音',
      voice: 'zh-TW-HsiaoChenNeural',
      rate: 1.0,
      pitchPct: 0,
      emotion: 'sad',
      intensity: 2
    })
    expect(ssmlTw).not.toContain('mstts:express-as')

    // Edge voice name sent to OpenAI must auto-fallback to valid OpenAI voice ("nova") instead of HTTP 400
    const req = buildTtsRequest(
      {
        provider: 'openai',
        endpoint: '',
        apiKey: 'sk-test',
        bodyTemplate: '',
        extraHeaders: '',
        openaiModel: 'gpt-4o-mini-tts'
      },
      { text: '測試', voice: 'zh-TW-HsiaoChenNeural', rate: 1.0, pitchPct: 0 },
      false
    )
    expect(JSON.parse(req.body).voice).toBe('nova')
  })

  it('builds ElevenLabs request with xi-api-key and voice_settings', () => {
    const req = buildTtsRequest(
      {
        provider: 'elevenlabs',
        endpoint: '',
        apiKey: 'el-key',
        bodyTemplate: '',
        extraHeaders: '',
        elevenlabsModel: 'eleven_multilingual_v2'
      },
      { text: 'Hello', voice: 'VOICE123', rate: 1, pitchPct: 0, emotion: 'angry', intensity: 3 },
      false
    )
    expect(req.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/VOICE123')
    expect(req.headers['xi-api-key']).toBe('el-key')
    const body = JSON.parse(req.body)
    expect(body.model_id).toBe('eleven_multilingual_v2')
    expect(body.voice_settings.stability).toBe(emotionToParams('angry', 3).elevenlabsStability)
  })
})
