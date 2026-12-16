export type Collection = 'attempts' | 'sessions' | 'overrides' | 'sentences'

export interface Api {
  store: {
    list(name: Collection): Promise<unknown[]>
    append(name: Collection, doc: unknown): Promise<void>
  }
}
