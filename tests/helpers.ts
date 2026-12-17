import { SCHEMA, type Attempt, type Confidence, type Session, type SkillId } from '../src/core/types'

let n = 0

export function attempt(p: {
  session: string
  skills: [SkillId, boolean][]
  mode?: Attempt['mode']
  confidence?: Confidence | null
  verdict?: Attempt['verdict']
  sentenceId?: string
  overridden?: boolean
}): Attempt {
  n++
  const ok = p.skills.every(([, v]) => v)
  return {
    schema: SCHEMA,
    id: `a${n}`,
    at: new Date(Date.UTC(2027, 0, 1, 0, 0, n)).toISOString(),
    device: 'test',
    sessionId: p.session,
    mode: p.mode ?? 'build',
    chapter: 4,
    sentenceId: p.sentenceId ?? `s${n}`,
    answer: '',
    skeletonAnswer: null,
    confidence: p.confidence ?? null,
    selfCause: null,
    verdict: p.verdict ?? (ok ? 'correct' : 'wrong'),
    skills: p.skills.map(([id, v]) => ({ id, ok: v })),
    gradedBy: ok ? 'exact' : 'rule',
    pendingRegrade: !ok,
    overridden: p.overridden ?? false,
    ms: 1000
  }
}

export function session(id: string, day: number, chapter: number, build: number, speak: number, wordLimit = 8): Session {
  const d = String(day).padStart(2, '0')
  return {
    schema: SCHEMA,
    id,
    startedAt: `2027-01-${d}T00:00:00.000Z`,
    endedAt: `2027-01-${d}T00:20:00.000Z`,
    device: 'test',
    chapter,
    wordLimit,
    predicted: null,
    build: { ok: build, total: 10 },
    speak: { ok: speak, total: 10 },
    drill: null
  }
}

/** 조립 10문장과 말하기 10문장의 시도 기록을 만든다 */
export function sessionAttempts(id: string, buildOk: number, speakOk: number, multiFail = 0): Attempt[] {
  const out: Attempt[] = []
  for (let i = 0; i < 10; i++) {
    const wrong = i >= buildOk
    const many = wrong && i - buildOk < multiFail
    out.push(
      attempt({
        session: id,
        skills: wrong
          ? many
            ? [['verb-s', false], ['article-the', false]]
            : [['verb-s', false]]
          : [['verb-s', true]]
      })
    )
  }
  for (let i = 0; i < 10; i++) {
    out.push(attempt({ session: id, mode: 'speak', skills: [], verdict: i < speakOk ? 'correct' : 'wrong' }))
  }
  return out
}
