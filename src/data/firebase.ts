// Firebase 연결. 렌더러에서만 쓴다.
// 로그인 상태와 Firestore 캐시는 IndexedDB에 남는다. 앱을 껐다 켜도 유지되고, 오프라인에서 쓴 기록은 연결되면 올라간다.

import { initializeApp } from 'firebase/app'
import {
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut
} from 'firebase/auth'
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore'
import { firebaseConfig } from './firebase-config'

/** 시험할 때는 로컬 에뮬레이터에 붙는다. 실제 프로젝트의 데이터를 건드리지 않는다. */
const emulator = import.meta.env.VITE_EMULATOR === '1'

const app = initializeApp(emulator ? { ...firebaseConfig, projectId: 'demo-ai-teacher' } : firebaseConfig)

// 이메일·비밀번호만 쓴다. 팝업 로그인에 딸린 바깥 스크립트를 싣지 않으려고 initializeAuth로 만든다.
export const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence })

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  ignoreUndefinedProperties: true
})

if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}

export interface User {
  uid: string
  email: string
}

/** 로그인 상태가 정해지거나 바뀔 때 부른다. 로그아웃 상태면 null. */
export function watchUser(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, email: u.email ?? '' } : null))
}

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': '이메일이나 비밀번호가 맞지 않는다.',
  'auth/wrong-password': '이메일이나 비밀번호가 맞지 않는다.',
  'auth/user-not-found': '이메일이나 비밀번호가 맞지 않는다.',
  'auth/invalid-email': '이메일 모양이 맞지 않는다.',
  'auth/user-disabled': '사용이 중지된 계정이다.',
  'auth/too-many-requests': '여러 번 틀렸다. 잠시 뒤에 다시 한다.',
  'auth/network-request-failed': '인터넷에 연결되지 않았다. 처음 로그인할 때는 연결이 필요하다.'
}

export async function signIn(email: string, password: string): Promise<void> {
  try {
    await signInWithEmailAndPassword(auth, email, password)
  } catch (err) {
    const code = (err as { code?: string }).code ?? ''
    throw new Error(MESSAGES[code] ?? `로그인하지 못했다. (${code || '알 수 없는 오류'})`)
  }
}

export function signOut(): Promise<void> {
  return firebaseSignOut(auth)
}
