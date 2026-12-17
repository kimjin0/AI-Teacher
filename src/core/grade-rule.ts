// 규칙 채점 (GUIDE 7.4). AI 없이 답을 기준 정답과 낱말 단위로 맞춰 본다.
// 같으면 정답이고, 다르면 다른 자리를 찾아 어떤 기술이 빠졌는지 어림한다.
// 어림이므로 틀린 답에는 pendingRegrade를 켜 둔다. AI가 붙으면 다시 채점한다.

import {
  ARTICLES, BE_PAST, BE_PRESENT, CONJUNCTIONS, LIGHT_VERBS, MODALS, PARTICIPLES, POSSESSIVES, PREPS, PLACE_PREPS, RELATIVES, SUBJECT_PRONOUNS,
  isBe, isTimeWord, lemmas, looksPast, shareLemma, verbInfo
} from './morph'
import { looksLikeTypo, tokenize, tokensWithSource, words } from './text'
import type { SkillId, SkillResult, Verdict } from './types'

export interface RuleGradeInput {
  en: string
  subject: string
  verb: string
  skills: SkillId[]
}

export interface Mark {
  text: string
  bad: boolean
}

export interface Fix {
  skill: SkillId
  /** "drink → drinks" 같은 고친 자리 */
  evidence: string
}

export interface RuleGrade {
  verdict: Verdict
  gradedBy: 'exact' | 'rule'
  pendingRegrade: boolean
  skills: SkillResult[]
  /** 설명할 기술 하나. 문장마다 규칙은 하나만 준다. */
  mainSkill: SkillId | null
  fixes: Fix[]
  expectedMarks: Mark[]
  answerMarks: Mark[]
}

/** 여러 개가 틀렸을 때 무엇을 설명할지 고르는 순서. 앞쪽이 더 중요하다. */
const PRIORITY: SkillId[] = [
  'skeleton', 'conj-clause', 'am-vs-like', 'dont-have-to', 'modal-choice', 'perfect-vs-past', 'if-when-present',
  'conj-choice', 'rel-who-that', 'participle-ing', 'participle-ed', 'to-inf', 'gerund',
  'perfect-form', 'modal-base', 'tense-choice', 'will-base', 'agree-over-phrase', 'rel-verb-agree', 'be-form', 'verb-s', 'past-irregular',
  'past-regular', 'object-order', 'prep-phrase-order', 'word-order', 'complement-adj', 'article-the', 'article-a',
  'article-none', 'possessive', 'for-since', 'collocation-verb', 'collocation-prep', 'prep-time', 'prep-place',
  'plural-noun', 'vocab', 'spelling'
]

/** 틀린 기술들 가운데 설명할 하나. 다 맞았으면 null. */
export function mainSkillOf(skills: SkillResult[]): SkillId | null {
  const failed = new Set(skills.filter((s) => !s.ok).map((s) => s.id))
  return PRIORITY.find((s) => failed.has(s)) ?? null
}

/** 문장에 달려 있지 않아도 모든 조립 답에서 기회로 세는 기술 */
export const IMPLICIT_SKILLS: SkillId[] = ['spelling', 'vocab']

type Op =
  | { type: 'eq'; e: number; a: number }
  | { type: 'sub'; e: number; a: number }
  | { type: 'del'; e: number }
  | { type: 'ins'; a: number }
  | { type: 'move'; e: number; a: number }

function related(e: string, a: string): boolean {
  if (ARTICLES.has(e) && (ARTICLES.has(a) || POSSESSIVES.has(a))) return true
  if (POSSESSIVES.has(e) && (ARTICLES.has(a) || POSSESSIVES.has(a) || SUBJECT_PRONOUNS.has(a))) return true
  if (PREPS.has(e) && PREPS.has(a)) return true
  if (isBe(e) && isBe(a)) return true
  // 같은 자리에서 서로 바꿔 쓰는 낱말들
  if (MODALS.has(e) && MODALS.has(a)) return true
  if (CONJUNCTIONS.has(e) && CONJUNCTIONS.has(a)) return true
  if ((e === 'for' || e === 'since') && (a === 'for' || a === 'since')) return true
  const light = (w: string): boolean => [...lemmas(w)].some((l) => LIGHT_VERBS.has(l))
  if (light(e) && light(a)) return true
  if (shareLemma(e, a)) return true
  if (a === `${e}ly`) return true
  return looksLikeTypo(e, a)
}

