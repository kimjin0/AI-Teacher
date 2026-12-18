// 5~8장: 기술 목록, 범위 확인, 그 장의 문장이 있어야 통과 회차로 세는 규칙, 규칙 채점
import { describe, expect, it } from 'vitest'
import { acceptGenerated, outOfScope } from '../src/core/ai-check'
import { CHAPTERS, chapterOf, skillInfo } from '../src/core/curriculum'
import { contentLine } from '../src/core/goals'
import { gradeByRule } from '../src/core/grade-rule'
import { generationNeeds } from '../src/core/plan'
import { chapterContent, chapterProgress, sessionPasses } from '../src/core/progress'
import { SEED_SENTENCES, SEED_SESSIONS, START } from '../src/core/seed'
import { judgeSkills } from '../src/core/skills'
import type { Attempt, SkillId } from '../src/core/types'
import { attempt, session } from './helpers'

/** 조립 10문장(그중 own개에 그 장의 기술이 걸렸다)과 말하기 10문장 */
function played(id: string, own: number, skill: SkillId = 'prep-time'): Attempt[] {
  const out: Attempt[] = []
  for (let i = 0; i < 10; i++) {
    out.push(attempt({ session: id, skills: i < own ? [['skeleton', true], [skill, true]] : [['skeleton', true]] }))
  }
  for (let i = 0; i < 10; i++) out.push(attempt({ session: id, mode: 'speak', skills: [['skeleton', true]] }))
  return out
}

describe('5~8장의 기술', () => {
  it('장마다 기술이 있고, 기술의 장이 맞다', () => {
    for (const id of [5, 6, 7, 8, 9, 10, 11, 12]) {
      const c = chapterOf(id)
      expect(c.skills.length).toBeGreaterThanOrEqual(2)
      for (const s of c.skills) expect(skillInfo(s).chapter).toBe(id)
    }
    expect(CHAPTERS.every((c) => c.skills.length >= 2)).toBe(true)
  })

  it('4장을 통과하면 5장으로 넘어간다', () => {
    const p = chapterProgress([...SEED_SESSIONS, session('s3', 3, 4, 9, 9)], [], START)
    expect(p.chapter).toBe(5)
    expect(p.waiting).toBe(false)
    expect(p.passed).toEqual([{ chapter: 4, sessions: 3 }])
  })
})

describe('그 장의 문장이 있어야 통과 회차로 센다', () => {
  const five = chapterOf(5)
  const s = session('a', 1, 5, 10, 10)

  it('5장의 기술이 걸린 문장이 3개 이상이면 센다', () => {
    expect(chapterContent(s, played('a', 3), five)).toBe(3)
    expect(sessionPasses(s, played('a', 3), five)).toBe(true)
  })

  it('2개뿐이면 점수가 넘어도 세지 않는다', () => {
    const list = played('a', 2)
    expect(sessionPasses(s, list, five)).toBe(false)
    const sessions = [...SEED_SESSIONS, session('s3', 3, 4, 9, 9), session('b', 4, 5, 10, 10), s]
    const all = [...played('b', 2), ...list].map((x, i) => (i < 20 ? { ...x, sessionId: 'b' } : x))
    const p = chapterProgress(sessions, all, START)
    expect(p.chapter).toBe(5)
    expect(p.streak).toBe(0)
    expect(contentLine(sessions, all, p)).toContain('5장의 문장이 2개뿐')
  })

  it('다른 장의 기술은 세지 않는다', () => {
    expect(chapterContent(s, played('a', 5, 'to-inf'), five)).toBe(0)
  })

  it('4장까지는 따지지 않는다', () => {
    const four = session('c', 1, 4, 9, 9)
    expect(chapterContent(four, played('c', 0), chapterOf(4))).toBeNull()
    expect(sessionPasses(four, played('c', 0), chapterOf(4))).toBe(true)
  })

  it('문장이 모자란 회차는 연속을 끊지 않는다', () => {
    const sessions = [...SEED_SESSIONS, session('s3', 3, 4, 9, 9), session('a', 4, 5, 10, 10), session('b', 5, 5, 10, 10), session('c', 6, 5, 10, 10)]
    const all = [...played('a', 3), ...played('b', 1), ...played('c', 3)]
    expect(chapterProgress(sessions.slice(0, 5), all, START)).toMatchObject({ chapter: 5, streak: 1, sessionsInChapter: 2 })
    expect(chapterProgress(sessions, all, START).chapter).toBe(6)
  })

  it('두 회차 연속으로 넘으면 6장이다', () => {
    const sessions = [...SEED_SESSIONS, session('s3', 3, 4, 9, 9), session('a', 4, 5, 10, 10), session('b', 5, 5, 10, 10)]
    const p = chapterProgress(sessions, [...played('a', 3), ...played('b', 4)], START)
    expect(p.chapter).toBe(6)
    expect(contentLine(sessions, [], p)).toBe('')
  })
})

