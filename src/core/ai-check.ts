// AI가 준 것을 코드가 다시 확인한다 (GUIDE 7.1, 7.4).
// AI는 채점·설명·문제 생성만 한다. 무엇을 기록으로 받아들일지는 여기서 정한다.

import type { ContrastItem } from './contrast'
import { CONTRAST_NONE } from './contrast'
import { skillInfo } from './curriculum'
import { gradeByRule, IMPLICIT_SKILLS, mainSkillOf, type Fix, type Mark, type RuleGrade, type RuleGradeInput } from './grade-rule'
import { isTimeWord, PREPS } from './morph'
import { sameAnswer, tokenize, wordCount, words } from './text'
import { isSkillId, SCHEMA, type Sentence, type SkillId, type SkillResult, type Verdict } from './types'

const HANGUL = /[가-힣]/
const implicit = (id: SkillId): boolean => IMPLICIT_SKILLS.includes(id)

// ── 채점 ─────────────────────────────────────────────────

/** 화면에 보여주고 기록에 남길 채점 결과. 규칙 채점과 AI 채점이 같은 모양이 된다. */
export interface Graded {
  verdict: Verdict
  gradedBy: 'exact' | 'rule' | 'ai'
  pendingRegrade: boolean
  skills: SkillResult[]
  /** 설명할 기술 하나 */
  mainSkill: SkillId | null
  fixes: Fix[]
  /** 보여줄 바른 답. 학습자 답을 가장 적게 고친 문장이다. */
  corrected: string
  expectedMarks: Mark[]
  answerMarks: Mark[]
  /** 기준 정답과 다르지만 맞는 표현으로 받아들였다 */
  alternative: boolean
  why: string
  example: string
}

export function fromRule(sentence: RuleGradeInput, rule: RuleGrade): Graded {
  const info = rule.mainSkill && rule.verdict === 'wrong' ? skillInfo(rule.mainSkill) : null
  return { ...rule, corrected: sentence.en, alternative: false, why: info?.why ?? '', example: info?.example ?? '' }
}

/** AI 채점 출력에서 코드가 읽는 부분 */
export interface AiGrade {
  verdict: Verdict
  accepted_alternative: boolean
  corrected: string
  skills: { id: string; ok: boolean; evidence: string }[]
  main_skill: string | null
  why: string
  example: string
}

/**
 * AI 채점을 기록할 모양으로 바꾼다. 앞뒤가 맞지 않으면 null (규칙 채점을 쓴다).
 * - 모르는 기술 id는 버린다.
 * - 판정은 기술별 결과와 맞춘다. 문법 기술이 하나라도 틀렸으면 near나 correct가 될 수 없다.
 */
export function fromAi(sentence: RuleGradeInput, answer: string, out: AiGrade): Graded | null {
  const failed = new Map<SkillId, string>()
  for (const s of out.skills) if (isSkillId(s.id) && !s.ok) failed.set(s.id, s.evidence.trim())

  let verdict: Verdict
  if (out.accepted_alternative) {
    verdict = 'correct'
    failed.clear()
  } else if ([...failed.keys()].some((id) => !implicit(id))) verdict = 'wrong'
  else if (failed.size > 0) verdict = out.verdict === 'wrong' ? 'wrong' : 'near'
  else if (out.verdict === 'correct') verdict = 'correct'
  else return null // 틀렸다면서 어느 기술인지 말하지 않았다

  const all = [...new Set<SkillId>([...sentence.skills, ...IMPLICIT_SKILLS, ...failed.keys()])]
  const skills = all.map((id) => ({ id, ok: !failed.has(id) }))
  const mainSkill =
    out.main_skill !== null && isSkillId(out.main_skill) && failed.has(out.main_skill) ? out.main_skill : mainSkillOf(skills)

  const alternative = verdict === 'correct' && !sameAnswer(answer, sentence.en)
  const corrected = verdict === 'correct' ? answer.trim() : out.corrected.trim() || sentence.en
  // 틀린 자리 표시는 바른 답과 낱말을 맞춰 보아 만든다.
  const diff = gradeByRule({ ...sentence, en: corrected }, answer)

  const info = mainSkill ? skillInfo(mainSkill) : null
  const why = out.why.trim()
  const example = out.example.trim()
  return {
    verdict,
    gradedBy: 'ai',
    pendingRegrade: false,
    skills,
    mainSkill,
    fixes: [...failed].map(([skill, evidence]) => ({ skill, evidence })),
    corrected,
    expectedMarks: diff.expectedMarks,
    answerMarks: diff.answerMarks,
    alternative,
    why: verdict === 'correct' ? '' : HANGUL.test(why) ? why : (info?.why ?? ''),
    example: verdict === 'correct' ? '' : example && !HANGUL.test(example) ? example : (info?.example ?? '')
  }
}

