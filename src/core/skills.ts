// 기술 상태 판정 (GUIDE 5.4). 순수 함수다.
// 입력은 시도 기록, 출력은 기술별 상태. 저장된 상태를 고치지 않고 매번 기록에서 계산한다.

import { SKILL_IDS, type Attempt, type Confidence, type SkillId } from './types'

export type SkillState = 'insufficient' | 'illusion' | 'unknown' | 'shaky' | 'know'

/** 기준값. 시작값이고 써 보면서 고친다. 고치면 GUIDE 5.4도 같이 고친다. */
export const THRESHOLDS = {
  window: 10,
  minOpportunities: 5,
  illusionCount: 2,
  unknownBelow: 0.6,
  knowAt: 0.9,
  sureShareOfAll: 0.5,
  sureShareOfCorrect: 0.7,
  minSessions: 2
}

/** "안다"가 된 뒤 확인 문제를 넣는 간격 (회차) */
export const RECHECK_INTERVALS = [1, 3, 7, 14]

export interface Opportunity {
  attemptId: string
  at: string
  sessionId: string
  sentenceId: string
  answer: string
  ok: boolean
  confidence: Confidence | null
}

export interface SkillReport {
  id: SkillId
  state: SkillState
  /** 최근 기회들. 오래된 것부터. */
  recent: Opportunity[]
  correct: number
  accuracy: number
  sureWrong: number
  /** 확신도를 받은 기회 수 */
  rated: number
}

export const STATE_LABEL: Record<SkillState, string> = {
  insufficient: '근거 부족',
  illusion: '착각',
  unknown: '모른다',
  shaky: '흔들린다',
  know: '안다'
}

function byTime(a: { at: string }, b: { at: string }): number {
  return a.at < b.at ? -1 : a.at > b.at ? 1 : 0
}

/** 기술 하나에 대한 기회를 시간순으로 모은다. 조립과 짝 대조만 근거로 쓴다. */
export function opportunitiesOf(id: SkillId, attempts: Attempt[]): Opportunity[] {
  const out: Opportunity[] = []
  for (const a of attempts) {
    if (a.mode !== 'build' && a.mode !== 'contrast') continue
    const hit = a.skills.find((s) => s.id === id)
    if (!hit) continue
    out.push({
      attemptId: a.id,
      at: a.at,
      sessionId: a.sessionId,
      sentenceId: a.sentenceId,
      answer: a.answer,
      ok: a.overridden ? true : hit.ok,
      confidence: a.confidence
    })
  }
  return out.sort(byTime)
}

export function judgeOne(id: SkillId, all: Opportunity[]): SkillReport {
  const t = THRESHOLDS
  const recent = all.slice(-t.window)
  const total = recent.length
  const correctOnes = recent.filter((o) => o.ok)
  const correct = correctOnes.length
  const accuracy = total ? correct / total : 0
  const sureWrong = recent.filter((o) => !o.ok && o.confidence === 'sure').length
  const rated = recent.filter((o) => o.confidence !== null).length
  const base = { id, recent, correct, accuracy, sureWrong, rated }

  if (total < t.minOpportunities) return { ...base, state: 'insufficient' }
  if (sureWrong >= t.illusionCount) return { ...base, state: 'illusion' }
  if (accuracy < t.unknownBelow) return { ...base, state: 'unknown' }
  if (accuracy < t.knowAt) return { ...base, state: 'shaky' }

  // 확신도를 받지 않은 기록은 "확실"로 세지 않는다.
  const sure = recent.filter((o) => o.confidence === 'sure').length
  const sureCorrect = correctOnes.filter((o) => o.confidence === 'sure').length
  if (sure / total < t.sureShareOfAll) return { ...base, state: 'shaky' }

  const sessions = new Set(recent.map((o) => o.sessionId)).size
  const lastOk = recent[recent.length - 1]?.ok === true
  const known = sureCorrect / correct >= t.sureShareOfCorrect && sessions >= t.minSessions && lastOk
  return { ...base, state: known ? 'know' : 'shaky' }
}

export function judgeSkills(attempts: Attempt[]): Record<SkillId, SkillReport> {
  const out = {} as Record<SkillId, SkillReport>
  for (const id of SKILL_IDS) out[id] = judgeOne(id, opportunitiesOf(id, attempts))
  return out
}

/**
 * 연습을 몰아줄 기술인가: 착각, 모른다, 흔들린다.
 * 다만 정답률은 기준을 넘는데 확신도를 받지 않아 "안다"가 못 된 기술은 뺀다.
 * 확신도는 개발 3단계에서 받기 시작한다. 그 전 기록 때문에 잘하는 기술에 문장을 몰아주지 않으려는 것이다.
 */
export function needsWork(r: SkillReport): boolean {
  if (r.state === 'illusion' || r.state === 'unknown') return true
  if (r.state !== 'shaky') return false
  return !(r.accuracy >= THRESHOLDS.knowAt && r.rated === 0)
}

/** 급한 순서: 착각 → 모른다 → 흔들린다. 같은 상태 안에서는 정답률이 낮은 쪽이 먼저. */
export function urgentSkills(reports: Record<SkillId, SkillReport>): SkillId[] {
  const rank: Partial<Record<SkillState, number>> = { illusion: 0, unknown: 1, shaky: 2 }
  return SKILL_IDS.filter((id) => needsWork(reports[id])).sort((a, b) => {
    const d = rank[reports[a].state]! - rank[reports[b].state]!
    return d !== 0 ? d : reports[a].accuracy - reports[b].accuracy
  })
}

/** 시도 기록에 나온 회차 id를 처음 나온 순서대로 */
export function sessionOrder(attempts: Attempt[]): string[] {
  const seen = new Set<string>()
  for (const a of [...attempts].sort(byTime)) seen.add(a.sessionId)
  return [...seen]
}

/**
 * "안다"인 기술에 확인 문제를 낼 때가 됐는가.
 * 안다가 된 뒤 1 → 3 → 7 → 14회차 간격으로 한 문제씩 넣는다.
 */
export function recheckDue(id: SkillId, attempts: Attempt[]): boolean {
  const order = sessionOrder(attempts)
  const index = new Map(order.map((s, i) => [s, i]))
  const all = opportunitiesOf(id, attempts)
  if (judgeOne(id, all).state !== 'know') return false

  // 지금의 "안다"가 어느 회차부터 이어졌는지 거슬러 올라간다.
  let since = order.length - 1
  for (let k = order.length - 2; k >= 0; k--) {
    const upTo = all.filter((o) => index.get(o.sessionId)! <= k)
    if (judgeOne(id, upTo).state !== 'know') break
    since = k
  }
  const withOpp = new Set(all.map((o) => index.get(o.sessionId)!))
  const checks = [...withOpp].filter((k) => k > since).length
  const last = Math.max(...withOpp)
  const gap = RECHECK_INTERVALS[Math.min(checks, RECHECK_INTERVALS.length - 1)]!
  const nextSession = order.length
  return nextSession - last >= gap
}