describe('새 장의 문장 만들기', () => {
  it('5장에 들어서면 5장의 문장을 겨냥해 만든다', () => {
    const needs = generationNeeds({ sentences: SEED_SENTENCES, attempts: [], reports: judgeSkills([]), chapter: 5, wordLimit: 9 })
    expect(needs[0]!.count).toBeGreaterThanOrEqual(3)
    expect(chapterOf(5).skills).toContain(needs[0]!.target)
    expect(needs.length).toBeLessThanOrEqual(2)
  })

  const input = { chapter: 5, wordLimit: 10, target: 'prep-time' as SkillId, existing: [], makeId: () => 'new' }
  const made = (en: string, subject: string, verb: string, skills: string[]) => ({ ko: '한국어 문장이다', en, subject, verb, skills })

  it('겨냥한 모양이 있는 문장만 받고, 장은 코드가 정한다', () => {
    const { accepted } = acceptGenerated([made('I get up at seven.', 'I', 'get', ['prep-time'])], input)
    expect(accepted).toHaveLength(1)
    expect(accepted[0]!.chapter).toBe(5)
  })

  it('AI가 기술을 달았어도 그 모양이 없으면 달지 않는다', () => {
    const { accepted, rejected } = acceptGenerated([made('I get up early.', 'I', 'get', ['prep-time'])], input)
    expect(accepted).toEqual([])
    expect(rejected[0]!.reason).toBe('겨냥한 기술이 없다')
    const loose = acceptGenerated([made('The cat sleeps well.', 'The cat', 'sleeps', ['agree-over-phrase', 'verb-s'])], { ...input, target: null })
    expect(loose.accepted[0]!.skills).not.toContain('agree-over-phrase')
    expect(loose.accepted[0]!.chapter).toBe(2)
  })

  it('주어와 동사 사이에 전치사구가 있어야 건너 맞추기 문장이다', () => {
    const { accepted } = acceptGenerated([made('One of my friends works here.', 'One', 'works', ['agree-over-phrase'])], { ...input, target: 'agree-over-phrase' })
    expect(accepted[0]!.skills).toContain('agree-over-phrase')
  })
})

describe('장의 범위', () => {
  it('5장에서는 to부정사·동명사·분사구·관계절을 받지 않는다', () => {
    expect(outOfScope('I want to go home.', 5)).toBe('to부정사')
    expect(outOfScope('She enjoys reading books.', 5)).toBe('동명사')
    expect(outOfScope('The man sitting there is my uncle.', 5)).toBe('분사구')
    expect(outOfScope('The letter written by her is long.', 5)).toBe('분사구')
    expect(outOfScope('The woman who lives here is a doctor.', 5)).toBe('관계절')
    expect(outOfScope('The book that is on the desk is mine.', 5)).toBe('관계절')
  })

  it('그 장에 이르면 받는다', () => {
    expect(outOfScope('I want to go home.', 6)).toBeNull()
    expect(outOfScope('She enjoys reading books.', 6)).toBeNull()
    expect(outOfScope('The man sitting there is my uncle.', 6)).toBe('분사구')
    expect(outOfScope('The man sitting there is my uncle.', 7)).toBeNull()
    expect(outOfScope('The woman who lives here is a doctor.', 7)).toBe('관계절')
    expect(outOfScope('The woman who lives here is a doctor.', 8)).toBeNull()
  })

  it('8장에서도 완료형·조동사·부정문은 받지 않는다', () => {
    expect(outOfScope('I have finished my homework.', 8)).toBe('완료형')
    expect(outOfScope('You should go home.', 8)).toBe('조동사')
    expect(outOfScope('I do not like coffee.', 8)).toBe('부정문')
  })

  it('전치사구가 있는 5장 문장은 받는다', () => {
    for (const en of ['The book on the table is mine.', 'I get up at seven in the morning.', 'One of my friends works at a hospital.', 'We play soccer in the evening.']) {
      expect(outOfScope(en, 5)).toBeNull()
    }
  })

  it('첫 데이터의 문장은 제 장의 범위 안이다', () => {
    expect(SEED_SENTENCES.filter((x) => outOfScope(x.en, x.chapter)).map((x) => x.en)).toEqual([])
  })
})

