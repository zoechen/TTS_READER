import type { AudioChunk } from '../types/audio'
import { db } from './db'

/** 預設最大音訊快取容量：200 MB */
export const DEFAULT_MAX_AUDIO_CACHE_BYTES = 200 * 1024 * 1024

export interface AudioCacheStore {
  get(key: string): Promise<AudioChunk | undefined>
  put(chunk: AudioChunk): Promise<void>
  clearBook(bookId: string): Promise<void>
  clearAll(): Promise<void>
  stats(bookId?: string): Promise<{ count: number; totalBytes: number }>
}

/** 建立決定性快取鍵（含 provider、語音、語速、音調、情緒與文字）。 */
export function buildAudioCacheKey(params: {
  provider: string
  voice: string
  rate: number
  pitchPct: number
  emotion?: string
  intensity?: number
  text: string
}): string {
  const rateFixed = Math.round(params.rate * 100) / 100
  const pitchFixed = Math.round(params.pitchPct * 10) / 10
  return [
    params.provider,
    params.voice,
    rateFixed,
    pitchFixed,
    params.emotion ?? 'neutral',
    params.intensity ?? 1,
    params.text
  ].join('\u0000')
}

export class IndexedDbAudioCache implements AudioCacheStore {
  constructor(private readonly maxBytes = DEFAULT_MAX_AUDIO_CACHE_BYTES) {}

  async get(key: string): Promise<AudioChunk | undefined> {
    try {
      const hit = await db.audioChunks.get(key)
      if (hit) {
        // 非同步更新 LRU 時間戳，不阻塞讀取
        db.audioChunks.update(key, { updatedAt: Date.now() }).catch(() => {})
      }
      return hit
    } catch {
      return undefined
    }
  }

  async put(chunk: AudioChunk): Promise<void> {
    try {
      await db.audioChunks.put(chunk)
      await this.evictIfNeeded()
    } catch {
      // IndexedDB 寫入失敗（如私密瀏覽配額滿）不可中斷播放
    }
  }

  async clearBook(bookId: string): Promise<void> {
    await db.audioChunks.where('bookId').equals(bookId).delete()
  }

  async clearAll(): Promise<void> {
    await db.audioChunks.clear()
  }

  async stats(bookId?: string): Promise<{ count: number; totalBytes: number }> {
    const items = bookId
      ? await db.audioChunks.where('bookId').equals(bookId).toArray()
      : await db.audioChunks.toArray()
    let totalBytes = 0
    for (const item of items) totalBytes += item.sizeBytes || item.audioBlob?.size || 0
    return { count: items.length, totalBytes }
  }

  private async evictIfNeeded(): Promise<void> {
    const all = await db.audioChunks.orderBy('updatedAt').toArray()
    let total = 0
    for (const item of all) total += item.sizeBytes || item.audioBlob?.size || 0
    if (total <= this.maxBytes) return

    const toDelete: string[] = []
    for (const item of all) {
      if (total <= this.maxBytes * 0.85) break
      toDelete.push(item.id)
      total -= item.sizeBytes || item.audioBlob?.size || 0
    }
    if (toDelete.length) await db.audioChunks.bulkDelete(toDelete)
  }
}

export const audioCache = new IndexedDbAudioCache()
