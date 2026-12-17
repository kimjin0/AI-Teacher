// 앱을 쓰기 전에 대화로 공부한 기록 (reference/study/STUDY.md, 2026-12-16 기준).
// 앱은 0이 아니라 여기서 시작한다.

import seedDrills from './data/drills.seed.json'
import seedSentences from './data/sentences.seed.json'
import { zDrill, type Drill } from './drill'
import { SCHEMA, zSentence, type Sentence, type Session } from './types'
import type { Start } from './progress'

/** 4장 진행 중, 문장 길이 8단어 */
export const START: Start = { chapter: 4, wordLimit: 8 }

/** 앞 장을 끝내는 데 걸린 회차 수 */
export const PAST_CHAPTERS = [
  { chapter: 1, sessions: 6 },
  { chapter: 2, sessions: 3 },
  { chapter: 3, sessions: 4 }
]

export const SEED_DEVICE = 'seed'

function past(n: number, date: string, build: number, speak: number, drill: number | null): Session {
  return {
    schema: SCHEMA,
    id: `seed-4-${n}`,
    startedAt: `${date}T00:00:00.000Z`,
    endedAt: `${date}T00:20:00.000Z`,
    device: SEED_DEVICE,
    chapter: 4,
    wordLimit: 8,
    predicted: null,
    build: { ok: build, total: 10 },
    speak: { ok: speak, total: 10 },
    drill: drill === null ? null : { ok: drill, total: drill }
  }
}

/**
 * 4장의 지난 회차. 1회차 조립 5/10 · 말하기 10/10, 2회차 조립 8/10 · 말하기 9/10.
 * 3회차(12/16)는 결과 기록이 없어 넣지 않았다.
 */
export const SEED_SESSIONS: Session[] = [past(1, '2026-12-14', 5, 10, null), past(2, '2026-12-15', 8, 9, 2)]

export const SEED_SENTENCES: Sentence[] = (seedSentences as unknown[]).map((s) => zSentence.parse(s))

/** 분해 문항 14개 (reference/drill.json에서 옮겼다) */
export const DRILLS: Drill[] = (seedDrills as unknown[]).map((d) => zDrill.parse(d))
