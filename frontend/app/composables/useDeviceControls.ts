import { watch } from 'vue'
import { useReaderStore } from '../stores/reader'

/** Media Session（鎖屏與藍牙耳機控制）+ 螢幕喚醒鎖，依播放狀態驅動。 */
export function useDeviceControls(h: {
  play(): void
  pause(): void
  stop?(): void
  next(): void
  prev(): void
}) {
  const store = useReaderStore()
  let lock: WakeLockSentinel | null = null

  async function acquire() {
    try {
      if ('wakeLock' in navigator && !lock) {
        lock = await navigator.wakeLock.request('screen')
        lock.addEventListener('release', () => { lock = null })
      }
    } catch { /* denied / unsupported */ }
  }
  async function release() {
    try { await lock?.release() } catch { /* ignore */ }
    lock = null
  }

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession
    const set = (a: MediaSessionAction, fn: () => void) => {
      try { ms.setActionHandler(a, fn) } catch { /* ignore unsupported action */ }
    }
    set('play', h.play)
    set('pause', h.pause)
    set('stop', () => (h.stop ? h.stop() : h.pause()))
    set('previoustrack', h.prev)
    set('nexttrack', h.next)
    set('seekbackward', h.prev)
    set('seekforward', h.next)
  }

  function updatePosition() {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return
    const total = store.sentences.length
    if (!total) return
    try {
      navigator.mediaSession.setPositionState({
        duration: total,
        playbackRate: store.settings.ttsRate,
        position: Math.min(store.sentenceIndex, total)
      })
    } catch { /* ignore */ }
  }

  watch(() => store.playbackStatus, (s) => {
    if (s === 'PLAYING') acquire(); else release()
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = s === 'PLAYING' ? 'playing' : s === 'PAUSED' ? 'paused' : 'none'
    }
    if (s === 'PLAYING') updatePosition()
  })

  watch(() => [store.bookTitle, store.bookAuthor, store.chapter?.title, store.activeSpeakerName], () => {
    if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
      const speakerHint = store.activeSpeakerName ? ` · ${store.activeSpeakerName}` : ''
      navigator.mediaSession.metadata = new MediaMetadata({
        title: (store.bookTitle || 'AI 有聲書閱讀器') + speakerHint,
        artist: store.bookAuthor || 'TTS Reader',
        album: store.chapter?.title ?? '',
        artwork: [
          { src: '/icon.svg', sizes: '512x512', type: 'image/svg+xml' }
        ]
      })
    }
  }, { immediate: true })

  watch(() => [store.chapterIndex, store.sentenceIndex], () => {
    if (store.playbackStatus === 'PLAYING') updatePosition()
  })

  // 分頁隱藏時喚醒鎖會被釋放；回到分頁時重新取得
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.playbackStatus === 'PLAYING') acquire()
  })
}
