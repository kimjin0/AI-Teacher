// 회차 구성 (GUIDE 6장). 지도에서 조립 10문장을 끌어낸다.

import { CHAPTERS } from './curriculum'
import { recheckDue, sessionOrder, urgentSkills, type SkillReport } from './skills'
import { wordCount } from './text'
import { SKILL_IDS, type Attempt, type Sentence, type SkillId } from './types'

export const PLAN_SIZE = 10
export const SLOTS = { urgent: 6, chapter: 3, recheck: 1 }
/** 최근 이만큼의 회차에 낸 문장은 다시 내지 않는다 */
export const SKIP_RECENT_SESSIONS = 2

export type Slot = 'urgent' | 'chapter' | 'recheck'

export interface PlanItem {
  sentence: Sentence
  slot: Slot
  /** 이 문장이 겨냥한 기술 (급한 기술·확인 몫일 때) */
  target: SkillId | null
}

export interface PlanInput {
  sentences: Sentence[]
  attempts: Attempt[]
  reports: Record<SkillId, SkillReport>
  chapter: number
  wordLimit: number
  /** 섞는 순서를 정하는 씨앗. 같은 값이면 같은 계획이 나온다. */
  seed: number
}

export interface Plan {
  items: PlanItem[]
  urgent: SkillId[]
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 0x100000000
  }
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

/** 낼 수 있는 문장과, 문장마다 조립해 본 횟수 */
function candidates(input: Omit<PlanInput, 'reports' | 'seed'>): { inScope: Sentence[]; fresh: Sentence[]; tries: Map<string, number> } {
  const { sentences, attempts, chapter, wordLimit } = input
  const builds = attempts.filter((a) => a.mode === 'build')
  const recentSessions = new Set(sessionOrder(builds).slice(-SKIP_RECENT_SESSIONS))
  const recent = new Set(builds.filter((a) => recentSessions.has(a.sessionId)).map((a) => a.sentenceId))
  const tries = new Map<string, number>()
  for (const a of builds) tries.set(a.sentenceId, (tries.get(a.sentenceId) ?? 0) + 1)
  const inScope = sentences.filter((s) => s.chapter <= chapter && wordCount(s.en) <= wordLimit)
  return { inScope, fresh: inScope.filter((s) => !recent.has(s.id)), tries }
}

/** 이만큼 조립해 본 문장은 외워서 맞힐 수 있으므로 새 문장으로 치지 않는다 */
export const WORN_AFTER = 2
export const GENERATE_MIN = 3
export const GENERATE_MAX = 6

export interface GenerationNeed {
  target: SkillId | null
  count: number
  /** 이 길이 이상의 문장을 청한다. 길이 제한이 없으면 null. */
  minWords: number | null
}

/**
 * 회차를 짜기 전에 AI에게 만들어 달라고 할 문장 (GUIDE 7.1). 없으면 빈 배열.
 * 급한 기술에 낼 새 문장이 몫보다 적을 때, 낼 문장 자체가 10개가 안 될 때,
 * 문장 길이가 올라갔는데 그 길이의 문장이 없을 때만 만든다. 한 회차에 두 번까지 청한다.
 */
