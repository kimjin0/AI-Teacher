// 개발 1단계에서 로컬 파일에 쌓인 기록을 Firestore로 옮긴다.
// 문서 ID를 그대로 쓰므로 여러 번 해도 같은 문서가 된다. 로컬 파일은 지우지 않는다.

import type { Api } from '../preload/api'
import { zAttempt, zOverride, zSentence, zSession } from '../core/types'
import { valid, type Store } from './store'

export interface Migrated {
  attempts: number
  sessions: number
  sentences: number
  overrides: number
}

export async function migrateLocalRecords(api: Api, store: Store): Promise<Migrated> {
  const [attempts, sessions, sentences, overrides] = await Promise.all([
    api.store.list('attempts'),
    api.store.list('sessions'),
    api.store.list('sentences'),
    api.store.list('overrides')
  ])
  const a = valid(attempts, zAttempt)
  const s = valid(sessions, zSession)
  const n = valid(sentences, zSentence)
  const o = valid(overrides, zOverride)
  await Promise.all([
    ...a.map((x) => store.addAttempt(x)),
    ...s.map((x) => store.addSession(x)),
    ...n.map((x) => store.addSentence(x)),
    ...o.map((x) => store.addOverride(x))
  ])
  return { attempts: a.length, sessions: s.length, sentences: n.length, overrides: o.length }
}
