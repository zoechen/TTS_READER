import type { CharacterAgeGroup, CharacterGender, CharacterVoiceConfig, TtsProviderId } from '../types/character'

export interface VoiceOption {
  voiceId: string
  label: string
  gender: CharacterGender
  ageGroup: CharacterAgeGroup
  locale?: string
}

export const EDGE_VOICE_POOL: VoiceOption[] = [
  { voiceId: 'zh-TW-HsiaoChenNeural', label: '曉臻 (台灣女聲·旁白)', gender: 'female', ageGroup: 'adult', locale: 'zh-TW' },
  { voiceId: 'zh-TW-YunJheNeural', label: '雲哲 (台灣男聲·旁白)', gender: 'male', ageGroup: 'adult', locale: 'zh-TW' },
  { voiceId: 'zh-TW-HsiaoYuNeural', label: '曉雨 (台灣女聲·溫柔)', gender: 'female', ageGroup: 'youth', locale: 'zh-TW' },
  { voiceId: 'zh-CN-XiaoxiaoNeural', label: '曉曉 (溫潤女聲)', gender: 'female', ageGroup: 'adult', locale: 'zh-CN' },
  { voiceId: 'zh-CN-XiaoyiNeural', label: '曉伊 (少女/活潑)', gender: 'female', ageGroup: 'youth', locale: 'zh-CN' },
  { voiceId: 'zh-CN-YunxiNeural', label: '雲希 (青年男聲)', gender: 'male', ageGroup: 'youth', locale: 'zh-CN' },
  { voiceId: 'zh-CN-YunjianNeural', label: '雲健 (沉穩男聲)', gender: 'male', ageGroup: 'adult', locale: 'zh-CN' },
  { voiceId: 'zh-CN-YunyangNeural', label: '雲揚 (成熟/長者男聲)', gender: 'male', ageGroup: 'elder', locale: 'zh-CN' },
  { voiceId: 'zh-CN-YunxiaNeural', label: '雲夏 (少年/童聲)', gender: 'male', ageGroup: 'child', locale: 'zh-CN' },
  { voiceId: 'en-US-AvaNeural', label: 'Ava (EN Female)', gender: 'female', ageGroup: 'adult', locale: 'en-US' },
  { voiceId: 'en-US-AndrewNeural', label: 'Andrew (EN Male)', gender: 'male', ageGroup: 'adult', locale: 'en-US' }
]

export const OPENAI_VOICE_POOL: VoiceOption[] = [
  { voiceId: 'nova', label: 'Nova (女聲·溫潤)', gender: 'female', ageGroup: 'adult' },
  { voiceId: 'coral', label: 'Coral (女聲·清亮)', gender: 'female', ageGroup: 'youth' },
  { voiceId: 'shimmer', label: 'Shimmer (女聲·柔和)', gender: 'female', ageGroup: 'adult' },
  { voiceId: 'sage', label: 'Sage (女聲·沉靜)', gender: 'female', ageGroup: 'elder' },
  { voiceId: 'onyx', label: 'Onyx (男聲·深沉)', gender: 'male', ageGroup: 'adult' },
  { voiceId: 'echo', label: 'Echo (男聲·青年)', gender: 'male', ageGroup: 'youth' },
  { voiceId: 'ash', label: 'Ash (男聲·幹練)', gender: 'male', ageGroup: 'adult' },
  { voiceId: 'fable', label: 'Fable (敘事·中性)', gender: 'neutral', ageGroup: 'adult' },
  { voiceId: 'alloy', label: 'Alloy (中性·標準)', gender: 'neutral', ageGroup: 'adult' }
]

export const ELEVENLABS_VOICE_POOL: VoiceOption[] = [
  { voiceId: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah (女聲·溫柔)', gender: 'female', ageGroup: 'adult' },
  { voiceId: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel (女聲·旁白)', gender: 'female', ageGroup: 'adult' },
  { voiceId: 'AZnzlk1XvdvUeBnXmlld', label: 'Domi (女聲·青年)', gender: 'female', ageGroup: 'youth' },
  { voiceId: 'ErXwobaYiN019PkySvjV', label: 'Antoni (男聲·溫和)', gender: 'male', ageGroup: 'adult' },
  { voiceId: 'TxGEqnHWrfWFTfGW9XjX', label: 'Josh (男聲·青年)', gender: 'male', ageGroup: 'youth' },
  { voiceId: 'VR6AewLTigWG4xSOukaG', label: 'Arnold (男聲·沉厚)', gender: 'male', ageGroup: 'elder' }
]

export function getVoicePool(provider: TtsProviderId): VoiceOption[] {
  switch (provider) {
    case 'openai': return OPENAI_VOICE_POOL
    case 'elevenlabs': return ELEVENLABS_VOICE_POOL
    case 'azure':
    case 'proxy':
    case 'custom':
    default:
      return EDGE_VOICE_POOL
  }
}

/**
 * 依角色性別、年齡層與目前尚未重複使用的音色，智慧挑選最適合的配音配置。
 */
export function assignVoiceForCharacter(
  char: { gender: CharacterGender; ageGroup: CharacterAgeGroup; isNarrator?: boolean },
  usedVoiceIds: Set<string>,
  provider: TtsProviderId
): CharacterVoiceConfig {
  const pool = getVoicePool(provider)
  if (char.isNarrator) {
    const narratorVoice = pool.find(v => !usedVoiceIds.has(v.voiceId)) ?? pool[0]!
    return { provider, voiceId: narratorVoice.voiceId, defaultPitch: 0, defaultRate: 1.0 }
  }

  const score = (v: VoiceOption): number => {
    let s = 0
    if (char.gender !== 'neutral' && v.gender === char.gender) s += 10
    else if (char.gender === 'neutral') s += 4
    if (v.ageGroup === char.ageGroup) s += 5
    if (!usedVoiceIds.has(v.voiceId)) s += 8
    return s
  }

  const best = [...pool].sort((a, b) => score(b) - score(a))[0] ?? pool[0]!
  const reused = usedVoiceIds.has(best.voiceId)
  // 若角色眾多導致音色複用，自動微調音高避免聽感完全撞音
  const pitchByAge: Record<CharacterAgeGroup, number> = { child: 10, youth: 4, adult: 0, elder: -7 }
  const defaultPitch = reused ? (pitchByAge[char.ageGroup] || 3) : 0
  const defaultRate = char.ageGroup === 'elder' ? 0.94 : char.ageGroup === 'child' ? 1.05 : 1.0

  return {
    provider,
    voiceId: best.voiceId,
    defaultPitch,
    defaultRate
  }
}
