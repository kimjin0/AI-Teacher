<script setup lang="ts">
// 조립 한 문장. 뼈대(주어 + 동사) → 전체 문장 → 채점.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { skillInfo } from '../../../core/curriculum'
import { gradeByRule, skeletonMatches, type RuleGrade } from '../../../core/grade-rule'
import type { PlanItem } from '../../../core/plan'
import { SCHEMA, type Attempt } from '../../../core/types'
import { fromInput, isComposing } from '../keys'
import { speak } from '../speech'
import { acceptAnswer, deviceName, saveAttempt } from '../state'

const props = defineProps<{ item: PlanItem; chapter: number; sessionId: string }>()
const emit = defineEmits<{ next: [] }>()

type Step = 'skeleton' | 'full' | 'result'
const step = ref<Step>('skeleton')
const skeleton = ref('')
const full = ref('')
const grade = ref<RuleGrade | null>(null)
const attemptId = ref('')
const accepted = ref(false)
const busy = ref(false)
const error = ref('')
const skeletonInput = ref<HTMLInputElement>()
const fullInput = ref<HTMLInputElement>()
const shownAt = performance.now()
let resultAt = 0

const sentence = computed(() => props.item.sentence)
const skeletonOk = computed(() => skeletonMatches(sentence.value, skeleton.value))
const main = computed(() => (grade.value?.mainSkill ? skillInfo(grade.value.mainSkill) : null))
const otherFixes = computed(() => {
  const g = grade.value
  if (!g) return 0
  return new Set(g.fixes.map((f) => f.skill).filter((s) => s !== g.mainSkill)).size
})
const heading = computed(() => {
  if (accepted.value) return '맞은 것으로 기록했다'
  if (grade.value?.verdict === 'correct') return '맞았다'
  if (grade.value?.verdict === 'near') return '문법은 맞았다'
  return '다시 보자'
})

function toFull(): void {
  if (!skeleton.value.trim()) return
  step.value = 'full'
  full.value = ''
  void nextTick(() => fullInput.value?.focus())
}

async function submit(): Promise<void> {
  if (!full.value.trim() || busy.value) return
  busy.value = true
  error.value = ''
  const g = gradeByRule(sentence.value, full.value)
  const attempt: Attempt = {
    schema: SCHEMA,
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    device: deviceName(),
    sessionId: props.sessionId,
    mode: 'build',
    chapter: props.chapter,
    sentenceId: sentence.value.id,
    answer: full.value.trim(),
    skeletonAnswer: skeleton.value.trim(),
    confidence: null,
    selfCause: null,
    verdict: g.verdict,
    skills: g.skills,
    gradedBy: g.gradedBy,
    pendingRegrade: g.pendingRegrade,
    overridden: false,
    ms: Math.round(performance.now() - shownAt)
  }
  try {
    await saveAttempt(attempt)
    attemptId.value = attempt.id
    grade.value = g
    step.value = 'result'
    resultAt = performance.now()
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
  } finally {
    busy.value = false
  }
}

async function accept(): Promise<void> {
  if (accepted.value || !attemptId.value) return
  try {
    await acceptAnswer(attemptId.value)
    accepted.value = true
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
  }
}

function onInputKey(e: KeyboardEvent, action: () => void): void {
  if (e.key !== 'Enter' || isComposing(e) || e.repeat) return
  e.preventDefault()
  action()
}

function onKey(e: KeyboardEvent): void {
  if (step.value !== 'result' || e.repeat || isComposing(e) || fromInput(e)) return
  if (performance.now() - resultAt < 200) return
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('next')
  } else if (e.key.toLowerCase() === 'l') speak(sentence.value.en)
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  skeletonInput.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="card work">
    <p class="ko">{{ sentence.ko }}</p>

    <template v-if="step !== 'result'">
      <label class="field">
        <span class="label">1. 뼈대: 주어 + 동사</span>
        <input
          ref="skeletonInput"
          v-model="skeleton"
          type="text"
          :readonly="step !== 'skeleton'"
          spellcheck="false"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          placeholder="주어와 동사만"
          @keydown="onInputKey($event, toFull)"
        />
      </label>

      <label v-if="step === 'full'" class="field">
        <span class="label">2. 전체 문장</span>
        <input
          ref="fullInput"
          v-model="full"
          type="text"
          spellcheck="false"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          placeholder="뼈대에 한 덩어리씩 붙인다"
          @keydown="onInputKey($event, submit)"
        />
      </label>

      <p class="hint"><kbd>Enter</kbd> {{ step === 'skeleton' ? '전체 문장으로' : '확인' }}</p>
    </template>

    <template v-else-if="grade">
      <h2 :class="['verdict', accepted ? 'correct' : grade.verdict]">{{ heading }}</h2>

      <dl class="compare">
        <template v-if="grade.verdict !== 'correct'">
          <dt>내 답</dt>
          <dd class="en">
            <span v-for="(m, i) in grade.answerMarks" :key="i" :class="{ miss: m.bad }">{{ m.text }}</span>
          </dd>
        </template>
        <dt>바른 답</dt>
        <dd class="en">
          <span v-for="(m, i) in grade.expectedMarks" :key="i" :class="{ fix: m.bad }">{{ m.text }}</span>
          <button class="ghost small" @click="speak(sentence.en)">듣기 <kbd>L</kbd></button>
        </dd>
        <template v-if="!skeletonOk">
          <dt>뼈대</dt>
          <dd class="en">
            <span class="miss">{{ skeleton }}</span>
            <span class="muted">→</span>
            <span class="fix">{{ sentence.subject }} {{ sentence.verb }}</span>
          </dd>
        </template>
        <template v-if="main && grade.verdict === 'wrong' && !accepted">
          <dt>왜</dt>
          <dd>{{ main.why }}</dd>
          <template v-if="main.example">
            <dt>예문</dt>
            <dd class="en">{{ main.example }}</dd>
          </template>
        </template>
      </dl>

      <p v-if="grade.verdict === 'near' && !accepted" class="muted small">
        철자나 낱말만 다르다. 문법 오답으로 세지 않는다.
      </p>
      <p v-if="grade.verdict === 'wrong' && otherFixes > 0 && !accepted" class="muted small">
        다른 고친 자리는 바른 답에 표시해 두었다.
      </p>

      <div class="actions">
        <button class="primary" @click="emit('next')">다음 <kbd>Enter</kbd></button>
        <button v-if="grade.verdict !== 'correct' && !accepted" class="ghost" @click="accept">내 답도 맞다</button>
      </div>
      <p v-if="grade.verdict === 'wrong' && !accepted" class="muted small">
        지금은 기준 정답과 낱말을 맞춰 보는 채점이다. 뜻과 문법이 맞는 다른 표현이면 "내 답도 맞다"를 누른다.
      </p>
    </template>

    <p v-if="error" class="notice bad">{{ error }}</p>
  </div>
</template>
