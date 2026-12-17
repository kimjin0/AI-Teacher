// Firestore 저장소 (GUIDE 8장).
//   users/{uid}/attempts · sessions · sentences · drills · overrides · regrades
// 문서 ID는 기기에서 만든다. 문서를 새로 만들기만 하고 고치지 않으므로 두 기기가 서로 덮어쓰지 않는다.

import { collection, doc, onSnapshot, setDoc, type Firestore } from 'firebase/firestore'
import {
  zAttempt, zOverride, zRegrade, zSentence, zSession,
  type Attempt, type Override, type Regrade, type Sentence, type Session
} from '../core/types'
import { zDrill, type Drill } from '../core/drill'
import { applyOverrides, applyRegrades, valid, type Records, type Store } from './store'

const NAMES = ['attempts', 'sessions', 'sentences', 'drills', 'overrides', 'regrades'] as const
type Name = (typeof NAMES)[number]

export function createFirestoreStore(db: Firestore, uid: string, onWriteError: (err: Error) => void): Store {
  const col = (name: Name) => collection(db, 'users', uid, name)

  // setDoc은 서버가 받았을 때 끝난다. 오프라인이면 끝나지 않으므로 기다리지 않는다.
  // 기록은 곧바로 기기의 캐시에 적히고, 연결되면 올라간다. 서버가 거절하면 onWriteError로 알린다.
  const put = (name: Name, id: string, data: object): Promise<void> => {
    setDoc(doc(col(name), id), data).catch((err: unknown) => {
      onWriteError(err instanceof Error ? err : new Error(String(err)))
    })
    return Promise.resolve()
  }

  return {
    subscribe(onRecords, onError) {
      const raw: Partial<Record<Name, unknown[]>> = {}
      const waiting: Record<Name, number> = { attempts: 0, sessions: 0, sentences: 0, drills: 0, overrides: 0, regrades: 0 }

      const emit = (): void => {
        if (NAMES.some((n) => raw[n] === undefined)) return
        const records: Records = {
          attempts: applyOverrides(
            applyRegrades(valid<Attempt>(raw.attempts!, zAttempt), valid<Regrade>(raw.regrades!, zRegrade)),
            valid<Override>(raw.overrides!, zOverride)
          ),
          sessions: valid<Session>(raw.sessions!, zSession),
          sentences: valid<Sentence>(raw.sentences!, zSentence),
          drills: valid<Drill>(raw.drills!, zDrill),
          pending: NAMES.reduce((sum, n) => sum + waiting[n], 0)
        }
        onRecords(records)
      }

      const stops = NAMES.map((name) =>
        onSnapshot(
          col(name),
          { includeMetadataChanges: true },
          (snap) => {
            raw[name] = snap.docs.map((d) => d.data())
            waiting[name] = snap.docs.filter((d) => d.metadata.hasPendingWrites).length
            emit()
          },
          (err) => onError(err)
        )
      )
      return () => stops.forEach((stop) => stop())
    },
    addAttempt: (attempt) => put('attempts', attempt.id, zAttempt.parse(attempt)),
    addSession: (session) => put('sessions', session.id, zSession.parse(session)),
    addSentence: (sentence) => put('sentences', sentence.id, zSentence.parse(sentence)),
    addDrill: (drill) => put('drills', drill.id, zDrill.parse(drill)),
    addOverride: (override) => put('overrides', override.id, zOverride.parse(override)),
    addRegrade: (regrade) => put('regrades', regrade.id, zRegrade.parse(regrade))
  }
}
