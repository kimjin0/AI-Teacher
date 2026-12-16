// 개발 1단계의 저장소: 사용자 데이터 폴더의 JSONL 파일.
// 한 줄이 문서 하나다. 줄을 덧붙이기만 하고 고쳐 쓰지 않는다.

import { appendFile, mkdir, readFile } from 'node:fs/promises'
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
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly dir: string) {}

  private file(name: Collection): string {
    return join(this.dir, `${name}.jsonl`)
  }

  /** 읽을 수 있는 문서만 돌려준다. 모르는 버전이나 깨진 줄은 건드리지 않고 건너뛴다. */
  async list(name: Collection): Promise<unknown[]> {
    await this.queue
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

  async append(name: Collection, doc: unknown): Promise<void> {
    const parsed = SCHEMAS[name].parse(doc)
    const write = this.queue.then(async () => {
      await mkdir(this.dir, { recursive: true })
      await appendFile(this.file(name), `${JSON.stringify(parsed)}\n`, 'utf8')
    })
    this.queue = write.catch(() => undefined)
    await write
  }
}
