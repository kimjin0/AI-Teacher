import { describe, expect, it } from 'vitest'
import { beforeAfter, passStreak, predictionLine, predictionTrend } from '../src/core/goals'
import { SEED_SENTENCES } from '../src/core/seed'
import type { Attempt } from '../src/core/types'
import { attempt, session, sessionAttempts } from './helpers'

describe('연속 회차', () => {
  it('가장 최근부터 통과 기준을 넘은 회차를 센다', () => {
    const sessions = [session('a', 1, 4, 5, 10), session('b', 2, 4, 8, 9), session('c', 3, 4, 9, 8)]
    expect(passStreak(sessions, [])).toBe(2)
  })

  it('가장 최근 회차가 기준에 못 미치면 0이다', () => {
    expect(passStreak([session('a', 1, 4, 9, 9), session('b', 2, 4, 7, 9)], [])).toBe(0)
    expect(passStreak([], [])).toBe(0)
  })

  it('말하기가 기준에 못 미쳐도 끊긴다', () => {
    expect(passStreak([session('a', 1, 4, 9, 7)], [])).toBe(0)
  })

  it('회차 문서의 숫자보다 시도 기록을 따른다', () => {
    // 문서에는 5/10으로 적혔지만 기록으로는 9/10이다 ("내 답도 맞다"로 뒤집힌 경우)
    const s = session('a', 1, 4, 5, 9)
    expect(passStreak([s], sessionAttempts('a', 9, 9))).toBe(1)
  })
})

describe('예측 정확도', () => {
  it('예측을 적은 회차만, 오래된 것부터 보여준다', () => {
    const sessions = [
      { ...session('c', 3, 4, 8, 8), predicted: 8 },
      session('b', 2, 4, 6, 8),
      { ...session('a', 1, 4, 5, 8), predicted: 9 }
    ]
    const trend = predictionTrend(sessions, [])
    expect(trend.map((t) => [t.predicted, t.actual, t.gap])).toEqual([[9, 5, 4], [8, 8, 0]])
    expect(predictionLine(trend)).toBe('예측과 실제의 차이: 4 → 0 (최근 2회차)')
  })

  it('한 번뿐이면 예측과 실제를 그대로 적고, 없으면 아무것도 적지 않는다', () => {
    expect(predictionLine(predictionTrend([{ ...session('a', 1, 4, 7, 8), predicted: 6 }], []))).toBe('예측 6 · 실제 7')
    expect(predictionLine([])).toBe('')
  })

  it('최근 다섯 회차까지만 보여준다', () => {
    const sessions = Array.from({ length: 7 }, (_, i) => ({ ...session(`s${i}`, i + 1, 4, 8, 8), predicted: i }))
    expect(predictionTrend(sessions, []).map((t) => t.predicted)).toEqual([2, 3, 4, 5, 6])
  })
})

describe('전과 지금', () => {
  const sentence = { ...SEED_SENTENCES[0]!, id: 'x', ko: '나는 오늘 아프다.', en: 'I feel sick today.' }
  const made = (answer: string, ok: boolean, more: Partial<Attempt> = {}): Attempt => ({
    ...attempt({ session: 'a', skills: [['skeleton', ok]], sentenceId: 'x' }),
    answer,
    ...more
  })

  it('예전에 틀린 답과 나중에 맞힌 답을 짝짓는다', () => {
    const pairs = beforeAfter([made('I sick today', false), made('I feel sick today', true)], [sentence])
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ ko: '나는 오늘 아프다.', before: 'I sick today', after: 'I feel sick today' })
  })

  it('맞힌 뒤에 틀린 것은 넣지 않는다', () => {
    expect(beforeAfter([made('I feel sick today', true), made('I sick today', false)], [sentence])).toEqual([])
  })

  it('틀리기만 했거나 맞히기만 한 문장은 넣지 않는다', () => {
    expect(beforeAfter([made('I sick today', false)], [sentence])).toEqual([])
    expect(beforeAfter([made('I feel sick today', true)], [sentence])).toEqual([])
  })

  it('"내 답도 맞다"로 뒤집은 답은 틀린 답으로 치지 않는다', () => {
    const list = [made('I am sick today', false, { overridden: true, verdict: 'correct' }), made('I feel sick today', true)]
    expect(beforeAfter(list, [sentence])).toEqual([])
  })

  it('말하기와 분해 기록은 보지 않는다', () => {
    const list = [made('I sick today', false, { mode: 'speak' }), made('I feel sick today', true, { mode: 'speak' })]
    expect(beforeAfter(list, [sentence])).toEqual([])
  })
})
