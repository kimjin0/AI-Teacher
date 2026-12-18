// 소리. Chromium의 speechSynthesis로 영어 목소리를 낸다.
// 목소리와 속도는 기기마다 고른다(설정 화면). 기기에 깔린 목소리가 서로 달라서 Firestore에 두지 않는다.

import { reactive } from 'vue'

const VOICE_KEY = 'ai-teacher.voice'
const RATE_KEY = 'ai-teacher.rate'

export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

/** 재미로 넣은 목소리. 듣고 따라 하기에 맞지 않아 목록에서 뺀다. */
const NOVELTY =
  /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Good News|Jester|Junior|Organ|Superstar|Trinoids|Whisper|Zarvox|Fred|Ralph|Kathy|Grandma|Grandpa|Rocko|Eddy|Flo|Reed|Sandy|Shelley)\b/
/** 더 자연스러운 목소리. macOS에서 따로 내려받는 것들이다. */
const BETTER = /Premium|Enhanced|프리미엄|고급|향상|Siri|Natural|Neural|Google US English/i

export interface VoiceOption {
  name: string
  lang: string
  /** 자연스러운 쪽의 목소리인가 */
  better: boolean
}

export const speech = reactive({
  /** 고를 수 있는 영어 목소리 */
  voices: [] as VoiceOption[],
  /** 고른 목소리의 이름. 빈 글이면 알아서 고른다. */
  chosen: (canSpeak && localStorage.getItem(VOICE_KEY)) || '',
  /** 기본 속도 (1이 보통) */
  rate: Number((canSpeak && localStorage.getItem(RATE_KEY)) || 1) || 1,
  /** 지금 쓰는 목소리의 이름 */
  current: ''
})

let all: SpeechSynthesisVoice[] = []
let voice: SpeechSynthesisVoice | null = null

function rank(v: SpeechSynthesisVoice): number {
  // 미국 영어가 먼저, 그 안에서는 자연스러운 목소리가 먼저다.
  return (v.lang === 'en-US' ? 0 : 2) + (BETTER.test(v.name) ? 0 : 1)
}

function pick(): void {
  all = window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.startsWith('en') && !NOVELTY.test(v.name))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  speech.voices = all.map((v) => ({ name: v.name, lang: v.lang, better: BETTER.test(v.name) }))
  voice = all.find((v) => v.name === speech.chosen) ?? all[0] ?? null
  speech.current = voice?.name ?? ''
}

if (canSpeak) {
  pick()
  window.speechSynthesis.addEventListener('voiceschanged', pick)
}

/** 목소리를 고른다. 빈 글이면 알아서 고르게 한다. */
export function setVoice(name: string): void {
  speech.chosen = name
  if (name) localStorage.setItem(VOICE_KEY, name)
  else localStorage.removeItem(VOICE_KEY)
  pick()
}

export function setRate(rate: number): void {
  speech.rate = Math.min(1.3, Math.max(0.6, rate))
  localStorage.setItem(RATE_KEY, String(speech.rate))
}

/** rate는 기본 속도에 곱한다. "천천히"는 0.6을 준다. */
export function speak(text: string, rate = 1): void {
  if (!canSpeak) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = voice?.lang ?? 'en-US'
  if (voice) u.voice = voice
  u.rate = speech.rate * rate
  window.speechSynthesis.speak(u)
}

export function stopSpeaking(): void {
  if (canSpeak) window.speechSynthesis.cancel()
}