export function generationNeeds(input: Omit<PlanInput, 'seed'>): GenerationNeed[] {
  const { fresh, tries } = candidates(input)
  const ask = (short: number): number => Math.min(GENERATE_MAX, Math.max(GENERATE_MIN, short))
  const urgent = urgentSkills(input.reports)
    .slice(0, 2)
    .filter((id) => id !== 'spelling' && id !== 'vocab')
  const share = urgent.length === 1 ? SLOTS.urgent : SLOTS.urgent / 2
  const needs: GenerationNeed[] = []
  const unworn = fresh.filter((s) => (tries.get(s.id) ?? 0) < WORN_AFTER)
  // 지금 장의 문장이 먼저다. 그 장에서 배우는 것이 든 문장이 회차에 있어야 통과 회차로 센다.
  const own = CHAPTERS.find((c) => c.id === input.chapter)?.skills ?? []
  const ofChapter = unworn.filter((s) => s.chapter === input.chapter)
  if (own.length > 0 && ofChapter.length < SLOTS.chapter) {
    // 그 장의 기술 가운데 문장이 가장 적은 것을 겨냥한다.
    const count = (id: SkillId): number => ofChapter.filter((s) => s.skills.includes(id)).length
    const target = [...own].sort((a, b) => count(a) - count(b))[0]!
    needs.push({ target, count: ask(SLOTS.chapter - ofChapter.length), minWords: null })
  }
  for (const id of urgent) {
    if (needs.length >= 2 || needs.some((n) => n.target === id)) continue
    const have = fresh.filter((s) => s.skills.includes(id) && (tries.get(s.id) ?? 0) < WORN_AFTER).length
    if (have < share) needs.push({ target: id, count: ask(share - have), minWords: null })
  }
  if (needs.length === 0 && fresh.length < PLAN_SIZE) needs.push({ target: null, count: ask(PLAN_SIZE - fresh.length), minWords: null })
  // 지금 길이의 문장이 있어야 길이를 올린 것이 연습이 된다.
  const long = fresh.filter((s) => wordCount(s.en) >= input.wordLimit).length
  if (needs.length < 2 && long < GENERATE_MIN) needs.push({ target: null, count: GENERATE_MIN, minWords: input.wordLimit })
  return needs
}

export function planSession(input: PlanInput): Plan {
  const { attempts, reports, chapter, seed } = input
  const rand = rng(seed)

  const { inScope, fresh, tries } = candidates(input)
  // 문장이 모자라면 최근 문장도 다시 쓴다. 범위(장·길이)는 넘지 않는다.
  const pool = fresh.length < PLAN_SIZE ? inScope : fresh

  // 덜 풀어 본 문장이 먼저 오게 한다. 같은 횟수 안에서는 섞는다.
  const ordered = shuffle(pool, rand).sort((a, b) => (tries.get(a.id) ?? 0) - (tries.get(b.id) ?? 0))

  const items: PlanItem[] = []
  const used = new Set<string>()
  const take = (slot: Slot, target: SkillId | null, n: number, fits: (s: Sentence) => boolean): number => {
    let got = 0
    for (const s of ordered) {
      if (got >= n || items.length >= PLAN_SIZE) break
      if (used.has(s.id) || !fits(s)) continue
      used.add(s.id)
      items.push({ sentence: s, slot, target })
      got++
    }
    return got
  }

  // 1. 급한 기술 1~2개에 6문장
  const urgent = urgentSkills(reports).slice(0, 2)
  if (urgent.length === 1) take('urgent', urgent[0]!, SLOTS.urgent, (s) => s.skills.includes(urgent[0]!))
  if (urgent.length === 2) {
    const half = SLOTS.urgent / 2
    const first = take('urgent', urgent[0]!, half, (s) => s.skills.includes(urgent[0]!))
    const second = take('urgent', urgent[1]!, SLOTS.urgent - first, (s) => s.skills.includes(urgent[1]!))
    take('urgent', urgent[0]!, SLOTS.urgent - first - second, (s) => s.skills.includes(urgent[0]!))
  }

  // 2. "안다" 기술의 확인 1문장
  const due = SKILL_IDS.filter((id) => recheckDue(id, attempts))
  for (const id of shuffle(due, rand)) {
    if (take('recheck', id, SLOTS.recheck, (s) => s.skills.includes(id)) > 0) break
  }

  // 3. 나머지는 현재 장의 문장. 그래도 모자라면 앞 장의 문장으로 채운다.
  take('chapter', null, PLAN_SIZE, (s) => s.chapter === chapter)
  take('chapter', null, PLAN_SIZE, () => true)

  return { items: shuffle(items, rand), urgent }
}
