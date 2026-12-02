export interface WordBoundary {
  word: string
  startTimeMs: number
  endTimeMs: number
}

export type AudioChunkStatus = 'pending' | 'synthesizing' | 'ready' | 'error'

/**
 * TTS 音訊切片與 IndexedDB 持久化快取項目
 */
export interface AudioChunk {
  /** 決定性快取鍵（provider + voice + rate + pitch + emotion + text） */
  id: string
  bookId: string
  segmentId: string
  audioBlob: Blob
  durationMs: number
  sizeBytes: number
  wordBoundaries?: WordBoundary[]
  status: AudioChunkStatus
  updatedAt: number
}
