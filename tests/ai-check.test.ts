// AI가 준 것을 코드가 다시 확인하는 부분. AI를 부르지 않고 출력만 넣어 본다.
import { describe, expect, it } from 'vitest'
import { SYSTEM, gradePrompt } from '../src/ai/prompts'
import { zGradeOut } from '../src/ai/schemas'
import { acceptContrast, acceptGenerated, acceptReview, fromAi, fromRule, outOfScope, type AiGrade } from '../src/core/ai-check'
import { CONTRAST_NONE, fillBlank, skillNeedingContrast } from '../src/core/contrast'
import { gradeByRule } from '../src/core/grade-rule'
import { generationNeeds } from '../src/core/plan'
import { SEED_SENTENCES } from '../src/core/seed'
import { judgeSkills } from '../src/core/skills'
import { SKILL_IDS, type Regrade } from '../src/core/types'
import { applyOverrides, applyRegrades } from '../src/data/store'
import { attempt } from './helpers'

function sentence(en: string) {
  const found = SEED_SENTENCES.find((s) => s.en === en)
  if (!found) throw new Error(`첫 데이터에 없는 문장: ${en}`)
  return found
}

const base: AiGrade = {
  verdict: 'wrong',
  accepted_alternative: false,
  corrected: 'He drinks coffee every morning.',
  skills: [{ id: 'verb-s', ok: false, evidence: 'drink → drinks' }],
  main_skill: 'verb-s',
  why: '주어가 He 한 사람이고 매일 하는 일이라 drink에 -s가 붙는다.',
  example: 'She reads a book every day.'
}

describe('AI 채점을 기록으로 바꾼다', () => {
  const s = sentence('He drinks coffee every morning.')

  it('틀린 기술과 설명을 받아들인다', () => {
    const g = fromAi(s, 'He drink coffee every morning', base)!
    expect(g.verdict).toBe('wrong')
    expect(g.gradedBy).toBe('ai')
    expect(g.pendingRegrade).toBe(false)
    expect(g.mainSkill).toBe('verb-s')
    expect(g.skills.filter((x) => !x.ok).map((x) => x.id)).toEqual(['verb-s'])
    expect(g.skills.find((x) => x.id === 'skeleton')?.ok).toBe(true)
    expect(g.why).toContain('-s')
    expect(g.answerMarks.filter((m) => m.bad).map((m) => m.text)).toEqual(['drink'])
  })

  it('모르는 기술 id는 버린다', () => {
    const g = fromAi(s, 'He drink coffee every morning', {
      ...base,
      skills: [...base.skills, { id: 'made-up', ok: false, evidence: '' }]
    })!
    expect(g.skills.every((x) => (SKILL_IDS as readonly string[]).includes(x.id))).toBe(true)
  })

  it('문법 기술이 틀렸으면 AI가 near라고 해도 틀린 답이다', () => {
    expect(fromAi(s, 'He drink coffee every morning', { ...base, verdict: 'near' })!.verdict).toBe('wrong')
    expect(fromAi(s, 'He drink coffee every morning', { ...base, verdict: 'correct' })!.verdict).toBe('wrong')
  })

  it('철자만 틀렸으면 near다', () => {
    const g = fromAi(s, 'He drinks cofee every morning', {
      ...base,
      verdict: 'near',
      skills: [{ id: 'spelling', ok: false, evidence: 'cofee → coffee' }],
      main_skill: 'spelling'
    })!
    expect(g.verdict).toBe('near')
  })

  it('뜻과 문법이 맞는 다른 표현을 맞게 처리한다', () => {
    const sick = sentence('I feel sick today.')
    const g = fromAi(sick, 'I am sick today', {
      ...base,
      verdict: 'correct',
      accepted_alternative: true,
      corrected: 'I am sick today.',
      skills: [],
      main_skill: null,
      why: '',
      example: ''
    })!
    expect(g.verdict).toBe('correct')
    expect(g.alternative).toBe(true)
    expect(g.skills.every((x) => x.ok)).toBe(true)
    expect(g.answerMarks.some((m) => m.bad)).toBe(false)
  })

  it('틀렸다면서 기술을 말하지 않으면 쓰지 않는다', () => {
    expect(fromAi(s, 'He drink coffee', { ...base, skills: [], main_skill: null })).toBeNull()
  })

  it('설명이 한국어가 아니면 미리 적어 둔 설명을 쓴다', () => {
    const g = fromAi(s, 'He drink coffee every morning', { ...base, why: 'Add -s.', example: '예문' })!
    expect(g.why).toMatch(/[가-힣]/)
    expect(g.example).not.toMatch(/[가-힣]/)
  })

  it('규칙 채점도 같은 모양이 된다', () => {
    const g = fromRule(s, gradeByRule(s, 'He drink coffee every morning'))
    expect(g).toMatchObject({ gradedBy: 'rule', pendingRegrade: true, corrected: s.en, alternative: false })
    expect(g.why).not.toBe('')
  })

  it('출력 스키마는 기술 id를 목록으로 묶는다', () => {
    expect(zGradeOut.safeParse(base).success).toBe(true)
    expect(zGradeOut.safeParse({ ...base, main_skill: 'made-up' }).success).toBe(false)
  })
})

