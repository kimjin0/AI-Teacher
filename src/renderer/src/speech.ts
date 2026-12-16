// 소리. Chromium의 speechSynthesis로 미국 영어 목소리를 낸다.

let voice: SpeechSynthesisVoice | null = null

function pick(): void {
  const voices = window.speechSynthesis.getVoices()
  voice =
    voices.find((v) => v.lang === 'en-US' && /Samantha|Google US English/.test(v.name)) ??
    voices.find((v) => v.lang === 'en-US') ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null
}

export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

if (canSpeak) {
  pick()
  window.speechSynthesis.addEventListener('voiceschanged', pick)
}

export function speak(text: string, rate = 1): void {
  if (!canSpeak) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  if (voice) u.voice = voice
  u.rate = rate
  window.speechSynthesis.speak(u)
}

export function stopSpeaking(): void {
  if (canSpeak) window.speechSynthesis.cancel()
}
