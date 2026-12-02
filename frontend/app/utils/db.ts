import Dexie, { type Table } from 'dexie'
import type { BookMetadata, ReadProgress } from '../types/reader'
import type { AudioChunk } from '../types/audio'
import type { BookCharacter } from '../types/character'
import type { CachedParagraphScript } from '../types/script'

export interface BookRecord extends BookMetadata {
  fileBlob: Blob
}

export class ReaderDatabase extends Dexie {
  books!: Table<BookRecord, string>
  progress!: Table<ReadProgress, string>
  audioChunks!: Table<AudioChunk, string>
  characters!: Table<BookCharacter, [string, string]>
  scriptSegments!: Table<CachedParagraphScript, string>

  constructor() {
    super('TTSReaderDB')
    this.version(1).stores({
      books: 'id, title, format, lastReadAt',
      progress: 'bookId, updatedAt'
    })
    this.version(2).stores({
      books: 'id, title, format, lastReadAt',
      progress: 'bookId, updatedAt',
      audioChunks: 'id, bookId, segmentId, updatedAt',
      characters: '[bookId+id], bookId',
      scriptSegments: 'id, bookId, [bookId+chapterId], updatedAt'
    })
  }
}

export const db = new ReaderDatabase()
