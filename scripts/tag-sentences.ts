// reference/sentences.json(공부한 문장 117개)에 장과 기술을 달아 src/core/data/sentences.seed.json으로 옮긴다.
// 규칙으로 뽑을 수 있는 것만 단다. 결과는 앱의 문장 화면에서 학습자와 함께 훑어본다.
//
//   npm run seed

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ARTICLES, LINKING_VERBS, PARTICIPLES, PLACE_PREPS, POSSESSIVES, PREPS, lemmas, verbInfo
} from '../src/core/morph'
import { tokenize } from '../src/core/text'
import { SCHEMA, zSentence, type Sentence, type SkillId } from '../src/core/types'

interface Raw {
  day: string
  date: string
  ko: string
  en: string
  ipa: string
  subject: string
  verb: string
  note: string
}

const root = join(__dirname, '..')
const raw = JSON.parse(readFileSync(join(root, 'reference/sentences.json'), 'utf8')) as Raw[]

function chapterOfDay(day: string): number {
  // 처음 사흘의 문장은 분해 문항에서 왔다. 주어를 꾸미는 분사구·전치사구가 있어 그 문법을 배우는 장에 둔다.
  if (day === '1주차 1일' || day === '1주차 3일') return 7
  if (day === '1주차 2일') return 5
  if (day.startsWith('시제')) return 4
  if (day.startsWith('보어')) return 3
  if (day.startsWith('일반동사') || day.startsWith('관사')) return 2
  return 1
}

/** 관사 없이 쓰는 낱말: 셀 수 없는 것, 끼니, 운동, 과목 */
const BARE_NOUNS = new Set([
  'coffee', 'milk', 'water', 'tea', 'juice', 'rice', 'bread', 'soup', 'food', 'money', 'music',
  'homework', 'breakfast', 'lunch', 'dinner', 'soccer', 'tennis', 'baseball', 'basketball',
  'english', 'korean', 'math', 'tv', 'school', 'work', 'home'
])

/** -s로 끝나지만 복수가 아닌 낱말 */
const NOT_PLURAL = new Set([
  'this', 'is', 'was', 'his', 'its', 'always', 'sometimes', 'bus', 'glass', 'class', 'tennis',
  'yes', 'us', 'news', 'delicious', 'famous', 'nervous', 'serious', 'has', 'does', 'across'
])
const IRREGULAR_PLURALS = new Set(['children', 'people', 'men', 'women', 'feet', 'teeth'])

/** 동사 뒤에 와도 목적어가 아닌 낱말 */
const NOT_OBJECT = new Set(['next', 'here', 'there', 'still', 'very', 'really'])

const DETERMINERS = new Set([...ARTICLES, ...POSSESSIVES, 'this', 'that', 'these', 'those', 'some', 'every'])

function tag(r: Raw, chapter: number): SkillId[] {
  const T = tokenize(r.en)
  const subject = tokenize(r.subject)
  const verbTokens = tokenize(r.verb)
  const info = verbInfo(verbTokens)
  const skills = new Set<SkillId>(['skeleton', 'word-order'])

  let verbAt = -1
  for (let i = subject.length; i + verbTokens.length <= T.length; i++) {
    if (verbTokens.every((v, k) => T[i + k] === v)) {
      verbAt = i
      break
    }
  }
  const afterVerb = verbAt >= 0 ? T[verbAt + verbTokens.length] : undefined
  const base = [...lemmas(info.main)]
  const linking = base.some((l) => LINKING_VERBS.has(l))

  if (info.be) skills.add('be-form')
  if (T.includes('a') || T.includes('an')) skills.add('article-a')
  if (T.includes('the')) skills.add('article-the')
  if (T.some((t) => POSSESSIVES.has(t))) skills.add('possessive')
  if (T.some((t) => PLACE_PREPS.has(t))) skills.add('prep-place')
  if (T.some((t, i) => BARE_NOUNS.has(t) && !DETERMINERS.has(T[i - 1] ?? ''))) skills.add('article-none')
  if (
    T.some(
      (t, i) =>
        IRREGULAR_PLURALS.has(t) ||
        (t.endsWith('s') && !t.endsWith('ss') && t.length > 3 && !NOT_PLURAL.has(t) && !(i >= verbAt && i < verbAt + verbTokens.length))
    )
  ) {
    skills.add('plural-noun')
  }

  // -s를 붙일지 말지 정해야 하는 문장: 현재형 일반동사이고 주어가 I·you가 아니다.
  const first = subject[0] ?? ''
  if (info.tense === 'present' && !info.be && !(subject.length === 1 && (first === 'i' || first === 'you'))) {
    skills.add('verb-s')
  }

  if (!info.be && !linking && afterVerb && !PREPS.has(afterVerb) && !NOT_OBJECT.has(afterVerb)) skills.add('object-order')
  if (linking || (info.be && chapter >= 3 && afterVerb && !DETERMINERS.has(afterVerb) && !PREPS.has(afterVerb))) {
    skills.add('complement-adj')
  }
  if (chapter >= 3 && subject.length === 1 && first === 'i' && info.tense === 'present') skills.add('am-vs-like')

  if (chapter >= 4) {
    skills.add('tense-choice')
    if (info.tense === 'will') skills.add('will-base')
    if (info.tense === 'past') skills.add(info.irregular ? 'past-irregular' : 'past-regular')
  }

  // 5장 이후: 주어와 동사 사이에 낀 꾸미는 말
  const between = verbAt > subject.length ? T.slice(subject.length, verbAt) : []
  const head = between[0] ?? ''
  if (chapter >= 5 && PREPS.has(head)) {
    skills.add('prep-phrase-order')
    skills.add('agree-over-phrase')
  }
  if (chapter >= 7 && head.endsWith('ing')) skills.add('participle-ing')
  if (chapter >= 7 && (head.endsWith('ed') || PARTICIPLES.has(head))) skills.add('participle-ed')
  if (chapter >= 7 && between.length > 0 && info.tense === 'present') skills.add('agree-over-phrase')
  return [...skills]
}

const out: Sentence[] = raw.map((r, i) => {
  const chapter = chapterOfDay(r.day)
  return zSentence.parse({
    schema: SCHEMA,
    id: `seed-${String(i + 1).padStart(3, '0')}`,
    ko: r.ko,
    en: r.en,
    subject: r.subject,
    verb: r.verb,
    ipa: r.ipa,
    chapter,
    skills: tag(r, chapter),
    origin: 'seed',
    note: r.note.replace(/<[^>]+>/g, ''),
    day: r.day,
    date: r.date
  })
})

writeFileSync(join(root, 'src/core/data/sentences.seed.json'), `${JSON.stringify(out, null, 2)}\n`)

const perChapter = new Map<number, number>()
const perSkill = new Map<string, number>()
for (const s of out) {
  perChapter.set(s.chapter, (perChapter.get(s.chapter) ?? 0) + 1)
  for (const k of s.skills) perSkill.set(k, (perSkill.get(k) ?? 0) + 1)
}
console.log(`문장 ${out.length}개`)
console.log('장별:', Object.fromEntries(perChapter))
console.log('기술별:', Object.fromEntries(perSkill))
if (process.argv.includes('--list')) {
  for (const s of out) console.log(`${s.id} [${s.chapter}장] ${s.en}\n    ${s.skills.join(', ')}`)
}
