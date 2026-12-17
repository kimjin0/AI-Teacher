// 분해 패스 (GUIDE 3장, 6장).
// 영어 문장을 보고 진짜 동사와 그 주어를 찾는다. 꾸미는 말(전치사구·분사구·관계절)을 걷어 내면 뼈대가 남는다.
// 두 회차에 한 번, 2문항을 회차 맨 앞에 넣는다.

import { z } from 'zod'
import { SCHEMA, type Attempt, type Session } from './types'

export const DRILL_LEVELS = ['prep', 'participle', 'relative', 'mixed'] as const
export type DrillLevel = (typeof DRILL_LEVELS)[number]

export const LEVEL_LABEL: Record<DrillLevel, string> = {
  prep: '전치사구',
  participle: '분사구',
  relative: '관계절',
  mixed: '섞인 것'
}

export const zDrill = z
  .object({
    schema: z.literal(SCHEMA),
    id: z.string().min(1),
    level: z.enum(DRILL_LEVELS),
    /** 문장을 낱말로 나눈 것. 문장부호는 낱말에 붙어 있다. */
    words: z.array(z.string().min(1)).min(3),
    /** 주어(핵심 낱말)와 진짜 동사의 자리 */
    subject: z.number().int().min(0),
    verb: z.number().int().min(0),
    /** 꾸미는 말의 구간 (s부터 e까지, 둘 다 포함) */
    spans: z.array(z.object({ s: z.number().int().min(0), e: z.number().int().min(0), t: z.enum(['prep', 'participle', 'relative']) })),
    skelKo: z.string().min(1),
    fullKo: z.string().min(1),
    why: z.string().min(1),
    verbWhy: z.string(),
    pattern: z.string(),
    origin: z.enum(['seed', 'ai'])
  })
  .refine((d) => d.subject < d.words.length && d.verb < d.words.length && d.subject !== d.verb, '주어·동사 자리가 문장 밖이다')
  .refine((d) => d.spans.every((s) => s.s <= s.e && s.e < d.words.length), '꾸미는 말 구간이 문장 밖이다')
  .refine((d) => d.spans.every((s) => (d.subject < s.s || d.subject > s.e) && (d.verb < s.s || d.verb > s.e)), '주어·동사가 꾸미는 말 안에 있다')
export type Drill = z.infer<typeof zDrill>

/** 한 회차에 내는 분해 문항 수 */
export const DRILL_COUNT = 2

export interface DrillGrade {
  verbOk: boolean
  subjectOk: boolean
  ok: boolean
}

export function gradeDrill(drill: Drill, verb: number, subject: number): DrillGrade {
  const verbOk = verb === drill.verb
  const subjectOk = subject === drill.subject
  return { verbOk, subjectOk, ok: verbOk && subjectOk }
}

/** 낱말이 꾸미는 말 안에 있는가 */
export function inSpan(drill: Drill, index: number): boolean {
  return drill.spans.some((s) => index >= s.s && index <= s.e)
}

/** 기록에 남길 답의 글. "belongs ← book"처럼 동사와 주어를 적는다. */
export function drillAnswer(drill: Drill, verb: number, subject: number): string {
  const clean = (i: number): string => (drill.words[i] ?? '').replace(/[.,!?]/g, '')
  return `${clean(verb)} ← ${clean(subject)}`
}

/** 분해 패스를 넣을 회차인가. 직전 회차에 하지 않았을 때만 넣는다. */
export function drillDue(sessions: Session[]): boolean {
  let last: Session | undefined
  for (const s of sessions) if (!last || s.endedAt > last.endedAt) last = s
  return !last || last.drill === null || last.drill.total === 0
}

/**
 * 이번 회차에 낼 분해 문항. 같은 기록이면 같은 문항이 나온다.
 * 덜 풀어 본 문항이 먼저고, 같으면 쉬운 것(전치사구 → 분사구 → 관계절 → 섞인 것)이 먼저다.
 * 맞힌 적이 없는 문항은 한 번 더 푼 것으로 치지 않아 다시 나온다.
 */
export function pickDrills(drills: Drill[], attempts: Attempt[], count = DRILL_COUNT): Drill[] {
  const solved = new Map<string, number>()
  for (const a of attempts) {
    if (a.mode === 'drill' && a.verdict === 'correct') solved.set(a.sentenceId, (solved.get(a.sentenceId) ?? 0) + 1)
  }
  const rank = (d: Drill): number => DRILL_LEVELS.indexOf(d.level)
  return drills
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (solved.get(a.d.id) ?? 0) - (solved.get(b.d.id) ?? 0) || rank(a.d) - rank(b.d) || a.i - b.i)
    .slice(0, count)
    .map((x) => x.d)
}

/** 회차의 분해 점수. 분해를 하지 않았으면 null. */
export function drillScore(sessionAttempts: Attempt[]): { ok: number; total: number } | null {
  const list = sessionAttempts.filter((a) => a.mode === 'drill')
  return list.length ? { ok: list.filter((a) => a.verdict === 'correct').length, total: list.length } : null
}
