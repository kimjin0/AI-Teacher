// 장 통과와 문장 길이 (GUIDE 3장). 회차 기록과 시도 기록에서 매번 계산한다.

import { CHAPTERS } from './curriculum'
import type { Attempt, Chapter, Session, SkillId } from './types'

export interface Start {
  chapter: number
  wordLimit: number
}

export interface Score {
  ok: number
  total: number
}

export const WORD_LIMIT_MIN = 4
export const WORD_LIMIT_MAX = 14
/** 10문장 중 이만큼 한 번에 맞으면 한 단어 올린다 */
export const LENGTH_UP_AT = 8
/** 한 문장에서 문법 기술이 둘 이상 빠진 답이 이만큼 나오면 한 단어 줄인다 */
export const LENGTH_DOWN_AT = 3

const WORD_SKILLS = new Set<SkillId>(['spelling', 'vocab'])

function byEnd(a: Session, b: Session): number {
  return a.endedAt < b.endedAt ? -1 : a.endedAt > b.endedAt ? 1 : 0
}

/** 문법이 맞았는가. 철자·낱말만 다른 답(near)과 "내 답도 맞다"는 맞은 것으로 센다. */
export function grammarOk(a: Attempt): boolean {
  return a.overridden || a.verdict === 'correct' || a.verdict === 'near'
}

/**
 * 회차의 조립·말하기 점수.
 * 시도 기록이 있으면 거기서 센다("내 답도 맞다"가 나중에 붙어도 반영된다).
 * 없으면(앱 이전의 기록) 회차 문서에 적힌 숫자를 쓴다.
 */
export function sessionScores(session: Session, attempts: Attempt[]): { build: Score; speak: Score } {
  const mine = attempts.filter((a) => a.sessionId === session.id)
  const count = (mode: Attempt['mode'], fallback: Score): Score => {
    const list = mine.filter((a) => a.mode === mode)
    if (list.length === 0) return fallback
    return { ok: list.filter(grammarOk).length, total: list.length }
  }
  return { build: count('build', session.build), speak: count('speak', session.speak) }
}

function passes(score: Score, need: number, outOf: number): boolean {
  return score.total >= outOf && score.ok / score.total >= need / outOf
}

export function sessionPasses(session: Session, attempts: Attempt[], chapter: Chapter): boolean {
  const s = sessionScores(session, attempts)
  return passes(s.build, chapter.pass.build, chapter.pass.outOf) && passes(s.speak, chapter.pass.speak, chapter.pass.outOf)
}

/** 장의 기술 목록이 채워져 있어야 그 장을 공부할 수 있다. 5장 이후는 그 장에 들어갈 때 채운다. */
export function isReady(chapter: Chapter | undefined): boolean {
  return chapter !== undefined && chapter.skills.length > 0
}

export interface ChapterProgress {
  /** 지금 공부하는 장 */
  chapter: number
  /** 이 장에서 끝낸 회차 수 */
  sessionsInChapter: number
  /** 지금까지 연속으로 기준을 넘은 회차 수 */
  streak: number
  /** 통과에 필요한 연속 회차 수 */
  needed: number
  /** 12장을 모두 끝냈는가 */
  finished: boolean
  /** 이 장의 통과 기준은 넘었지만 다음 장의 내용이 아직 준비되지 않았다 */
  waiting: boolean
  /** 앱에서 통과한 장과 걸린 회차 수 */
  passed: { chapter: number; sessions: number }[]
}

export function chapterProgress(
  sessions: Session[],
  attempts: Attempt[],
  start: Start,
  chapters: Chapter[] = CHAPTERS
): ChapterProgress {
  let chapter = start.chapter
  let streak = 0
  let count = 0
  let finished = false
  let waiting = false
  const passed: { chapter: number; sessions: number }[] = []
  const last = Math.max(...chapters.map((c) => c.id))

  for (const s of [...sessions].sort(byEnd)) {
    if (finished || s.chapter !== chapter) continue
    const def = chapters.find((c) => c.id === chapter)
    if (!def) break
    count++
    if (waiting) continue
    streak = sessionPasses(s, attempts, def) ? streak + 1 : 0
    if (streak < def.pass.consecutiveSessions) continue
    if (chapter >= last) {
      passed.push({ chapter, sessions: count })
      finished = true
    } else if (isReady(chapters.find((c) => c.id === chapter + 1))) {
      passed.push({ chapter, sessions: count })
      chapter++
      streak = 0
      count = 0
    } else {
      // 다음 장의 내용이 들어오면 같은 기록에서 다시 계산해 넘어간다.
      waiting = true
    }
  }
  const def = chapters.find((c) => c.id === chapter)
  return {
    chapter,
    sessionsInChapter: count,
    streak,
    needed: def?.pass.consecutiveSessions ?? 2,
    finished,
    waiting,
    passed
  }
}

/** 하나를 고치면 다른 게 빠진 답: 한 문장에서 문법 기술이 둘 이상 틀렸다 */
function multiFail(a: Attempt): boolean {
  if (a.mode !== 'build' || grammarOk(a)) return false
  return a.skills.filter((s) => !s.ok && !WORD_SKILLS.has(s.id)).length >= 2
}

export interface WordLimit {
  limit: number
  /** 마지막 회차가 바꾼 양 (+1, 0, -1) */
  lastChange: number
  /** 지금 있는 가장 긴 문장에 닿아 더 올릴 수 없다 */
  atLongest: boolean
}

/**
 * 문장 길이 상한. 시작값에서 출발해 회차마다 올리거나 내린다.
 * 시도 기록이 없는 회차(앱 이전의 기록)는 건너뛴다. 시작값에 이미 반영돼 있다.
 * longest는 지금 낼 수 있는 가장 긴 문장의 단어 수다. 없는 길이까지 올리지 않는다.
 * 그 길이에서 한 회차만 길이를 올린다. 더 짧은 길이에서 한 회차는 지금 길이를 해냈다는 근거가 아니다.
 * (상한이 나중에 풀려도 지난 회차들 때문에 한꺼번에 여러 단어가 오르지 않는다.)
 */
export function wordLimit(sessions: Session[], attempts: Attempt[], start: Start, longest = WORD_LIMIT_MAX): WordLimit {
  const top = Math.max(start.wordLimit, Math.min(WORD_LIMIT_MAX, longest))
  let limit = start.wordLimit
  let lastChange = 0
  for (const s of [...sessions].sort(byEnd)) {
    const builds = attempts.filter((a) => a.sessionId === s.id && a.mode === 'build')
    if (builds.length === 0) continue
    const ok = builds.filter(grammarOk).length
    let change = 0
    if (builds.length >= 10 && ok / builds.length >= LENGTH_UP_AT / 10 && s.wordLimit >= limit) change = 1
    else if (builds.filter(multiFail).length >= LENGTH_DOWN_AT) change = -1
    const next = Math.min(top, Math.max(WORD_LIMIT_MIN, limit + change))
    lastChange = next - limit
    limit = next
  }
  return { limit, lastChange, atLongest: limit >= top }
}
