import { describe, it, expect, vi } from 'vitest'
import { assignVoiceForCharacter } from '../app/utils/voicePool'
import {
  findParagraphForSentence,
  groupChapterParagraphs,
  ScriptProducer,
  type ScriptCacheAdapter
} from '../app/utils/scriptProducer'
import { NARRATOR_ID, type BookCharacter } from '../app/types/character'
import type { Chapter, LlmSettings } from '../app/types/reader'
import type { CachedParagraphScript } from '../app/types/script'

describe('voicePool', () => {
  it('assigns distinct gender-matched voices and varies pitch if reused', () => {
    const used = new Set<string>()
    const v1 = assignVoiceForCharacter({ gender: 'female', ageGroup: 'adult' }, used, 'proxy')
    used.add(v1.voiceId)
    const v2 = assignVoiceForCharacter({ gender: 'male', ageGroup: 'youth' }, used, 'proxy')
    used.add(v2.voiceId)
    expect(v1.voiceId).not.toBe(v2.voiceId)
    expect(v2.voiceId).toContain('Yunxi')

    // OpenAI pool assignment
    const oai = assignVoiceForCharacter({ gender: 'male', ageGroup: 'adult' }, new Set(), 'openai')
    expect(['onyx', 'ash', 'echo']).toContain(oai.voiceId)
  })
})

describe('ScriptProducer (3+1 Sliding Window & Resilience)', () => {
  const chapter: Chapter = {
    id: 'chap_0',
    title: '第一章',
    order: 0,
    sentences: [
      { id: 'c0_s0', order: 0, chapterId: 'chap_0', paraStart: true, text: '窗外下著雨。' },
      { id: 'c0_s1', order: 1, chapterId: 'chap_0', paraStart: true, text: '燈火忽明忽暗。' },
      { id: 'c0_s2', order: 2, chapterId: 'chap_0', paraStart: true, text: '門突然被推開。' },
      { id: 'c0_s3', order: 3, chapterId: 'chap_0', paraStart: true, text: '「誰在裡面？」' },
      { id: 'c0_s4', order: 4, chapterId: 'chap_0', paraStart: false, text: '林默沉聲問道。' }
    ]
  }
  const paragraphs = groupChapterParagraphs(chapter.sentences)
  const narrator: BookCharacter = {
    bookId: 'b1',
    id: NARRATOR_ID,
    name: '旁白',
    aliases: [],
    gender: 'neutral',
    ageGroup: 'adult',
    personality: '',
    voiceConfig: { provider: 'proxy', voiceId: 'zh-TW-HsiaoChenNeural' }
  }
  const llm: LlmSettings = { useProxy: true, apiKey: '', model: 'gemini-2.5-flash-lite', timeoutMs: 1500 }

  it('groups paragraphs and locates sentence paragraph index', () => {
    expect(paragraphs).toHaveLength(4)
    expect(paragraphs[3]!.sentences).toHaveLength(2)
    expect(findParagraphForSentence(paragraphs, 4)).toBe(3)
  })

  it('sends 3 preceding context paragraphs + 1 target paragraph, caches result, and registers new characters', async () => {
    const cacheMap = new Map<string, CachedParagraphScript>()
    const cache: ScriptCacheAdapter = {
      get: async id => cacheMap.get(id),
      put: async rec => { cacheMap.set(rec.id, rec) }
    }
    const onNewCharacters = vi.fn(async () => [narrator])
    const directFn = vi.fn(async (args) => {
      expect(args.contextParagraphs).toEqual(['窗外下著雨。', '燈火忽明忽暗。', '門突然被推開。'])
      expect(args.targetSentences).toHaveLength(2)
      return {
        model: 'gemini-2.5-flash-lite',
        newCharacters: [{ id: 'char_lin', name: '林默', gender: 'male' as const, ageGroup: 'youth' as const }],
        segments: [
          {
            segmentId: 'c0_s3_s0', sentenceId: 'c0_s3', sentenceIndex: 3,
            startOffset: 0, endOffset: 7, speakerId: 'char_lin', isNewCharacter: true,
            cleanText: '「誰在裡面？」', emotion: 'nervous' as const, intensity: 2, pauseAfterMs: 350
          },
          {
            segmentId: 'c0_s4_s0', sentenceId: 'c0_s4', sentenceIndex: 4,
            startOffset: 0, endOffset: 7, speakerId: NARRATOR_ID,
            cleanText: '林默沉聲問道。', emotion: 'neutral' as const, intensity: 1, pauseAfterMs: 650
          }
        ]
      }
    })

    const producer = new ScriptProducer({ scriptCache: cache, directFn, onNewCharacters })

    const first = await producer.getParagraphSegments({
      bookId: 'b1', chapter, paragraphIndex: 3, paragraphs, characters: [narrator],
      provider: 'proxy', apiBase: 'http://localhost:8000', llm
    })
    expect(first.fromCache).toBe(false)
    expect(first.fallback).toBe(false)
    expect(first.segments[0]!.speakerId).toBe('char_lin')
    expect(onNewCharacters).toHaveBeenCalledOnce()

    // Second call hits persistent cache with 0 LLM calls!
    const second = await producer.getParagraphSegments({
      bookId: 'b1', chapter, paragraphIndex: 3, paragraphs, characters: [narrator],
      provider: 'proxy', apiBase: 'http://localhost:8000', llm
    })
    expect(second.fromCache).toBe(true)
    expect(directFn).toHaveBeenCalledTimes(1)
  })

  it('gracefully falls back to narrator on LLM timeout/error without caching the failure', async () => {
    const cacheMap = new Map<string, CachedParagraphScript>()
    const cache: ScriptCacheAdapter = {
      get: async id => cacheMap.get(id),
      put: async rec => { cacheMap.set(rec.id, rec) }
    }
    const directFn = vi.fn(async () => { throw new Error('AbortError: timeout') })
    const producer = new ScriptProducer({ scriptCache: cache, directFn })

    const res = await producer.getParagraphSegments({
      bookId: 'b1', chapter, paragraphIndex: 3, paragraphs, characters: [narrator],
      provider: 'proxy', apiBase: 'http://localhost:8000', llm
    })
    expect(res.fallback).toBe(true)
    expect(res.segments).toHaveLength(2)
    expect(res.segments.every(s => s.speakerId === NARRATOR_ID)).toBe(true)
    expect(cacheMap.size).toBe(0) // 降級結果不寫入快取，下次仍可重試 LLM
  })
})