describe('규칙 채점: 5~8장의 기술', () => {
  const failed = (en: string, subject: string, verb: string, skills: SkillId[], answer: string): SkillId[] =>
    gradeByRule({ en, subject, verb, skills }, answer).skills.filter((s) => !s.ok).map((s) => s.id)

  it('때 전치사를 틀리면 prep-time', () => {
    expect(failed('I get up at seven.', 'I', 'get', ['prep-time', 'prep-place'], 'I get up in seven.')).toEqual(['prep-time'])
    expect(failed('We play soccer on Sunday.', 'We', 'play', ['prep-time'], 'We play soccer Sunday.')).toEqual(['prep-time'])
  })

  it('곳 전치사는 그대로 prep-place', () => {
    expect(failed('I study at the library on Monday.', 'I', 'study', ['prep-time', 'prep-place'], 'I study in the library on Monday.')).toEqual(['prep-place'])
  })

  it('전치사구 뒤의 동사를 가까운 낱말에 맞추면 agree-over-phrase', () => {
    expect(failed('One of my friends works here.', 'One', 'works', ['agree-over-phrase', 'verb-s'], 'One of my friends work here.')).toEqual(['agree-over-phrase'])
    expect(failed('The keys for the front door are in my bag.', 'The keys', 'are', ['agree-over-phrase', 'be-form'], 'The keys for the front door is in my bag.')).toEqual(['agree-over-phrase'])
  })

  it('to를 빼거나 to 뒤의 모양을 틀리면 to-inf', () => {
    expect(failed('I want to go home.', 'I', 'want', ['to-inf'], 'I want go home.')).toEqual(['to-inf'])
    expect(failed('She wants to go home.', 'She', 'wants', ['to-inf', 'verb-s'], 'She wants to goes home.')).toEqual(['to-inf'])
  })

  it('-ing 자리에 다른 모양을 쓰면 gerund', () => {
    expect(failed('She enjoys reading books.', 'She', 'enjoys', ['gerund'], 'She enjoys read books.')).toEqual(['gerund'])
    expect(failed('She enjoys reading books.', 'She', 'enjoys', ['gerund'], 'She enjoys to read books.')).toContain('gerund')
  })

  it('분사 자리의 모양을 틀리면 participle', () => {
    expect(failed('The man sitting there is my uncle.', 'The man', 'is', ['participle-ing'], 'The man sit there is my uncle.')).toEqual(['participle-ing'])
    expect(failed('The books borrowed from the library are on my desk.', 'The books', 'are', ['participle-ed'], 'The books borrow from the library are on my desk.')).toEqual(['participle-ed'])
  })

  it('who · that을 빼거나 바꾸면 rel-who-that, 관계절 안의 동사는 rel-verb-agree', () => {
    const en = 'The woman who lives here is a doctor.'
    expect(failed(en, 'The woman', 'is', ['rel-who-that', 'rel-verb-agree'], 'The woman lives here is a doctor.')).toEqual(['rel-who-that'])
    expect(failed(en, 'The woman', 'is', ['rel-who-that', 'rel-verb-agree'], 'The woman which lives here is a doctor.')).toEqual(['rel-who-that'])
    expect(failed(en, 'The woman', 'is', ['rel-who-that', 'rel-verb-agree'], 'The woman who live here is a doctor.')).toEqual(['rel-verb-agree'])
  })

  it('문장에 그 기술이 달려 있지 않으면 전처럼 짚는다', () => {
    expect(failed('He goes to school.', 'He', 'goes', ['verb-s', 'prep-place'], 'He go to school.')).toEqual(['verb-s'])
    expect(failed('I go to school.', 'I', 'go', ['prep-place'], 'I go school.')).toEqual(['prep-place'])
  })
})

