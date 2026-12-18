<script setup lang="ts">
// 분해 한 문항. 영어 문장에서 진짜 동사를 먼저 찾고, 그 동사의 주어를 찾는다.
// 답을 내면 꾸미는 말을 흐리게 해서 뼈대만 남겨 보여준다.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { drillAnswer, gradeDrill, inSpan, LEVEL_LABEL, type Drill, type DrillGrade } from '../../../core/drill'
import { SCHEMA, type Attempt } from '../../../core/types'
import { fromInput, isComposing } from '../keys'
import { speak } from '../speech'
import { deviceName, saveAttempt } from '../state'

const props = defineProps<{ drill: Drill; chapter: number; sessionId: string }>()
const emit = defineEmits<{ next: [] }>()

type Step = 'verb' | 'subject' | 'result'
const step = ref<Step>('verb')
const cursor = ref(0)
const verb = ref<number | null>(null)
const subject = ref<number | null>(null)
const grade = ref<DrillGrade | null>(null)
const busy = ref(false)
const error = ref('')
const shownAt = performance.now()
let stepAt = shownAt

const sentence = computed(() => props.drill.words.join(' '))
const prompt = computed(() => (step.value === 'verb' ? '1. 진짜 동사를 고른다' : '2. 그 동사의 주어를 고른다'))
const kinds = computed(() => [...new Set(props.drill.spans.map((s) => LEVEL_LABEL[s.t]))].join(' · '))

function classOf(i: number): Record<string, boolean> {
  const done = step.value === 'result'
  return {
    cursor: !done && i === cursor.value,
    picked: !done && i === verb.value,
    // 답을 본 뒤: 정답 자리를 칠하고, 틀리게 고른 자리를 표시하고, 꾸미는 말은 흐리게 한다.
    v: done && i === props.drill.verb,
    s: done && i === props.drill.subject,
    miss: done && ((i === verb.value && i !== props.drill.verb) || (i === subject.value && i !== props.drill.subject)),
    dim: done && inSpan(props.drill, i)
  }
}

async function pick(i: number): Promise<void> {
  if (busy.value || step.value === 'result') return
  if (step.value === 'verb') {
    verb.value = i
    step.value = 'subject'
    stepAt = performance.now()
    return
  }
  if (i === verb.value) return // 동사로 고른 낱말은 주어가 될 수 없다
  const v = verb.value!
  const g = gradeDrill(props.drill, v, i)
  busy.value = true
  const attempt: Attempt = {
    schema: SCHEMA,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    device: deviceName(),
    sessionId: props.sessionId,
    mode: 'drill',
    chapter: props.chapter,
    sentenceId: props.drill.id,
    answer: drillAnswer(props.drill, v, i),
    skeletonAnswer: null,
    confidence: null,
    selfCause: null,
    verdict: g.ok ? 'correct' : 'wrong',
    skills: [],
    gradedBy: 'exact',
    pendingRegrade: false,
    overridden: false,
    ms: Math.round(performance.now() - shownAt)
  }
  try {
    await saveAttempt(attempt)
    subject.value = i
    grade.value = g
    step.value = 'result'
    stepAt = performance.now()
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.repeat || isComposing(e) || fromInput(e)) return
  // 앞 단계에서 누른 키가 다음 단계의 답으로 들어가지 않게 잠깐 쉰다.
  if (performance.now() - stepAt < 150) return
  if (step.value === 'result') {
    if (e.key === 'Enter') {
      e.preventDefault()
      emit('next')
    } else if (e.key.toLowerCase() === 'l') speak(sentence.value)
    else if (e.key.toLowerCase() === 's') speak(sentence.value, 0.6)
    return
  }
  const last = props.drill.words.length - 1
  if (e.key === 'ArrowRight') cursor.value = Math.min(last, cursor.value + 1)
  else if (e.key === 'ArrowLeft') cursor.value = Math.max(0, cursor.value - 1)
  else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    void pick(cursor.value)
  }
}

onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="card work drill">
    <p class="label">{{ step === 'result' ? '뼈대' : prompt }}</p>

    <p class="words en">
      <button
        v-for="(w, i) in drill.words"
        :key="i"
        type="button"
        tabindex="-1"
        :class="['word', classOf(i)]"
        :disabled="step === 'result' || busy"
        @click="pick(i)"
      >
        {{ w }}
      </button>
    </p>

    <p v-if="step !== 'result'" class="hint">
      <kbd>←</kbd> <kbd>→</kbd> 옮기기 · <kbd>Enter</kbd> 고르기
      <template v-if="step === 'subject'"> · 동사: <span class="en">{{ drill.words[verb!] }}</span></template>
    </p>

    <template v-else-if="grade">
      <h2 :class="['verdict', grade.ok ? 'correct' : 'wrong']">
        <template v-if="grade.ok">맞았다</template>
        <template v-else-if="!grade.verbOk && !grade.subjectOk">동사와 주어를 다시 보자</template>
        <template v-else-if="!grade.verbOk">동사를 다시 보자</template>
        <template v-else>주어를 다시 보자</template>
      </h2>

      <dl class="compare">
        <dt>뼈대</dt>
        <dd>
          <span class="en"><span class="mark s">{{ drill.words[drill.subject] }}</span> <span class="mark v">{{ drill.words[drill.verb] }}</span></span>
          <span class="muted"> · {{ drill.skelKo }}</span>
        </dd>
        <dt>전체</dt>
        <dd>
          {{ drill.fullKo }}
          <button class="ghost small" @click="speak(sentence)">듣기 <kbd>L</kbd></button>
          <button class="ghost small" @click="speak(sentence, 0.6)">천천히 <kbd>S</kbd></button>
        </dd>
        <template v-if="kinds">
          <dt>흐린 부분</dt>
          <dd>꾸미는 말이다 ({{ kinds }}). 지우면 뼈대가 남는다.</dd>
        </template>
        <dt>왜</dt>
        <dd>{{ drill.why }}</dd>
      </dl>

      <div class="actions">
        <button class="primary" @click="emit('next')">다음 <kbd>Enter</kbd></button>
      </div>
    </template>

    <p v-if="error" class="notice bad">{{ error }}</p>
  </div>
</template>
