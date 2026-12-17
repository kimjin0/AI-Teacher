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
