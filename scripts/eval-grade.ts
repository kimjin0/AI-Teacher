// 채점 프롬프트 시험 (GUIDE 12장 4단계).
// 실제 오답(tests/fixtures/grade-cases.json)을 채점시켜, 기대한 판정과 설명할 기술이 나오는지 표로 본다.
// 모델을 여럿 주면 나란히 비교한다. 실제 API를 부르므로 요금이 든다.
//
//   npm run eval:grade                      기본 모델
//   npm run eval:grade -- claude-opus-5-5 claude-sonnet-5-5 claude-haiku-5-5
//
// 키는 환경에서 읽는다: `ant auth login`으로 로그인했거나 ANTHROPIC_API_KEY가 있어야 한다.

import Anthropic from '@anthropic-ai/sdk'
import { AiError, callGrade, type Usage } from '../src/ai/call'
import { DEFAULT_MODEL, MODELS } from '../src/ai/schemas'
import { fromAi } from '../src/core/ai-check'
import { SEED_SENTENCES } from '../src/core/seed'
import type { SkillId, Verdict } from '../src/core/types'
import cases from '../tests/fixtures/grade-cases.json'

interface Case {
  en: string
  answer: string
  verdict: Verdict
  /** 설명할 기술로 받아들이는 것. 틀린 답이 아니면 비어 있다. */
  main: SkillId[]
}

interface Outcome {
  ok: boolean
  text: string
  usage: Usage | null
  ms: number
}

const CHAPTER = 4
const PARALLEL = 4

async function gradeOne(client: Anthropic, model: string, c: Case): Promise<Outcome> {
  const sentence = SEED_SENTENCES.find((s) => s.en === c.en)
  if (!sentence) throw new Error(`첫 데이터에 없는 문장: ${c.en}`)
  const started = Date.now()
  try {
    const { ko, en, subject, verb, skills } = sentence
    const { data, usage } = await callGrade(client, model, { chapter: CHAPTER, ko, en, subject, verb, skills, answer: c.answer })
    const ms = Date.now() - started
    const g = fromAi(sentence, c.answer, data)
    if (!g) return { ok: false, text: '앞뒤가 안 맞는 출력', usage, ms }
    const ok = g.verdict === c.verdict && (c.verdict !== 'wrong' || (g.mainSkill !== null && c.main.includes(g.mainSkill)))
    return { ok, text: g.verdict === 'wrong' ? `wrong · ${g.mainSkill ?? '-'}` : g.verdict, usage, ms }
  } catch (err) {
    const reason = err instanceof AiError ? err.reason : String(err)
    if (reason === 'auth') throw new Error('키가 없거나 맞지 않는다. `ant auth login`을 하거나 ANTHROPIC_API_KEY를 준다.')
    return { ok: false, text: `실패: ${reason}`, usage: null, ms: Date.now() - started }
  }
}

async function runModel(client: Anthropic, model: string, list: Case[]): Promise<Outcome[]> {
  const out: Outcome[] = new Array<Outcome>(list.length)
  let next = 0
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < list.length) {
        const i = next++
        out[i] = await gradeOne(client, model, list[i]!)
      }
    })
  )
  return out
}

function dollars(usages: (Usage | null)[]): string {
  let sum = 0
  for (const u of usages) {
    const price = u && MODELS.find((m) => m.id === u.model)
    if (!u || !price) continue
    sum += (u.input * price.input + u.cacheWrite * price.input * 1.25 + u.cacheRead * price.cacheRead + u.output * price.output) / 1e6
  }
  return `$${sum.toFixed(3)}`
}

async function main(): Promise<void> {
  const models = process.argv.slice(2).length ? process.argv.slice(2) : [DEFAULT_MODEL]
  const list = cases as Case[]
  const client = new Anthropic()
  const results: Outcome[][] = []
  for (const model of models) {
    console.error(`${model}: ${list.length}문장 채점 중…`)
    results.push(await runModel(client, model, list))
  }

  const cell = (s: string): string => s.replace(/\|/g, '/')
  console.log(`| # | 학습자 답 | 기대 | ${models.join(' | ')} |`)
  console.log(`| --- | --- | --- | ${models.map(() => '---').join(' | ')} |`)
  list.forEach((c, i) => {
    const want = c.verdict === 'wrong' ? `wrong · ${c.main.join(' / ')}` : c.verdict
    const got = results.map((r) => `${r[i]!.ok ? '✅' : '❌'} ${r[i]!.text}`)
    console.log(`| ${i + 1} | ${cell(c.answer)} | ${want} | ${got.join(' | ')} |`)
  })
  console.log('')
  console.log('| 모델 | 기대와 같음 | 한 문장 평균 | 입력 토큰 | 출력 토큰 | 캐시에서 읽음 | 어림 금액 |')
  console.log('| --- | --- | --- | --- | --- | --- | --- |')
  models.forEach((model, m) => {
    const r = results[m]!
    const sum = (pick: (u: Usage) => number): number => r.reduce((n, x) => n + (x.usage ? pick(x.usage) : 0), 0)
    const avg = Math.round(r.reduce((n, x) => n + x.ms, 0) / r.length / 100) / 10
    const cols = [
      model,
      `${r.filter((x) => x.ok).length} / ${r.length}`,
      `${avg}초`,
      sum((u) => u.input + u.cacheRead + u.cacheWrite),
      sum((u) => u.output),
      sum((u) => u.cacheRead),
      dollars(r.map((x) => x.usage))
    ]
    console.log(`| ${cols.join(' | ')} |`)
  })
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
