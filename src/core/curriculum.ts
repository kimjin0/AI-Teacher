import raw from './curriculum.json'
import type { Chapter, SkillId, SkillInfo } from './types'

export const CHAPTERS = raw.chapters as Chapter[]
export const SKILLS = raw.skills as SkillInfo[]

export const LAST_CHAPTER = CHAPTERS.length

export function chapterOf(id: number): Chapter {
  const found = CHAPTERS.find((c) => c.id === id)
  if (!found) throw new Error(`없는 장: ${id}`)
  return found
}

export function skillInfo(id: SkillId): SkillInfo {
  const found = SKILLS.find((s) => s.id === id)
  if (!found) throw new Error(`없는 기술: ${id}`)
  return found
}
