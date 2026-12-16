import { describe, expect, it } from 'vitest'
import { planSession } from '../src/core/plan'
import { SEED_SENTENCES } from '../src/core/seed'
import { judgeSkills } from '../src/core/skills'
import { wordCount } from '../src/core/text'
import type { Attempt } from '../src/core/types'
import { attempt } from './helpers'

function plan(attempts: Attempt[], seed = 7, chapter = 4, limit = 8) {
  return planSession({
    sentences: SEED_SENTENCES,
    attempts,
    reports: judgeSkills(attempts),
    chapter,
    wordLimit: limit,
    seed
  })
}

describe('회차 구성', () => {
  it('조립 10문장을 겹치지 않게 고른다', () => {
    const p = plan([])
    expect(p.items).toHaveLength(10)
    expect(new Set(p.items.map((i) => i.sentence.id)).size).toBe(10)
  })

  it('장의 범위와 단어 수 상한을 넘지 않는다', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const item of plan([], seed, 3, 6).items) {
        expect(item.sentence.chapter).toBeLessThanOrEqual(3)
        expect(wordCount(item.sentence.en)).toBeLessThanOrEqual(6)
      }
    }
  })

  it('급한 기술이 없으면 현재 장의 문장으로 채운다', () => {
    const p = plan([])
    expect(p.urgent).toEqual([])
    expect(p.items.every((i) => i.sentence.chapter === 4 && i.slot === 'chapter')).toBe(true)
  })

  it('같은 씨앗이면 같은 계획이 나온다', () => {
    const ids = (seed: number) => plan([], seed).items.map((i) => i.sentence.id)
    expect(ids(11)).toEqual(ids(11))
    expect(ids(11)).not.toEqual(ids(12))
  })

  it('급한 기술을 요구하는 문장 6개를 넣는다', () => {
    const a = [true, false, false, true, false, false].map((ok) =>
      attempt({ session: 's1', skills: [['will-base', ok]], confidence: 'unsure' })
    )
    const p = plan(a)
    expect(p.urgent).toEqual(['will-base'])
    const urgent = p.items.filter((i) => i.slot === 'urgent')
    expect(urgent).toHaveLength(6)
    expect(urgent.every((i) => i.sentence.skills.includes('will-base'))).toBe(true)
    expect(p.items).toHaveLength(10)
  })

  it('최근 2회차에 낸 문장은 다시 내지 않는다', () => {
    const first = plan([]).items.map((i) => i.sentence.id)
    const done = first.map((id) => attempt({ session: 's1', skills: [['skeleton', true]], sentenceId: id }))
    const second = plan(done).items.map((i) => i.sentence.id)
    expect(second.filter((id) => first.includes(id))).toEqual([])
  })
})
