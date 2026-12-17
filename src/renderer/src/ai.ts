// 화면에서 AI를 부르는 곳. 실제 호출은 메인 프로세스가 한다(window.api.ai).
// AI가 준 것은 core/ai-check가 확인한 뒤에만 쓴다. 안 되면 null을 돌려주고, 부른 쪽은 AI 없이 이어 간다.

import { acceptDrills, type Drill } from '../../core/drill'
import { reactive } from 'vue'
import type { AiFailure, AiResult, AiUsage, ModelId } from '../../ai/schemas'
import { DEFAULT_MODEL } from '../../ai/schemas'
import {
  acceptContrast, acceptGenerated, acceptReview, fromAi, type Graded, type Rejected
} from '../../core/ai-check'
import type { ContrastItem } from '../../core/contrast'
import { tokenize } from '../../core/text'
import type { Sentence, SkillId } from '../../core/types'

export const ai = reactive({
  loaded: false,
  hasKey: false,
  canEncrypt: true,
  model: DEFAULT_MODEL as ModelId,
  /** 마지막 호출이 왜 안 됐는지. 잘 되면 비운다. */
  problem: '' as AiFailure | ''
})

/** 연결이 안 되면 이만큼은 다시 시도하지 않는다. 문장마다 기다리지 않게 하려는 것이다. */
const PAUSE_MS = 60_000
let pausedUntil = 0

function apply(status: { hasKey: boolean; canEncrypt: boolean; model: ModelId }): void {
  ai.hasKey = status.hasKey
  ai.canEncrypt = status.canEncrypt
  ai.model = status.model
  ai.loaded = true
}

export async function refreshAi(): Promise<void> {
  apply(await window.api.ai.status())
}

export function aiAvailable(): boolean {
  return ai.hasKey && navigator.onLine && Date.now() >= pausedUntil
}

export async function setAiKey(key: string): Promise<AiFailure | null> {
  const res = await window.api.ai.setKey(key)
  if (!res.ok) return res.reason
  apply(res.data)
  ai.problem = ''
  pausedUntil = 0
  return null
}

export async function clearAiKey(): Promise<void> {
  apply(await window.api.ai.clearKey())
  ai.problem = ''
}

export async function setAiModel(model: ModelId): Promise<void> {
  apply(await window.api.ai.setModel(model))
}

export function aiUsage(): Promise<AiUsage> {
  return window.api.ai.usage()
}

async function ask<T>(run: () => Promise<AiResult<T>>): Promise<{ data: T } | { failed: AiFailure }> {
  if (!ai.hasKey) return { failed: 'no-key' }
  if (!navigator.onLine || Date.now() < pausedUntil) return { failed: 'offline' }
  let res: AiResult<T>
  try {
    res = await run()
  } catch {
    res = { ok: false, reason: 'error' }
  }
  if (res.ok) {
    ai.problem = ''
    return { data: res.data }
  }
  if (res.reason === 'offline' || res.reason === 'rate' || res.reason === 'auth') pausedUntil = Date.now() + PAUSE_MS
  ai.problem = res.reason
  return { failed: res.reason }
}

type Gradable = Pick<Sentence, 'ko' | 'en' | 'subject' | 'verb' | 'skills'>

/** 답 하나를 AI로 채점한다. grade가 없으면 규칙 채점을 쓴다. */
export async function aiGrade(sentence: Gradable, chapter: number, answer: string): Promise<{ grade?: Graded; failed?: AiFailure }> {
  const { ko, en, subject, verb, skills } = sentence
  const res = await ask(() => window.api.ai.grade({ chapter, ko, en, subject, verb, skills: [...skills], answer }))
  if ('failed' in res) return { failed: res.failed }
  const grade = fromAi(sentence, answer, res.data)
  return grade ? { grade } : { failed: 'bad-output' }
}

export interface Generated {
  accepted: Sentence[]
  rejected: Rejected[]
}

/** 새 문장을 만든다. 어긋난 문장을 버리고 모자라면 한 번 더 요청한다. */
export async function aiGenerate(input: {
  chapter: number
  target: SkillId | null
  count: number
  wordLimit: number
  minWords: number | null
  sentences: Sentence[]
}): Promise<Generated> {
  const inScope = input.sentences.filter((s) => s.chapter <= input.chapter)
  const known = [...new Set(inScope.flatMap((s) => tokenize(s.en)))].sort().slice(0, 800)
  const out: Generated = { accepted: [], rejected: [] }

  for (let round = 0; round < 2 && out.accepted.length < input.count; round++) {
    const existing = [...inScope.map((s) => s.en), ...out.accepted.map((s) => s.en)]
    const res = await ask(() =>
      window.api.ai.generate({
        chapter: input.chapter,
        target: input.target,
        count: input.count - out.accepted.length,
        wordLimit: input.wordLimit,
        minWords: input.minWords,
        known,
        // 나중에 들어온 문장부터 150개까지만 보낸다.
        avoid: [...existing].reverse().slice(0, 150)
      })
    )
    if ('failed' in res) break
    const checked = acceptGenerated(res.data.sentences, {
      chapter: input.chapter,
      wordLimit: input.wordLimit,
      minWords: input.minWords,
      target: input.target,
      existing,
      makeId: () => `ai-${crypto.randomUUID()}`
    })
    out.accepted.push(...checked.accepted.slice(0, input.count - out.accepted.length))
    out.rejected.push(...checked.rejected)
  }
  return out
}

export async function aiContrast(input: {
  chapter: number
  skill: SkillId
  misses: { answer: string; expected: string }[]
}): Promise<ContrastItem[]> {
  const res = await ask(() => window.api.ai.contrast({ ...input, misses: input.misses.slice(-10) }))
  return 'failed' in res ? [] : acceptContrast(res.data.items, input.skill)
}

/** 분해 문항을 만든다. 코드의 확인을 통과한 것만 돌려준다. */
export async function aiDrills(count: number, existing: Drill[]): Promise<Drill[]> {
  const res = await ask(() => window.api.ai.drill({ count, avoid: existing.map((d) => d.words.join(' ')).slice(-150) }))
  if ('failed' in res) return []
  return acceptDrills(res.data.items, { existing, makeId: () => `drill-ai-${crypto.randomUUID()}` }).accepted.slice(0, count)
}

/** 회차 총평. 받은 사실에 없는 숫자를 말하면 버린다. */
export async function aiReview(facts: string[]): Promise<string | null> {
  const res = await ask(() => window.api.ai.review({ facts }))
  return 'failed' in res ? null : acceptReview(res.data.text, facts)
}
