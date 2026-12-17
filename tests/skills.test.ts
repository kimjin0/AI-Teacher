import { describe, expect, it } from 'vitest'
import curriculum from '../src/core/curriculum.json'
import { judgeSkills, needsWork, recheckDue, urgentSkills } from '../src/core/skills'
import { SKILL_IDS, type Attempt, type Confidence } from '../src/core/types'
import { attempt } from './helpers'

function run(session: string, oks: boolean[], confidence: Confidence | null = 'sure'): Attempt[] {
  return oks.map((ok) => attempt({ session, skills: [['verb-s', ok]], confidence }))
}
const T = true
const F = false

describe('기술 목록', () => {
  it('커리큘럼 JSON과 코드의 기술 id가 같다', () => {
    expect(curriculum.skills.map((s) => s.id).sort()).toEqual([...SKILL_IDS].sort())
    for (const c of curriculum.chapters) for (const id of c.skills) expect(SKILL_IDS).toContain(id)
  })
})

describe('상태 판정', () => {
  it('기회가 5번 미만이면 근거 부족', () => {
    expect(judgeSkills(run('s1', [T, T, T, T]))['verb-s'].state).toBe('insufficient')
    expect(judgeSkills([])['verb-s'].state).toBe('insufficient')
  })

  it('"확실 + 틀림"이 2번 이상이면 착각', () => {
    const a = [...run('s1', [T, T, T, T, T, T, T, T]), ...run('s2', [F, F])]
    expect(judgeSkills(a)['verb-s'].state).toBe('illusion')
  })

  it('정답률 60% 미만이면 모른다', () => {
    const a = run('s1', [T, F, F, T, F, F, T, F, T, F], 'unsure')
    expect(judgeSkills(a)['verb-s'].state).toBe('unknown')
  })

  it('정답률 60~89%면 흔들린다', () => {
    const a = run('s1', [T, T, T, F, T, T, F, T, T, T], 'unsure')
    expect(judgeSkills(a)['verb-s'].state).toBe('shaky')
  })

  it('90% 이상이어도 "확실"이 절반 미만이면 흔들린다', () => {
    const a = [...run('s1', [T, T, T, T, T], 'guess'), ...run('s2', [T, T, T, T, T], 'unsure')]
    expect(judgeSkills(a)['verb-s'].state).toBe('shaky')
  })

  it('확신도 기록이 없으면 안다가 되지 않는다', () => {
    const a = [...run('s1', [T, T, T, T, T], null), ...run('s2', [T, T, T, T, T], null)]
    expect(judgeSkills(a)['verb-s'].state).toBe('shaky')
  })

  it('90% 이상 + 확실 + 두 회차에 걸치면 안다', () => {
    const a = [...run('s1', [T, T, T, T, T]), ...run('s2', [T, T, T, T, T])]
    expect(judgeSkills(a)['verb-s'].state).toBe('know')
  })

  it('하루 잘한 것으로는 안다가 되지 않는다', () => {
    expect(judgeSkills(run('s1', [T, T, T, T, T, T, T, T, T, T]))['verb-s'].state).toBe('shaky')
  })

  it('최근 10번의 기회만 본다', () => {
    const a = [...run('s0', [F, F, F, F, F, F], 'unsure'), ...run('s1', [T, T, T, T, T]), ...run('s2', [T, T, T, T, T])]
    expect(judgeSkills(a)['verb-s'].state).toBe('know')
  })

  it('안다였다가 확인 문제를 틀리면 흔들린다로 내려간다', () => {
    const a = [...run('s1', [T, T, T, T, T]), ...run('s2', [T, T, T, T, T]), ...run('s3', [F], 'unsure')]
    expect(judgeSkills(a)['verb-s'].state).toBe('shaky')
  })

  it('"내 답도 맞다"로 뒤집은 시도는 맞은 것으로 센다', () => {
    const a = [...run('s1', [T, T, T, T, T]), ...run('s2', [T, T, T, T])]
    a.push(attempt({ session: 's2', skills: [['verb-s', false]], confidence: 'sure', overridden: true }))
    expect(judgeSkills(a)['verb-s'].state).toBe('know')
  })

  it('말하기 시도는 기술의 근거로 쓰지 않는다', () => {
    const a = [1, 2, 3, 4, 5, 6].map(() => attempt({ session: 's1', mode: 'speak', skills: [['verb-s', true]] }))
    expect(judgeSkills(a)['verb-s'].state).toBe('insufficient')
  })
})