describe('9~12장', () => {
  it('8장을 통과하면 9장으로 넘어가고, 12장을 통과하면 끝난다', () => {
    const run = (from: number, to: number) => {
      const sessions = []
      const all: Attempt[] = []
      let day = 1
      for (let ch = from; ch <= to; ch++) {
        for (let k = 0; k < 2; k++) {
          const id = `c${ch}-${k}`
          sessions.push(session(id, day++, ch, 10, 10))
          all.push(...played(id, 3, chapterOf(ch).skills[0] as SkillId))
        }
      }
      return chapterProgress(sessions, all, { chapter: from, wordLimit: 8 })
    }
    expect(run(8, 8)).toMatchObject({ chapter: 9, waiting: false, finished: false })
    expect(run(8, 11)).toMatchObject({ chapter: 12, finished: false })
    expect(run(8, 12)).toMatchObject({ chapter: 12, finished: true })
  })

  it('장마다 그 장의 문형만 새로 받는다', () => {
    const rows: [string, number, string][] = [
      ['She has finished her homework.', 9, '완료형'],
      ['I have known him since 2019.', 9, '완료형'],
      ['You should see a doctor.', 10, '조동사'],
      ['I have to go home now.', 10, '조동사'],
      ['You do not have to go.', 10, '조동사'],
      ['I stayed home because I was sick.', 11, '접속사'],
      ['If it rains tomorrow, I will stay home.', 11, '접속사'],
      ['Can you do me a favor?', 12, '조동사']
    ]
    for (const [en, from, name] of rows) {
      expect(outOfScope(en, from - 1), en).not.toBeNull()
      expect(outOfScope(en, from), en).toBeNull()
      if (from > 9) expect(outOfScope(en, 8), en).toBe(name)
    }
  })

  it('부정문은 10장부터, 의문문은 12장부터, 진행형은 끝까지 받지 않는다', () => {
    expect(outOfScope('I have not finished my homework.', 9)).not.toBeNull()
    expect(outOfScope('You must not open the door.', 10)).toBeNull()
    expect(outOfScope('Can you help me?', 11)).toBe('의문문')
    expect(outOfScope('Can you help me?', 12)).toBeNull()
    expect(outOfScope('She is reading a book.', 12)).toBe('진행형')
  })

  const input = { chapter: 12, wordLimit: 12, target: null, existing: [], makeId: () => 'new' }
  const made = (en: string, subject: string, verb: string, skills: string[]) => ({ ko: '한국어 문장이다', en, subject, verb, skills })
  const skillsOf = (en: string, subject: string, verb: string, skills: string[]): string[] =>
    acceptGenerated([made(en, subject, verb, skills)], input).accepted[0]?.skills ?? []

  it('AI가 단 9~11장의 기술은 문장에 그 모양이 있어야 받는다', () => {
    expect(skillsOf('She has finished her homework.', 'She', 'has finished', ['perfect-form', 'for-since'])).toEqual(['skeleton', 'word-order', 'perfect-form'])
    expect(skillsOf('I have known him since 2019.', 'I', 'have known', ['perfect-form', 'for-since'])).toContain('for-since')
    expect(skillsOf('He walks to school.', 'He', 'walks', ['modal-base', 'conj-choice', 'dont-have-to', 'perfect-form'])).toEqual(['skeleton', 'word-order'])
    expect(skillsOf("You don't have to go.", 'You', 'have', ['dont-have-to', 'modal-choice'])).toEqual(expect.arrayContaining(['dont-have-to', 'modal-choice']))
    expect(skillsOf('If it rains tomorrow, I will stay home.', 'I', 'will stay', ['if-when-present', 'conj-choice'])).toEqual(expect.arrayContaining(['if-when-present', 'conj-choice']))
    expect(skillsOf('I stayed home because I was sick.', 'I', 'stayed', ['if-when-present'])).not.toContain('if-when-present')
  })

  it('만든 문장의 장은 달린 기술 가운데 가장 늦은 장이다', () => {
    const { accepted } = acceptGenerated([made('She is good at math.', 'She', 'is', ['collocation-prep'])], input)
    expect(accepted[0]!.chapter).toBe(12)
    expect(acceptGenerated([made('He can swim.', 'He', 'can swim', ['modal-base'])], { ...input, wordLimit: 8 }).accepted[0]!.chapter).toBe(10)
  })
})

