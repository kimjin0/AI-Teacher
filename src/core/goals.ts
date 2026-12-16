// 목표 지표 (GUIDE 9장). 개발 1단계에서는 다음 관문·다음에 할 것·회차 수·내 것이 된 문장만 계산한다.

import { chapterOf } from './curriculum'
import { grammarOk, LENGTH_UP_AT, type ChapterProgress } from './progress'
import type { Attempt, Session } from './types'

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
