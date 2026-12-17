// 화면이 함께 쓰는 상태. 기록을 읽어 두고, 진도와 기술 상태는 core가 기록에서 계산한다.

import { computed, reactive, ref } from 'vue'
import { chapterProgress, WORD_LIMIT_MAX, wordLimit } from '../../core/progress'
import type { Drill } from '../../core/drill'
import { DRILLS, SEED_SENTENCES, SEED_SESSIONS, START } from '../../core/seed'
import { judgeSkills } from '../../core/skills'
import { wordCount } from '../../core/text'
import { SCHEMA, type Attempt, type Regrade, type Sentence, type Session } from '../../core/types'
import { db, signOut, watchUser, type User } from '../../data/firebase'
import { createFirestoreStore } from '../../data/firestore-store'
import { migrateLocalRecords } from '../../data/migrate'
import type { Records, Store } from '../../data/store'
import { aiAvailable, aiGrade } from './ai'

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
  drills: [...DRILLS] as Drill[],
  attempts: [] as Attempt[],
  sessions: [] as Session[],
  /** 아직 서버에 올라가지 않고 이 기기에만 있는 문서 수 */
  pending: 0
})

let store: Store | null = null
let stop: (() => void) | null = null

// 방금 쓴 기록은 저장소가 다시 알려주기 전에도 화면에 바로 보여야 한다.
const justAdded = {
  attempts: new Map<string, Attempt>(),
  sessions: new Map<string, Session>(),
  sentences: new Map<string, Sentence>(),
  drills: new Map<string, Drill>(),
  accepted: new Set<string>(),
  /** 시도 id → 다시 채점한 결과 */
  regraded: new Map<string, Regrade>()
}

function withRegrade(a: Attempt): Attempt {
  const r = a.pendingRegrade ? justAdded.regraded.get(a.id) : undefined
  return r ? { ...a, verdict: r.verdict, skills: r.skills, gradedBy: r.gradedBy, pendingRegrade: false } : a
}

function onRecords(records: Records): void {
  for (const a of records.attempts) {
    justAdded.attempts.delete(a.id)
    if (a.overridden) justAdded.accepted.delete(a.id)
    if (!a.pendingRegrade) justAdded.regraded.delete(a.id)
  }
  for (const s of records.sessions) justAdded.sessions.delete(s.id)
  for (const s of records.sentences) justAdded.sentences.delete(s.id)
  for (const d of records.drills) justAdded.drills.delete(d.id)
  data.attempts = [...records.attempts, ...justAdded.attempts.values()]
    .map(withRegrade)
    .map((a) => (justAdded.accepted.has(a.id) && !a.overridden ? { ...a, overridden: true } : a))
  data.sessions = [...records.sessions, ...justAdded.sessions.values()]
  data.sentences = [...SEED_SENTENCES, ...records.sentences, ...justAdded.sentences.values()]
  data.drills = [...DRILLS, ...records.drills, ...justAdded.drills.values()]
  data.pending = records.pending
  const first = !data.loaded
  data.loaded = true
  if (first) void regradePending()
}

function reset(): void {
  stop?.()
  stop = null
  store = null
  justAdded.attempts.clear()
  justAdded.sessions.clear()
  justAdded.sentences.clear()
  justAdded.drills.clear()
  justAdded.accepted.clear()
  justAdded.regraded.clear()
  data.loaded = false
  data.error = ''
  data.attempts = []
  data.sessions = []
  data.sentences = [...SEED_SENTENCES]
  data.drills = [...DRILLS]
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
/**
 * 문장 길이를 어디까지 올릴 수 있는가.
 * AI가 만든 문장이 기록에 있으면 더 긴 문장도 만들 수 있으므로 끝까지 올린다.
 * 없으면 지금 장까지의 문장 중 가장 긴 것이 상한이다. 기록에서 정하므로 두 기기가 같은 값을 본다.
 */
const longest = computed(() =>
  data.sentences.some((s) => s.origin === 'ai')
    ? WORD_LIMIT_MAX
    : Math.max(0, ...data.sentences.filter((s) => s.chapter <= progress.value.chapter).map((s) => wordCount(s.en)))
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

/** AI가 만든 문장을 저장한다. 다음 회차와 다른 기기에서도 다시 쓴다. */
export async function saveSentence(sentence: Sentence): Promise<void> {
  await need().addSentence(sentence)
  justAdded.sentences.set(sentence.id, sentence)
  data.sentences.push(sentence)
}

/** AI가 만든 분해 문항을 저장한다. */
export async function saveDrill(drill: Drill): Promise<void> {
  await need().addDrill(drill)
  justAdded.drills.set(drill.id, drill)
  data.drills.push(drill)
}

// ── 나중에 채점 ──────────────────────────────────────────
// AI를 쓰지 못해 규칙으로 채점해 둔 답을 AI로 다시 채점한다 (GUIDE 7.4).
// 시도 문서는 고치지 않고 결과를 따로 추가한다.

/** 한 번에 다시 채점할 답의 수 */
const REGRADE_BATCH = 20
let regrading = false

export async function regradePending(): Promise<void> {
  if (regrading || !store || !aiAvailable()) return
  regrading = true
  const mine = store
  try {
    const todo = data.attempts
      .filter((a) => a.pendingRegrade && a.mode === 'build' && a.gradedBy === 'rule' && !a.overridden)
      .slice(-REGRADE_BATCH)
    for (const a of todo) {
      if (store !== mine) return // 그 사이 로그아웃했다
      const sentence = data.sentences.find((s) => s.id === a.sentenceId)
      if (!sentence) continue
      const result = await aiGrade(sentence, a.chapter, a.answer)
      // 연결이나 키 문제면 멈추고 다음에 다시 한다. AI의 답을 쓸 수 없는 경우에만 규칙 채점으로 굳힌다.
      if (result.failed && result.failed !== 'bad-output') return
      if (store !== mine) return
      const regrade: Regrade = {
        schema: SCHEMA,
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
        device: deviceName(),
        attemptId: a.id,
        verdict: result.grade?.verdict ?? a.verdict,
        skills: result.grade?.skills ?? a.skills,
        gradedBy: result.grade ? 'ai' : 'rule'
      }
      await mine.addRegrade(regrade)
      justAdded.regraded.set(a.id, regrade)
      data.attempts = data.attempts.map(withRegrade)
    }
  } finally {
    regrading = false
  }
}