describe('AI가 만든 문장', () => {
  let n = 0
  const input = { chapter: 4, wordLimit: 8, target: 'verb-s' as const, existing: SEED_SENTENCES.map((x) => x.en), makeId: () => `ai-${++n}` }
  const good = { ko: '내 누나는 매일 저녁 차를 마신다', en: 'My sister drinks tea every evening', subject: 'My sister', verb: 'drinks', skills: ['verb-s', 'tense-choice', 'spelling', 'nope'] }

  it('범위 안의 문장을 문장 문서로 만든다', () => {
    const { accepted, rejected } = acceptGenerated([good], input)
    expect(rejected).toEqual([])
    expect(accepted[0]).toMatchObject({ en: 'My sister drinks tea every evening.', origin: 'ai', chapter: 4 })
    expect(accepted[0]!.skills).toEqual(['skeleton', 'word-order', 'verb-s', 'tense-choice'])
  })

  it('어긋난 문장은 버린다', () => {
    const bad = [
      { ...good, en: 'My older sister drinks hot green tea every evening.' }, // 9단어
      { ...good, en: 'He drinks coffee every morning.', subject: 'He' }, // 이미 있다
      { ...good, en: 'My sister is drinking tea now.', verb: 'is' }, // 진행형
      { ...good, en: 'My sister does not drink tea.', verb: 'drink' }, // 부정문
      { ...good, en: 'The man who drinks tea works here.', subject: 'The man' }, // 관계절
      { ...good, en: 'My sister drinks tea every night.', verb: 'drink' }, // 뼈대가 문장에 없다
      { ...good, en: 'They drink tea every night.', subject: 'They', verb: 'drink', skills: ['tense-choice'] }, // 겨냥한 기술이 없다
      { ...good, ko: 'My sister drinks tea', en: 'My sister drinks tea at night.' } // 한국어가 없다
    ]
    const { accepted, rejected } = acceptGenerated(bad, input)
    expect(accepted).toEqual([])
    expect(rejected).toHaveLength(bad.length)
  })

  it('한 번에 온 문장끼리 겹쳐도 하나만 받는다', () => {
    expect(acceptGenerated([good, good], input).accepted).toHaveLength(1)
  })

  it('긴 문장을 청했으면 짧은 문장은 받지 않는다', () => {
    expect(acceptGenerated([good], { ...input, wordLimit: 10, minWords: 10 }).accepted).toEqual([])
  })

  it('앞 장에서는 아직 안 배운 기술과 will을 받지 않는다', () => {
    const early = { ...input, chapter: 2, target: null }
    expect(acceptGenerated([good], early).accepted[0]!.skills).toEqual(['skeleton', 'word-order', 'verb-s'])
    expect(outOfScope('She will go home tomorrow.', 2)).toBe('will')
    expect(outOfScope('She will go home tomorrow.', 4)).toBeNull()
  })

  it('첫 데이터의 4장까지 문장은 모두 범위 안이다', () => {
    const out = SEED_SENTENCES.filter((x) => x.chapter <= 4).filter((x) => outOfScope(x.en, 4))
    expect(out.map((x) => x.en)).toEqual([])
  })
})

