// reference/drill.json(분해 연습 14문항)을 앱이 쓰는 모양으로 바꿔 src/core/data/drills.seed.json으로 옮긴다.
// 화면에 필요한 것만 남기고, 해설의 HTML 태그는 걷어 낸다.
//
//   npm run seed

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zDrill, type Drill } from '../src/core/drill'
import { SCHEMA } from '../src/core/types'

interface Raw {
  level: string
  words: string[]
  subject: number
  verb: number
  spans: { s: number; e: number; t: string }[]
  why: string
  verbWhy: string
  pattern: string
  skelKo: string
  fullKo: string
}

const root = join(__dirname, '..')
const raw = JSON.parse(readFileSync(join(root, 'reference/drill.json'), 'utf8')) as Raw[]

/** 태그를 걷어 낸다. 영어 낱말을 감싼 <code>는 내용만 남긴다. */
const plain = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

const drills: Drill[] = raw.map((r, i) =>
  zDrill.parse({
    schema: SCHEMA,
    id: `drill-${String(i + 1).padStart(2, '0')}`,
    level: r.level,
    words: r.words,
    subject: r.subject,
    verb: r.verb,
    spans: r.spans,
    skelKo: r.skelKo,
    fullKo: r.fullKo,
    why: plain(r.why),
    verbWhy: plain(r.verbWhy),
    pattern: r.pattern,
    origin: 'seed'
  })
)

const out = join(root, 'src/core/data/drills.seed.json')
writeFileSync(out, JSON.stringify(drills, null, 1) + '\n')
console.log(`분해 문항 ${drills.length}개 → ${out}`)
