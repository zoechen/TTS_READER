import type { EmotionType } from '../types/script'
import type { CloudProviderPreset } from '../types/reader'

export interface TtsRequestConfig {
  provider: CloudProviderPreset
  endpoint: string
  apiKey: string
  bodyTemplate: string
  extraHeaders: string
  openaiModel?: string
  azureRegion?: string
  elevenlabsModel?: string
}

export interface BuiltTtsRequest {
  url: string
  headers: Record<string, string>
  body: string
  /** 是否已由雲端套用語速/音調（若 true，前端播放 playbackRate 保持 1） */
  serverProsody: boolean
}

export interface EmotionProsodyAdjustment {
  rateMul: number
  pitchPct: number
  azureStyle?: string
  azureDegree?: number
  openaiInstruction?: string
  elevenlabsStability?: number
  elevenlabsStyle?: number
}

/**
 * 將 LLM 導演輸出的 EmotionType + intensity (1~3) 映射至各 TTS 引擎的聲學與情感參數。
 */
export function emotionToParams(emotion: EmotionType = 'neutral', intensity = 1): EmotionProsodyAdjustment {
  const lvl = Math.max(1, Math.min(3, Math.round(intensity)))
  const scale = lvl === 1 ? 0.7 : lvl === 2 ? 1.0 : 1.35

  switch (emotion) {
    case 'sad':
      return {
        rateMul: +(1 - 0.08 * scale).toFixed(2),
        pitchPct: Math.round(-6 * scale),
        azureStyle: 'sad',
        azureDegree: +(0.8 + 0.35 * lvl).toFixed(2),
        openaiInstruction: 'Speak softly with a melancholic, slow, emotional tone.',
        elevenlabsStability: 0.65,
        elevenlabsStyle: 0.35 * scale
      }
    case 'angry':
      return {
        rateMul: +(1 + 0.08 * scale).toFixed(2),
        pitchPct: Math.round(7 * scale),
        azureStyle: 'angry',
        azureDegree: +(0.9 + 0.35 * lvl).toFixed(2),
        openaiInstruction: 'Speak firmly with sharp intensity and restrained anger.',
        elevenlabsStability: 0.35,
        elevenlabsStyle: Math.min(1, 0.55 * scale)
      }
    case 'excited':
      return {
        rateMul: +(1 + 0.1 * scale).toFixed(2),
        pitchPct: Math.round(9 * scale),
        azureStyle: 'cheerful',
        azureDegree: +(0.9 + 0.35 * lvl).toFixed(2),
        openaiInstruction: 'Speak brightly and energetically with lively enthusiasm.',
        elevenlabsStability: 0.4,
        elevenlabsStyle: Math.min(1, 0.5 * scale)
      }
    case 'whisper':
      return {
        rateMul: +(1 - 0.1 * scale).toFixed(2),
        pitchPct: Math.round(-5 * scale),
        azureStyle: 'whispering',
        azureDegree: +(0.8 + 0.3 * lvl).toFixed(2),
        openaiInstruction: 'Speak in a hushed, intimate, quiet whisper.',
        elevenlabsStability: 0.75,
        elevenlabsStyle: 0.25
      }
    case 'nervous':
      return {
        rateMul: +(1 + 0.07 * scale).toFixed(2),
        pitchPct: Math.round(5 * scale),
        azureStyle: 'fearful',
        azureDegree: +(0.8 + 0.3 * lvl).toFixed(2),
        openaiInstruction: 'Speak slightly fast with tense, anxious urgency.',
        elevenlabsStability: 0.35,
        elevenlabsStyle: 0.45
      }
    case 'sarcastic':
      return {
        rateMul: +(1 - 0.04 * scale).toFixed(2),
        pitchPct: Math.round(4 * scale),
        azureStyle: 'disgruntled',
        azureDegree: +(0.8 + 0.3 * lvl).toFixed(2),
        openaiInstruction: 'Speak with dry wit and subtle sarcastic inflection.',
        elevenlabsStability: 0.45,
        elevenlabsStyle: 0.45
      }
    case 'tender':
      return {
        rateMul: +(1 - 0.06 * scale).toFixed(2),
        pitchPct: Math.round(2 * scale),
        azureStyle: 'gentle',
        azureDegree: +(0.85 + 0.3 * lvl).toFixed(2),
        openaiInstruction: 'Speak warmly, gently, and affectionately.',
        elevenlabsStability: 0.65,
        elevenlabsStyle: 0.35
      }
    default:
      return { rateMul: 1, pitchPct: 0 }
  }
}

