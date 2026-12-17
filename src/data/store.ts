// 저장 계층. 화면과 core는 이 인터페이스만 안다.
// 구현은 Firestore(firestore-store.ts)다. 개발 1단계의 로컬 파일 기록은 migrate.ts가 Firestore로 옮긴다.

import type { Drill } from '../core/drill'
import type { Attempt, Override, Regrade, Sentence, Session } from '../core/types'

export interface Records {
  /** 시도 기록. 다시 채점한 결과와 "내 답도 맞다" 표시가 반영돼 있다. */
  attempts: Attempt[]
  sessions: Session[]
  /** 앱에서 추가된 문장 (AI가 만든 것). 첫 데이터 117문장은 코드와 함께 온다. */
  sentences: Sentence[]
  /** 앱에서 추가된 분해 문항 (AI가 만든 것). 첫 14문항은 코드와 함께 온다. */
  drills: Drill[]
  /** 아직 서버에 올라가지 않고 이 기기에만 있는 문서 수 */
  pending: number
}

export interface Store {
  /**
   * 기록을 읽고, 바뀔 때마다 다시 알려준다. 다른 기기에서 올린 기록도 여기로 들어온다.
   * 돌려주는 함수를 부르면 그만 듣는다.
   */
  subscribe(onRecords: (records: Records) => void, onError: (err: Error) => void): () => void
  // 아래는 모두 새 문서를 추가한다. 있는 문서를 고치지 않는다.
  // 기기에 적히면 끝난 것으로 본다. 서버에는 연결됐을 때 올라간다.
  addAttempt(attempt: Attempt): Promise<void>
  addSession(session: Session): Promise<void>
  addSentence(sentence: Sentence): Promise<void>
  addDrill(drill: Drill): Promise<void>
  /** "내 답도 맞다". 시도 문서를 고치지 않고 표시를 추가한다. */
  addOverride(override: Override): Promise<void>
  /** 나중에 다시 채점한 결과. 시도 문서를 고치지 않고 따로 추가한다. */
  addRegrade(regrade: Regrade): Promise<void>
}

interface Schema<T> {
  safeParse(x: unknown): { success: true; data: T } | { success: false }
}

/** 읽을 수 있는 문서만 남긴다. 모르는 버전(schema)의 문서는 건드리지 않고 건너뛴다. */
export function valid<T>(docs: unknown[], schema: Schema<T>): T[] {
  const out: T[] = []
  for (const d of docs) {
    const parsed = schema.safeParse(d)
    if (parsed.success) out.push(parsed.data)
  }
  return out
}

export function applyOverrides(attempts: Attempt[], overrides: Override[]): Attempt[] {
  if (overrides.length === 0) return attempts
  const flipped = new Set(overrides.map((o) => o.attemptId))
  return attempts.map((a) => (flipped.has(a.id) && !a.overridden ? { ...a, overridden: true } : a))
}

/** 다시 채점한 결과를 시도에 입힌다. 규칙 채점으로 남은 시도에만, 가장 먼저 쓴 것 하나만 쓴다. */
export function applyRegrades(attempts: Attempt[], regrades: Regrade[]): Attempt[] {
  if (regrades.length === 0) return attempts
  const first = new Map<string, Regrade>()
  for (const r of regrades) {
    const had = first.get(r.attemptId)
    if (!had || r.at < had.at || (r.at === had.at && r.id < had.id)) first.set(r.attemptId, r)
  }
  return attempts.map((a) => {
    const r = a.pendingRegrade ? first.get(a.id) : undefined
    return r ? { ...a, verdict: r.verdict, skills: r.skills, gradedBy: r.gradedBy, pendingRegrade: false } : a
  })
}