describe('문장을 만들지 정한다', () => {
  const none = judgeSkills([])
  it('급한 기술이 없고 문장이 넉넉하면 만들지 않는다', () => {
    expect(generationNeeds({ sentences: SEED_SENTENCES, attempts: [], reports: none, chapter: 4, wordLimit: 6 })).toEqual([])
  })

  it('급한 기술에 낼 새 문장이 모자라면 그 기술을 겨냥해 만든다', () => {
    // will-base에서 확실하다고 하고 계속 틀렸다. 그 문장들은 이미 두 번씩 풀었다.
    const will = SEED_SENTENCES.filter((x) => x.skills.includes('will-base') && x.chapter <= 4)
    const attempts = ['s1', 's2', 's3', 's4'].flatMap((session, i) =>
      will.map((x) => attempt({ session, sentenceId: x.id, skills: [['will-base', i < 2]], confidence: 'sure' }))
    )
    const reports = judgeSkills(attempts)
    expect(reports['will-base'].state).toBe('illusion')
    const needs = generationNeeds({ sentences: SEED_SENTENCES, attempts, reports, chapter: 4, wordLimit: 8 })
    expect(needs[0]).toMatchObject({ target: 'will-base', minWords: null })
    expect(needs[0]!.count).toBeGreaterThanOrEqual(3)
    expect(needs[0]!.count).toBeLessThanOrEqual(6)
  })

  it('길이가 올라갔는데 그 길이의 문장이 없으면 긴 문장을 만든다', () => {
    // 첫 데이터에는 8단어 문장이 둘뿐이다.
    const at = (wordLimit: number) => generationNeeds({ sentences: SEED_SENTENCES, attempts: [], reports: none, chapter: 4, wordLimit })
    expect(at(8)).toEqual([{ target: null, count: 3, minWords: 8 }])
    expect(at(10)).toEqual([{ target: null, count: 3, minWords: 10 }])
  })
})

describe('AI가 만든 짝 대조', () => {
  const item = { text: 'She put the keys ___ the table.', options: ['on', 'in', 'at'], answer: 'on', why: '탁자 위에 닿아 있어서 on이다.' }
  const set = [item, { ...item, text: 'The milk is ___ the fridge.', answer: 'in' }, { ...item, text: 'He is ___ school.', answer: 'at' }]

  it('쓸 수 있는 문제만 받는다', () => {
    const out = acceptContrast(
      [
        ...set,
        { ...item, text: 'No blank here.' },
        { ...item, text: 'Two ___ blanks ___ here.' },
        { ...item, text: 'I am ___ home.', answer: 'to' }, // 답이 보기에 없다
        { ...item, text: 'I go ___ home.', options: ['to'], answer: 'to' } // 보기가 하나다
      ],
      'prep-place'
    )
    expect(out.map((x) => x.text)).toEqual(set.map((x) => x.text))
    expect(out[0]).toMatchObject({ skill: 'prep-place', id: 'contrast:prep-place:She put the keys ___ the table.' })
  })

  it('세 문제가 안 되면 내지 않는다', () => {
    expect(acceptContrast(set.slice(0, 2), 'prep-place')).toEqual([])
  })

  it('아무것도 넣지 않는 보기를 채우면 빈칸이 사라진다', () => {
    expect(fillBlank('We drink ___ milk in the morning.', CONTRAST_NONE)).toBe('We drink milk in the morning.')
    expect(fillBlank('He cleans ___ kitchen.', 'the')).toBe('He cleans the kitchen.')
  })

  it('규칙으로 못 만드는 기술은 AI를 쓸 수 있을 때만 짝 대조로 넘어간다', () => {
    const misses = [1, 2, 3].map(() => attempt({ session: 's', skills: [['prep-place', false]] }))
    expect(skillNeedingContrast(misses, new Set())).toBeNull()
    expect(skillNeedingContrast(misses, new Set(), true)).toBe('prep-place')
    const words = [1, 2, 3].map(() => attempt({ session: 's', skills: [['vocab', false]], verdict: 'wrong' }))
    expect(skillNeedingContrast(words, new Set(), true)).toBeNull()
  })
})