/** 佔位符會被代換成 JSON 編碼後的值（字串會加引號並跳脫）。 */
export function renderBody(
  template: string,
  vars: { text: string; voice: string; rate: number; pitch?: number }
): string {
  return template
    .replace(/\{\{\s*text\s*\}\}/g, () => JSON.stringify(vars.text))
    .replace(/\{\{\s*voice\s*\}\}/g, () => JSON.stringify(vars.voice))
    .replace(/\{\{\s*rate\s*\}\}/g, () => String(vars.rate))
    .replace(/\{\{\s*pitch\s*\}\}/g, () => String(vars.pitch ?? 0))
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function formatAzureRate(rate: number): string {
  const pct = Math.round((rate - 1) * 100)
  return `${pct >= 0 ? '+' : ''}${pct}%`
}

function formatAzurePitch(pitchPct: number): string {
  const pct = Math.round(pitchPct)
  return `${pct >= 0 ? '+' : ''}${pct}%`
}

const OPENAI_VALID_VOICES = new Set([
  'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable',
  'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'
])

/** 支援 Azure <mstts:express-as style="..."> 的常用神經語音 */
const AZURE_EXPRESSIVE_VOICES = new Set([
  'zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural', 'zh-CN-YunxiNeural',
  'zh-CN-YunjianNeural', 'zh-CN-YunyangNeural', 'zh-CN-YunxiaNeural',
  'en-US-AriaNeural', 'en-US-JennyNeural', 'en-US-GuyNeural', 'en-US-DavisNeural'
])

const EDGE_VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9]+Neural$/

export function sanitizeVoiceForProvider(provider: CloudProviderPreset, voice: string): string {
  const v = (voice || '').trim()
  if (provider === 'openai') {
    return OPENAI_VALID_VOICES.has(v.toLowerCase()) ? v.toLowerCase() : 'nova'
  }
  if (provider === 'azure') {
    return EDGE_VOICE_RE.test(v) ? v : 'zh-TW-HsiaoChenNeural'
  }
  if (provider === 'elevenlabs') {
    if (!v || v.includes('-') || OPENAI_VALID_VOICES.has(v.toLowerCase())) {
      return 'EXAVITQu4vr4xnSDxMaL'
    }
    return v
  }
  if (provider === 'proxy') {
    if (!v) return ''
    return EDGE_VOICE_RE.test(v) ? v : 'zh-TW-HsiaoChenNeural'
  }
  return v
}

export function buildAzureSsml(params: {
  text: string
  voice: string
  rate: number
  pitchPct: number
  emotion?: EmotionType
  intensity?: number
}): string {
  const voice = sanitizeVoiceForProvider('azure', params.voice)
  const langMatch = voice.match(/^([a-z]{2}-[A-Z]{2})/)
  const lang = langMatch ? langMatch[1] : 'zh-TW'
  const emo = emotionToParams(params.emotion, params.intensity)
  const escaped = escapeXml(params.text)
  const prosody = `<prosody rate="${formatAzureRate(params.rate)}" pitch="${formatAzurePitch(params.pitchPct)}">${escaped}</prosody>`
  // 僅對支援 mstts:express-as 的語音包入情緒標籤（如 zh-TW-* 不支援 style，包入會觸發 Azure HTTP 400）
  const inner = emo.azureStyle && AZURE_EXPRESSIVE_VOICES.has(voice)
    ? `<mstts:express-as style="${emo.azureStyle}" styledegree="${emo.azureDegree ?? 1}">${prosody}</mstts:express-as>`
    : prosody
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${voice}">${inner}</voice></speak>`
}

