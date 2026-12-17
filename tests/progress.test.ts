import { describe, expect, it } from 'vitest'
import { gateLine, nextUpLine, ownedSentences } from '../src/core/goals'
import { CHAPTERS } from '../src/core/curriculum'
import { chapterProgress, sessionScores, wordLimit } from '../src/core/progress'
import type { Chapter } from '../src/core/types'
import { SEED_SESSIONS, START } from '../src/core/seed'
import { attempt, session, sessionAttempts } from './helpers'

/** 5장 이후에도 내용이 있다고 친 커리큘럼. 장을 넘어가는 규칙을 볼 때 쓴다. */
const READY: Chapter[] = CHAPTERS.map((c) => (c.skills.length ? c : { ...c, skills: ['word-order'] }))

describe('장 통과', () => {
  it('첫 데이터만으로 4장, 기준을 1번 넘은 상태다', () => {
    const p = chapterProgress(SEED_SESSIONS, [], START)
    expect(p.chapter).toBe(4)
    expect(p.sessionsInChapter).toBe(2)
    expect(p.streak).toBe(1)
    expect(gateLine(p)).toContain('4장 통과까지 1회차 남음')
    expect(nextUpLine(p, 8)).toContain('4장 3회차')
  })

  it('두 회차 연속으로 조립 8/10 · 말하기 8/10을 넘으면 다음 장이다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 8, 8)]
    const p = chapterProgress(s, sessionAttempts('s3', 8, 8), START, READY)
    expect(p.chapter).toBe(5)
    expect(p.streak).toBe(0)
    expect(p.passed).toEqual([{ chapter: 4, sessions: 3 }])
  })

  it('다음 장의 내용이 준비되지 않았으면 넘어가지 않고 복습한다', () => {
    const notReady = CHAPTERS.map((c) => (c.id >= 5 ? { ...c, skills: [] } : c))
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 8, 8), session('s4', 4, 4, 2, 2)]
    const p = chapterProgress(s, [], START, notReady)
    expect(p.chapter).toBe(4)
    expect(p.waiting).toBe(true)
    expect(p.sessionsInChapter).toBe(4)
    expect(gateLine(p)).toContain('4장 통과 기준을 넘었다')
    expect(nextUpLine(p, 8)).toContain('4장 복습 5회차')
  })

  it('말하기가 기준에 못 미치면 연속이 끊긴다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 9, 7)]
    const p = chapterProgress(s, sessionAttempts('s3', 9, 7), START)
    expect(p.chapter).toBe(4)
    expect(p.streak).toBe(0)
  })

  it('한 번 넘고 한 번 못 넘으면 처음부터 다시 센다', () => {
    const s = [session('a', 1, 4, 8, 8), session('b', 2, 4, 5, 9), session('c', 3, 4, 9, 9)]
    const p = chapterProgress(s, [], { chapter: 4, wordLimit: 8 })
    expect(p.chapter).toBe(4)
    expect(p.streak).toBe(1)
  })

  it('10문장을 채우지 못한 회차는 기준을 넘은 것으로 세지 않는다', () => {
    const short = { ...session('s3', 3, 4, 4, 4), build: { ok: 4, total: 4 }, speak: { ok: 4, total: 4 } }
    expect(chapterProgress([...SEED_SESSIONS, short], [], START).chapter).toBe(4)
  })

  it('다른 기기에서 회차 문서가 늦게 와도 끝난 시각 순서로 센다', () => {
    const s = [session('c', 3, 4, 9, 9), session('a', 1, 4, 3, 9), session('b', 2, 4, 9, 9)]
    expect(chapterProgress(s, [], { chapter: 4, wordLimit: 8 }, READY).chapter).toBe(5)
  })

  it('"내 답도 맞다"가 나중에 붙으면 점수에 반영된다', () => {
    const s = session('s3', 3, 4, 7, 8)
    const a = sessionAttempts('s3', 7, 8)
    const flipped = a.map((x, i) => (i === 7 ? { ...x, overridden: true } : x))
    expect(sessionScores(s, a).build.ok).toBe(7)
    expect(sessionScores(s, flipped).build.ok).toBe(8)
    expect(chapterProgress([...SEED_SESSIONS, s], a, START, READY).chapter).toBe(4)
    expect(chapterProgress([...SEED_SESSIONS, s], flipped, START, READY).chapter).toBe(5)
  })

  it('철자만 틀린 답은 조립 점수에서 맞은 것으로 센다', () => {
    const s = session('s3', 3, 4, 0, 0)
    const a = [attempt({ session: 's3', skills: [['spelling', false]], verdict: 'near' })]
    expect(sessionScores(s, a).build).toEqual({ ok: 1, total: 1 })
  })
})

describe('문장 길이', () => {
  it('첫 데이터만으로는 8단어다', () => {
    expect(wordLimit(SEED_SESSIONS, [], START)).toMatchObject({ limit: 8, lastChange: 0 })
  })

  it('10문장 중 8개가 맞으면 한 단어 올린다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 8, 8)]
    expect(wordLimit(s, sessionAttempts('s3', 8, 8), START)).toMatchObject({ limit: 9, lastChange: 1 })
  })

  it('한 문장에서 둘 이상 빠진 답이 세 번 나오면 한 단어 줄인다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 5, 8)]
    expect(wordLimit(s, sessionAttempts('s3', 5, 8, 3), START)).toMatchObject({ limit: 7, lastChange: -1 })
  })

  it('그 사이면 그대로 둔다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 6, 8)]
    expect(wordLimit(s, sessionAttempts('s3', 6, 8, 1), START)).toMatchObject({ limit: 8, lastChange: 0 })
  })

  it('지금 있는 가장 긴 문장보다 길게 올리지 않는다', () => {
    const s = [...SEED_SESSIONS, session('s3', 3, 4, 9, 9), session('s4', 4, 4, 9, 9, 9)]
    const a = [...sessionAttempts('s3', 9, 9), ...sessionAttempts('s4', 9, 9)]
    expect(wordLimit(s, a, START)).toMatchObject({ limit: 10, atLongest: false })
    expect(wordLimit(s, a, START, 9)).toEqual({ limit: 9, lastChange: 0, atLongest: true })
  })

  it('상한이 풀려도 지난 회차들 때문에 한꺼번에 오르지 않는다', () => {
    // 9단어에 막힌 채로 세 회차를 잘했다. 상한이 풀리면 한 단어만 오른다.
    const s = [
      ...SEED_SESSIONS,
      session('s3', 3, 4, 9, 9),
      session('s4', 4, 4, 9, 9, 9),
      session('s5', 5, 4, 9, 9, 9),
      session('s6', 6, 4, 9, 9, 9)
    ]
    const a = ['s3', 's4', 's5', 's6'].flatMap((id) => sessionAttempts(id, 9, 9))
    expect(wordLimit(s, a, START, 9).limit).toBe(9)
    expect(wordLimit(s, a, START).limit).toBe(10)
  })
})

describe('목표', () => {
  it('말하기에서 나온 문장만 내 것으로 센다', () => {
    const a = [
      attempt({ session: 's', mode: 'speak', skills: [], verdict: 'correct', sentenceId: 'x' }),
      attempt({ session: 's', mode: 'speak', skills: [], verdict: 'correct', sentenceId: 'x' }),
      attempt({ session: 's', mode: 'speak', skills: [], verdict: 'wrong', sentenceId: 'y' }),
      attempt({ session: 's', mode: 'build', skills: [['verb-s', true]], sentenceId: 'z' })
    ]
    expect(ownedSentences(a)).toBe(1)
  })
})