describe('총평', () => {
  const facts = ['조립: 10문장 중 8문장을 맞혔다.', '틀린 기술: 3인칭 단수 -s 2번']
  it('받은 숫자만 말하면 받는다', () => {
    expect(acceptReview('조립 10문장 중 8문장을 맞혔다. -s가 2번 빠졌다.', facts)).not.toBeNull()
  })
  it('받지 않은 숫자를 말하면 버린다', () => {
    expect(acceptReview('정답률이 80%다.', facts)).toBeNull()
    expect(acceptReview('5회차 연속으로 잘했다.', facts)).toBeNull()
  })
  it('비었거나 너무 길면 버린다', () => {
    expect(acceptReview('  ', facts)).toBeNull()
    expect(acceptReview('가'.repeat(500), facts)).toBeNull()
  })
})

describe('나중에 다시 채점한 결과', () => {
  const wrong = attempt({ session: 's', skills: [['verb-s', false], ['skeleton', true]] })
  const exact = attempt({ session: 's', skills: [['verb-s', true]] })
  const regrade = (id: string, at: string, ok: boolean): Regrade => ({
    schema: 1,
    id,
    at,
    device: 'test',
    attemptId: wrong.id,
    verdict: ok ? 'correct' : 'wrong',
    skills: [{ id: 'verb-s', ok }],
    gradedBy: 'ai'
  })

  it('시도 문서는 그대로 두고 읽을 때 입힌다', () => {
    const [a] = applyRegrades([wrong], [regrade('r1', '2027-01-02T00:00:00.000Z', true)])
    expect(a).toMatchObject({ verdict: 'correct', gradedBy: 'ai', pendingRegrade: false })
    expect(wrong).toMatchObject({ verdict: 'wrong', gradedBy: 'rule', pendingRegrade: true })
  })

  it('두 기기가 각자 다시 채점했으면 먼저 쓴 것을 쓴다', () => {
    const late = regrade('r1', '2027-01-03T00:00:00.000Z', false)
    const early = regrade('r2', '2027-01-02T00:00:00.000Z', true)
    expect(applyRegrades([wrong], [late, early])[0]!.verdict).toBe('correct')
    expect(applyRegrades([wrong], [early, late])[0]!.verdict).toBe('correct')
  })

  it('규칙 채점으로 남은 시도에만 붙는다', () => {
    const r = { ...regrade('r1', '2027-01-02T00:00:00.000Z', false), attemptId: exact.id }
    expect(applyRegrades([exact], [r])[0]).toEqual(exact)
  })

  it('"내 답도 맞다"는 다시 채점한 뒤에도 남는다', () => {
    const regraded = applyRegrades([wrong], [regrade('r1', '2027-01-02T00:00:00.000Z', false)])
    const [a] = applyOverrides(regraded, [{ schema: 1, id: 'o1', at: '', device: 'test', attemptId: wrong.id }])
    expect(a).toMatchObject({ overridden: true, gradedBy: 'ai' })
  })
})

describe('프롬프트', () => {
  it('시스템 프롬프트에 모든 기술과 12장이 있고 날짜가 없다', () => {
    for (const id of SKILL_IDS) expect(SYSTEM).toContain(`- ${id} (`)
    expect(SYSTEM).toContain('- 12장')
    expect(SYSTEM).not.toMatch(/20\d\d/)
  })
  it('바뀌는 것은 사용자 메시지에 들어간다', () => {
    const s = sentence('He drinks coffee every morning.')
    const p = gradePrompt({ chapter: 4, ko: s.ko, en: s.en, subject: s.subject, verb: s.verb, skills: s.skills, answer: 'He drink coffee' })
    expect(p).toContain('학습자 답: He drink coffee')
    expect(p).toContain('4장')
    expect(SYSTEM).not.toContain('He drink coffee')
  })
})
