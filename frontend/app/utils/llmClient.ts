import type { BookCharacter } from '../types/character'
import type { LlmSettings } from '../types/reader'
import type { EmotionType, ScriptSegment } from '../types/script'
import type { DiscoveredCharacterInput } from './characterRegistry'

export interface TargetSentenceInput {
  id: string
  index: number
  text: string
}

export interface DirectParagraphResult {
  segments: ScriptSegment[]
  newCharacters: DiscoveredCharacterInput[]
  model: string
}

export interface CastBookResult {
  characters: DiscoveredCharacterInput[]
  model: string
}

const VALID_EMOTIONS = new Set<EmotionType>([
  'neutral', 'sad', 'angry', 'excited', 'whisper', 'nervous', 'sarcastic', 'tender'
])

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

const DIRECT_SYSTEM_PROMPT = `你是一位專業有聲書配音導演。為目標段落每個 sentenceId 分配說話者(speakerId)、情緒(emotion)、強度(intensity 1~3)與句尾停頓毫秒(pauseAfterMs)。
規則：
1. 每個 sentenceId 至少對應一個 segment，不可漏句或改寫原文。
2. 敘述與描寫用 "char_narrator"，對話依前文判斷角色；出現未知角色時填入 newCharacters 並標註 isNewCharacter=true。
3. 若整句只有一位說話者，textSlice 留空字串 ""（自動沿用原文）；若同句混合對話與旁白，再拆成多個 segment 並填入精確原文子字串 textSlice。
4. 僅輸出符合 JSON Schema 的 JSON。`

const DIRECT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    newCharacters: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          name: { type: 'STRING' },
          aliases: { type: 'ARRAY', items: { type: 'STRING' } },
          gender: { type: 'STRING', enum: ['male', 'female', 'neutral'] },
          ageGroup: { type: 'STRING', enum: ['child', 'youth', 'adult', 'elder'] },
          personality: { type: 'STRING' }
        },
        required: ['id', 'name', 'gender', 'ageGroup']
      }
    },
    segments: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          sentenceId: { type: 'STRING' },
          speakerId: { type: 'STRING' },
          isNewCharacter: { type: 'BOOLEAN' },
          textSlice: { type: 'STRING' },
          emotion: { type: 'STRING', enum: [...VALID_EMOTIONS] },
          intensity: { type: 'INTEGER' },
          pauseAfterMs: { type: 'INTEGER' }
        },
        required: ['sentenceId', 'speakerId', 'emotion', 'intensity', 'pauseAfterMs']
      }
    }
  },
  required: ['segments']
}

const CAST_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    characters: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          aliases: { type: 'ARRAY', items: { type: 'STRING' } },
          gender: { type: 'STRING', enum: ['male', 'female', 'neutral'] },
          ageGroup: { type: 'STRING', enum: ['child', 'youth', 'adult', 'elder'] },
          personality: { type: 'STRING' }
        },
        required: ['name', 'gender', 'ageGroup']
      }
    }
  },
  required: ['characters']
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

