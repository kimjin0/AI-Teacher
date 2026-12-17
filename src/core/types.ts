// 문서의 모양. Firestore·로컬 파일·AI 출력 어디서 오든 이 스키마로 확인한다. (GUIDE 8.3)
import { z } from 'zod'

export const SCHEMA = 1

export const SKILL_IDS = [
  'skeleton',
  'be-form',
  'article-a',
  'article-the',
  'article-none',
  'possessive',
  'prep-place',
  'plural-noun',
  'verb-s',
  'object-order',
  'complement-adj',
  'am-vs-like',
  'tense-choice',
  'past-regular',
  'past-irregular',
  'will-base',
  'prep-time',
  'prep-phrase-order',
  'agree-over-phrase',
  'to-inf',
  'gerund',
  'participle-ing',
  'participle-ed',
  'rel-who-that',
  'rel-verb-agree',
  'perfect-form',
  'perfect-vs-past',
  'for-since',
  'modal-base',
  'modal-choice',
  'dont-have-to',
  'conj-choice',
  'conj-clause',
  'if-when-present',
  'collocation-prep',
  'collocation-verb',
  'word-order',
  'spelling',
  'vocab'
] as const

export type SkillId = (typeof SKILL_IDS)[number]
export const zSkillId = z.enum(SKILL_IDS)

export function isSkillId(x: unknown): x is SkillId {
  return typeof x === 'string' && (SKILL_IDS as readonly string[]).includes(x)
}

export const zSentence = z.object({
  schema: z.literal(SCHEMA),
  id: z.string().min(1),
  ko: z.string().min(1),
  en: z.string().min(1),
  subject: z.string(),
  verb: z.string(),
  ipa: z.string().optional(),
  chapter: z.number().int().min(1),
  skills: z.array(zSkillId),
  origin: z.enum(['seed', 'ai']),
  note: z.string().optional(),
  day: z.string().optional(),
  date: z.string().optional()
})
export type Sentence = z.infer<typeof zSentence>

export const zSkillResult = z.object({ id: zSkillId, ok: z.boolean() })
export type SkillResult = z.infer<typeof zSkillResult>

export const zVerdict = z.enum(['correct', 'near', 'wrong'])
export type Verdict = z.infer<typeof zVerdict>

export const zConfidence = z.enum(['sure', 'unsure', 'guess'])
export type Confidence = z.infer<typeof zConfidence>

export const zAttempt = z.object({
  schema: z.literal(SCHEMA),
  id: z.string().min(1),
  at: z.string(),
  device: z.string(),
  sessionId: z.string(),
  mode: z.enum(['build', 'speak', 'drill', 'contrast']),
  chapter: z.number().int(),
  sentenceId: z.string(),
  answer: z.string(),
  skeletonAnswer: z.string().nullable(),
  confidence: zConfidence.nullable(),
  selfCause: z.enum(['verb-form', 'order', 'word', 'unknown']).nullable(),
  verdict: zVerdict,
  skills: z.array(zSkillResult),
  gradedBy: z.enum(['exact', 'ai', 'rule', 'self']),
  pendingRegrade: z.boolean(),
  overridden: z.boolean(),
  ms: z.number()
})
export type Attempt = z.infer<typeof zAttempt>

const zScore = z.object({ ok: z.number().int(), total: z.number().int() })

export const zSession = z.object({
  schema: z.literal(SCHEMA),
  id: z.string().min(1),
  startedAt: z.string(),
  endedAt: z.string(),
  device: z.string(),
  chapter: z.number().int(),
  wordLimit: z.number().int(),
  predicted: z.number().int().nullable(),
  build: zScore,
  speak: zScore,
  drill: zScore.nullable()
})
export type Session = z.infer<typeof zSession>

// "내 답도 맞다". 시도 문서를 고치지 않고 표시를 따로 추가한다.
export const zOverride = z.object({
  schema: z.literal(SCHEMA),
  id: z.string().min(1),
  at: z.string(),
  device: z.string(),
  attemptId: z.string()
})
export type Override = z.infer<typeof zOverride>

// 나중에 다시 채점한 결과. 시도 문서를 고치지 않고 따로 추가한다.
// 규칙 채점으로 남은 시도(pendingRegrade)에만 붙는다. 한 시도에 여러 개가 있으면 가장 먼저 쓴 것을 쓴다.
export const zRegrade = z.object({
  schema: z.literal(SCHEMA),
  id: z.string().min(1),
  at: z.string(),
  device: z.string(),
  attemptId: z.string(),
  verdict: zVerdict,
  skills: z.array(zSkillResult),
  /** ai: AI가 다시 채점했다. rule: AI의 답을 쓸 수 없어 규칙 채점을 그대로 둔다. */
  gradedBy: z.enum(['ai', 'rule'])
})
export type Regrade = z.infer<typeof zRegrade>

export interface Chapter {
  id: number
  stage: string
  title: string
  goal: string
  builds: string
  skills: SkillId[]
  allowed: string
  pass: { build: number; speak: number; outOf: number; consecutiveSessions: number }
}

export interface SkillInfo {
  id: SkillId
  label: string
  chapter: number
  why: string
  example: string
}
