// 분해 패스 (GUIDE 3장, 6장).
// 영어 문장을 보고 진짜 동사와 그 주어를 찾는다. 꾸미는 말(전치사구·분사구·관계절)을 걷어 내면 뼈대가 남는다.
// 두 회차에 한 번, 2문항을 회차 맨 앞에 넣는다.

import { z } from 'zod'
import { outOfScope } from './ai-check'
import { skillInfo } from './curriculum'
import { PARTICIPLES, PREPS, RELATIVES } from './morph'
import { wordCount } from './text'
import { SCHEMA, zSentence, type Attempt, type Sentence, type Session, type SkillId } from './types'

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

// ── AI가 만든 분해 문항 (GUIDE 7.1) ──────────────────────────
// AI는 낱말만 준다. 자리는 코드가 문장에서 찾고, 뼈대가 실제로 서는지 확인한 것만 쓴다.

/** 풀지 않은 문항이 이보다 적으면 새로 만든다 */
export const DRILL_GENERATE = 4
export const DRILL_WORDS_MIN = 6
export const DRILL_WORDS_MAX = 16

/** 한 번도 맞히지 못한 문항 수가 한 회차 몫보다 적으면 만들 문항 수를, 아니면 0을 돌려준다. */
export function drillNeed(drills: Drill[], attempts: Attempt[]): number {
  const solved = new Set(attempts.filter((a) => a.mode === 'drill' && a.verdict === 'correct').map((a) => a.sentenceId))
  return drills.filter((d) => !solved.has(d.id)).length < DRILL_COUNT ? DRILL_GENERATE : 0
}

export interface DrillCandidate {
  en: string
  /** 주어의 핵심 낱말 하나 */
  subject: string
  /** 진짜 동사 낱말 하나 */
  verb: string
  modifiers: { text: string; kind: string }[]
  ko: string
  skel_ko: string
  why: string
}

const clean = (w: string): string => w.toLowerCase().replace(/[.,!?]/g, '')
const HANGUL = /[가-힣]/
/** 주어와 동사 사이에 끼어도 뼈대를 깨지 않는 낱말 */
const BETWEEN_OK = new Set(['still', 'always', 'often', 'usually', 'never', 'sometimes', 'really', 'also', 'now'])
const SPAN_KINDS = ['prep', 'participle', 'relative'] as const
type SpanKind = (typeof SPAN_KINDS)[number]

function startsLike(kind: SpanKind, first: string): boolean {
  if (kind === 'prep') return PREPS.has(first)
  if (kind === 'relative') return first === 'whose' || RELATIVES.has(first)
  return first.endsWith('ing') || first.endsWith('ed') || PARTICIPLES.has(first)
}

