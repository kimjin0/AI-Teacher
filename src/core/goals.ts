// 목표 지표 (GUIDE 9장). 모두 기록에서 계산한다. 점수나 배지는 만들지 않고, 실제로 바뀐 것만 보여준다.

import { chapterOf, skillInfo } from './curriculum'
import { mainSkillOf } from './grade-rule'
import {
  chapterContent, CONTENT_MIN, grammarOk, LENGTH_UP_AT, scorePasses, sessionScores, type ChapterProgress
} from './progress'
import { STATE_LABEL, urgentSkills, type SkillReport } from './skills'
import { sameAnswer } from './text'
import type { Attempt, Sentence, Session, SkillId } from './types'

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

/**
 * 가장 최근 회차가 점수는 넘었는데 그 장의 문장이 모자라 통과 회차로 세지 않았으면 그 까닭 한 줄. 아니면 빈 글.
 */
export function contentLine(sessions: Session[], attempts: Attempt[], p: ChapterProgress): string {
  if (p.finished || p.waiting) return ''
  let last: Session | undefined
  for (const s of sessions) if (s.chapter === p.chapter && (!last || s.endedAt > last.endedAt)) last = s
  if (!last) return ''
  const def = chapterOf(p.chapter)
  const n = chapterContent(last, attempts, def)
  if (n === null || n >= CONTENT_MIN || !scorePasses(last, attempts, def)) return ''
  return `지난 회차는 점수는 넘었지만 ${p.chapter}장의 문장이 ${n}개뿐이라 통과 회차로 세지 않았다. ${CONTENT_MIN}개부터 센다.`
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

/** 내 것이 된 문장: 말하기에서 제한 시간 안에 나온 문장 수 */
export function ownedSentences(attempts: Attempt[]): number {
  const ids = new Set<string>()
  for (const a of attempts) if (a.mode === 'speak' && grammarOk(a)) ids.add(a.sentenceId)
  return ids.size
}

/** 끝낸 회차 수. 날짜가 아니라 회차로 센다. */
export function sessionCount(sessions: Session[]): number {
  return sessions.length
}

const byEnd = (a: Session, b: Session): number => (a.endedAt < b.endedAt ? -1 : a.endedAt > b.endedAt ? 1 : 0)

/**
 * 연속 회차: 통과 기준(조립·말하기 8/10)을 넘은 회차가 가장 최근부터 몇 번 이어졌는가.
 * 날짜가 아니라 회차로 센다. 며칠 쉬어도 끊기지 않고, 기준에 못 미친 회차에서만 끊긴다.
 */
export function passStreak(sessions: Session[], attempts: Attempt[]): number {
  let n = 0
  for (const s of [...sessions].sort(byEnd).reverse()) {
    if (!scorePasses(s, attempts, chapterOf(s.chapter))) break
    n++
  }
  return n
}

export interface Prediction {
  sessionId: string
  predicted: number
  actual: number
  /** 예측과 실제의 차이 (0이면 정확히 맞혔다) */
  gap: number
}

/** 예측 정확도: 예측을 적은 회차들의 예측과 실제. 오래된 것부터, 최근 n개. */
export function predictionTrend(sessions: Session[], attempts: Attempt[], n = 5): Prediction[] {
  const out: Prediction[] = []
  for (const s of [...sessions].sort(byEnd)) {
    if (s.predicted === null) continue
    const actual = sessionScores(s, attempts).build.ok
    out.push({ sessionId: s.id, predicted: s.predicted, actual, gap: Math.abs(s.predicted - actual) })
  }
  return out.slice(-n)
}

/** 예측 추이 한 줄. 예측한 회차가 없으면 빈 글. */
export function predictionLine(trend: Prediction[]): string {
  if (trend.length === 0) return ''
  if (trend.length === 1) return `예측 ${trend[0]!.predicted} · 실제 ${trend[0]!.actual}`
  return `예측과 실제의 차이: ${trend.map((t) => t.gap).join(' → ')} (최근 ${trend.length}회차)`
}

export interface BeforeAfter {
  sentenceId: string
  ko: string
  /** 예전에 틀린 내 답 */
  before: string
  /** 나중에 맞힌 내 답 */
  after: string
  beforeAt: string
  afterAt: string
  /** 맞힌 답이 나온 회차 */
  sessionId: string
}

/**
 * 전과 지금: 예전에 틀린 문장을 나중에 맞힌 기록. 가장 최근에 맞힌 것부터.
 * 문장마다 처음 틀린 답과, 그 뒤에 가장 최근에 맞힌 답을 짝짓는다. 실제로 쓴 답만 보여준다.
 */
export function beforeAfter(attempts: Attempt[], sentences: Sentence[]): BeforeAfter[] {
  const bySentence = new Map<string, Attempt[]>()
  for (const a of attempts) {
    if (a.mode !== 'build' || !a.answer.trim()) continue
    const list = bySentence.get(a.sentenceId)
    if (list) list.push(a)
    else bySentence.set(a.sentenceId, [a])
  }
  const ko = new Map(sentences.map((s) => [s.id, s.ko]))
  const out: BeforeAfter[] = []
  for (const [sentenceId, list] of bySentence) {
    list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    // "내 답도 맞다"로 뒤집은 답은 틀린 답이 아니다.
    const wrong = list.find((a) => a.verdict === 'wrong' && !a.overridden)
    if (!wrong) continue
    const right = [...list].reverse().find((a) => a.at > wrong.at && a.verdict === 'correct')
    const text = ko.get(sentenceId)
    if (!right || !text || sameAnswer(wrong.answer, right.answer)) continue
    out.push({ sentenceId, ko: text, before: wrong.answer, after: right.answer, beforeAt: wrong.at, afterAt: right.at, sessionId: right.sessionId })
  }
  return out.sort((a, b) => (a.afterAt < b.afterAt ? 1 : a.afterAt > b.afterAt ? -1 : 0))
}