describe('규칙 채점: 9~12장의 기술', () => {
  const failed = (en: string, subject: string, verb: string, skills: SkillId[], answer: string): SkillId[] =>
    gradeByRule({ en, subject, verb, skills }, answer).skills.filter((s) => !s.ok).map((s) => s.id)

  it('have 뒤의 모양을 틀리면 perfect-form', () => {
    expect(failed('She has finished her homework.', 'She', 'has finished', ['perfect-form'], 'She has finish her homework.')).toEqual(['perfect-form'])
    expect(failed('He has gone home.', 'He', 'has gone', ['perfect-form'], 'He has went home.')).toEqual(['perfect-form'])
  })

  it('for와 since를 바꾸면 for-since', () => {
    expect(failed('I have known him since 2019.', 'I', 'have known', ['perfect-form', 'for-since'], 'I have known him for 2019.')).toEqual(['for-since'])
  })

  it('조동사 뒤에 -s나 to를 붙이면 modal-base, 조동사를 바꾸면 modal-choice', () => {
    expect(failed('He can swim.', 'He', 'can swim', ['modal-base', 'modal-choice'], 'He can swims.')).toEqual(['modal-base'])
    expect(failed('He can swim.', 'He', 'can swim', ['modal-base', 'modal-choice'], 'He can to swim.')).toEqual(['modal-base'])
    expect(failed('You should see a doctor.', 'You', 'should see', ['modal-base', 'modal-choice'], 'You can see a doctor.')).toEqual(['modal-choice'])
  })

  it('don\'t를 빼면 dont-have-to', () => {
    expect(failed("You don't have to go.", 'You', 'have', ['dont-have-to'], 'You have to go.')).toEqual(['dont-have-to'])
  })

  it('접속사를 바꾸면 conj-choice, if 절에 will을 넣으면 if-when-present', () => {
    expect(failed('I stayed home because I was sick.', 'I', 'stayed', ['conj-choice'], 'I stayed home although I was sick.')).toEqual(['conj-choice'])
    const en = 'If it rains tomorrow, I will stay home.'
    expect(failed(en, 'I', 'will stay', ['if-when-present', 'conj-choice'], 'If it will rain tomorrow, I will stay home.')).toContain('if-when-present')
  })

  it('연어의 전치사와 동사 짝', () => {
    expect(failed('She is good at math.', 'She', 'is', ['collocation-prep'], 'She is good in math.')).toEqual(['collocation-prep'])
    expect(failed('I made a mistake.', 'I', 'made', ['collocation-verb'], 'I did a mistake.')).toEqual(['collocation-verb'])
  })

  it('문장에 그 기술이 달려 있지 않으면 전처럼 짚는다', () => {
    expect(failed('She is good at math.', 'She', 'is', ['prep-place'], 'She is good in math.')).toEqual(['prep-place'])
    expect(failed('I will go tomorrow.', 'I', 'will go', ['tense-choice', 'will-base'], 'I will goes tomorrow.')).toEqual(['will-base'])
  })
})

describe('만든 문장의 발음 기호', () => {
  const input = { chapter: 4, wordLimit: 10, target: null, existing: [], makeId: () => 'x' }
  const made = (ipa?: string) =>
    acceptGenerated(
      [{ ko: '나는 어제 학교에 걸어갔다', en: 'I walked to school yesterday.', subject: 'I', verb: 'walked', skills: [], ...(ipa === undefined ? {} : { ipa }) }],
      input
    ).accepted[0]

  it('빗금으로 감싸서 둔다', () => {
    expect(made('aɪ ˈwɔkt tə ˈskul')?.ipa).toBe('/aɪ ˈwɔkt tə ˈskul/')
    expect(made('/aɪ ˈwɔkt/')?.ipa).toBe('/aɪ ˈwɔkt/')
    expect(made('[aɪ ˈwɔkt]')?.ipa).toBe('/aɪ ˈwɔkt/')
  })

  it('없거나 한글이 섞이면 두지 않되 문장은 받는다', () => {
    const none = made()
    expect(none).toBeDefined()
    expect(none && 'ipa' in none).toBe(false)
    expect(made('아이 워크트')).toBeDefined()
    expect(made('아이 워크트')?.ipa).toBeUndefined()
  })
})
