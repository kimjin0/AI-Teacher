// 짝 대조 (GUIDE 3장 처방 규칙, 6장).
// 같은 기술에서 세 번 틀리면 설명을 반복하지 않고, 한 군데만 다른 문장 묶음에서 맞는 모양을 고르게 한다.
// 규칙으로 만들 수 있는 기술은 여기서 만들고, 나머지는 AI가 만든다(ai-check.ts의 acceptContrast가 확인한다).

import { edForm, IRREGULAR_PAST, sForm } from './morph'
import { grammarOk } from './progress'
import type { Attempt, SkillId } from './types'

/** 회차 안에서 같은 기술을 이만큼 틀리면 짝 대조로 넘어간다 */
export const CONTRAST_AFTER = 3
/** 빈칸에 아무것도 넣지 않는다는 보기 */
export const CONTRAST_NONE = '(없음)'

/** 빈칸을 채운 문장 */
export function fillBlank(text: string, option: string): string {
  return text.replace('___', option === CONTRAST_NONE ? '' : option).replace(/\s+/g, ' ').replace(/ ([.,!?])/g, '$1').trim()
}

export interface ContrastItem {
  id: string
  skill: SkillId
  /** 빈칸(___)이 하나 있는 문장 */
  text: string
  options: string[]
  answer: string
  /** 왜 그 모양인지 한 줄 */
  why: string
}

interface Verb {
  base: string
  rest: string
}

const REGULAR: Verb[] = [
  { base: 'clean', rest: 'the room' },
  { base: 'watch', rest: 'TV' },
  { base: 'play', rest: 'soccer' },
  { base: 'cook', rest: 'dinner' },
  { base: 'study', rest: 'English' }
]
const IRREGULAR: Verb[] = [
  { base: 'go', rest: 'to school' },
  { base: 'eat', rest: 'an apple' },
  { base: 'drive', rest: 'the car' },
  { base: 'write', rest: 'a letter' },
  { base: 'drink', rest: 'coffee' }
]
const ONE = ['He', 'She', 'My brother', 'The teacher']
const MANY = ['They', 'We', 'The students', 'My friends']

const BE: [string, string, string][] = [
  ['I', 'am', 'I에는 am'],
  ['He', 'is', '한 사람이라 is'],
  ['The keys', 'are', '여럿이라 are'],
  ['My phone', 'is', '하나라 is'],
  ['The children', 'are', '여럿이라 are'],
  ['You', 'are', 'you에는 are']
]
const BE_REST = ['at home', 'in the classroom', 'on the table', 'here', 'tired today', 'in my bag']

const NOUNS: [string, string][] = [
  ['apple', 'an'], ['banana', 'a'], ['orange', 'an'], ['book', 'a'], ['umbrella', 'an'], ['car', 'a'],
  ['egg', 'an'], ['dog', 'a']
]

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 0x100000000
  }
}

function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

const wrongPast = (base: string): string => (base.endsWith('e') ? `${base}d` : `${base}ed`)

