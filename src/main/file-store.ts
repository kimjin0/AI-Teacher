// 개발 1단계의 저장소: 사용자 데이터 폴더의 JSONL 파일. 한 줄이 문서 하나다.
// 2단계부터 기록은 Firestore에 쓴다. 여기서는 예전 기록을 읽기만 한다(Firestore로 옮기려고).

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ZodType } from 'zod'
import { zAttempt, zOverride, zSentence, zSession } from '../core/types'

const SCHEMAS = {
  attempts: zAttempt,
  sessions: zSession,
  overrides: zOverride,
  sentences: zSentence
} satisfies Record<string, ZodType>

export type Collection = keyof typeof SCHEMAS

export function isCollection(x: unknown): x is Collection {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(SCHEMAS, x)
}

export class FileStore {
  constructor(private readonly dir: string) {}

  private file(name: Collection): string {
    return join(this.dir, `${name}.jsonl`)
  }

  /** 읽을 수 있는 문서만 돌려준다. 모르는 버전이나 깨진 줄은 건드리지 않고 건너뛴다. */
  async list(name: Collection): Promise<unknown[]> {
    let text: string
    try {
      text = await readFile(this.file(name), 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err
    }
    const out: unknown[] = []
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      try {
        const parsed = SCHEMAS[name].safeParse(JSON.parse(line))
        if (parsed.success) out.push(parsed.data)
      } catch {
        // 깨진 줄
      }
    }
    return out
  }
}
