export type TtsProviderId = 'proxy' | 'openai' | 'azure' | 'elevenlabs' | 'custom' | 'webspeech'

export type CharacterGender = 'male' | 'female' | 'neutral'
export type CharacterAgeGroup = 'child' | 'youth' | 'adult' | 'elder'

export interface CharacterVoiceConfig {
  provider: TtsProviderId
  voiceId: string
  /** 基礎音高微調 (-20 至 +20 百分比) */
  defaultPitch?: number
  /** 基礎語速微調 (0.8 至 1.2 倍率) */
  defaultRate?: number
}

/**
 * 全書角色註冊表項目（依 bookId 持久化於 IndexedDB）
 */
export interface BookCharacter {
  bookId: string
  id: string               // 例如 "char_narrator", "char_01"
  name: string             // 角色主要名稱
  aliases: string[]        // 別名與代稱（協助 LLM 進行指代消解）
  gender: CharacterGender
  ageGroup: CharacterAgeGroup
  personality: string      // 性格特徵簡述
  voiceConfig: CharacterVoiceConfig
  updatedAt?: number
}

export const NARRATOR_ID = 'char_narrator'