// ── 만든 문장 ────────────────────────────────────────────

export interface Candidate {
  ko: string
  en: string
  subject: string
  verb: string
  ipa?: string
  skills: string[]
}

export interface AcceptInput {
  chapter: number
  wordLimit: number
  /** 이보다 짧은 문장은 받지 않는다 (긴 문장을 청했을 때) */
  minWords?: number | null
  /** 겨냥한 기술. 있으면 문장이 그 기술을 달고 있어야 한다. */
  target: SkillId | null
  /** 이미 있는 문장 (영어) */
  existing: string[]
  makeId: () => string
}

export interface Rejected {
  en: string
  reason: string
}

const DET = '(?:the|a|an|my|your|his|her|our|their|this|that|these|those)'
/** -ing로 끝나지만 동사의 -ing가 아닌 낱말 */
const NOT_ING = '(?!morning|evening|building|thing|nothing|something|anything|everything|spring|meeting|wedding|painting|ceiling|king|ring|string|wing|sibling)'
const PARTICIPLE = 'written|taken|given|broken|seen|done|known|eaten|spoken|stolen|chosen|drawn|driven|forgotten|hidden|worn|grown|thrown'

/** [이 장부터 쓸 수 있다, 모양, 이름]. 그 장에 이르기 전에는 만든 문장에 있으면 버린다. */
const BANNED: [number, RegExp, string][] = [
  // 진행형은 12장 어디에서도 가르치지 않아 끝까지 받지 않는다.
  [13, /\b(am|is|are|was|were)\s+(\w+\s+)?\w+ing\b/i, '진행형'],
  [9, new RegExp(`\\b(have|has|had)\\s+(\\w+\\s+)?(\\w+(ed|en)|${PARTICIPLE}|gone|made|bought|met|lost|found|left|told|heard|kept|sent|said|paid|built)\\b`, 'i'), '완료형'],
  [8, /\b(who|whom|whose|which)\b/i, '관계절'],
  [8, /\bthat\s+(is|are|was|were|i|you|he|she|we|they|\w+ed|\w+[^s\W]s)\b/i, '관계절'],
  [10, /\b(can|could|should|must|may|might|would|shall)\b/i, '조동사'],
  [10, /\b(have|has|had)\s+to\s+[a-z]+/i, '조동사'],
  // 부정문은 10장(don't have to)부터, 의문문은 12장의 굳은 표현부터 받는다.
  [10, /\bnot\b|n't\b|\bnever\b/i, '부정문'],
  [12, /\?/, '의문문'],
  [11, /\b(because|although|though|if|when|while|unless)\b/i, '접속사'],
  [6, /\bto\s+(be|go|eat|read|see|play|study|buy|make|do|have|meet|watch|cook|clean|drink|write|drive|sleep|work|visit|learn|get)\b/i, 'to부정사'],
  [6, new RegExp(`\\b(enjoys?|enjoyed|finish(es|ed)?|likes?|liked|loves?|loved|keeps?|kept|stop(s|ped)?)\\s+${NOT_ING}\\w+ing\\b`, 'i'), '동명사'],
  [6, new RegExp(`\\b(about|after|before|without|for|of)\\s+${NOT_ING}\\w+ing\\b`, 'i'), '동명사'],
  [7, new RegExp(`\\b${DET}\\s+\\w+\\s+${NOT_ING}\\w+ing\\b`, 'i'), '분사구'],
  [7, new RegExp(`\\b\\w+\\s+(${PARTICIPLE}|\\w+ed)\\s+by\\b`, 'i'), '분사구'],
  [7, new RegExp(`\\b\\w+\\s+(${PARTICIPLE})\\s+(in|on|at|from|with|for)\\b`, 'i'), '분사구']
]

const PERFECT = new RegExp(`\\b(have|has)\\s+(?:(?:never|already|just|not)\\s+)?(${PARTICIPLE}|gone|been|[a-z]+ed|made|bought|met|had|lost|found|read|left|told|heard|kept|sent|said|paid|built|put|cut)\\b`, 'i')

/** 5장 이후의 기술은 문장에 그 모양이 있어야 달 수 있다. AI가 단 기술을 그대로 믿지 않는다. */
function hasShape(id: SkillId, en: string, verb: string): boolean {
  const T = tokenize(en)
  const verbAt = T.indexOf(tokenize(verb)[0] ?? '')
  switch (id) {
    case 'prep-time':
      return T.some((t, i) => (t === 'at' || t === 'on' || t === 'in') && (isTimeWord(T[i + 1]) || isTimeWord(T[i + 2])))
    case 'prep-phrase-order':
    case 'agree-over-phrase':
      // 주어와 동사 사이에 전치사구가 있다
      return verbAt > 1 && T.slice(1, verbAt).some((t) => PREPS.has(t))
    case 'to-inf':
      return /\bto\s+[a-z]+\b/i.test(en)
    case 'gerund':
    case 'participle-ing':
      return new RegExp(`\\b${NOT_ING}[a-z]+ing\\b`, 'i').test(en)
    case 'participle-ed':
      return new RegExp(`\\b(${PARTICIPLE}|[a-z]+ed)\\b`, 'i').test(en)
    case 'rel-who-that':
    case 'rel-verb-agree':
      return /\b(who|that|which)\b/i.test(en)
    case 'perfect-form':
      return PERFECT.test(en)
    case 'perfect-vs-past':
      // 현재완료 문장이거나, 때가 정해진 과거 문장이다
      return PERFECT.test(en) || /\b(yesterday|ago|last (night|week|month|year)|in (19|20)\d\d)\b/i.test(en)
    case 'for-since':
      return PERFECT.test(en) && /\b(for|since)\b/i.test(en)
    case 'modal-base':
    case 'modal-choice':
      return /\b(can|could|should|must|may|might|cannot)\b|\b(have|has|had) to\b/i.test(en)
    case 'dont-have-to':
      return /\b(do|does|did)(n't| not) have to\b|\bmust ?n(o|')t\b/i.test(en)
    case 'conj-choice':
    case 'conj-clause':
      return /\b(because|although|if|when)\b/i.test(en)
    case 'if-when-present':
      return /\b(if|when)\b/i.test(en) && /\b(will|won't)\b/i.test(en)
    default:
      // 연어(12장)는 모양으로 가릴 수 없다.
      return true
  }
}

/** 장의 범위를 넘는 모양이면 그 이름을, 아니면 null. 겉모양으로 보는 어림이다. */
export function outOfScope(en: string, chapter: number): string | null {
  for (const [from, pattern, name] of BANNED) if (chapter < from && pattern.test(en)) return name
  if (chapter < 4 && /\bwill\b/i.test(en)) return 'will'
  return null
}

/** 발음 기호는 보여 주기만 한다. 한글이 섞였거나 터무니없이 길면 버리고, 빗금으로 감싼다. */
function ipaOf(raw: string | undefined): { ipa?: string } {
  const body = (raw ?? '').trim().replace(/^[/[]+|[/\]]+$/g, '').trim()
  if (!body || body.length > 300 || HANGUL.test(body)) return {}
  return { ipa: `/${body}/` }
}

/** AI가 만든 문장 가운데 쓸 수 있는 것만 문장 문서로 만든다. */
export function acceptGenerated(candidates: Candidate[], input: AcceptInput): { accepted: Sentence[]; rejected: Rejected[] } {
  const accepted: Sentence[] = []
  const rejected: Rejected[] = []
  const taken = [...input.existing]

  for (const c of candidates) {
    const ko = c.ko.trim()
    let en = c.en.trim().replace(/\s+/g, ' ')
    const subject = c.subject.trim()
    const verb = c.verb.trim()
    const no = (reason: string): void => void rejected.push({ en, reason })

    if (!ko || !HANGUL.test(ko)) { no('한국어가 없다'); continue }
    if (!en || HANGUL.test(en)) { no('영어 문장이 아니다'); continue }
    if (!/[.!]$/.test(en)) en += '.'
    const count = wordCount(en)
    if (count < Math.max(2, input.minWords ?? 0) || count > input.wordLimit) { no(`단어 수 ${count}`); continue }
    const scope = outOfScope(en, input.chapter)
    if (scope) { no(`범위 밖: ${scope}`); continue }

    const tokens = new Set(tokenize(en))
    if (!subject || !verb || !tokenize(`${subject} ${verb}`).every((t) => tokens.has(t))) { no('뼈대가 문장과 맞지 않는다'); continue }
    if (taken.some((e) => sameAnswer(e, en))) { no('이미 있는 문장'); continue }

    const skills = [
      ...new Set<SkillId>([
        'skeleton',
        'word-order',
        ...c.skills.filter(isSkillId).filter((id) => !implicit(id) && skillInfo(id).chapter <= input.chapter && hasShape(id, en, verb))
      ])
    ]
    if (input.target && !skills.includes(input.target)) { no('겨냥한 기술이 없다'); continue }

    taken.push(en)
    accepted.push({
      schema: SCHEMA,
      id: input.makeId(),
      ko,
      en,
      subject,
      verb,
      ...ipaOf(c.ipa),
      // 장은 AI가 정하지 않는다. 달린 기술 가운데 가장 늦게 배우는 것의 장이다.
      chapter: Math.max(...skills.map((id) => skillInfo(id).chapter)),
      skills,
      origin: 'ai'
    })
  }
  return { accepted, rejected }
}

// ── 만든 짝 대조 ─────────────────────────────────────────

export const CONTRAST_MIN = 3
export const CONTRAST_MAX = 6

/** AI가 만든 짝 대조 가운데 쓸 수 있는 것. 3개가 안 되면 내지 않는다(빈 배열). */
export function acceptContrast(
  items: { text: string; options: string[]; answer: string; why: string }[],
  skill: SkillId
): ContrastItem[] {
  const out: ContrastItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const text = item.text.trim().replace(/_{2,}/g, '___')
    const options = [...new Set(item.options.map((o) => o.trim()).filter(Boolean))]
    const answer = item.answer.trim()
    const why = item.why.trim()
    if (text.split('___').length !== 2 || HANGUL.test(text)) continue
    if (options.length < 2 || options.length > 3 || !options.includes(answer)) continue
    if (options.some((o) => o !== CONTRAST_NONE && HANGUL.test(o))) continue
    if (!HANGUL.test(why) || words(text).length > 14 || seen.has(text)) continue
    seen.add(text)
    out.push({ id: `contrast:${skill}:${text}`, skill, text, options, answer, why })
    if (out.length >= CONTRAST_MAX) break
  }
  return out.length >= CONTRAST_MIN ? out : []
}

// ── 총평 ─────────────────────────────────────────────────

export const REVIEW_MAX_CHARS = 400

/** 총평에 받은 사실에 없는 숫자가 있으면 버린다(null). */
export function acceptReview(text: string, facts: string[]): string | null {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t || !HANGUL.test(t) || t.length > REVIEW_MAX_CHARS) return null
  const given = new Set(facts.join(' ').match(/\d+/g) ?? [])
  const said = t.match(/\d+/g) ?? []
  return said.every((n) => given.has(n)) ? t : null
}
