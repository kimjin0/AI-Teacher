// 화면이 함께 쓰는 상태. 기록을 읽어 두고, 진도와 기술 상태는 core가 기록에서 계산한다.

import { computed, reactive, ref } from 'vue'
import { chapterProgress, wordLimit } from '../../core/progress'
import { SEED_SENTENCES, SEED_SESSIONS, START } from '../../core/seed'
import { judgeSkills } from '../../core/skills'
import { wordCount } from '../../core/text'
import { SCHEMA, type Attempt, type Sentence, type Session } from '../../core/types'
import { db, signOut, watchUser, type User } from '../../data/firebase'
import { createFirestoreStore } from '../../data/firestore-store'
import { migrateLocalRecords } from '../../data/migrate'
import type { Records, Store } from '../../data/store'

// ── 기기 이름 ────────────────────────────────────────────
// 어느 노트북에서 한 기록인지 남긴다. 기기마다 한 번 정하고 그 기기에만 둔다.

const DEVICE_KEY = 'device'
export const device = ref(localStorage.getItem(DEVICE_KEY) ?? '')

export function setDevice(name: string): void {
  device.value = name.trim()
  localStorage.setItem(DEVICE_KEY, device.value)
}

export function deviceName(): string {
  return device.value || 'unnamed'
}

// ── 로그인 ───────────────────────────────────────────────

/** undefined: 아직 확인 중, null: 로그아웃 상태 */
export const user = ref<User | null | undefined>(undefined)

// ── 기록 ─────────────────────────────────────────────────

export const data = reactive({
  loaded: false,
  error: '',
  sentences: [...SEED_SENTENCES] as Sentence[],
  attempts: [] as Attempt[],
  sessions: [] as Session[],
  /** 아직 서버에 올라가지 않고 이 기기에만 있는 문서 수 */
  pending: 0
})

let store: Store | null = null
let stop: (() => void) | null = null

// 방금 쓴 기록은 저장소가 다시 알려주기 전에도 화면에 바로 보여야 한다.
const justAdded = { attempts: new Map<string, Attempt>(), sessions: new Map<string, Session>(), accepted: new Set<string>() }

function onRecords(records: Records): void {
  for (const a of records.attempts) {
    justAdded.attempts.delete(a.id)
    if (a.overridden) justAdded.accepted.delete(a.id)
  }
  for (const s of records.sessions) justAdded.sessions.delete(s.id)
  data.attempts = [...records.attempts, ...justAdded.attempts.values()].map((a) =>
    justAdded.accepted.has(a.id) && !a.overridden ? { ...a, overridden: true } : a
  )
  data.sessions = [...records.sessions, ...justAdded.sessions.values()]
  data.sentences = [...SEED_SENTENCES, ...records.sentences]
  data.pending = records.pending
  data.loaded = true
}

function reset(): void {
  stop?.()
  stop = null
  store = null
  justAdded.attempts.clear()
  justAdded.sessions.clear()
  justAdded.accepted.clear()
  data.loaded = false
  data.error = ''
  data.attempts = []
  data.sessions = []
  data.sentences = [...SEED_SENTENCES]
  data.pending = 0
}

async function open(u: User): Promise<void> {
  const mine = createFirestoreStore(db, u.uid, (err) => {
    data.error = `기록을 서버에 올리지 못했다. ${err.message}`
  })
  store = mine

  // 개발 1단계의 로컬 기록을 한 번 옮긴다. 같은 ID로 쓰므로 다시 해도 중복되지 않는다.
  const key = `migrated:${u.uid}`
  if (!localStorage.getItem(key)) {
    try {
      await migrateLocalRecords(window.api, mine)
      localStorage.setItem(key, new Date().toISOString())
    } catch (err) {
      data.error = `이 기기의 예전 기록을 옮기지 못했다. ${err instanceof Error ? err.message : String(err)}`
    }
  }
  if (store !== mine) return // 그 사이 로그아웃했다
  stop = mine.subscribe(onRecords, (err) => {
    data.error = `기록을 읽지 못했다. ${err.message}`
  })
}

/** 앱을 켤 때 한 번 부른다. 로그인 상태를 따라 기록을 열고 닫는다. */
export function start(): void {
  watchUser((u) => {
    reset()
    user.value = u
    if (u) void open(u)
  })
}

export async function logOut(): Promise<void> {
  await signOut()
}

function need(): Store {
  if (!store) throw new Error('로그인이 필요하다.')
  return store
}

export const allSessions = computed<Session[]>(() => [...SEED_SESSIONS, ...data.sessions])
export const progress = computed(() => chapterProgress(allSessions.value, data.attempts, START))
/** 지금 장까지의 문장 중 가장 긴 것 */
const longest = computed(() =>
  Math.max(0, ...data.sentences.filter((s) => s.chapter <= progress.value.chapter).map((s) => wordCount(s.en)))
)
export const limit = computed(() => wordLimit(allSessions.value, data.attempts, START, longest.value))
export const reports = computed(() => judgeSkills(data.attempts))

export async function saveAttempt(attempt: Attempt): Promise<void> {
  await need().addAttempt(attempt)
  justAdded.attempts.set(attempt.id, attempt)
  data.attempts.push(attempt)
}

export async function saveSession(session: Session): Promise<void> {
  await need().addSession(session)
  justAdded.sessions.set(session.id, session)
  data.sessions.push(session)
}

/** "내 답도 맞다" */
export async function acceptAnswer(attemptId: string): Promise<void> {
  await need().addOverride({
    schema: SCHEMA,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    device: deviceName(),
    attemptId
  })
  justAdded.accepted.add(attemptId)
  const found = data.attempts.find((a) => a.id === attemptId)
  if (found) found.overridden = true
}
