import { ref, readonly } from 'vue'
import { useReaderStore } from '../stores/reader'
import type { SpeakHandlers, SpeakOptions, TTSEngine } from '../engines/types'
import { WebSpeechEngine } from '../engines/webSpeech'
import { CloudEngine } from '../engines/cloud'
import { emotionToParams } from '../engines/ttsProviders'
import { resolveVoiceURI } from '../utils/voiceGender'
import { analyzeProsody, isSpeakable, NEUTRAL } from '../utils/prosody'
import { applyPronunciations, cleanForSpeech, parsePronunciations } from '../utils/pronounce'
import { DEFAULT_PRONUNCIATION_RULES } from '../utils/defaultPronunciations'
import { mergeDiscoveredCharacters } from '../utils/characterRegistry'
import {
  findParagraphForSentence,
  groupChapterParagraphs,
  ScriptProducer,
  type ParagraphGroup
} from '../utils/scriptProducer'
import { NARRATOR_ID, type BookCharacter } from '../types/character'
import type { SentenceItem } from '../types/reader'
import type { ScriptSegment } from '../types/script'

const voices = ref<SpeechSynthesisVoice[]>([])
const lastError = ref('')
const fallbackNotice = ref('')
const directing = ref(false)

let token = 0
let lastEventAt = 0
let heartbeat: ReturnType<typeof setInterval> | null = null
let bound = false
let webSpeech: WebSpeechEngine | null = null
let cloud: CloudEngine | null = null
let producer: ScriptProducer | null = null
let pauseTimer: ReturnType<typeof setTimeout> | null = null
let providerChecked = false

const clearPause = () => { if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null } }

