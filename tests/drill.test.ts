import { describe, expect, it } from 'vitest'
import { drillAnswer, drillDue, drillScore, gradeDrill, inSpan, pickDrills, zDrill } from '../src/core/drill'
import { DRILLS } from '../src/core/seed'
import { judgeSkills } from '../src/core/skills'
import { attempt, session } from './helpers'

const first = DRILLS[0]!

describe('분해 문항', () => {
  it('14문항이 모두 규칙에 맞는다', () => {
    expect(DRILLS).toHaveLength(14)
    for (const d of DRILLS) {
      expect(d.why).not.toMatch(/<[^>]+>/)
      expect(inSpan(d, d.verb)).toBe(false)
      expect(inSpan(d, d.subject)).toBe(false)
    }
  })

  it('주어나 동사가 꾸미는 말 안에 있으면 받지 않는다', () => {
    const bad = { ...first, spans: [{ s: first.subject, e: first.subject, t: 'prep' as const }] }
    expect(zDrill.safeParse(bad).success).toBe(false)
    expect(zDrill.safeParse({ ...first, verb: first.words.length }).success).toBe(false)
  })
})

describe('분해 채점', () => {
  it('동사와 주어가 모두 맞아야 맞다', () => {
    expect(gradeDrill(first, first.verb, first.subject)).toEqual({ verbOk: true, subjectOk: true, ok: true })
    const other = first.words.findIndex((_, i) => i !== first.verb && i !== first.subject)
    expect(gradeDrill(first, other, first.subject)).toEqual({ verbOk: false, subjectOk: true, ok: false })
    expect(gradeDrill(first, first.verb, other).ok).toBe(false)
  })

  it('기록에는 고른 낱말을 적는다', () => {
    expect(drillAnswer(first, first.verb, first.subject)).toMatch(/^\S+ ← \S+$/)
    expect(drillAnswer(first, first.verb, first.subject)).not.toMatch(/[.,]/)
  })
})

describe('분해를 넣을 회차', () => {
  it('회차가 없으면 넣는다', () => {
    expect(drillDue([])).toBe(true)
  })

  it('직전 회차에 했으면 넣지 않고, 안 했으면 넣는다', () => {
    const a = session('a', 1, 4, 8, 8)
    const b = { ...session('b', 2, 4, 8, 8), drill: { ok: 2, total: 2 } }
    expect(drillDue([a, b])).toBe(false)
    expect(drillDue([b, a])).toBe(false)
    const c = session('c', 3, 4, 8, 8)
    expect(drillDue([a, b, c])).toBe(true)
  })
})

describe('분해 문항 고르기', () => {
  it('기록이 없으면 쉬운 것부터 2문항', () => {
    const picked = pickDrills(DRILLS, [])
    expect(picked).toHaveLength(2)
    expect(picked.every((d) => d.level === 'prep')).toBe(true)
  })

  it('맞힌 문항은 뒤로 가고, 틀린 문항은 다시 나온다', () => {
    const [p1, p2] = pickDrills(DRILLS, [])
    const done = [
      attempt({ session: 'a', skills: [], mode: 'drill', sentenceId: p1!.id, verdict: 'correct' }),
      attempt({ session: 'a', skills: [], mode: 'drill', sentenceId: p2!.id, verdict: 'wrong' })
    ]
    const next = pickDrills(DRILLS, done)
    expect(next.map((d) => d.id)).not.toContain(p1!.id)
    expect(next.map((d) => d.id)).toContain(p2!.id)
  })

  it('같은 기록이면 같은 문항이 나온다', () => {
    expect(pickDrills(DRILLS, []).map((d) => d.id)).toEqual(pickDrills(DRILLS, []).map((d) => d.id))
  })
})

