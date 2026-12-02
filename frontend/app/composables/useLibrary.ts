import { db, type BookRecord } from '../utils/db'
import { detectFormat, parseBook } from '../utils/parsers'
import { loadBookCharacters } from '../utils/characterRegistry'
import { useReaderStore } from '../stores/reader'
import type { TtsProviderId } from '../types/character'

export function useLibrary() {
  const store = useReaderStore()
  const config = useRuntimeConfig()
  const status = ref('')
  const error = ref('')
  const books = ref<BookRecord[]>([])

  function activeTtsProvider(): TtsProviderId {
    return store.settings.ttsEngine === 'cloud' ? store.settings.cloud.provider : 'proxy'
  }

  async function refresh() {
    books.value = await db.books.orderBy('lastReadAt').reverse().toArray()
  }

  async function fulfillAcsm(file: File): Promise<{ blob: Blob; name: string; title?: string; author?: string }> {
    status.value = '正在連線 Adobe 履約伺服器兌換並解密書籍...'
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${config.public.acsmApiBase}/api/v1/acsm/fulfill`, { method: 'POST', body: form })
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      const d = body?.detail
      throw new Error(d?.code ? `${d.code}: ${d.message}` : `HTTP ${res.status}`)
    }
    const blob = await res.blob()
    const dec = (v: string | null) => (v ? decodeURIComponent(v) : undefined)
    const ext = blob.type.includes('pdf') ? 'pdf' : 'epub'
    return { blob, name: `book.${ext}`, title: dec(res.headers.get('X-Book-Title')), author: dec(res.headers.get('X-Book-Author')) }
  }

  async function importFile(file: File) {
    error.value = ''
    try {
      let fmt = detectFormat(file.name)
      if (!fmt) throw new Error('不支援的檔案格式')
      let blob: Blob = file
      let name = file.name
      let hint: { title?: string; author?: string } = {}
      if (fmt === 'acsm') {
        const r = await fulfillAcsm(file)
        blob = r.blob; name = r.name; hint = r
        fmt = detectFormat(name)!
      }
      status.value = '解析書籍中...'
      const parsed = await parseBook(blob, name, fmt)
      const total = parsed.chapters.reduce((n, c) => n + c.sentences.length, 0)
      if (!total) throw new Error('書中沒有可朗讀的文字')

      const now = Date.now()
      const record: BookRecord = {
        id: crypto.randomUUID(),
        title: hint.title || parsed.title,
        author: hint.author || parsed.author,
        format: fmt, fileSize: blob.size, totalChapters: parsed.chapters.length,
        createdAt: now, lastReadAt: now, fileBlob: blob
      }
      await db.books.add(record)
      store.openBook(record.id, record.title, record.author, parsed.chapters)
      const chars = await loadBookCharacters(record.id, activeTtsProvider(), store.settings.cloud.voice || undefined)
      store.setCharacters(chars)
      await refresh()
    } catch (e: any) {
      error.value = e?.message ?? String(e)
    } finally {
      status.value = ''
    }
  }

  async function openSaved(id: string) {
    error.value = ''
    try {
      const rec = await db.books.get(id)
      if (!rec) throw new Error('找不到書籍')
      status.value = '載入書籍中...'
      const parsed = await parseBook(rec.fileBlob, `${rec.title}.${rec.format}`, rec.format)
      const prog = await db.progress.get(id)
      const ci = Math.max(parsed.chapters.findIndex(c => c.id === prog?.chapterId), 0)
      store.openBook(id, rec.title, rec.author, parsed.chapters, ci, prog?.sentenceIndex ?? 0)
      const chars = await loadBookCharacters(id, activeTtsProvider(), store.settings.cloud.voice || undefined)
      store.setCharacters(chars)
      await db.books.update(id, { lastReadAt: Date.now() })
      await refresh()
    } catch (e: any) {
      error.value = e?.message ?? String(e)
    } finally {
      status.value = ''
    }
  }

  async function download(id: string) {
    error.value = ''
    try {
      const rec = await db.books.get(id)
      if (!rec) throw new Error('找不到書籍')
      const safe = rec.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'book'
      const url = URL.createObjectURL(rec.fileBlob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${safe}.${rec.format}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e: any) {
      error.value = e?.message ?? String(e)
    }
  }

  async function remove(id: string) {
    await db.books.delete(id)
    await db.progress.delete(id)
    await db.audioChunks.where('bookId').equals(id).delete()
    await db.characters.where('bookId').equals(id).delete()
    await db.scriptSegments.where('bookId').equals(id).delete()
    await refresh()
  }

  async function saveProgress() {
    if (!store.currentBookId || !store.chapter) return
    await db.progress.put({
      bookId: store.currentBookId,
      chapterId: store.chapter.id,
      sentenceIndex: store.sentenceIndex,
      percentage: store.percentage,
      updatedAt: Date.now()
    })
  }

  return { status, error, books, refresh, importFile, openSaved, download, remove, saveProgress }
}
