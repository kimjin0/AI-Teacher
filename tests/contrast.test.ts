import { describe, expect, it } from 'vitest'
import { canContrast, makeContrast, skillNeedingContrast } from '../src/core/contrast'
import { actualCause, causeOf, selfCauseScore, todayFocus } from '../src/core/goals'
import { judgeSkills } from '../src/core/skills'
import { SKILL_IDS, type SkillId } from '../src/core/types'
import { attempt } from './helpers'

const CONTRASTABLE = SKILL_IDS.filter(canContrast)

describe('짝 대조 문제', () => {
  it('규칙으로 만들 수 있는 기술이 정해져 있다', () => {
    expect([...CONTRASTABLE].sort()).toEqual(
      ['article-a', 'be-form', 'past-irregular', 'past-regular', 'tense-choice', 'verb-s', 'will-base'].sort()
    )
    expect(makeContrast('word-order', 1)).toEqual([])
  })

  it.each(CONTRASTABLE)('%s: 3~6문제, 빈칸 하나, 보기 안에 정답이 하나', (skill) => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const items = makeContrast(skill, seed)
      expect(items.length).toBeGreaterThanOrEqual(3)
      expect(items.length).toBeLessThanOrEqual(6)
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
      for (const item of items) {
        expect(item.text.split('___')).toHaveLength(2)
        expect(new Set(item.options).size).toBe(item.options.length)
        expect(item.options.filter((o) => o === item.answer)).toHaveLength(1)
        expect(item.why).not.toBe('')
      }
    }
  })

  it('같은 씨앗이면 같은 문제가 나온다', () => {
    expect(makeContrast('verb-s', 9)).toEqual(makeContrast('verb-s', 9))
  })

  it('-s 짝은 같은 동사에 주어만 하나 ↔ 여럿이다', () => {
    const [one, many] = makeContrast('verb-s', 3)
    expect(one!.answer).not.toBe(many!.answer)
    expect([...one!.options].sort()).toEqual([...many!.options].sort())
  })

  it('시제 짝은 같은 동사에 때 말만 바꾼 세 문장이다', () => {
    const items = makeContrast('tense-choice', 3).slice(0, 3)
    expect(items.map((i) => /(every day|yesterday|tomorrow)\.$/.exec(i.text)?.[1])).toEqual(['every day', 'yesterday', 'tomorrow'])
    expect(new Set(items.map((i) => i.answer)).size).toBe(3)
    expect(items[2]!.answer.startsWith('will ')).toBe(true)
  })
})

describe('짝 대조로 넘어갈 때', () => {
  const miss = (id: SkillId) => attempt({ session: 's1', skills: [[id, false]] })
  const none = new Set<SkillId>()

  it('같은 기술을 세 번 틀리면 넘어간다', () => {
    expect(skillNeedingContrast([miss('verb-s'), miss('verb-s')], none)).toBeNull()
    expect(skillNeedingContrast([miss('verb-s'), miss('verb-s'), miss('verb-s')], none)).toBe('verb-s')
  })

  it('이 회차에 이미 한 기술은 다시 하지 않는다', () => {
    const a = [miss('verb-s'), miss('verb-s'), miss('verb-s')]
    expect(skillNeedingContrast(a, new Set<SkillId>(['verb-s']))).toBeNull()
  })

  it('규칙으로 문제를 만들 수 없는 기술은 넘어가지 않는다', () => {
    expect(skillNeedingContrast([miss('article-the'), miss('article-the'), miss('article-the')], none)).toBeNull()
  })

  it('"내 답도 맞다"로 뒤집은 답과 철자만 틀린 답은 세지 않는다', () => {
    const a = [
      miss('verb-s'),
      miss('verb-s'),
      attempt({ session: 's1', skills: [['verb-s', false]], overridden: true }),
      attempt({ session: 's1', skills: [['spelling', false]], verdict: 'near' })
    ]
    expect(skillNeedingContrast(a, none)).toBeNull()
  })
})

describe('짝 대조와 기술 상태', () => {
  it('짝 대조에서 맞힌 것은 기술 상태의 근거로 쓰지 않는다', () => {
    const a = [1, 2, 3, 4, 5, 6].map(() => attempt({ session: 's1', mode: 'contrast', skills: [['verb-s', true]] }))
    expect(judgeSkills(a)['verb-s'].recent).toHaveLength(0)
  })
})

describe('스스로 원인 짚기', () => {
  it('기술을 단어 / 순서 / 동사 모양으로 가른다', () => {
    expect(causeOf('verb-s')).toBe('verb-form')
    expect(causeOf('will-base')).toBe('verb-form')
    expect(causeOf('skeleton')).toBe('verb-form')
    expect(causeOf('word-order')).toBe('order')
    expect(causeOf('article-the')).toBe('word')
    expect(causeOf('vocab')).toBe('word')
  })

  it('여러 개가 틀렸으면 가장 중요한 기술이 실제 원인이다', () => {
    const a = attempt({ session: 's1', skills: [['article-none', false], ['verb-s', false]] })
    expect(actualCause(a)).toBe('verb-form')
    expect(actualCause(attempt({ session: 's1', skills: [['verb-s', true]] }))).toBeNull()
  })

  it('맞게 짚은 비율을 센다', () => {
    const wrong = (cause: 'verb-form' | 'order' | 'word' | 'unknown') => ({
      ...attempt({ session: 's1', skills: [['verb-s', false]] }),
      selfCause: cause
    })
    const notAsked = attempt({ session: 's1', skills: [['verb-s', false]] })
    expect(selfCauseScore([wrong('verb-form'), wrong('word'), wrong('unknown'), notAsked])).toEqual({ hit: 1, total: 3 })
  })
})

describe('오늘 할 것', () => {
  it('급한 기술을 근거와 함께 말한다', () => {
    const a = [true, true, false, true, false, true, false, false, true, true].map((ok) =>
      attempt({ session: 's1', skills: [['verb-s', ok]], confidence: 'unsure' })
    )
    const [focus] = todayFocus(judgeSkills(a))
    expect(focus).toMatchObject({ id: 'verb-s', state: '흔들린다', evidence: '최근 10번 중 6번 맞혔다' })
  })

  it('착각이면 확실하다고 한 답이 틀린 횟수를 말한다', () => {
    const a = [true, true, true, true, false, false].map((ok) =>
      attempt({ session: 's1', skills: [['verb-s', ok]], confidence: 'sure' })
    )
    expect(todayFocus(judgeSkills(a))[0]!.evidence).toBe('최근 6번 중 4번 맞혔다. 확실하다고 한 답이 2번 틀렸다')
  })

  it('급한 기술이 없으면 비어 있다', () => {
    expect(todayFocus(judgeSkills([]))).toEqual([])
  })
})
