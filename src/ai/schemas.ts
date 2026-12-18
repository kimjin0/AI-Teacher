// AI 호출의 입력과 출력 모양 (GUIDE 7.1).
// 입력은 화면(렌더러)에서 메인 프로세스로 넘어올 때 확인하고, 출력은 구조화 출력의 스키마로 쓴다.
import { z } from 'zod'
import { SKILL_IDS, zSkillId } from '../core/types'

/** 고를 수 있는 모델. 값은 100만 토큰당 달러 (2026-11 기준). 사용량 어림에만 쓴다. */
export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', input: 4, output: 20, cacheRead: 0.2 },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', input: 2, output: 10, cacheRead: 0.1 },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', input: 0.1, output: 0.5, cacheRead: 0.01 }
] as const
export type ModelId = (typeof MODELS)[number]['id']
export const DEFAULT_MODEL: ModelId = 'claude-opus-5-5'

export function isModelId(x: unknown): x is ModelId {
  return MODELS.some((m) => m.id === x)
}

const text = (max: number) => z.string().max(max)

// ── 입력 ─────────────────────────────────────────────────

export const zGradeIn = z.object({
  chapter: z.number().int().min(1).max(12),
  ko: text(300),
  en: text(300),
  subject: text(100),
  verb: text(100),
  skills: z.array(zSkillId).max(SKILL_IDS.length),
  answer: text(300)
})
export type GradeIn = z.infer<typeof zGradeIn>

export const zGenerateIn = z.object({
  chapter: z.number().int().min(1).max(12),
  target: zSkillId.nullable(),
  count: z.number().int().min(1).max(10),
  wordLimit: z.number().int().min(3).max(20),
  /** 길이를 올린 직후에 긴 문장이 필요할 때만 준다 */
  minWords: z.number().int().min(2).max(20).nullable(),
  /** 학습자가 이미 본 낱말 */
  known: z.array(text(40)).max(800),
  /** 겹치면 안 되는 문장 (영어) */
  avoid: z.array(text(300)).max(300)
})
export type GenerateIn = z.infer<typeof zGenerateIn>

export const zContrastIn = z.object({
  chapter: z.number().int().min(1).max(12),
  skill: zSkillId,
  /** 이 기술에서 최근에 틀린 답 */
  misses: z.array(z.object({ answer: text(300), expected: text(300) })).max(10)
})
export type ContrastIn = z.infer<typeof zContrastIn>

export const zReviewIn = z.object({
  /** 코드가 계산한 사실. 한 줄에 하나. 총평은 여기 있는 것만 말할 수 있다. */
  facts: z.array(text(300)).min(1).max(40)
})
export type ReviewIn = z.infer<typeof zReviewIn>

export const zDrillIn = z.object({
  count: z.number().int().min(1).max(8),
  /** 겹치면 안 되는 문항 (영어) */
  avoid: z.array(text(300)).max(200)
})
export type DrillIn = z.infer<typeof zDrillIn>

// ── 출력 ─────────────────────────────────────────────────

export const zGradeOut = z.object({
  verdict: z.enum(['correct', 'near', 'wrong']),
  accepted_alternative: z.boolean(),
  corrected: z.string(),
  skills: z.array(z.object({ id: z.enum(SKILL_IDS), ok: z.boolean(), evidence: z.string() })),
  main_skill: z.enum(SKILL_IDS).nullable(),
  why: z.string(),
  example: z.string()
})
export type GradeOut = z.infer<typeof zGradeOut>

export const zGenerateOut = z.object({
  sentences: z.array(
    z.object({
      ko: z.string(),
      en: z.string(),
      subject: z.string(),
      verb: z.string(),
      ipa: z.string(),
      skills: z.array(z.enum(SKILL_IDS))
    })
  )
})
export type GenerateOut = z.infer<typeof zGenerateOut>

export const zContrastOut = z.object({
  items: z.array(
    z.object({
      text: z.string(),
      options: z.array(z.string()),
      answer: z.string(),
      why: z.string()
    })
  )
})
export type ContrastOut = z.infer<typeof zContrastOut>

export const zDrillOut = z.object({
  items: z.array(
    z.object({
      en: z.string(),
      subject: z.string(),
      verb: z.string(),
      modifiers: z.array(z.object({ text: z.string(), kind: z.enum(['prep', 'participle', 'relative']) })),
      ko: z.string(),
      skel_ko: z.string(),
      why: z.string()
    })
  )
})
export type DrillOut = z.infer<typeof zDrillOut>

export const zReviewOut = z.object({ text: z.string() })
export type ReviewOut = z.infer<typeof zReviewOut>

// ── 결과 봉투 ────────────────────────────────────────────
// 메인 프로세스가 화면에 돌려주는 모양. 키나 원문 오류는 넣지 않는다.

export type AiFailure = 'no-key' | 'offline' | 'auth' | 'rate' | 'refusal' | 'bad-output' | 'error'
export type AiResult<T> = { ok: true; data: T } | { ok: false; reason: AiFailure }

export interface AiStatus {
  hasKey: boolean
  /** 이 기기에서 키를 암호화해 둘 수 있는가 */
  canEncrypt: boolean
  model: ModelId
}

export interface AiUsage {
  /** 이번 달 (이 기기) */
  month: string
  calls: number
  inputTokens: number
  outputTokens: number
  /** 어림 금액 (달러). 가격을 모르는 모델로 처리된 호출은 빠진다. */
  dollars: number
}
