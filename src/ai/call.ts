// Claude 호출. 메인 프로세스와 시험 스크립트가 함께 쓴다. 화면(렌더러)에서는 부르지 않는다.
// 출력은 구조화 출력으로 받고, 응답을 읽기 전에 stop_reason을 확인한다.

import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { z } from 'zod'
import { contrastPrompt, drillPrompt, generatePrompt, gradePrompt, reviewPrompt, SYSTEM } from './prompts'
import {
  zContrastOut, zDrillOut, zGenerateOut, zGradeOut, zReviewOut,
  type AiFailure, type ContrastIn, type ContrastOut, type DrillIn, type DrillOut, type GenerateIn, type GenerateOut, type GradeIn, type GradeOut,
  type ReviewIn, type ReviewOut
} from './schemas'

export type Kind = 'grade' | 'generate' | 'contrast' | 'review' | 'drill'

export interface Usage {
  kind: Kind
  /** 실제로 답한 모델. 거절 대비(fallback)로 다른 모델이 답했을 수 있다. */
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export interface Called<T> {
  data: T
  usage: Usage
}

export class AiError extends Error {
  constructor(readonly reason: AiFailure) {
    super(reason)
  }
}

interface Options {
  effort: 'low' | 'medium'
  /** 밀리초 */
  timeout: number
  maxRetries: number
}

// 채점은 한 문장마다 기다리는 일이라 오래 붙잡지 않는다. 안 되면 규칙 채점으로 내려간다.
const OPTIONS: Record<Kind, Options> = {
  grade: { effort: 'low', timeout: 20_000, maxRetries: 0 },
  generate: { effort: 'medium', timeout: 60_000, maxRetries: 1 },
  contrast: { effort: 'medium', timeout: 45_000, maxRetries: 0 },
  review: { effort: 'low', timeout: 30_000, maxRetries: 0 },
  drill: { effort: 'medium', timeout: 60_000, maxRetries: 1 }
}

async function call<S extends z.ZodType>(
  client: Anthropic,
  model: string,
  kind: Kind,
  schema: S,
  user: string
): Promise<Called<z.infer<S>>> {
  const o = OPTIONS[kind]
  let res
  try {
    res = await client.beta.messages.parse(
      {
        model,
        max_tokens: 16000,
        // 모델이 요청을 거절하면 서버가 권장 모델로 한 번 더 돌린다.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
        output_config: { effort: o.effort, format: betaZodOutputFormat(schema) }
      },
      { timeout: o.timeout, maxRetries: o.maxRetries }
    )
  } catch (err) {
    throw new AiError(reasonOf(err))
  }
  if (res.stop_reason === 'refusal') throw new AiError('refusal')
  if (res.stop_reason !== 'end_turn' || res.parsed_output == null) throw new AiError('bad-output')
  return {
    data: res.parsed_output,
    usage: {
      kind,
      model: res.model,
      input: res.usage.input_tokens,
      output: res.usage.output_tokens,
      cacheRead: res.usage.cache_read_input_tokens ?? 0,
      cacheWrite: res.usage.cache_creation_input_tokens ?? 0
    }
  }
}

export function reasonOf(err: unknown): AiFailure {
  if (err instanceof AiError) return err.reason
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return 'auth'
  if (err instanceof Anthropic.RateLimitError) return 'rate'
  if (err instanceof Anthropic.APIConnectionError) return 'offline'
  // 응답이 스키마에 맞지 않으면 SDK가 APIError가 아닌 오류를 던진다.
  if (err instanceof Anthropic.APIError) return 'error'
  return 'bad-output'
}

export const callGrade = (c: Anthropic, model: string, input: GradeIn): Promise<Called<GradeOut>> =>
  call(c, model, 'grade', zGradeOut, gradePrompt(input))
export const callGenerate = (c: Anthropic, model: string, input: GenerateIn): Promise<Called<GenerateOut>> =>
  call(c, model, 'generate', zGenerateOut, generatePrompt(input))
export const callContrast = (c: Anthropic, model: string, input: ContrastIn): Promise<Called<ContrastOut>> =>
  call(c, model, 'contrast', zContrastOut, contrastPrompt(input))
export const callReview = (c: Anthropic, model: string, input: ReviewIn): Promise<Called<ReviewOut>> =>
  call(c, model, 'review', zReviewOut, reviewPrompt(input))
export const callDrill = (c: Anthropic, model: string, input: DrillIn): Promise<Called<DrillOut>> =>
  call(c, model, 'drill', zDrillOut, drillPrompt(input))