/**
 * 依據不同 TTS Provider（proxy / openai / azure / elevenlabs / custom）組出 HTTP 請求。
 */
export function buildTtsRequest(
  cfg: TtsRequestConfig,
  input: {
    text: string
    voice: string
    rate: number
    pitchPct: number
    emotion?: EmotionType
    intensity?: number
  },
  proxyServerProsody: boolean
): BuiltTtsRequest {
  const extraHeaders = cfg.extraHeaders?.trim() ? JSON.parse(cfg.extraHeaders) : {}
  const safeVoice = sanitizeVoiceForProvider(cfg.provider, input.voice)

  if (cfg.provider === 'openai') {
    const model = cfg.openaiModel?.trim() || 'gpt-4o-mini-tts'
    const emo = emotionToParams(input.emotion, input.intensity)
    const payload: Record<string, unknown> = {
      model,
      input: input.text,
      voice: safeVoice,
      speed: Math.min(Math.max(input.rate, 0.25), 4.0),
      response_format: 'mp3'
    }
    if (model.includes('gpt-4o') && emo.openaiInstruction) {
      payload.instructions = emo.openaiInstruction
    }
    return {
      url: cfg.endpoint?.trim() || 'https://api.openai.com/v1/audio/speech',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        ...extraHeaders
      },
      body: JSON.stringify(payload),
      serverProsody: true
    }
  }

  if (cfg.provider === 'azure') {
    const region = cfg.azureRegion?.trim() || 'eastasia'
    const url = cfg.endpoint?.trim() || `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`
    return {
      url,
      headers: {
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        ...(cfg.apiKey ? { 'Ocp-Apim-Subscription-Key': cfg.apiKey } : {}),
        ...extraHeaders
      },
      body: buildAzureSsml({ ...input, voice: safeVoice }),
      serverProsody: true
    }
  }

  if (cfg.provider === 'elevenlabs') {
    const voiceId = safeVoice
    const base = (cfg.endpoint?.trim() || 'https://api.elevenlabs.io/v1/text-to-speech').replace(/\/$/, '')
    const url = base.includes('{voice}')
      ? base.replace('{voice}', encodeURIComponent(voiceId))
      : `${base}/${encodeURIComponent(voiceId)}`
    const emo = emotionToParams(input.emotion, input.intensity)
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
        ...(cfg.apiKey ? { 'xi-api-key': cfg.apiKey } : {}),
        ...extraHeaders
      },
      body: JSON.stringify({
        text: input.text,
        model_id: cfg.elevenlabsModel?.trim() || 'eleven_multilingual_v2',
        voice_settings: {
          stability: emo.elevenlabsStability ?? 0.5,
          similarity_boost: 0.75,
          style: emo.elevenlabsStyle ?? 0.0,
          use_speaker_boost: true
        }
      }),
      serverProsody: false
    }
  }

  // proxy 或 custom 通用範本模式
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`
  Object.assign(headers, extraHeaders)
  return {
    url: cfg.endpoint,
    headers,
    body: renderBody(cfg.bodyTemplate, {
      text: input.text,
      voice: safeVoice,
      rate: input.rate,
      pitch: input.pitchPct
    }),
    serverProsody: cfg.provider === 'proxy' ? proxyServerProsody : false
  }
}

export function isTtsConfigSupported(cfg: TtsRequestConfig): boolean {
  if (cfg.provider === 'openai') return !!cfg.apiKey.trim()
  if (cfg.provider === 'azure') return !!cfg.apiKey.trim() && !!(cfg.azureRegion?.trim() || cfg.endpoint.trim())
  if (cfg.provider === 'elevenlabs') return !!cfg.apiKey.trim()
  return !!cfg.endpoint.trim()
}
