// 동사 모양을 다루는 작은 도구. 규칙 채점과 문장 태깅이 같이 쓴다.

export const ARTICLES = new Set(['a', 'an', 'the'])
export const POSSESSIVES = new Set(['my', 'your', 'his', 'her', 'our', 'their', 'its'])
export const SUBJECT_PRONOUNS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they'])
export const PLACE_PREPS = new Set(['in', 'on', 'at', 'to'])
export const PREPS = new Set([
  'in', 'on', 'at', 'to', 'for', 'from', 'with', 'by', 'of', 'about', 'into', 'under', 'over',
  'behind', 'near', 'beside', 'between', 'after', 'before'
])
/** 때를 말하는 낱말. 앞의 at·on·in이 때 전치사인지 가릴 때 쓴다. */
export const TIME_WORDS = new Set([
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march',
  'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'morning',
  'afternoon', 'evening', 'night', 'noon', 'midnight', 'weekend', 'weekends', 'spring', 'summer', 'fall',
  'autumn', 'winter', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'birthday', 'christmas'
])
export function isTimeWord(w: string | undefined): boolean {
  return w !== undefined && (TIME_WORDS.has(w) || /^\d/.test(w))
}
export const MODALS = new Set(['can', 'could', 'should', 'must', 'may', 'might'])
export const CONJUNCTIONS = new Set(['because', 'although', 'though', 'if', 'when', 'while', 'unless'])
/** 명사와 짝을 이루는 가벼운 동사 (do a favor, make a mistake, take a shower) */
export const LIGHT_VERBS = new Set(['do', 'make', 'take', 'have', 'get', 'give'])
export const RELATIVES = new Set(['who', 'whom', 'which', 'that'])
/** 과거형과 모양이 다른 과거분사와 그 원형 */
export const PARTICIPLE_BASE: Record<string, string> = {
  written: 'write', taken: 'take', given: 'give', broken: 'break', seen: 'see', done: 'do', known: 'know',
  eaten: 'eat', spoken: 'speak', stolen: 'steal', chosen: 'choose', drawn: 'draw', driven: 'drive',
  forgotten: 'forget', hidden: 'hide', worn: 'wear', grown: 'grow', thrown: 'throw', sung: 'sing',
  gone: 'go', been: 'be', begun: 'begin', swum: 'swim', flown: 'fly', fallen: 'fall', ridden: 'ride'
}
export const PARTICIPLES = new Set(Object.keys(PARTICIPLE_BASE))

export const BE_PRESENT = new Set(['am', 'is', 'are'])
export const BE_PAST = new Set(['was', 'were'])
export const LINKING_VERBS = new Set(['look', 'feel', 'sound', 'taste', 'smell', 'seem', 'become', 'stay'])

export function isBe(w: string): boolean {
  return BE_PRESENT.has(w) || BE_PAST.has(w) || w === 'be'
}

/** 원형 → 과거형. 원형과 과거형이 같은 동사(read, put, cut)는 모양으로 가를 수 없어 넣지 않는다. */
export const IRREGULAR_PAST: Record<string, string> = {
  go: 'went', eat: 'ate', drive: 'drove', sit: 'sat', meet: 'met', buy: 'bought', see: 'saw',
  have: 'had', make: 'made', take: 'took', come: 'came', get: 'got', give: 'gave', write: 'wrote',
  drink: 'drank', run: 'ran', sleep: 'slept', feel: 'felt', leave: 'left', tell: 'told', say: 'said',
  find: 'found', know: 'knew', think: 'thought', do: 'did', send: 'sent', lose: 'lost',
  teach: 'taught', bring: 'brought', speak: 'spoke', break: 'broke', wear: 'wore',
  forget: 'forgot', swim: 'swam', sing: 'sang', begin: 'began', hear: 'heard', keep: 'kept',
  pay: 'paid', stand: 'stood', understand: 'understood', sell: 'sold', build: 'built',
  catch: 'caught', fall: 'fell', fly: 'flew', grow: 'grew', hold: 'held', ride: 'rode',
  rise: 'rose', spend: 'spent', win: 'won', wake: 'woke', choose: 'chose', draw: 'drew',
  throw: 'threw', become: 'became'
}

const PAST_TO_BASE: Record<string, string> = Object.fromEntries(
  Object.entries(IRREGULAR_PAST).map(([base, past]) => [past, base])
)

