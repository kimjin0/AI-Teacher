// 목표 지표 (GUIDE 9장). 개발 1단계에서는 다음 관문·다음에 할 것·회차 수·내 것이 된 문장만 계산한다.

import { chapterOf, skillInfo } from './curriculum'
import { mainSkillOf } from './grade-rule'
import { grammarOk, LENGTH_UP_AT, type ChapterProgress } from './progress'
import { STATE_LABEL, urgentSkills, type SkillReport } from './skills'
import type { Attempt, Session, SkillId } from './types'

export type Cause = 'verb-form' | 'order' | 'word'

export const CAUSE_LABEL: Record<Cause | 'unknown', string> = {
  word: '단어',
  order: '순서',
  'verb-form': '동사 모양',
  unknown: '모르겠다'
}

const VERB_FORM = new Set<SkillId>([
  'skeleton', 'be-form', 'verb-s', 'am-vs-like', 'tense-choice', 'past-regular', 'past-irregular', 'will-base'
])
const ORDER = new Set<SkillId>(['word-order', 'object-order'])

/** 기술이 "단어 / 순서 / 동사 모양" 가운데 어디에 드는가 (GUIDE 5.6) */
export function causeOf(skill: SkillId): Cause {
  if (VERB_FORM.has(skill)) return 'verb-form'
  if (ORDER.has(skill)) return 'order'
  return 'word'
}

/** 틀린 답의 실제 원인. 맞은 답이면 null. */
export function actualCause(attempt: Attempt): Cause | null {
  if (grammarOk(attempt)) return null
  const main = mainSkillOf(attempt.skills)
  return main ? causeOf(main) : null
}

/** 스스로 짚은 원인이 맞은 비율. 짚은 적이 없으면 total이 0이다. */
export function selfCauseScore(attempts: Attempt[]): { hit: number; total: number } {
  let hit = 0
  let total = 0
  for (const a of attempts) {
    if (a.mode !== 'build' || a.selfCause === null) continue
    const actual = actualCause(a)
    if (actual === null) continue
    total++
    if (a.selfCause === actual) hit++
  }
  return { hit, total }
}

export interface Focus {
  id: SkillId
  label: string
  state: string
  /** "최근 10번 중 6번 맞혔다" 같은 근거 */
  evidence: string
}

/** 오늘 할 것: 가장 급한 기술 1~2개와 그 근거 */
export function todayFocus(reports: Record<SkillId, SkillReport>): Focus[] {
  return urgentSkills(reports).slice(0, 2).map((id) => {
    const r = reports[id]
    const base = `최근 ${r.recent.length}번 중 ${r.correct}번 맞혔다`
    const evidence =
      r.state === 'illusion' ? `${base}. 확실하다고 한 답이 ${r.sureWrong}번 틀렸다` : base
    return { id, label: skillInfo(id).label, state: STATE_LABEL[r.state], evidence }
  })
}

/** 다음 관문 한 줄 */
export function gateLine(p: ChapterProgress): string {
  if (p.finished) return '12장을 모두 끝냈다.'
  if (p.waiting) {
    return `${p.chapter}장 통과 기준을 넘었다. ${p.chapter + 1}장은 아직 준비되지 않아 ${p.chapter}장까지의 문장으로 복습한다.`
  }
  const def = chapterOf(p.chapter)
  const left = p.needed - p.streak
  const bar = `조립 ${def.pass.build}/${def.pass.outOf} · 말하기 ${def.pass.speak}/${def.pass.outOf}`
  if (p.streak > 0) return `${p.chapter}장 통과까지 ${left}회차 남음 (${bar} 이상을 한 번 더)`
  return `${p.chapter}장 통과: ${bar} 이상을 ${p.needed}회차 연속으로`
}

/** 문장 길이 관문 한 줄 */
export function lengthLine(limit: number): string {
  return `조립 ${LENGTH_UP_AT}/10을 넘으면 ${limit + 1}단어로 올라간다`
}

/** 다음 회차에 할 것 한 줄 */
export function nextUpLine(p: ChapterProgress, limit: number): string {
  if (p.finished) return '복습 회차: 조립 10문장 + 말하기'
  const def = chapterOf(p.chapter)
  const kind = p.waiting ? '복습 ' : ''
  return `${p.chapter}장 ${kind}${p.sessionsInChapter + 1}회차: ${def.title}. 조립 10문장(${limit}단어까지) + 말하기`
}

/** 내 것이 된 문장: 말하기에서 3초 안에 나온 문장 수 */
export function ownedSentences(attempts: Attempt[]): number {
  const ids = new Set<string>()
  for (const a of attempts) if (a.mode === 'speak' && grammarOk(a)) ids.add(a.sentenceId)
  return ids.size
}

/** 끝낸 회차 수. 날짜가 아니라 회차로 센다. */
export function sessionCount(sessions: Session[]): number {
  return sessions.length
}
