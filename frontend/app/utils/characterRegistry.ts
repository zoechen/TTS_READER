import { db } from './db'
import { assignVoiceForCharacter } from './voicePool'
import {
  NARRATOR_ID,
  type BookCharacter,
  type CharacterAgeGroup,
  type CharacterGender,
  type TtsProviderId
} from '../types/character'

export interface DiscoveredCharacterInput {
  id: string
  name: string
  aliases?: string[]
  gender: CharacterGender
  ageGroup: CharacterAgeGroup
  personality?: string
}

export function createDefaultNarrator(bookId: string, provider: TtsProviderId, preferredVoiceId?: string): BookCharacter {
  const voiceConfig = preferredVoiceId
    ? { provider, voiceId: preferredVoiceId, defaultPitch: 0, defaultRate: 1.0 }
    : assignVoiceForCharacter({ gender: 'female', ageGroup: 'adult', isNarrator: true }, new Set(), provider)
  return {
    bookId,
    id: NARRATOR_ID,
    name: '旁白',
    aliases: ['敘述者'],
    gender: 'neutral',
    ageGroup: 'adult',
    personality: '沉穩清晰、自然敘事',
    voiceConfig,
    updatedAt: Date.now()
  }
}

export async function loadBookCharacters(
  bookId: string,
  provider: TtsProviderId,
  preferredNarratorVoice?: string
): Promise<BookCharacter[]> {
  let list = await db.characters.where('bookId').equals(bookId).toArray()
  if (!list.some(c => c.id === NARRATOR_ID)) {
    const narrator = createDefaultNarrator(bookId, provider, preferredNarratorVoice)
    await db.characters.put(narrator)
    list = [narrator, ...list]
  }
  return sortCharacters(list)
}

export function sortCharacters(list: BookCharacter[]): BookCharacter[] {
  return [...list].sort((a, b) => {
    if (a.id === NARRATOR_ID) return -1
    if (b.id === NARRATOR_ID) return 1
    return a.id.localeCompare(b.id)
  })
}

export async function saveBookCharacter(char: BookCharacter): Promise<void> {
  await db.characters.put({ ...char, updatedAt: Date.now() })
}

export async function deleteBookCharacter(bookId: string, id: string): Promise<void> {
  if (id === NARRATOR_ID) return
  await db.characters.delete([bookId, id])
}

/**
 * 批次註冊由 Gemini 掃描或導演過程中發現的新角色，自動從音色池指派不撞音的聲音。
 */
export async function mergeDiscoveredCharacters(
  bookId: string,
  existing: BookCharacter[],
  discovered: DiscoveredCharacterInput[],
  provider: TtsProviderId
): Promise<BookCharacter[]> {
  const byId = new Map(existing.map(c => [c.id, c]))
  const byName = new Map(existing.map(c => [c.name.toLowerCase(), c]))
  const usedVoices = new Set(existing.map(c => c.voiceConfig.voiceId))
  const toPersist: BookCharacter[] = []

  for (const item of discovered) {
    if (!item.id || !item.name) continue
    if (byId.has(item.id) || byName.has(item.name.toLowerCase())) continue
    const voiceConfig = assignVoiceForCharacter(
      { gender: item.gender, ageGroup: item.ageGroup },
      usedVoices,
      provider
    )
    usedVoices.add(voiceConfig.voiceId)
    const created: BookCharacter = {
      bookId,
      id: item.id,
      name: item.name,
      aliases: item.aliases ?? [],
      gender: item.gender,
      ageGroup: item.ageGroup,
      personality: item.personality ?? '',
      voiceConfig,
      updatedAt: Date.now()
    }
    byId.set(created.id, created)
    byName.set(created.name.toLowerCase(), created)
    toPersist.push(created)
  }

  if (toPersist.length) {
    await db.characters.bulkPut(toPersist)
  }
  return sortCharacters([...byId.values()])
}

/**
 * 當使用者切換雲端 TTS Provider（例如 Edge → OpenAI）時，一鍵為全書角色重新分配該 Provider 的音色。
 */
export async function reassignVoicesForProvider(
  bookId: string,
  characters: BookCharacter[],
  provider: TtsProviderId
): Promise<BookCharacter[]> {
  const used = new Set<string>()
  const updated = sortCharacters(characters).map((ch) => {
    const voiceConfig = assignVoiceForCharacter(
      { gender: ch.gender, ageGroup: ch.ageGroup, isNarrator: ch.id === NARRATOR_ID },
      used,
      provider
    )
    used.add(voiceConfig.voiceId)
    return { ...ch, voiceConfig, updatedAt: Date.now() }
  })
  await db.characters.bulkPut(updated)
  return updated
}