function align(E: string[], A: string[]): Op[] {
  const m = E.length
  const n = A.length
  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) d[i]![0] = i
  for (let j = 0; j <= n; j++) d[0]![j] = j
  const subCost = (i: number, j: number): number => {
    const e = E[i - 1]!
    const a = A[j - 1]!
    if (e === a) return 0
    return related(e, a) ? 1 : 3
  }
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + subCost(i, j))
    }
  }
  const ops: Op[] = []
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i]![j] === d[i - 1]![j - 1]! + subCost(i, j)) {
      ops.push(E[i - 1] === A[j - 1] ? { type: 'eq', e: i - 1, a: j - 1 } : { type: 'sub', e: i - 1, a: j - 1 })
      i--
      j--
    } else if (j > 0 && d[i]![j] === d[i]![j - 1]! + 1) {
      ops.push({ type: 'ins', a: j - 1 })
      j--
    } else {
      ops.push({ type: 'del', e: i - 1 })
      i--
    }
  }
  ops.reverse()

  // 빠진 낱말이 다른 자리에 그대로 있으면 순서 문제다.
  for (let x = 0; x < ops.length; x++) {
    const del = ops[x]!
    if (del.type !== 'del') continue
    const y = ops.findIndex((o) => o.type === 'ins' && A[o.a] === E[del.e])
    if (y < 0) continue
    const ins = ops[y] as { type: 'ins'; a: number }
    ops[x] = { type: 'move', e: del.e, a: ins.a }
    ops.splice(y, 1)
    if (y < x) x--
  }
  return ops
}

function findVerb(E: string[], verb: string[], from: number): number[] {
  if (verb.length === 0) return []
  const tryFrom = (start: number): number[] => {
    for (let i = start; i + verb.length <= E.length; i++) {
      if (verb.every((v, k) => E[i + k] === v)) return verb.map((_, k) => i + k)
    }
    return []
  }
  const hit = tryFrom(Math.min(from, E.length))
  return hit.length ? hit : tryFrom(0)
}

