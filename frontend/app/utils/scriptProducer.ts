import { db } from './db'
import { analyzeProsody } from './prosody'
import { directParagraphWithGemini } from './llmClient'
import { mergeDiscoveredCharacters, type DiscoveredCharacterInput } from './characterRegistry'
import { NARRATOR_ID, type BookCharacter, type TtsProviderId } from '../types/character'
import type { Chapter, LlmSettings, SentenceItem } from '../types/reader'
import type { CachedParagraphScript, ScriptSegment } from '../types/script'

export interface ParagraphGroup {
  paragraphIndex: number
  sentences: Array<{ sentence: SentenceItem; sentenceIndex: number }>
  text: string
}

/** 將章節的 SentenceItem[] 依 paraStart 分組成段落清單（與 ReaderView.vue 結構一致）。 */
export function groupChapterParagraphs(sentences: SentenceItem[]): ParagraphGroup[] {
  const groups: ParagraphGroup[] = []
  sentences.forEach((sentence, sentenceIndex) => {
    if (!groups.length || sentence.paraStart) {
      groups.push({ paragraphIndex: groups.length, sentences: [], text: '' })
    }
    groups[groups.length - 1]!.sentences.push({ sentence, sentenceIndex })
  })
  for (const g of groups) {
    g.text = g.sentences.map(x => x.sentence.text).join(' ')
  }
  return groups
}

/** 找出指定 sentenceIndex 所屬的段落索引。 */
export function findParagraphForSentence(paragraphs: ParagraphGroup[], sentenceIndex: number): number {
  for (const p of paragraphs) {
    const first = p.sentences[0]?.sentenceIndex ?? 0
    const last = p.sentences[p.sentences.length - 1]?.sentenceIndex ?? 0
    if (sentenceIndex >= first && sentenceIndex <= last) return p.paragraphIndex
  }
  return 0
}

/** LLM 推理超時或關閉時的安全降級：用預設旁白 + 規則式語氣產生 ScriptSegment[]。 */
export function buildFallbackSegments(paragraph: ParagraphGroup): ScriptSegment[] {
  const lastIdx = paragraph.sentences.length - 1
  return paragraph.sentences.map(({ sentence, sentenceIndex }, idx) => {
    const p = analyzeProsody(sentence.text, { nextIsParaStart: idx === lastIdx })
    return {
      segmentId: `${sentence.id}_fb0`,
      sentenceId: sentence.id,
      sentenceIndex,
      startOffset: 0,
      endOffset: sentence.text.length,
      speakerId: NARRATOR_ID,
      cleanText: sentence.text,
      emotion: 'neutral',
      intensity: 1,
      pauseAfterMs: p.pauseAfterMs || (idx === lastIdx ? 600 : 200)
    }
  })
}

export interface ScriptCacheAdapter {
  get(id: string): Promise<CachedParagraphScript | undefined>
  put(record: CachedParagraphScript): Promise<void>
}

const dexieScriptCache: ScriptCacheAdapter = {
  get: async (id) => {
    try { return await db.scriptSegments.get(id) } catch { return undefined }
  },
  put: async (rec) => {
    try { await db.scriptSegments.put(rec) } catch { /* ignore */ }
  }
}

export interface ProducerDeps {
  scriptCache?: ScriptCacheAdapter
  directFn?: typeof directParagraphWithGemini
  onNewCharacters?: (discovered: DiscoveredCharacterInput[]) => Promise<BookCharacter[]>
}

/**
 * Producer Pipeline（3+1 滑動視窗腳本生產器）
 * - 先查 IndexedDB 腳本快取（0ms、$0 Token）
 * - 未命中時以 [P-3, P-2, P-1] 作為唯讀脈絡 + P 作為目標送給 Gemini
 * - 超過 timeoutMs（預設 1.5s）或失敗時立即優雅降級至 char_narrator，不阻塞播放
 * - 同一個段落不會重複併發請求（in-flight deduplication）
 */
export class ScriptProducer {
  private inFlight = new Map<string, Promise<ScriptSegment[]>>()
  private cache: ScriptCacheAdapter
  private directFn: typeof directParagraphWithGemini

  constructor(private readonly deps: ProducerDeps = {}) {
    this.cache = deps.scriptCache ?? dexieScriptCache
    this.directFn = deps.directFn ?? directParagraphWithGemini
  }

  private cacheId(bookId: string, chapterId: string, paragraphIndex: number) {
    return `${bookId}:${chapterId}:${paragraphIndex}`
  }

  async getParagraphSegments(params: {
    bookId: string
    chapter: Chapter
    paragraphIndex: number
    paragraphs: ParagraphGroup[]
    characters: BookCharacter[]
    provider: TtsProviderId
    apiBase: string
    llm: LlmSettings
  }): Promise<{ segments: ScriptSegment[]; fromCache: boolean; fallback: boolean }> {
    const para = params.paragraphs[params.paragraphIndex]
    if (!para) return { segments: [], fromCache: true, fallback: true }

    const key = this.cacheId(params.bookId, params.chapter.id, params.paragraphIndex)

    // 1. 優先讀取持久化快取
    const cached = await this.cache.get(key)
    if (cached?.segments?.length) {
      return { segments: cached.segments, fromCache: true, fallback: false }
    }

    // 2. 合併重複中的請求
    const pending = this.inFlight.get(key)
    if (pending) {
      const segments = await pending
      return { segments, fromCache: false, fallback: false }
    }

    let usedFallback = false
    const work = (async () => {
      try {
        const contextParagraphs = params.paragraphs
          .slice(Math.max(0, params.paragraphIndex - 3), params.paragraphIndex)
          .map(p => p.text)

        const res = await this.directFn({
          apiBase: params.apiBase,
          llm: params.llm,
          contextParagraphs,
          targetSentences: para.sentences.map(x => ({
            id: x.sentence.id,
            index: x.sentenceIndex,
            text: x.sentence.text
          })),
          characters: params.characters
        })

        if (res.newCharacters?.length) {
          if (this.deps.onNewCharacters) {
            await this.deps.onNewCharacters(res.newCharacters)
          } else {
            await mergeDiscoveredCharacters(params.bookId, params.characters, res.newCharacters, params.provider)
          }
        }

        const segments = res.segments.length ? res.segments : buildFallbackSegments(para)
        if (res.segments.length) {
          await this.cache.put({
            id: key,
            bookId: params.bookId,
            chapterId: params.chapter.id,
            paragraphIndex: params.paragraphIndex,
            segments,
            model: res.model,
            updatedAt: Date.now()
          })
        }
        return segments
      } catch {
        // 超過 1.5s 或 API 錯誤：不寫入快取（下次可重試），立即降級旁白續播
        usedFallback = true
        return buildFallbackSegments(para)
      } finally {
        this.inFlight.delete(key)
      }
    })()

    this.inFlight.set(key, work)
    const segments = await work
    return { segments, fromCache: false, fallback: usedFallback }
  }
}