/** -ed로 끝나지만 과거형이 아닌 낱말 */
const ED_NOT_PAST = new Set(['need', 'feed', 'speed', 'bleed', 'seed', 'bed', 'red', 'tired'])

const VOWELS = 'aeiou'

export function sForm(base: string): string {
  if (base === 'have') return 'has'
  if (base === 'be') return 'is'
  if (/(s|x|z|ch|sh|o)$/.test(base)) return `${base}es`
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`
  return `${base}s`
}

export function edForm(base: string): string {
  const irregular = IRREGULAR_PAST[base]
  if (irregular) return irregular
  if (base.endsWith('e')) return `${base}d`
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ied`
  return `${base}ed`
}

/** 이 낱말의 원형으로 볼 수 있는 후보들. 틀린 모양(drived, goed)도 원형에 닿게 넉넉히 뽑는다. */
export function lemmas(word: string): Set<string> {
  const out = new Set<string>([word])
  if (isBe(word)) out.add('be')
  if (word === 'has' || word === 'had') out.add('have')
  if (word === 'does' || word === 'did') out.add('do')
  const base = PAST_TO_BASE[word]
  if (base) out.add(base)

  if (word.endsWith('ies') && word.length > 4) out.add(`${word.slice(0, -3)}y`)
  if (word.endsWith('es') && word.length > 3) out.add(word.slice(0, -2))
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 2) out.add(word.slice(0, -1))

  if (word.endsWith('ied') && word.length > 4) out.add(`${word.slice(0, -3)}y`)
  if (word.endsWith('ed') && word.length > 3 && !ED_NOT_PAST.has(word)) {
    const stem = word.slice(0, -2)
    out.add(stem)
    out.add(word.slice(0, -1))
    const last = stem[stem.length - 1]
    if (stem.length > 2 && last === stem[stem.length - 2] && last && !VOWELS.includes(last)) {
      out.add(stem.slice(0, -1))
    }
  }
  const participle = PARTICIPLE_BASE[word]
  if (participle) out.add(participle)
  // -ing: reading → read, making → make, sitting → sit
  if (word.endsWith('ing') && word.length > 5) {
    const stem = word.slice(0, -3)
    out.add(stem)
    out.add(`${stem}e`)
    const last = stem[stem.length - 1]
    if (stem.length > 2 && last === stem[stem.length - 2] && last && !VOWELS.includes(last)) out.add(stem.slice(0, -1))
  }
  return out
}

export function shareLemma(a: string, b: string): boolean {
  const x = lemmas(a)
  for (const l of lemmas(b)) if (x.has(l)) return true
  return false
}

export function looksPast(word: string): boolean {
  if (BE_PAST.has(word)) return true
  if (word in PAST_TO_BASE) return true
  return word.endsWith('ed') && word.length > 3 && !ED_NOT_PAST.has(word)
}

export type Tense = 'present' | 'past' | 'will'

export interface VerbInfo {
  tense: Tense
  /** 문장에 쓰인 동사 낱말들 (will 포함) */
  tokens: string[]
  /** 뜻을 가진 동사 낱말 (will을 뺀 것) */
  main: string
  be: boolean
  /** 과거형이 불규칙인가 */
  irregular: boolean
  /** 현재형이고 -s가 붙은 모양인가 */
  sForm: boolean
}

/** 문장 데이터의 verb 칸("drinks", "will go", "was")을 읽는다. */
export function verbInfo(verbTokens: string[]): VerbInfo {
  const tokens = verbTokens
  const first = tokens[0] ?? ''
  if (first === 'will') {
    const main = tokens[tokens.length - 1] ?? ''
    return { tense: 'will', tokens, main, be: main === 'be', irregular: false, sForm: false }
  }
  if (BE_PAST.has(first)) {
    return { tense: 'past', tokens, main: first, be: true, irregular: true, sForm: false }
  }
  if (BE_PRESENT.has(first)) {
    return { tense: 'present', tokens, main: first, be: true, irregular: false, sForm: false }
  }
  if (first in PAST_TO_BASE) {
    return { tense: 'past', tokens, main: first, be: false, irregular: true, sForm: false }
  }
  if (first.endsWith('ed') && first.length > 3 && !ED_NOT_PAST.has(first)) {
    return { tense: 'past', tokens, main: first, be: false, irregular: false, sForm: false }
  }
  const s = first === 'has' || (first.endsWith('s') && !first.endsWith('ss'))
  return { tense: 'present', tokens, main: first, be: false, irregular: false, sForm: s }
}