/** AI가 만든 분해 문항 가운데 쓸 수 있는 것만 문항으로 만든다. */
export function acceptDrills(
  candidates: DrillCandidate[],
  input: { existing: Drill[]; makeId: () => string }
): { accepted: Drill[]; rejected: { en: string; reason: string }[] } {
  const accepted: Drill[] = []
  const rejected: { en: string; reason: string }[] = []
  const taken = new Set(input.existing.map((d) => d.words.map(clean).join(' ')))

  for (const c of candidates) {
    const en = c.en.trim().replace(/\s+/g, ' ')
    const no = (reason: string): void => void rejected.push({ en, reason })
    const texts = [c.ko, c.skel_ko, c.why].map((t) => t.trim())
    if (!en || HANGUL.test(en) || /[<>]/.test(en)) { no('영어 문장이 아니다'); continue }
    if (texts.some((t) => !HANGUL.test(t) || /[<>]/.test(t))) { no('한국어 뜻이나 해설이 없다'); continue }

    const words = en.split(' ')
    const T = words.map(clean)
    if (words.length < DRILL_WORDS_MIN || words.length > DRILL_WORDS_MAX) { no(`단어 수 ${words.length}`); continue }
    if (taken.has(T.join(' '))) { no('이미 있는 문항'); continue }

    // 주어와 동사는 문장에 꼭 한 번만 나와야 자리를 정할 수 있다.
    const where = (w: string): number => {
      const t = clean(w.trim())
      const first = T.indexOf(t)
      return first >= 0 && T.indexOf(t, first + 1) < 0 ? first : -1
    }
    const subject = where(c.subject)
    const verb = where(c.verb)
    if (subject < 0 || verb < 0) { no('주어나 동사를 문장에서 하나로 찾지 못했다'); continue }
    if (subject >= verb) { no('주어가 동사 뒤에 있다'); continue }

    // 꾸미는 말은 문장에 이어진 낱말로 있어야 하고, 서로 겹치지 않아야 한다.
    const spans: Drill['spans'] = []
    let bad = ''
    for (const m of c.modifiers) {
      const kind = SPAN_KINDS.find((k) => k === m.kind)
      const part = m.text.trim().split(/\s+/).map(clean).filter(Boolean)
      if (!kind || part.length === 0) { bad = '꾸미는 말의 종류를 모른다'; break }
      let s = -1
      for (let i = 0; i + part.length <= T.length; i++) {
        const free = !spans.some((x) => i <= x.e && i + part.length - 1 >= x.s)
        if (free && part.every((p, k) => T[i + k] === p)) { s = i; break }
      }
      if (s < 0) { bad = '꾸미는 말이 문장에 없거나 겹친다'; break }
      if (!startsLike(kind, part[0]!)) { bad = '꾸미는 말의 모양이 종류와 맞지 않는다'; break }
      spans.push({ s, e: s + part.length - 1, t: kind })
    }
    if (bad) { no(bad); continue }
    spans.sort((a, b) => a.s - b.s)

    const inside = (i: number): boolean => spans.some((x) => i >= x.s && i <= x.e)
    if (inside(subject) || inside(verb)) { no('주어나 동사가 꾸미는 말 안에 있다'); continue }
    // 이 연습의 요점: 주어와 동사 사이에 꾸미는 말이 끼어 있다.
    if (!spans.some((x) => x.s > subject && x.e < verb)) { no('주어와 동사 사이에 꾸미는 말이 없다'); continue }
    // 꾸미는 말을 걷어 내면 주어 바로 뒤에 동사가 와야 뼈대가 선다.
    const between = T.slice(subject + 1, verb).filter((_, k) => !inside(subject + 1 + k))
    if (between.some((w) => !BETWEEN_OK.has(w))) { no('꾸미는 말을 걷어 내도 뼈대가 서지 않는다'); continue }
    // 진짜 동사일 수 없는 모양
    const v = T[verb]!
    const before = T[verb - 1] ?? ''
    if (v.endsWith('ing') || before === 'to' || RELATIVES.has(before)) { no('동사 자리의 낱말이 진짜 동사가 아니다'); continue }

    // 난이도는 주어와 동사 사이에 낀 것으로 정한다. 동사 뒤의 전치사구는 찾기를 어렵게 하지 않는다.
    const kinds = [...new Set(spans.filter((x) => x.s > subject && x.e < verb).map((x) => x.t))]
    const drill = zDrill.safeParse({
      schema: SCHEMA,
      id: input.makeId(),
      level: kinds.length === 1 ? kinds[0] : 'mixed',
      words,
      subject,
      verb,
      spans,
      skelKo: texts[1],
      fullKo: texts[0],
      why: texts[2],
      verbWhy: '',
      pattern: '',
      origin: 'ai'
    })
    if (!drill.success) { no('문항 모양이 맞지 않는다'); continue }
    taken.add(T.join(' '))
    accepted.push(drill.data)
  }
  return { accepted, rejected }
}

// ── 분해한 문장을 조립 재료로 (GUIDE 3장) ────────────────────

const KIND_CHAPTER: Record<SpanKind, number> = { prep: 5, participle: 7, relative: 8 }

/**
 * 분해에서 푼 문장을 그 회차의 조립 문장으로 바꾼다. 지금 장의 범위와 문장 길이 안에 있을 때만 쓴다.
 * 범위는 꾸미는 말의 종류로 정한다(전치사구 5장, 분사구 7장, 관계절 8장).
 */
export function drillToSentence(drill: Drill, chapter: number, wordLimit: number): Sentence | null {
  const en = drill.words.join(' ')
  const needs = Math.max(4, ...drill.spans.map((x) => KIND_CHAPTER[x.t]))
  if (needs > chapter || wordCount(en) > wordLimit || outOfScope(en, chapter)) return null
  // 주어 앞에 꾸미는 말이 있으면 주어 덩어리를 가려낼 수 없다.
  if (drill.spans.some((x) => x.s < drill.subject)) return null
  const skills = new Set<SkillId>(['skeleton', 'word-order'])
  for (const x of drill.spans) {
    if (x.s < drill.subject || x.e > drill.verb) continue // 주어와 동사 사이의 것만 이 문장의 고비다
    const first = clean(drill.words[x.s]!)
    if (x.t === 'prep') {
      skills.add('prep-phrase-order')
      skills.add('agree-over-phrase')
    } else if (x.t === 'participle') skills.add(first.endsWith('ing') ? 'participle-ing' : 'participle-ed')
    else skills.add('rel-who-that')
  }
  const sentence = zSentence.safeParse({
    schema: SCHEMA,
    id: `from-${drill.id}`,
    ko: drill.fullKo,
    en,
    subject: drill.words.slice(0, drill.subject + 1).join(' '),
    verb: clean(drill.words[drill.verb]!),
    chapter: Math.max(...[...skills].map((id) => skillInfo(id).chapter)),
    skills: [...skills],
    origin: drill.origin
  })
  return sentence.success ? sentence.data : null
}
