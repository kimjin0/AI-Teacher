// 저장 계층. 화면과 core는 이 인터페이스만 안다.
// 개발 1단계는 로컬 파일(IPC), 2단계에서 Firestore 구현으로 갈아 끼운다.

import type { Api } from '../preload/api'
import { SCHEMA, zAttempt, zSentence, zSession, zOverride, type Attempt, type Sentence, type Session } from '../core/types'

export interface Store {
  /** 시도 기록. "내 답도 맞다" 표시가 반영돼 있다. */
  listAttempts(): Promise<Attempt[]>
  addAttempt(attempt: Attempt): Promise<void>
  listSessions(): Promise<Session[]>
  addSession(session: Session): Promise<void>
  /** 앱에서 추가된 문장 (AI가 만든 것). 첫 데이터 117문장은 코드와 함께 온다. */
  listSentences(): Promise<Sentence[]>
  addSentence(sentence: Sentence): Promise<void>
  /** "내 답도 맞다". 시도 문서를 고치지 않고 표시를 추가한다. */
  markOverridden(attemptId: string, device: string): Promise<void>
}

function valid<T>(docs: unknown[], schema: { safeParse(x: unknown): { success: true; data: T } | { success: false } }): T[] {
  const out: T[] = []
  for (const d of docs) {
    const parsed = schema.safeParse(d)
    if (parsed.success) out.push(parsed.data)
  }
  return out
}

export function createLocalStore(api: Api): Store {
  return {
    async listAttempts() {
      const [attempts, overrides] = await Promise.all([api.store.list('attempts'), api.store.list('overrides')])
      const flipped = new Set(valid(overrides, zOverride).map((o) => o.attemptId))
      return valid(attempts, zAttempt).map((a) => (flipped.has(a.id) ? { ...a, overridden: true } : a))
    },
    addAttempt: (attempt) => api.store.append('attempts', attempt),
    async listSessions() {
      return valid(await api.store.list('sessions'), zSession)
    },
    addSession: (session) => api.store.append('sessions', session),
    async listSentences() {
      return valid(await api.store.list('sentences'), zSentence)
    },
    addSentence: (sentence) => api.store.append('sentences', sentence),
    markOverridden: (attemptId, device) =>
      api.store.append('overrides', {
        schema: SCHEMA,
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        device,
        attemptId
      })
  }
}