export function useSpeechReader() {
  const store = useReaderStore()
  const apiBase = useRuntimeConfig().public.acsmApiBase

  webSpeech ??= new WebSpeechEngine()
  cloud ??= new CloudEngine(() => {
    const c = store.settings.cloud
    if (c.provider === 'proxy') {
      return {
        provider: 'proxy',
        endpoint: `${apiBase}/api/v1/tts`,
        apiKey: '',
        extraHeaders: '',
        bodyTemplate: '{"text":{{text}},"voice":{{voice}},"rate":{{rate}},"pitch":{{pitch}}}'
      }
    }
    return c
  })

  producer ??= new ScriptProducer({
    onNewCharacters: async (discovered) => {
      if (!store.currentBookId) return store.characters
      const prov = store.settings.ttsEngine === 'cloud' ? store.settings.cloud.provider : 'proxy'
      const updated = await mergeDiscoveredCharacters(store.currentBookId, store.characters, discovered, prov)
      store.setCharacters(updated)
      return updated
    }
  })

  if (!providerChecked && import.meta.client) {
    providerChecked = true
    fetch(`${apiBase}/api/v1/tts/config`).then(r => r.json())
      .then(j => { cloud!.serverProsody = j?.provider === 'edge' })
      .catch(() => { providerChecked = false })
  }

  if (!bound && webSpeech.isSupported()) {
    bound = true
    const load = () => { webSpeech!.loadVoices(); voices.value = webSpeech!.voices }
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
  }

  const engine = (): TTSEngine => (store.settings.ttsEngine === 'cloud' ? cloud! : webSpeech!)

  function voiceFor(overrideVoice?: string): string {
    if (overrideVoice) return overrideVoice
    const st = store.settings
    if (st.ttsEngine === 'cloud') {
      const c = st.cloud
      const g = st.voiceGender === 'female' ? c.voiceFemale : st.voiceGender === 'male' ? c.voiceMale : ''
      return g || c.voice
    }
    return resolveVoiceURI(voices.value, st.voiceMap[st.voiceGender], st.voiceGender)
  }

  function webSpeechFallbackVoice(): string {
    const st = store.settings
    return resolveVoiceURI(voices.value, st.voiceMap[st.voiceGender], st.voiceGender)
  }

  let rulesKey = '', rules: ReturnType<typeof parsePronunciations> = []
  function spoken(text: string) {
    const { pronunciationRules: raw, builtinPronunciations: builtin } = store.settings
    const key = `${builtin ? 1 : 0}\u0000${raw}`
    if (key !== rulesKey) {
      rulesKey = key
      rules = [...parsePronunciations(raw), ...(builtin ? DEFAULT_PRONUNCIATION_RULES : [])]
    }
    return cleanForSpeech(applyPronunciations(text, rules))
  }

  function prosodyFor(s: SentenceItem, following?: SentenceItem) {
    if (!store.settings.expressive) return NEUTRAL
    return analyzeProsody(s.text, { nextIsParaStart: !following || !!following.paraStart })
  }

  function singleVoiceOpts(s?: SentenceItem, following?: SentenceItem): SpeakOptions {
    const p = s ? prosodyFor(s, following) : NEUTRAL
    const st = store.settings
    return {
      rate: Math.min(Math.max(st.ttsRate * p.rateMul, 0.5), 2.5),
      pitch: st.ttsPitch,
      pitchPct: p.pitchPct,
      pauseAfterMs: st.expressive ? p.pauseAfterMs : 0,
      voice: voiceFor(),
      bookId: store.currentBookId ?? undefined,
      segmentId: s?.id
    }
  }

  function findCharacter(speakerId: string): BookCharacter | undefined {
    return store.characters.find(c => c.id === speakerId)
      ?? store.characters.find(c => c.id === NARRATOR_ID)
  }

  function segmentSpeakOpts(seg: ScriptSegment): SpeakOptions {
    const st = store.settings
    const char = findCharacter(seg.speakerId)
    const emo = emotionToParams(seg.emotion, seg.intensity)
    const charRate = char?.voiceConfig.defaultRate ?? 1.0
    const charPitch = char?.voiceConfig.defaultPitch ?? 0
    const rate = Math.min(Math.max(st.ttsRate * charRate * emo.rateMul, 0.5), 2.5)
    const pitchPct = Math.min(Math.max(charPitch + emo.pitchPct, -30), 30)
    const voice = st.ttsEngine === 'cloud'
      ? (char?.voiceConfig.voiceId || voiceFor())
      : webSpeechFallbackVoice()

    return {
      rate,
      pitch: st.ttsPitch,
      pitchPct,
      voice,
      emotion: seg.emotion,
      intensity: seg.intensity,
      pauseAfterMs: seg.pauseAfterMs,
      bookId: store.currentBookId ?? undefined,
      segmentId: seg.segmentId
    }
  }

  /**
   * 統一朗讀入口（含雲端失敗自動降級 Web Speech，維持聽書不中斷）。
   */
  function speakWithResilience(
    text: string,
    opts: SpeakOptions,
    myToken: number,
    onDone: () => void,
    onStarted?: () => void
  ) {
    const e = engine()
    const pauseMs = opts.pauseAfterMs ?? 0

    const scheduleAdvance = (usedWebAudio: boolean) => {
      if (myToken !== token || store.playbackStatus !== 'PLAYING') return
      // Web Audio API 已精準排程 pauseAfterMs，不重複 setTimeout
      if (usedWebAudio || pauseMs <= 0) {
        onDone()
      } else {
        pauseTimer = setTimeout(() => {
          pauseTimer = null
          if (myToken === token && store.playbackStatus === 'PLAYING') onDone()
        }, pauseMs)
      }
    }

    const runWebSpeechFallback = (reason: string) => {
      if (myToken !== token || store.playbackStatus !== 'PLAYING') return
      if (!webSpeech!.isSupported()) {
        lastError.value = reason
        stop()
        return
      }
      fallbackNotice.value = `雲端語音暫時不可用（${reason}），已自動降級為瀏覽器語音續播`
      const fbOpts: SpeakOptions = {
        ...opts,
        voice: webSpeechFallbackVoice()
      }
      webSpeech!.speak(text, fbOpts, {
        onStart: () => { lastEventAt = Date.now(); onStarted?.() },
        onActivity: () => { lastEventAt = Date.now() },
        onEnd: () => scheduleAdvance(false),
        onError: (msg) => {
          if (myToken !== token) return
          lastError.value = msg
          stop()
        }
      })
    }

    if (!e.isSupported()) {
      if (e.id === 'cloud') {
        runWebSpeechFallback('尚未設定雲端端點或金鑰')
      } else {
        lastError.value = '此瀏覽器不支援 Web Speech API'
        stop()
      }
      return
    }

    const handlers: SpeakHandlers = {
      onStart: () => {
        if (myToken !== token) return
        fallbackNotice.value = ''
        lastEventAt = Date.now()
        onStarted?.()
      },
      onActivity: () => { lastEventAt = Date.now() },
      onEnd: () => scheduleAdvance(e.id === 'cloud' && cloud!.handlesPauseInternally),
      onError: (msg) => {
        if (myToken !== token) return
        if (e.id === 'cloud') {
          console.warn('Cloud TTS failed, falling back to Web Speech:', msg)
          runWebSpeechFallback(msg)
        } else {
          console.error('TTS error:', msg)
          lastError.value = msg
          stop()
        }
      }
    }

    e.speak(text, opts, handlers)
  }

  function peekNextSingleVoice() {
    const e = engine()
    if (!e.prefetch) return
    // 預載接下來 2 句進入 ConcurrencyPool(3) + IndexedDB
    for (let offset = 1; offset <= 2; offset++) {
      const i = store.sentenceIndex + offset
      const inChapter = store.sentences[i]
      const s = inChapter ?? (offset === 1 ? store.chapters[store.chapterIndex + 1]?.sentences[0] : undefined)
      if (!s || !isSpeakable(s.text)) continue
      const nextAfter = inChapter ? store.sentences[i + 1] : store.chapters[store.chapterIndex + 1]?.sentences[1]
      e.prefetch(spoken(s.text), singleVoiceOpts(s, nextAfter))
    }
  }

  function prefetchMultiRoleSegments(segs: ScriptSegment[]) {
    const e = engine()
    if (!e.prefetch) return
    for (const seg of segs) {
      const txt = spoken(seg.cleanText)
      if (isSpeakable(txt)) e.prefetch(txt, segmentSpeakOpts(seg))
    }
  }

  function prefetchNextParagraph(paragraphs: ParagraphGroup[], currentParaIdx: number) {
    const nextParaIdx = currentParaIdx + 1
    if (!store.currentBookId || !store.chapter || nextParaIdx >= paragraphs.length) return
    const prov = store.settings.ttsEngine === 'cloud' ? store.settings.cloud.provider : 'proxy'
    producer!.getParagraphSegments({
      bookId: store.currentBookId,
      chapter: store.chapter,
      paragraphIndex: nextParaIdx,
      paragraphs,
      characters: store.characters,
      provider: prov,
      apiBase,
      llm: store.settings.llm
    }).then(({ segments }) => {
      // 預載下一段前 3 個切片音訊至並發池與 IndexedDB
      prefetchMultiRoleSegments(segments.slice(0, 3))
    }).catch(() => {})
  }

  async function speakCurrentMultiRole(myToken: number) {
    const chapter = store.chapter
    const bookId = store.currentBookId
    if (!chapter || !bookId) return stop()

    const paragraphs = groupChapterParagraphs(chapter.sentences)
    const paraIdx = findParagraphForSentence(paragraphs, store.sentenceIndex)
    const prov = store.settings.ttsEngine === 'cloud' ? store.settings.cloud.provider : 'proxy'

    directing.value = true
    const { segments } = await producer!.getParagraphSegments({
      bookId,
      chapter,
      paragraphIndex: paraIdx,
      paragraphs,
      characters: store.characters,
      provider: prov,
      apiBase,
      llm: store.settings.llm
    })
    directing.value = false

    if (myToken !== token || store.playbackStatus !== 'PLAYING') return

    // 找出目前句子之後（含目前句子）尚未播放的段落切片
    const currentSentenceId = store.currentSentence?.id
    const startIdx = segments.findIndex(s => s.sentenceId === currentSentenceId || s.sentenceIndex >= store.sentenceIndex)
    const queue = startIdx >= 0 ? segments.slice(startIdx) : segments

    // 啟動背景預載：本段剩餘切片 + 下一段腳本與音訊
    prefetchMultiRoleSegments(queue.slice(1, 4))
    prefetchNextParagraph(paragraphs, paraIdx)

    const playSegmentAt = (qIdx: number) => {
      if (myToken !== token || store.playbackStatus !== 'PLAYING') return
      if (qIdx >= queue.length) {
        // 本段全部播完 → 推進至下一段首句
        const lastSentIdx = queue[queue.length - 1]?.sentenceIndex ?? store.sentenceIndex
        store.setPosition(store.chapterIndex, lastSentIdx)
        if (store.next()) speakCurrent()
        else stop()
        return
      }

      const seg = queue[qIdx]!
      const text = spoken(seg.cleanText)
      if (!isSpeakable(text)) {
        playSegmentAt(qIdx + 1)
        return
      }

      // 同步畫面高亮至該切片所屬句子 + 更新目前說話角色標籤
      if (store.sentenceIndex !== seg.sentenceIndex) {
        store.setPosition(store.chapterIndex, seg.sentenceIndex)
      }
      store.setActiveSpeaker(seg.speakerId, seg.emotion)

      const opts = segmentSpeakOpts(seg)
      speakWithResilience(
        text,
        opts,
        myToken,
        () => playSegmentAt(qIdx + 1),
        () => {
          // 播放開始後繼續暖機後續 2 個切片
          prefetchMultiRoleSegments(queue.slice(qIdx + 1, qIdx + 3))
        }
      )
    }

    playSegmentAt(0)
  }

  function speakCurrent() {
    let sentence = store.currentSentence
    while (sentence && !isSpeakable(sentence.text)) {
      if (!store.next()) { stop(); return }
      sentence = store.currentSentence
    }
    if (!sentence) { stop(); return }

    const myToken = ++token
    clearPause()
    webSpeech?.cancel()
    cloud?.cancel()
    lastEventAt = Date.now()

    if (store.settings.multiRoleEnabled && store.currentBookId && store.chapter) {
      speakCurrentMultiRole(myToken).catch((e) => {
        if (myToken !== token) return
        directing.value = false
        lastError.value = e?.message ?? String(e)
        stop()
      })
      return
    }

    // 單聲線模式
    store.setActiveSpeaker(null, null)
    const e = engine()
    if (e.id === 'webspeech' && voices.value.length && store.settings.voiceMap[store.settings.voiceGender] && !voiceFor()) {
      lastError.value = `找不到指定的語音「${store.settings.voiceMap[store.settings.voiceGender]}」，改用預設語音`
    }
    const following = store.sentences[store.sentenceIndex + 1]
    const opts = singleVoiceOpts(sentence, following)
    speakWithResilience(
      spoken(sentence.text),
      opts,
      myToken,
      () => {
        if (store.next()) speakCurrent()
        else stop()
      },
      () => peekNextSingleVoice()
    )
  }

  /** 在選角面板試聽特定角色聲線（不影響正文位置）。 */
  function previewVoice(text: string, voiceId: string, pitchPct = 0, rateMul = 1.0) {
    pause()
    const myToken = ++token
    const st = store.settings
    const opts: SpeakOptions = {
      rate: Math.min(Math.max(st.ttsRate * rateMul, 0.5), 2.5),
      pitch: st.ttsPitch,
      pitchPct,
      voice: st.ttsEngine === 'cloud' ? voiceId : webSpeechFallbackVoice(),
      pauseAfterMs: 0
    }
    const e = engine()
    if (e.isSupported()) {
      e.speak(text, opts, {
        onEnd: () => {},
        onError: (msg) => {
          if (myToken !== token) return
          if (e.id === 'cloud' && webSpeech!.isSupported()) {
            webSpeech!.speak(text, { ...opts, voice: webSpeechFallbackVoice() }, { onEnd: () => {}, onError: () => {} })
          } else {
            lastError.value = msg
          }
        }
      })
    } else if (webSpeech!.isSupported()) {
      webSpeech!.speak(text, { ...opts, voice: webSpeechFallbackVoice() }, { onEnd: () => {}, onError: () => {} })
    }
  }

  function startHeartbeat() {
    stopHeartbeat()
    heartbeat = setInterval(() => {
      if (store.playbackStatus !== 'PLAYING') return
      if (pauseTimer || directing.value) return
      const anyActive = engine().isActive() || webSpeech!.isActive()
      if (!anyActive && Date.now() - lastEventAt > 10000) speakCurrent()
    }, 10000)
  }
  function stopHeartbeat() {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null }
  }

  function play() {
    if (!store.currentSentence) return
    lastError.value = ''
    fallbackNotice.value = ''
    store.setPlaybackStatus('PLAYING')
    speakCurrent()
    if (store.playbackStatus === 'PLAYING') startHeartbeat()
  }
  function pause() {
    if (store.playbackStatus !== 'PLAYING') return
    token++
    directing.value = false
    clearPause()
    webSpeech?.cancel()
    cloud?.cancel()
    store.setPlaybackStatus('PAUSED')
    stopHeartbeat()
  }
  function resume() { if (store.playbackStatus === 'PAUSED') play() }
  function stop() {
    token++
    directing.value = false
    clearPause()
    webSpeech?.cancel()
    cloud?.cancel()
    store.setPlaybackStatus('IDLE')
    stopHeartbeat()
  }
  function seekTo(index: number, chapterIndex = store.chapterIndex) {
    store.setPosition(chapterIndex, index)
    if (store.playbackStatus === 'PLAYING') speakCurrent()
    else play()
  }
  function next() {
    if (!store.next()) return stop()
    if (store.playbackStatus === 'PLAYING') speakCurrent()
  }
  function prev() {
    if (!store.prev()) return stop()
    if (store.playbackStatus === 'PLAYING') speakCurrent()
  }
  function toggle() {
    if (store.playbackStatus === 'PLAYING') pause()
    else if (store.playbackStatus === 'PAUSED') resume()
    else play()
  }
  function refresh() {
    if (store.playbackStatus === 'PLAYING') { webSpeech?.cancel(); cloud?.cancel(); speakCurrent() }
  }

  return {
    voices: readonly(voices),
    lastError: readonly(lastError),
    fallbackNotice: readonly(fallbackNotice),
    directing: readonly(directing),
    supported: webSpeech.isSupported(),
    play, pause, resume, stop, seekTo, next, prev, toggle, refresh, previewVoice
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    clearPause()
    if (heartbeat) clearInterval(heartbeat)
    webSpeech?.cancel()
    cloud?.cancel()
  })
}
