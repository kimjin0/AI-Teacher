import { describe, expect, it } from 'vitest'
import { edForm, lemmas, sForm, verbInfo } from '../src/core/morph'
import { editDistance, looksLikeTypo, sameAnswer, tokenize, wordCount } from '../src/core/text'

describe('글자 처리', () => {
  it('대소문자·문장부호·축약형을 무시한다', () => {
    expect(sameAnswer('I am sick today.', "i'm sick today")).toBe(true)
    expect(sameAnswer("She won't go.", 'she will not go')).toBe(true)
    expect(sameAnswer('He doesn’t like it', 'He does not like it.')).toBe(true)
    expect(sameAnswer('He drinks coffee.', 'He drink coffee.')).toBe(false)
  })

  it('낱말을 센다', () => {
    expect(wordCount('The children play soccer in the park every day.')).toBe(9)
    expect(tokenize('  Hello,   world! ')).toEqual(['hello', 'world'])
  })

  it('붙은 두 글자가 바뀐 것은 한 번으로 센다', () => {
    expect(editDistance('tired', 'tried')).toBe(1)
    expect(looksLikeTypo('tired', 'tried')).toBe(true)
    expect(looksLikeTypo('the', 'she')).toBe(false)
  })
})

describe('동사 모양', () => {
  it('-s와 -ed를 붙인다', () => {
    expect(['drink', 'watch', 'go', 'study', 'have', 'play'].map(sForm)).toEqual(['drinks', 'watches', 'goes', 'studies', 'has', 'plays'])
    expect(['clean', 'study', 'like', 'go', 'drive'].map(edForm)).toEqual(['cleaned', 'studied', 'liked', 'went', 'drove'])
  })

  it('틀린 모양도 원형에 닿는다', () => {
    expect(lemmas('drived').has('drive')).toBe(true)
    expect(lemmas('studies').has('study')).toBe(true)
    expect(lemmas('goes').has('go')).toBe(true)
    expect(lemmas('went').has('go')).toBe(true)
  })

  it('동사 칸에서 시제를 읽는다', () => {
    expect(verbInfo(['will', 'go']).tense).toBe('will')
    expect(verbInfo(['went'])).toMatchObject({ tense: 'past', irregular: true })
    expect(verbInfo(['cleaned'])).toMatchObject({ tense: 'past', irregular: false })
    expect(verbInfo(['drinks'])).toMatchObject({ tense: 'present', sForm: true })
    expect(verbInfo(['was'])).toMatchObject({ tense: 'past', be: true })
  })
})