export function gradeByRule(sentence: RuleGradeInput, answer: string): RuleGrade {
  const expSrc = tokensWithSource(sentence.en)
  const ansSrc = tokensWithSource(answer)
  const E = expSrc.map((t) => t.tok)
  const A = ansSrc.map((t) => t.tok)
  const opportunities = [...new Set<SkillId>([...sentence.skills, ...IMPLICIT_SKILLS])]

  const plain = (text: string): Mark[] => words(text).map((w) => ({ text: w, bad: false }))

  if (E.length === A.length && E.every((t, i) => t === A[i])) {
    return {
      verdict: 'correct',
      gradedBy: 'exact',
      pendingRegrade: false,
      skills: opportunities.map((id) => ({ id, ok: true })),
      mainSkill: null,
      fixes: [],
      expectedMarks: plain(sentence.en),
      answerMarks: plain(answer)
    }
  }

  const verbTokens = tokenize(sentence.verb)
  const info = verbInfo(verbTokens)
  const verbIdx = findVerb(E, verbTokens, tokenize(sentence.subject).length)
  const mainIdx = verbIdx.length ? verbIdx[verbIdx.length - 1]! : -1
  const extraWill = info.tense !== 'will' && A.includes('will')

  // 5장 이후의 기술은 문장에 달려 있을 때만 짚는다. 겉모양으로 보는 어림이다.
  const has = (id: SkillId): boolean => sentence.skills.includes(id)
  const prepAt = (next: string | undefined, after: string | undefined): SkillId =>
    has('prep-time') && (isTimeWord(next) || isTimeWord(after))
      ? 'prep-time'
      : has('collocation-prep') && !has('prep-place')
        ? 'collocation-prep'
        : 'prep-place'
  const light = (w: string): boolean => [...lemmas(w)].some((l) => LIGHT_VERBS.has(l))
  const helper = verbTokens[0] ?? ''
  /** 진짜 동사가 아닌 자리에서 같은 동사의 다른 모양을 썼다 */
  const verbShape = (e: string, a: string, at: number): SkillId | null => {
    const prev = E[at - 1]
    const number = e === `${a}s` || a === `${e}s` || e === `${a}es` || a === `${e}es`
    if (has('rel-verb-agree') && prev !== undefined && RELATIVES.has(prev) && (number || (isBe(e) && isBe(a)))) return 'rel-verb-agree'
    if (isBe(e) || !shareLemma(e, a)) return null
    if (prev === 'to' && has('to-inf')) return 'to-inf'
    if (e.endsWith('ing')) return has('gerund') ? 'gerund' : has('participle-ing') ? 'participle-ing' : null
    if (has('participle-ed') && (e.endsWith('ed') || PARTICIPLES.has(e))) return 'participle-ed'
    return null
  }

  const ops = align(E, A)
  const fixes: Fix[] = []
  const add = (skill: SkillId, evidence: string): void => {
    fixes.push({ skill, evidence })
  }

  for (const op of ops) {
    if (op.type === 'eq') continue

    if (op.type === 'move') {
      add(has('prep-phrase-order') && PREPS.has(E[op.e]!) ? 'prep-phrase-order' : 'word-order', `${E[op.e]} 자리`)
      continue
    }

    if (op.type === 'sub') {
      const e = E[op.e]!
      const a = A[op.a]!
      const ev = `${a} → ${e}`
      if (verbIdx.includes(op.e)) {
        // 9~10장: have + 과거분사, 조동사 + 동사 그대로
        if (has('modal-choice') && MODALS.has(e) && MODALS.has(a)) add('modal-choice', ev)
        else if (has('modal-base') && MODALS.has(helper) && op.e !== verbIdx[0] && shareLemma(e, a)) add('modal-base', ev)
        else if (has('perfect-form') && (helper === 'have' || helper === 'has') && op.e !== verbIdx[0] && shareLemma(e, a)) add('perfect-form', ev)
        else if (has('collocation-verb') && light(e) && light(a) && !shareLemma(e, a)) add('collocation-verb', ev)
        else if (e === 'will') add('tense-choice', ev)
        else if (isBe(e) && isBe(a)) {
          const sameTime = (BE_PRESENT.has(e) && BE_PRESENT.has(a)) || (BE_PAST.has(e) && BE_PAST.has(a))
          add(!sameTime ? 'tense-choice' : has('agree-over-phrase') ? 'agree-over-phrase' : 'be-form', ev)
        } else if (isBe(e) !== isBe(a)) add('am-vs-like', ev)
        else if (shareLemma(e, a)) {
          if (extraWill) continue // will을 잘못 넣은 것으로 이미 센다
          if (info.tense === 'will') add('will-base', ev)
          else if (info.tense === 'present') add(looksPast(a) ? 'tense-choice' : has('agree-over-phrase') ? 'agree-over-phrase' : 'verb-s', ev)
          else if (info.irregular) add(a.endsWith('ed') ? 'past-irregular' : 'tense-choice', ev)
          else add(a.endsWith('d') ? 'past-regular' : 'tense-choice', ev)
        } else add(looksLikeTypo(e, a) ? 'spelling' : 'vocab', ev)
        continue
      }
      const shape = verbShape(e, a, op.e)
      if (shape) add(shape, ev)
      else if (has('for-since') && (e === 'for' || e === 'since') && (a === 'for' || a === 'since')) add('for-since', ev)
      else if (has('conj-choice') && CONJUNCTIONS.has(e) && CONJUNCTIONS.has(a)) add('conj-choice', ev)
      else if (has('rel-who-that') && RELATIVES.has(e) && RELATIVES.has(a)) add('rel-who-that', ev)
      else if (ARTICLES.has(e)) add(e === 'the' ? 'article-the' : 'article-a', ev)
      else if (POSSESSIVES.has(e) && (ARTICLES.has(a) || SUBJECT_PRONOUNS.has(a) || POSSESSIVES.has(a))) add('possessive', ev)
      else if (PREPS.has(e) && PREPS.has(a)) add(prepAt(E[op.e + 1], E[op.e + 2]), ev)
      else if (shareLemma(e, a) && (e === `${a}s` || a === `${e}s` || e === `${a}es` || a === `${e}es`)) add('plural-noun', ev)
      else if (a === `${e}ly`) add('complement-adj', ev)
      else add(looksLikeTypo(e, a) ? 'spelling' : 'vocab', ev)
      continue
    }

    if (op.type === 'del') {
      const e = E[op.e]!
      const ev = `${e} 빠짐`
      if (verbIdx.includes(op.e)) {
        if (e === 'will' && op.e !== mainIdx) add('tense-choice', ev)
        else add('skeleton', ev)
      } else if (ARTICLES.has(e)) add(e === 'the' ? 'article-the' : 'article-a', ev)
      else if (POSSESSIVES.has(e)) add('possessive', ev)
      else if (has('rel-who-that') && RELATIVES.has(e)) add('rel-who-that', ev)
      else if (has('for-since') && (e === 'for' || e === 'since')) add('for-since', ev)
      else if (has('conj-choice') && CONJUNCTIONS.has(e)) add('conj-choice', ev)
      else if (has('dont-have-to') && (e === 'not' || e === 'do' || e === 'does')) add('dont-have-to', ev)
      else if (e === 'to' && has('to-inf') && !ARTICLES.has(E[op.e + 1] ?? '') && !POSSESSIVES.has(E[op.e + 1] ?? '')) add('to-inf', ev)
      else if (PREPS.has(e)) add(prepAt(E[op.e + 1], E[op.e + 2]), ev)
      else add('vocab', ev)
      continue
    }

    const a = A[op.a]!
    const prev = A[op.a - 1]
    const next = A[op.a + 1]
    const ev = `${a} 필요 없음`
    // if · when 절에 will을 넣었다: 바른 답에는 will이 하나인데 답에는 둘이다
    if (a === 'will' && has('if-when-present') && E.includes('will')) add('if-when-present', ev)
    else if (a === 'will') add('tense-choice', ev)
    else if (a === 'to' && has('modal-base') && MODALS.has(prev ?? '')) add('modal-base', ev)
    else if (isBe(a)) add('am-vs-like', ev)
    else if (ARTICLES.has(a)) {
      const withPossessive = (next && POSSESSIVES.has(next)) || (prev && POSSESSIVES.has(prev))
      add(withPossessive ? 'possessive' : 'article-none', ev)
    } else if (a === 'to' && has('gerund') && (next ?? '').length > 0 && E.includes(`${next}ing`)) {
      add('gerund', ev)
    } else if (has('rel-who-that') && RELATIVES.has(a)) {
      add('rel-who-that', ev)
    } else if (PREPS.has(a)) {
      const afterVerb = prev !== undefined && mainIdx >= 0 && shareLemma(prev, E[mainIdx]!)
      add(afterVerb && !PLACE_PREPS.has(E[mainIdx + 1] ?? '') ? 'object-order' : prepAt(next, A[op.a + 2]), ev)
    } else add('vocab', ev)
  }

  if (fixes.length === 0) add('vocab', '낱말이 다름')

  const failed = new Set(fixes.map((f) => f.skill))
  const all = [...new Set<SkillId>([...opportunities, ...failed])]
  // 철자만 다르거나 낱말 하나만 다르면 문법은 맞은 것이다. 낱말 하나를 바꿔 쓴 것(빠짐 + 넣음)은 한 번으로 센다.
  const onlyWords = [...failed].every((s) => s === 'spelling' || s === 'vocab')
  const vocab = fixes.filter((f) => f.skill === 'vocab')
  const dropped = vocab.filter((f) => f.evidence.endsWith('빠짐')).length
  const added = vocab.filter((f) => f.evidence.endsWith('필요 없음')).length
  const otherWords = vocab.length - dropped - added + Math.max(dropped, added)
  const verdict: Verdict = onlyWords && otherWords <= 1 ? 'near' : 'wrong'
  const mainSkill = PRIORITY.find((s) => failed.has(s)) ?? null

  const badExp = new Set<number>()
  const badAns = new Set<number>()
  for (const op of ops) {
    if (op.type === 'eq') continue
    if ('e' in op) badExp.add(expSrc[op.e]!.src)
    if ('a' in op) badAns.add(ansSrc[op.a]!.src)
  }

  return {
    verdict,
    gradedBy: 'rule',
    pendingRegrade: true,
    skills: all.map((id) => ({ id, ok: !failed.has(id) })),
    mainSkill,
    fixes,
    expectedMarks: words(sentence.en).map((text, i) => ({ text, bad: badExp.has(i) })),
    answerMarks: words(answer).map((text, i) => ({ text, bad: badAns.has(i) }))
  }
}

/** 뼈대 칸의 답이 주어 + 동사와 같은가 */
export function skeletonMatches(sentence: { subject: string; verb: string }, skeletonAnswer: string): boolean {
  const want = tokenize(`${sentence.subject} ${sentence.verb}`)
  const got = tokenize(skeletonAnswer)
  return want.length === got.length && want.every((t, i) => t === got[i])
}