function normalizeDirectJson(
  targetSentences: TargetSentenceInput[],
  knownIds: Set<string>,
  raw: any
): { segments: ScriptSegment[]; newCharacters: DiscoveredCharacterInput[] } {
  const newCharacters: DiscoveredCharacterInput[] = []
  for (const nc of raw?.newCharacters ?? []) {
    const id = String(nc?.id ?? '').trim()
    const name = String(nc?.name ?? '').trim()
    if (!id || !name || knownIds.has(id)) continue
    knownIds.add(id)
    newCharacters.push({
      id,
      name,
      aliases: Array.isArray(nc.aliases) ? nc.aliases.map(String) : [],
      gender: ['male', 'female', 'neutral'].includes(nc.gender) ? nc.gender : 'neutral',
      ageGroup: ['child', 'youth', 'adult', 'elder'].includes(nc.ageGroup) ? nc.ageGroup : 'adult',
      personality: String(nc.personality ?? '').slice(0, 80)
    })
  }

  const bySid = new Map<string, any[]>()
  for (const s of targetSentences) bySid.set(s.id, [])
  for (const seg of raw?.segments ?? []) {
    const sid = String(seg?.sentenceId ?? '')
    if (bySid.has(sid)) bySid.get(sid)!.push(seg)
  }

  const segments: ScriptSegment[] = []
  targetSentences.forEach((sent, pos) => {
    const list = bySid.get(sent.id) ?? []
    if (!list.length) {
      segments.push({
        segmentId: `${sent.id}_s0`,
        sentenceId: sent.id,
        sentenceIndex: sent.index,
        startOffset: 0,
        endOffset: sent.text.length,
        speakerId: 'char_narrator',
        cleanText: sent.text,
        emotion: 'neutral',
        intensity: 1,
        pauseAfterMs: pos === targetSentences.length - 1 ? 650 : 220
      })
      return
    }
    let cursor = 0
    list.forEach((item, subIdx) => {
      const speakerId = knownIds.has(item.speakerId) ? item.speakerId : 'char_narrator'
      const slice = String(item.textSlice ?? '').trim()
      let startOffset = 0
      let endOffset = sent.text.length
      let cleanText = sent.text
      if (slice) {
        const found = sent.text.indexOf(slice, cursor)
        if (found !== -1) {
          startOffset = found
          endOffset = found + slice.length
          cursor = endOffset
        }
        cleanText = slice
      }
      const emo = VALID_EMOTIONS.has(item.emotion) ? (item.emotion as EmotionType) : 'neutral'
      segments.push({
        segmentId: `${sent.id}_s${subIdx}`,
        sentenceId: sent.id,
        sentenceIndex: sent.index,
        startOffset,
        endOffset,
        speakerId,
        isNewCharacter: Boolean(item.isNewCharacter),
        cleanText,
        emotion: emo,
        intensity: Math.max(1, Math.min(3, Number(item.intensity) || 1)),
        pauseAfterMs: Math.max(0, Math.min(2000, Number(item.pauseAfterMs) || 240))
      })
    })
  })
  return { segments, newCharacters }
}

/**
 * 呼叫 Gemini 3+1 滑動視窗導演（支援後端代理或瀏覽器直連 BYOK）。
 */
