export type Collection = 'attempts' | 'sessions' | 'overrides' | 'sentences'

export interface Api {
  /** 개발 1단계에서 이 기기의 파일에 쌓인 기록. 읽기만 한다. Firestore로 옮길 때 쓴다. */
  store: {
    list(name: Collection): Promise<unknown[]>
  }
}
