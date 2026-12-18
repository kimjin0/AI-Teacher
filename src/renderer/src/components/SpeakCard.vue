<script setup lang="ts">
// 말하기 한 문장. 한국어를 보고 제한 시간 안에 입으로 낸다. 그다음 정답과 소리를 듣고 스스로 누른다.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { SCHEMA, type Attempt, type Sentence } from '../../../core/types'
import { fromInput, isComposing } from '../keys'
import { speak, stopSpeaking } from '../speech'
import { deviceName, saveAttempt } from '../state'

// 목표는 3초다(GUIDE 3장). 익숙해질 때까지 우선 10초로 둔다.
const SPEAK_MS = 10000
const SPEAK_SEC = SPEAK_MS / 1000

const props = defineProps<{ sentence: Sentence; chapter: number; sessionId: string }>()
const emit = defineEmits<{ next: [] }>()

const revealed = ref(false)
const busy = ref(false)
const error = ref('')
const shownAt = performance.now()
let timer: ReturnType<typeof setTimeout> | undefined

function reveal(): void {
  if (revealed.value) return
  revealed.value = true
  speak(props.sentence.en)
}

async function answer(ok: boolean): Promise<void> {
  if (!revealed.value || busy.value) return
  busy.value = true
  const attempt: Attempt = {
    schema: SCHEMA,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    device: deviceName(),
    sessionId: props.sessionId,
    mode: 'speak',
    chapter: props.chapter,
    sentenceId: props.sentence.id,
    answer: '',
    skeletonAnswer: null,
    confidence: null,
    selfCause: null,
    verdict: ok ? 'correct' : 'wrong',
    skills: [],
    gradedBy: 'self',
    pendingRegrade: false,
    overridden: false,
    ms: Math.round(performance.now() - shownAt)
  }
  try {
    await saveAttempt(attempt)
    stopSpeaking()
    emit('next')
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
    busy.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.repeat || isComposing(e) || fromInput(e)) return
  if (!revealed.value) {
    // 다 말했으면 기다리지 않고 정답을 본다.
    if (e.key === 'Enter' && performance.now() - shownAt > 300) {
      e.preventDefault()
      clearTimeout(timer)
      reveal()
    }
    return
  }
  const key = e.key.toLowerCase()
  if (key === '1') void answer(true)
  else if (key === '2') void answer(false)
  else if (key === 'l') speak(props.sentence.en)
  else if (key === 's') speak(props.sentence.en, 0.6)
  else if (key === 'b') speak(`${props.sentence.subject} ${props.sentence.verb}`)
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  timer = setTimeout(reveal, SPEAK_MS)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(timer)
})
</script>

<template>
  <div class="card work">
    <p class="ko">{{ sentence.ko }}</p>

    <template v-if="!revealed">
      <p class="say">소리 내어 말한다</p>
      <p class="label">다 말했으면 <kbd>Enter</kbd></p>
      <div class="timer" aria-hidden="true"><span :style="{ animationDuration: `${SPEAK_MS}ms` }" /></div>
    </template>

    <template v-else>
      <p class="answer en">{{ sentence.en }}</p>
      <p v-if="sentence.ipa" class="ipa">{{ sentence.ipa }}</p>
      <div class="listen">
        <button class="ghost small" @click="speak(sentence.en)">전체 <kbd>L</kbd></button>
        <button class="ghost small" @click="speak(sentence.en, 0.6)">천천히 <kbd>S</kbd></button>
        <button class="ghost small" @click="speak(`${sentence.subject} ${sentence.verb}`)">뼈대만 <kbd>B</kbd></button>
      </div>
      <p class="label">{{ SPEAK_SEC }}초 안에 이 문장이 입에서 나왔는가</p>
      <div class="actions">
        <button class="primary" :disabled="busy" @click="answer(true)">나왔다 <kbd>1</kbd></button>
        <button class="ghost" :disabled="busy" @click="answer(false)">막혔다 <kbd>2</kbd></button>
      </div>
    </template>

    <p v-if="error" class="notice bad">{{ error }}</p>
  </div>
</template>