const MAKERS: Partial<Record<SkillId, (rand: () => number) => Omit<ContrastItem, 'id' | 'skill'>[]>> = {
  // 같은 동사, 주어만 하나 ↔ 여럿
  'verb-s': (rand) => {
    const one = shuffle(ONE, rand)
    const many = shuffle(MANY, rand)
    return shuffle([...REGULAR, ...IRREGULAR], rand).slice(0, 3).flatMap((v, i) => {
      const options = [v.base, sForm(v.base)]
      return [
        { text: `${one[i]} ___ ${v.rest} every day.`, options, answer: sForm(v.base), why: '주어가 하나이고 늘 하는 일이라 -s가 붙는다.' },
        { text: `${many[i]} ___ ${v.rest} every day.`, options, answer: v.base, why: '주어가 여럿이라 -s가 없다.' }
      ]
    })
  },
  // 같은 동사, 때 말만 바꾼 세 문장
  'tense-choice': (rand) => {
    const who = shuffle(ONE, rand)
    return shuffle([...REGULAR, ...IRREGULAR], rand).slice(0, 2).flatMap((v, i) => {
      const options = [sForm(v.base), edForm(v.base), `will ${v.base}`]
      const s = who[i]
      return [
        { text: `${s} ___ ${v.rest} every day.`, options, answer: options[0]!, why: 'every day는 늘 하는 일이라 현재다.' },
        { text: `${s} ___ ${v.rest} yesterday.`, options, answer: options[1]!, why: 'yesterday는 지난 일이라 과거다.' },
        { text: `${s} ___ ${v.rest} tomorrow.`, options, answer: options[2]!, why: 'tomorrow는 앞으로의 일이라 will이다.' }
      ]
    })
  },
  'will-base': (rand) => {
    const who = shuffle([...ONE, ...MANY], rand)
    return shuffle([...REGULAR, ...IRREGULAR], rand).slice(0, 4).map((v, i) => ({
      text: `${who[i]} will ___ ${v.rest} tomorrow.`,
      options: [v.base, sForm(v.base), edForm(v.base)],
      answer: v.base,
      why: 'will 뒤에는 동사를 아무것도 붙이지 않은 모양으로 쓴다.'
    }))
  },
  'be-form': (rand) => {
    const rest = shuffle(BE_REST, rand)
    return shuffle(BE, rand).map(([subject, answer, why], i) => ({
      text: `${subject} ___ ${rest[i]}.`,
      options: ['am', 'is', 'are'],
      answer,
      why: `${why}.`
    }))
  },
  'article-a': (rand) =>
    shuffle(NOUNS, rand).slice(0, 6).map(([noun, answer]) => ({
      text: `She has ___ ${noun}.`,
      options: ['a', 'an'],
      answer,
      why: answer === 'an' ? '모음 소리로 시작해서 an이다.' : '자음 소리로 시작해서 a다.'
    })),
  'past-irregular': (rand) => {
    const who = shuffle([...ONE, ...MANY], rand)
    return shuffle(IRREGULAR, rand).slice(0, 4).map((v, i) => ({
      text: `${who[i]} ___ ${v.rest} yesterday.`,
      options: [IRREGULAR_PAST[v.base]!, wrongPast(v.base), v.base],
      answer: IRREGULAR_PAST[v.base]!,
      why: `${v.base}의 과거는 ${IRREGULAR_PAST[v.base]}다. -ed를 붙이지 않는다.`
    }))
  },
  'past-regular': (rand) => {
    const who = shuffle([...ONE, ...MANY], rand)
    return shuffle(REGULAR, rand).slice(0, 4).map((v, i) => ({
      text: `${who[i]} ___ ${v.rest} yesterday.`,
      options: [edForm(v.base), v.base, sForm(v.base)],
      answer: edForm(v.base),
      why: '지난 일이라 동사에 -ed를 붙인다.'
    }))
  }
}

export function canContrast(skill: SkillId): boolean {
  return MAKERS[skill] !== undefined
}

/** 짝 대조 문제 3~6개. 같은 씨앗이면 같은 문제가 나온다. */
export function makeContrast(skill: SkillId, seed: number): ContrastItem[] {
  const make = MAKERS[skill]
  if (!make) return []
  const rand = rng(seed)
  return make(rand).map((item) => ({
    ...item,
    id: `contrast:${skill}:${item.text}`,
    skill,
    options: shuffle(item.options, rand)
  }))
}

/**
 * 이 회차에서 짝 대조로 넘어갈 기술. 없으면 null.
 * 조립에서 같은 기술을 세 번 틀렸고, 문제를 만들 수 있고, 이 회차에 아직 하지 않은 기술이다.
 */
export function skillNeedingContrast(
  sessionAttempts: Attempt[],
  done: ReadonlySet<SkillId>,
  /** 규칙으로 못 만드는 기술도 낼 수 있는가 (AI를 쓸 수 있는가) */
  anySkill = false
): SkillId | null {
  const misses = new Map<SkillId, number>()
  for (const a of sessionAttempts) {
    if (a.mode !== 'build' || grammarOk(a)) continue
    for (const s of a.skills) if (!s.ok) misses.set(s.id, (misses.get(s.id) ?? 0) + 1)
  }
  let pick: SkillId | null = null
  let most = 0
  for (const [id, n] of misses) {
    if (n < CONTRAST_AFTER || done.has(id)) continue
    if (!canContrast(id) && (!anySkill || id === 'spelling' || id === 'vocab')) continue
    if (n > most) {
      pick = id
      most = n
    }
  }
  return pick
}