describe('급한 순서', () => {
  it('착각 → 모른다 → 흔들린다', () => {
    const many = (id: 'verb-s' | 'be-form' | 'article-a', oks: boolean[], c: Confidence) =>
      oks.map((ok) => attempt({ session: 's1', skills: [[id, ok]], confidence: c }))
    const a = [
      ...many('article-a', [T, T, T, F, T, T, F, T, T, T], 'unsure'),
      ...many('be-form', [F, F, F, F, T, T], 'unsure'),
      ...many('verb-s', [T, T, T, T, F, F], 'sure')
    ]
    expect(urgentSkills(judgeSkills(a))).toEqual(['verb-s', 'be-form', 'article-a'])
  })
})

describe('확신도를 받기 전의 기록', () => {
  it('다 맞힌 기술을 급한 기술로 치지 않는다', () => {
    const r = judgeSkills(run('s1', [T, T, T, T, T, T, T, T, T, T], null))
    expect(r['verb-s'].state).toBe('shaky')
    expect(needsWork(r['verb-s'])).toBe(false)
    expect(urgentSkills(r)).toEqual([])
  })

  it('정답률이 낮으면 확신도가 없어도 급한 기술이다', () => {
    const r = judgeSkills(run('s1', [T, T, F, T, F, T, T, F, T, T], null))
    expect(urgentSkills(r)).toEqual(['verb-s'])
  })

  it('다 맞히고 확실하다고 했는데 아직 한 회차뿐인 기술은 급한 기술이 아니다', () => {
    const r = judgeSkills(run('s1', [T, T, T, T, T, T, T, T, T, T], 'sure'))
    expect(r['verb-s'].state).toBe('shaky')
    expect(urgentSkills(r)).toEqual([])
  })

  it('한 회차에 기회가 10번인 기술도 두 번째 회차에서 안다가 된다', () => {
    const a = [...run('s1', [T, T, T, T, T, T, T, T, T, T]), ...run('s2', [T, T, T, T, T, T, T, T, T, T])]
    expect(judgeSkills(a)['verb-s'].state).toBe('know')
  })

  it('확신도를 받았는데 애매하다고 한 기술은 급한 기술이다', () => {
    const r = judgeSkills(run('s1', [T, T, T, T, T, T, T, T, T, T], 'unsure'))
    expect(urgentSkills(r)).toEqual(['verb-s'])
  })
})

describe('안다 확인', () => {
  const known = [...run('s1', [T, T, T, T, T]), ...run('s2', [T, T, T, T, T])]
  const other = (s: string) => attempt({ session: s, skills: [['be-form', true]] })

  it('안다가 된 다음 회차에 한 번 확인한다', () => {
    expect(recheckDue('verb-s', known)).toBe(true)
  })

  it('확인을 한 번 통과하면 3회차 뒤에 다시 확인한다', () => {
    const a = [...known, ...run('s3', [T])]
    expect(recheckDue('verb-s', a)).toBe(false)
    expect(recheckDue('verb-s', [...a, other('s4')])).toBe(false)
    expect(recheckDue('verb-s', [...a, other('s4'), other('s5')])).toBe(true)
  })

  it('안다가 아닌 기술은 확인하지 않는다', () => {
    expect(recheckDue('verb-s', run('s1', [T, T, T]))).toBe(false)
  })
})