describe('분해 기록', () => {
  const list = [
    attempt({ session: 'a', skills: [], mode: 'drill', verdict: 'correct' }),
    attempt({ session: 'a', skills: [], mode: 'drill', verdict: 'wrong' }),
    attempt({ session: 'a', skills: [['verb-s', true]] })
  ]

  it('회차의 분해 점수를 센다', () => {
    expect(drillScore(list)).toEqual({ ok: 1, total: 2 })
    expect(drillScore([list[2]!])).toBeNull()
  })

  it('분해 기록은 기술 상태에 들어가지 않는다', () => {
    expect(judgeSkills(list)).toEqual(judgeSkills([list[2]!]))
  })
})

// ── AI가 만든 분해 문항 ──
import { acceptDrills, drillNeed, drillToSentence, type DrillCandidate } from '../src/core/drill'
import { outOfScope } from '../src/core/ai-check'

const asCandidate = (d: (typeof DRILLS)[number]): DrillCandidate => ({
  en: d.words.join(' '),
  subject: d.words[d.subject]!,
  verb: d.words[d.verb]!,
  modifiers: d.spans.map((x) => ({ text: d.words.slice(x.s, x.e + 1).join(' '), kind: x.t })),
  ko: d.fullKo,
  skel_ko: d.skelKo,
  why: d.why
})
const accept = (c: DrillCandidate[], existing = [] as typeof DRILLS) => {
  let n = 0
  return acceptDrills(c, { existing, makeId: () => `new-${n++}` })
}
const good: DrillCandidate = {
  en: 'The cat under the old table sleeps all day.',
  subject: 'cat',
  verb: 'sleeps',
  modifiers: [{ text: 'under the old table', kind: 'prep' }],
  ko: '낡은 탁자 아래의 그 고양이는 하루 종일 잔다.',
  skel_ko: '그 고양이는 잔다',
  why: 'table이 동사 바로 앞에 있지만 under 뒤에 묶여 있다. 주어는 cat이다.'
}

describe('AI가 만든 분해 문항', () => {
  it('손으로 만든 14문항은 같은 확인을 모두 통과하고, 자리도 같게 찾는다', () => {
    const { accepted, rejected } = accept(DRILLS.map(asCandidate))
    expect(rejected).toEqual([])
    expect(accepted.map((d) => [d.subject, d.verb, d.spans])).toEqual(DRILLS.map((d) => [d.subject, d.verb, d.spans]))
    // 난이도도 같다. 절 안에 절이 든 한 문항만 손으로 "섞인 것"이라 적어 두었다.
    const differ = accepted.filter((d, i) => d.level !== DRILLS[i]!.level).map((_, i) => i)
    expect(differ.length).toBeLessThanOrEqual(1)
  })

  it('맞는 문항은 자리를 코드가 찾아 넣는다', () => {
    const { accepted } = accept([good])
    expect(accepted[0]).toMatchObject({ id: 'new-0', subject: 1, verb: 6, spans: [{ s: 2, e: 5, t: 'prep' }], level: 'prep', origin: 'ai' })
  })

  const bad: [string, Partial<DrillCandidate>, string][] = [
    ['동사 앞의 낱말을 주어라고 했다', { subject: 'table' }, '주어나 동사가 꾸미는 말 안에 있다'],
    ['꾸미는 말을 적지 않았다', { modifiers: [] }, '주어와 동사 사이에 꾸미는 말이 없다'],
    ['꾸미는 말이 문장에 없다', { modifiers: [{ text: 'on the table', kind: 'prep' }] }, '꾸미는 말이 문장에 없거나 겹친다'],
    ['종류가 모양과 다르다', { modifiers: [{ text: 'under the old table', kind: 'relative' }] }, '꾸미는 말의 모양이 종류와 맞지 않는다'],
    ['꾸미는 말을 일부만 적었다', { modifiers: [{ text: 'under the old', kind: 'prep' }] }, '꾸미는 말을 걷어 내도 뼈대가 서지 않는다'],
    ['문장에 없는 동사', { verb: 'sleep' }, '주어나 동사를 문장에서 하나로 찾지 못했다'],
    ['해설이 없다', { why: '' }, '한국어 뜻이나 해설이 없다'],
    ['해설에 태그가 있다', { why: '<code>cat</code>이 주어다' }, '한국어 뜻이나 해설이 없다'],
    ['너무 짧다', { en: 'The cat sleeps.', modifiers: [] }, '단어 수 3']
  ]
  for (const [name, change, reason] of bad) {
    it(`버린다: ${name}`, () => {
      const { accepted, rejected } = accept([{ ...good, ...change }])
      expect(accepted).toEqual([])
      expect(rejected[0]!.reason).toBe(reason)
    })
  }

  it('분사나 관계절 안의 동사를 진짜 동사라고 하면 버린다', () => {
    const c: DrillCandidate = { ...good, en: 'The man who lives next door works at a bank.', subject: 'man', verb: 'lives', modifiers: [{ text: 'at a bank', kind: 'prep' }] }
    expect(accept([c]).accepted).toEqual([])
    const ing: DrillCandidate = { ...good, en: 'The man in the car waiting outside is my uncle.', subject: 'man', verb: 'waiting', modifiers: [{ text: 'in the car', kind: 'prep' }] }
    expect(accept([ing]).rejected[0]!.reason).toBe('동사 자리의 낱말이 진짜 동사가 아니다')
  })

  it('이미 있는 문항과 같은 문장은 버린다', () => {
    expect(accept([asCandidate(DRILLS[0]!)], DRILLS).rejected[0]!.reason).toBe('이미 있는 문항')
    expect(accept([good, good]).accepted).toHaveLength(1)
  })
})

