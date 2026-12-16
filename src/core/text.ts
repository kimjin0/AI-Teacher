// 답을 비교하기 위한 글자 처리. 대소문자·문장부호·축약형을 무시한다. (GUIDE 7.4)

const CONTRACTIONS: Record<string, string[]> = {
  "won't": ['will', 'not'],
  "can't": ['can', 'not'],
  cannot: ['can', 'not'],
  "i'm": ['i', 'am'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "it's": ['it', 'is'],
  "that's": ['that', 'is'],
  "there's": ['there', 'is'],
  "here's": ['here', 'is'],
  "what's": ['what', 'is'],
  "who's": ['who', 'is']
}

function expand(word: string): string[] {
  const fixed = CONTRACTIONS[word]
  if (fixed) return fixed
  let m = /^(.+)n't$/.exec(word)
  if (m?.[1]) return [m[1], 'not']
  m = /^(.+)'ll$/.exec(word)
  if (m?.[1]) return [m[1], 'will']
  m = /^(.+)'re$/.exec(word)
  if (m?.[1]) return [m[1], 'are']
  m = /^(.+)'ve$/.exec(word)
  if (m?.[1]) return [m[1], 'have']
  return [word]
}

export interface Token {
  /** 비교에 쓰는 모양 (소문자, 축약형을 푼 것) */
  tok: string
  /** 원래 문장에서 몇 번째 낱말인가 */
  src: number
}

/** 원래 문장을 빈칸으로 나눈 낱말들. 화면에 그대로 보여줄 때 쓴다. */
export function words(s: string): string[] {
  return s.trim().split(/\s+/).filter(Boolean)
}

export function wordCount(s: string): number {
  return words(s).length
}

export function tokensWithSource(s: string): Token[] {
  const out: Token[] = []
  words(s).forEach((w, src) => {
    const clean = w
      .toLowerCase()
      .replace(/[‘’ʼ`]/g, "'")
      .replace(/[^a-z0-9'-]/g, '')
      .replace(/^['-]+|['-]+$/g, '')
    if (!clean) return
    for (const part of clean.split('-')) {
      if (!part) continue
      for (const tok of expand(part)) out.push({ tok, src })
    }
  })
  return out
}

export function tokenize(s: string): string[] {
  return tokensWithSource(s).map((t) => t.tok)
}

export function sameAnswer(a: string, b: string): boolean {
  const x = tokenize(a)
  const y = tokenize(b)
  return x.length === y.length && x.every((t, i) => t === y[i])
}

/** 글자 단위 편집 거리. 붙어 있는 두 글자가 바뀐 것(tired/tried)은 1로 센다. */
export function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) d[i]![0] = i
  for (let j = 0; j <= n; j++) d[0]![j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, d[i - 2]![j - 2]! + 1)
      }
      d[i]![j] = v
    }
  }
  return d[m]![n]!
}

/** 철자만 다른 낱말로 볼 만큼 가까운가 */
export function looksLikeTypo(expected: string, answer: string): boolean {
  if (expected === answer) return false
  const len = Math.max(expected.length, answer.length)
  if (len <= 3) return false
  const dist = editDistance(expected, answer)
  return len <= 5 ? dist <= 1 : dist <= 2
}