export async function directParagraphWithGemini(params: {
  apiBase: string
  llm: LlmSettings
  contextParagraphs: string[]
  targetSentences: TargetSentenceInput[]
  characters: BookCharacter[]
  fetchImpl?: typeof fetch
}): Promise<DirectParagraphResult> {
  const fetchImpl = params.fetchImpl ?? fetch
  const model = params.llm.model?.trim() || 'gemini-3.5-flash-lite'
  const timeoutMs = Math.max(500, params.llm.timeoutMs || 1500)
  const charSummaries = params.characters.map(c => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
    gender: c.gender,
    ageGroup: c.ageGroup,
    personality: c.personality
  }))

  if (params.llm.useProxy) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (params.llm.apiKey.trim()) headers['X-Gemini-Api-Key'] = params.llm.apiKey.trim()
    const res = await fetchWithTimeout(
      fetchImpl,
      `${params.apiBase}/api/v1/llm/direct`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          context_paragraphs: params.contextParagraphs.slice(-3),
          target_sentences: params.targetSentences,
          characters: charSummaries,
          model
        })
      },
      timeoutMs
    )
    if (!res.ok) throw new Error(`LLM proxy HTTP ${res.status}`)
    const data = await res.json()
    return {
      segments: data.segments ?? [],
      newCharacters: data.newCharacters ?? [],
      model: data.model ?? model
    }
  }

  // 瀏覽器直連 Gemini API (BYOK)
  const key = params.llm.apiKey.trim()
  if (!key) throw new Error('尚未填入 Gemini API Key')
  const charLines = charSummaries.map(c => `- ${c.id}: ${c.name} [${c.gender}/${c.ageGroup}] ${c.personality}`).join('\n')
  const ctxBlock = params.contextParagraphs.slice(-3).map((p, i) => `[前文 ${i + 1}] ${p}`).join('\n') || '（無前文）'
  const targetBlock = params.targetSentences.map(s => `- sentenceId="${s.id}": ${s.text}`).join('\n')

  const genCfg: Record<string, unknown> = {
    temperature: 0.2,
    responseMimeType: 'application/json',
    responseSchema: DIRECT_RESPONSE_SCHEMA
  }
  if (model.startsWith('gemini-2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 }

  const res = await fetchWithTimeout(
    fetchImpl,
    `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: DIRECT_SYSTEM_PROMPT }] },
        contents: [{
          role: 'user',
          parts: [{ text: `## 已知角色表\n${charLines}\n\n## 前文脈絡\n${ctxBlock}\n\n## 目標段落句子\n${targetBlock}` }]
        }],
        generationConfig: genCfg
      })
    },
    timeoutMs
  )
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`)
  const payload = await res.json()
  const rawText = (payload?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('')
  const parsed = JSON.parse(rawText)
  const knownIds = new Set(['char_narrator', ...params.characters.map(c => c.id)])
  const normalized = normalizeDirectJson(params.targetSentences, knownIds, parsed)
  return { ...normalized, model }
}

/**
 * 掃描書籍前幾章自動提取主要角色（Voice Casting）。
 */
export async function castBookWithGemini(params: {
  apiBase: string
  llm: LlmSettings
  sampleText: string
  maxCharacters?: number
  fetchImpl?: typeof fetch
}): Promise<CastBookResult> {
  const fetchImpl = params.fetchImpl ?? fetch
  const model = params.llm.model?.trim() || 'gemini-3.5-flash-lite'
  const sampleText = params.sampleText.slice(0, 10000)
  const maxCharacters = params.maxCharacters ?? 8

  if (params.llm.useProxy) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (params.llm.apiKey.trim()) headers['X-Gemini-Api-Key'] = params.llm.apiKey.trim()
    const res = await fetchWithTimeout(
      fetchImpl,
      `${params.apiBase}/api/v1/llm/cast`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ sample_text: sampleText, max_characters: maxCharacters, model })
      },
      25000
    )
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      throw new Error(body?.detail?.message || `LLM cast HTTP ${res.status}`)
    }
    const data = await res.json()
    return { characters: data.characters ?? [], model: data.model ?? model }
  }

  const key = params.llm.apiKey.trim()
  if (!key) throw new Error('尚未填入 Gemini API Key')
  const genCfg: Record<string, unknown> = {
    temperature: 0.2,
    responseMimeType: 'application/json',
    responseSchema: CAST_RESPONSE_SCHEMA
  }
  if (model.startsWith('gemini-2.5')) genCfg.thinkingConfig = { thinkingBudget: 0 }

  const res = await fetchWithTimeout(
    fetchImpl,
    `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: '你是專業有聲書選角導演，請從書籍節錄中提取主要角色（不含旁白），回傳 JSON。' }]
        },
        contents: [{ role: 'user', parts: [{ text: `請提取最多 ${maxCharacters} 位主要角色：\n\n${sampleText}` }] }],
        generationConfig: genCfg
      })
    },
    25000
  )
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`)
  const payload = await res.json()
  const rawText = (payload?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('')
  const parsed = JSON.parse(rawText)
  const chars: DiscoveredCharacterInput[] = (parsed?.characters ?? [])
    .filter((c: any) => c?.name && c.name !== '旁白' && c.name !== 'Narrator')
    .slice(0, maxCharacters)
    .map((c: any, idx: number) => ({
      id: `char_${String(idx + 1).padStart(2, '0')}`,
      name: String(c.name).trim(),
      aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
      gender: ['male', 'female', 'neutral'].includes(c.gender) ? c.gender : 'neutral',
      ageGroup: ['child', 'youth', 'adult', 'elder'].includes(c.ageGroup) ? c.ageGroup : 'adult',
      personality: String(c.personality ?? '').slice(0, 80)
    }))
  return { characters: chars, model }
}
