// 화면이 함께 쓰는 상태. 기록을 읽어 두고, 진도와 기술 상태는 core가 기록에서 계산한다.

import { computed, reactive } from 'vue'
import { chapterProgress, wordLimit } from '../../core/progress'
import { SEED_SENTENCES, SEED_SESSIONS, START } from '../../core/seed'
import { judgeSkills } from '../../core/skills'
import { wordCount } from '../../core/text'
import type { Attempt, Sentence, Session } from '../../core/types'
import { createLocalStore } from '../../data/store'

/** 기기 이름. 설정 화면이 생기면 거기서 정한다. */
export const DEVICE = 'local'

const store = createLocalStore(window.api)

export const data = reactive({
  loaded: false,
  error: '',
  sentences: [] as Sentence[],
  attempts: [] as Attempt[],
  sessions: [] as Session[]
})

export async function load(): Promise<void> {
  try {
    const [attempts, sessions, added] = await Promise.all([
      store.listAttempts(),
      store.listSessions(),
      store.listSentences()
    ])
    data.attempts = attempts
    data.sessions = sessions
    data.sentences = [...SEED_SENTENCES, ...added]
    data.loaded = true
  } catch (err) {
    data.error = err instanceof Error ? err.message : String(err)
  }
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
  await store.addAttempt(attempt)
  data.attempts.push(attempt)
}

export async function saveSession(session: Session): Promise<void> {
  await store.addSession(session)
  data.sessions.push(session)
}

/** "내 답도 맞다" */
export async function acceptAnswer(attemptId: string): Promise<void> {
  await store.markOverridden(attemptId, DEVICE)
  const found = data.attempts.find((a) => a.id === attemptId)
  if (found) found.overridden = true
}
