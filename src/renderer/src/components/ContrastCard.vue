<script setup lang="ts">
// 짝 대조 한 문제. 한 군데만 다른 문장에서 빈칸에 맞는 모양을 고른다.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { fillBlank, type ContrastItem } from '../../../core/contrast'
import { SCHEMA, type Attempt } from '../../../core/types'
import { fromInput, isComposing } from '../keys'
import { speak } from '../speech'
import { deviceName, saveAttempt } from '../state'

const props = defineProps<{ item: ContrastItem; chapter: number; sessionId: string }>()
const emit = defineEmits<{ next: [] }>()

const picked = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const shownAt = performance.now()
let pickedAt = 0

const parts = computed(() => props.item.text.split('___'))
const complete = computed(() => fillBlank(props.item.text, props.item.answer))
const ok = computed(() => picked.value === props.item.answer)

async function pick(option: string): Promise<void> {
  if (picked.value !== null || busy.value) return
  busy.value = true
  const right = option === props.item.answer
  const attempt: Attempt = {
    schema: SCHEMA,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    device: deviceName(),
    sessionId: props.sessionId,
    mode: 'contrast',
    chapter: props.chapter,
    sentenceId: props.item.id,
    answer: option,
    skeletonAnswer: null,
    confidence: null,
    selfCause: null,
    verdict: right ? 'correct' : 'wrong',
    skills: [{ id: props.item.skill, ok: right }],
    gradedBy: 'exact',
    pendingRegrade: false,
    overridden: false,
    ms: Math.round(performance.now() - shownAt)
  }
  try {
    await saveAttempt(attempt)
    picked.value = option
    pickedAt = performance.now()
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.repeat || isComposing(e) || fromInput(e)) return
  if (picked.value === null) {
    const n = Number(e.key)
    const option = Number.isInteger(n) ? props.item.options[n - 1] : undefined
    if (option !== undefined) void pick(option)
    return
  }
  if (performance.now() - pickedAt < 150) return
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('next')
  } else if (e.key.toLowerCase() === 'l') speak(complete.value)
  else if (e.key.toLowerCase() === 's') speak(complete.value, 0.6)
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="card work">
    <p class="blank en">
      {{ parts[0] }}<span :class="['slot', picked === null ? '' : ok ? 'fix' : 'miss']">{{ picked ?? '　　　' }}</span>{{ parts[1] }}
    </p>

    <div class="actions">
      <button
        v-for="(option, i) in item.options"
        :key="option"
        :class="['ghost', 'choice', 'en', { right: picked !== null && option === item.answer }]"
        :disabled="picked !== null || busy"
        @click="pick(option)"
      >
        {{ option }} <kbd>{{ i + 1 }}</kbd>
      </button>
    </div>

    <template v-if="picked !== null">
      <h2 :class="['verdict', ok ? 'correct' : 'wrong']">{{ ok ? '맞았다' : '다시 보자' }}</h2>
      <p class="en">
        {{ complete }}
        <button class="ghost small" @click="speak(complete)">듣기 <kbd>L</kbd></button>
        <button class="ghost small" @click="speak(complete, 0.6)">천천히 <kbd>S</kbd></button>
      </p>
      <p>{{ item.why }}</p>
      <div class="actions">
        <button class="primary" @click="emit('next')">다음 <kbd>Enter</kbd></button>
      </div>
    </template>

    <p v-if="error" class="notice bad">{{ error }}</p>
  </div>
</template>
