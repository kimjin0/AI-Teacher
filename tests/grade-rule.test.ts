// 규칙 채점. reference/study/STUDY.md에 남은 실제 오답으로 확인한다.
import { describe, expect, it } from 'vitest'
import { gradeByRule, skeletonMatches } from '../src/core/grade-rule'
import { SEED_SENTENCES } from '../src/core/seed'
import type { SkillId } from '../src/core/types'

function sentence(en: string) {
  const found = SEED_SENTENCES.find((s) => s.en === en)
  if (!found) throw new Error(`첫 데이터에 없는 문장: ${en}`)
  return found
}

function failed(en: string, answer: string): SkillId[] {
  return gradeByRule(sentence(en), answer).skills.filter((s) => !s.ok).map((s) => s.id)
}

describe('정답', () => {
  it('대소문자와 문장부호를 무시한다', () => {
    const g = gradeByRule(sentence('She looks tired.'), 'she looks tired')
    expect(g.verdict).toBe('correct')
    expect(g.gradedBy).toBe('exact')
    expect(g.pendingRegrade).toBe(false)
    expect(g.skills.every((s) => s.ok)).toBe(true)
  })

  it('축약형을 푼 것과 같게 본다', () => {
    expect(gradeByRule(sentence('I am tired this morning.'), "I'm tired this morning").verdict).toBe('correct')
    expect(gradeByRule(sentence('She will go to the airport tomorrow.'), "She'll go to the airport tomorrow.").verdict).toBe('correct')
  })

  it('맞힌 답은 문장이 요구하는 기술 모두의 근거가 된다', () => {
    const g = gradeByRule(sentence('He drinks coffee every morning.'), 'He drinks coffee every morning.')
    const ids = g.skills.map((s) => s.id)
    expect(ids).toEqual(expect.arrayContaining(['skeleton', 'verb-s', 'article-none', 'tense-choice', 'word-order']))
  })
})

describe('실제 오답', () => {
  const cases: [string, string, string, SkillId][] = [
    ['동사가 통째로 빠짐', 'I feel sick today.', 'I sick today', 'skeleton'],
    ['be동사 누락', 'The money is in my wallet.', 'The money in my wallet', 'skeleton'],
    ['will 뒤에 -s', 'My sister will read the book tomorrow.', 'My sister will reads the book tomorrow', 'will-base'],
    ['will 뒤에 -ed', 'My mother will cook dinner tomorrow.', 'My mother will cooked dinner tomorrow', 'will-base'],
    ['매일인데 will', 'He drinks coffee every morning.', 'He will drink coffee every morning', 'tense-choice'],
    ['drived', 'My father drove the car yesterday.', 'My father drived the car yesterday', 'past-irregular'],
    ['어제인데 현재형', 'We went to the park yesterday.', 'We go to the park yesterday', 'tense-choice'],
    ['watch → watches', 'My brother watches TV every evening.', 'My brother watch TV every evening', 'verb-s'],
    ['go → goes', 'He goes to school every day.', 'He go to school every day', 'verb-s'],
    ['사물 주어 -s', 'This room feels warm.', 'This room feel warm', 'verb-s'],
    ['여럿 주어에 -s', 'The students study English every day.', 'The students studies English every day', 'verb-s'],
    ['대명사 앞 the', 'She looks tired.', 'The she looks tired', 'article-none'],
    ['셀 수 없는 것에 the', 'We drink milk in the morning.', 'We drink the milk in the morning', 'article-none'],
    ['the 빠짐', 'My father cleans the kitchen.', 'My father cleans kitchen', 'article-the'],
    ['an banana', 'My brother eats a banana every day.', 'My brother eats an banana every day', 'article-a'],
    ['the my chair', 'The cat is on my chair.', 'The cat is on the my chair', 'possessive'],
    ['You voice', 'Your voice sounds a little strange today.', 'You voice sounds a little strange today', 'possessive'],
    ['in the bus', 'The people are on the bus.', 'The people are in the bus', 'prep-place'],
    ['is/are', 'The children are at school.', 'The children is at school', 'be-form'],
    ['목적어 앞 in', 'I drink coffee every morning.', 'I drink in coffee every morning', 'object-order'],
    ['동사 두 개', 'The soup tastes really good today.', 'The soup tastes is really good today', 'am-vs-like'],
    ['명사 복수 s 누락', 'The teacher reads the books.', 'The teacher reads the book', 'plural-noun'],
    ['순서', 'The man sat next to me yesterday.', 'The man next to me sat yesterday', 'word-order']
  ]

  it.each(cases)('%s', (_name, en, answer, skill) => {
    const g = gradeByRule(sentence(en), answer)
    expect(g.verdict).toBe('wrong')
    expect(g.mainSkill).toBe(skill)
    expect(failed(en, answer)).toContain(skill)
    expect(g.pendingRegrade).toBe(true)
  })

  it('매일인데 will을 쓴 답을 -s 오답으로 세지 않는다', () => {
    expect(failed('He drinks coffee every morning.', 'He will drink coffee every morning')).toEqual(['tense-choice'])
  })

  it('한 답에서 기술 두 개가 틀리면 둘 다 기록하고 설명은 하나만 고른다', () => {
    const g = gradeByRule(sentence('He drinks coffee every morning.'), 'He drink the coffee every morning.')
    expect(g.skills.filter((s) => !s.ok).map((s) => s.id).sort()).toEqual(['article-none', 'verb-s'])
    expect(g.mainSkill).toBe('verb-s')
    expect(g.skills.find((s) => s.id === 'skeleton')?.ok).toBe(true)
  })
})

describe('철자', () => {
  it('철자만 틀린 답은 문법 오답으로 세지 않는다', () => {
    const g = gradeByRule(sentence('The children were tired yesterday.'), 'The children were tried yesterday')
    expect(g.verdict).toBe('near')
    expect(g.skills.filter((s) => !s.ok).map((s) => s.id)).toEqual(['spelling'])
  })

  it('틀린 낱말 자리를 표시한다', () => {
    const g = gradeByRule(sentence('The children were tired yesterday.'), 'The children were tried yesterday')
    expect(g.answerMarks.filter((m) => m.bad).map((m) => m.text)).toEqual(['tried'])
    expect(g.expectedMarks.filter((m) => m.bad).map((m) => m.text)).toEqual(['tired'])
  })
})

describe('낱말', () => {
  const en = 'The boy will read the letter tomorrow.'

  it('낱말 하나만 바꿔 쓴 답은 문법 오답으로 세지 않는다', () => {
    expect(gradeByRule(sentence(en), 'The boy will read the letter today').verdict).toBe('near')
  })

  it('낱말이 둘 이상 빠진 답은 틀린 답이다', () => {
    expect(gradeByRule(sentence(en), 'The boy will read the').verdict).toBe('wrong')
  })
})

describe('첫 데이터', () => {
  it('4장까지의 문장에는 주어를 꾸미는 분사구가 없다', () => {
    const early = SEED_SENTENCES.filter((s) => s.chapter <= 4).map((s) => s.en)
    expect(early.some((e) => /written by|borrowed from/.test(e))).toBe(false)
    expect(early).toHaveLength(114)
  })
})

describe('뼈대 칸', () => {
  it('주어 + 동사와 맞춰 본다', () => {
    const s = sentence('He drinks coffee every morning.')
    expect(skeletonMatches(s, 'he drinks')).toBe(true)
    expect(skeletonMatches(s, 'He drink')).toBe(false)
    expect(skeletonMatches(s, 'He')).toBe(false)
  })
})