describe('분해 문항을 만들지 정한다', () => {
  const right = (id: string) => attempt({ session: 'a', skills: [], mode: 'drill', sentenceId: id, verdict: 'correct' })
  it('풀지 않은 문항이 2개 이상이면 만들지 않는다', () => {
    expect(drillNeed(DRILLS, [])).toBe(0)
    expect(drillNeed(DRILLS, DRILLS.slice(0, 12).map((d) => right(d.id)))).toBe(0)
  })
  it('1개 이하로 남으면 4개를 만든다', () => {
    expect(drillNeed(DRILLS, DRILLS.slice(0, 13).map((d) => right(d.id)))).toBe(4)
  })
  it('틀린 문항은 푼 것으로 치지 않는다', () => {
    const list = DRILLS.map((d, i) => (i < 12 ? right(d.id) : attempt({ session: 'a', skills: [], mode: 'drill', sentenceId: d.id, verdict: 'wrong' })))
    expect(drillNeed(DRILLS, list)).toBe(0)
  })
})

describe('분해한 문장을 조립 재료로', () => {
  const prep = DRILLS[0]! // The book on the table belongs to my sister.
  it('지금 장의 범위와 길이 안이면 조립 문장이 된다', () => {
    const s = drillToSentence(prep, 5, 9)!
    expect(s).toMatchObject({ id: `from-${prep.id}`, subject: 'The book', verb: 'belongs', chapter: 5, origin: 'seed' })
    expect(s.skills).toEqual(expect.arrayContaining(['skeleton', 'prep-phrase-order', 'agree-over-phrase']))
    expect(outOfScope(s.en, 5)).toBeNull()
  })
  it('아직 배우지 않은 꾸미는 말이 있으면 쓰지 않는다', () => {
    expect(drillToSentence(prep, 4, 12)).toBeNull()
    expect(drillToSentence(DRILLS.find((d) => d.level === 'participle')!, 6, 16)).toBeNull()
    expect(drillToSentence(DRILLS.find((d) => d.level === 'relative')!, 7, 16)).toBeNull()
  })
  it('문장 길이를 넘으면 쓰지 않는다', () => {
    expect(drillToSentence(prep, 5, 8)).toBeNull()
  })
  it('분사구 문장은 7장부터, 그 모양의 기술을 단다', () => {
    const s = drillToSentence(DRILLS.find((d) => d.words.includes('sitting'))!, 7, 16)!
    expect(s.skills).toContain('participle-ing')
    expect(s.chapter).toBe(7)
  })
})
