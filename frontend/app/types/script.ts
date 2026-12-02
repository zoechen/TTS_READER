export type EmotionType =
  | 'neutral'
  | 'sad'
  | 'angry'
  | 'excited'
  | 'whisper'
  | 'nervous'
  | 'sarcastic'
  | 'tender'

/**
 * LLM 結構化腳本輸出（錨定至 ReaderView.vue 的 SentenceItem.id）
 */
export interface ScriptSegment {
  segmentId: string        // 唯一切片 ID，例如 "chap_0_s4_s0"
  sentenceId: string       // 對應閱讀器 DOM 的 `<span :id="s.id">`
  sentenceIndex: number    // 章節內句子索引
  startOffset: number      // 在該句子內的起始字元索引
  endOffset: number        // 在該句子內的結束字元索引

  speakerId: string        // 對應 BookCharacter.id
  isNewCharacter?: boolean // 若為 true，觸發自動從音色池分配新聲音

  cleanText: string        // 清洗後的口語文本
  emotion: EmotionType     // 情緒標籤
  intensity: number        // 情緒強度 (1 至 3)
  pauseAfterMs: number     // 句尾停頓時間（毫秒）
}

export interface CachedParagraphScript {
  /** 複合主鍵：`${bookId}:${chapterId}:${paragraphIndex}` */
  id: string
  bookId: string
  chapterId: string
  paragraphIndex: number
  segments: ScriptSegment[]
  model: string
  updatedAt: number
}
