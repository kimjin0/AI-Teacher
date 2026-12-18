<script setup lang="ts">
// 조립 한 문장. 뼈대(주어 + 동사) → 전체 문장 → 확신도 → (틀리면 원인 짚기) → 채점·설명.
// 기준 정답과 같으면 AI를 부르지 않는다. 다르면 AI가 채점하고, 안 되면 규칙 채점으로 내려간다.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { CAUSE_LABEL, causeOf, type Cause } from '../../../core/goals'
import { fromRule, type Graded } from '../../../core/ai-check'
import { gradeByRule, skeletonMatches } from '../../../core/grade-rule'
import { sameAnswer } from '../../../core/text'
import type { PlanItem } from '../../../core/plan'
import { SCHEMA, type Attempt, type Confidence } from '../../../core/types'
import { aiAvailable, aiGrade } from '../ai'
import { fromInput, isComposing } from '../keys'
import { speak } from '../speech'
import { acceptAnswer, deviceName, saveAttempt } from '../state'

const props = defineProps<{ item: PlanItem; chapter: number; sessionId: string }>()
const emit = defineEmits<{ next: [] }>()

type Step = 'skeleton' | 'full' | 'confidence' | 'grading' | 'cause' | 'result'
type SelfCause = Cause | 'unknown'

const CONFIDENCE: { key: string; value: Confidence; label: string }[] = [
  { key: '1', value: 'sure', label: '확실' },
  { key: '2', value: 'unsure', label: '애매' },
  { key: '3', value: 'guess', label: '찍음' }
]
const CAUSES: { key: string; value: SelfCause }[] = [
  { key: '1', value: 'word' },
  { key: '2', value: 'order' },
  { key: '3', value: 'verb-form' },
  { key: '4', value: 'unknown' }
]

const CAUSE_SAID: Record<Cause, string> = { word: '단어라고', order: '순서라고', 'verb-form': '동사 모양이라고' }
const CAUSE_IS: Record<Cause, string> = { word: '단어다', order: '순서다', 'verb-form': '동사 모양이다' }

const step = ref<Step>('skeleton')
const skeleton = ref('')
const full = ref('')
const grade = ref<Graded | null>(null)
/** 뒤에서 돌고 있는 채점. 확신도를 받는 동안 끝나 있는 것이 보통이다. */
let grading: Promise<Graded> | null = null
const confidence = ref<Confidence | null>(null)
const selfCause = ref<SelfCause | null>(null)
const attemptId = ref('')
const accepted = ref(false)
const busy = ref(false)
const error = ref('')
const skeletonInput = ref<HTMLInputElement>()
const fullInput = ref<HTMLInputElement>()
const shownAt = performance.now()
let answeredMs = 0
let stepAt = 0

const sentence = computed(() => props.item.sentence)
const skeletonOk = computed(() => skeletonMatches(sentence.value, skeleton.value))
/** 바른 답이 기준 정답과 다른 문장인가 (다른 표현을 받아들였거나, 내 답을 가장 적게 고쳤다) */
const differs = computed(() => grade.value !== null && !sameAnswer(grade.value.corrected, sentence.value.en))
const actual = computed(() => (grade.value?.mainSkill ? causeOf(grade.value.mainSkill) : null))
const otherFixes = computed(() => {
  const g = grade.value
  if (!g) return 0
  return new Set(g.fixes.map((f) => f.skill).filter((s) => s !== g.mainSkill)).size
})
const heading = computed(() => {
  if (accepted.value) return '맞은 것으로 기록했다'
  if (grade.value?.verdict === 'correct') return grade.value.alternative ? '맞았다. 다른 표현도 된다' : '맞았다'
  if (grade.value?.verdict === 'near') return '문법은 맞았다'
  return '다시 보자'
})

function go(next: Step): void {
  step.value = next
  stepAt = performance.now()
}

function toFull(): void {
  if (!skeleton.value.trim()) return
  go('full')
  full.value = ''
  void nextTick(() => fullInput.value?.focus())
}

function submit(): void {
  if (!full.value.trim()) return
  const answer = full.value
  const rule = fromRule(sentence.value, gradeByRule(sentence.value, answer))
  // 기준 정답과 같으면 여기서 끝난다. 다르면 AI에게 묻고, 답이 없으면 규칙 채점을 쓴다.
  grading =
    rule.gradedBy === 'exact' || !aiAvailable()
      ? Promise.resolve(rule)
      : aiGrade(sentence.value, props.chapter, answer).then((r) => r.grade ?? rule)
  answeredMs = Math.round(performance.now() - shownAt)
  fullInput.value?.blur()
  // 채점을 보여주기 전에 확신도를 먼저 받는다.
  go('confidence')
}

async function record(): Promise<void> {
  const g = grade.value
  if (!g || busy.value) return
  busy.value = true
  error.value = ''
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
    confidence: confidence.value,
    selfCause: selfCause.value,
    verdict: g.verdict,
    skills: g.skills,
    gradedBy: g.gradedBy,
    pendingRegrade: g.pendingRegrade,
    overridden: false,
    ms: answeredMs
  }
  try {
    await saveAttempt(attempt)
    attemptId.value = attempt.id
    go('result')
  } catch (err) {
    error.value = `기록을 저장하지 못했다. ${err instanceof Error ? err.message : String(err)}`
    if (step.value === 'grading') go('confidence')
  } finally {
    busy.value = false
  }
}

async function pickConfidence(value: Confidence): Promise<void> {
  if (step.value !== 'confidence' || !grading) return
  confidence.value = value
  go('grading')
  grade.value = await grading
  // 틀린 답이면 설명을 보기 전에 어디서 틀렸는지 먼저 짚는다. 철자만 틀린 답은 묻지 않는다.
  if (grade.value.verdict === 'wrong') go('cause')
  else void record()
}

function pickCause(value: SelfCause): void {
  if (step.value !== 'cause') return
  selfCause.value = value
  void record()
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
  e.stopPropagation()
  action()
}

function onKey(e: KeyboardEvent): void {
  if (e.repeat || isComposing(e) || fromInput(e)) return
  // 앞 단계에서 누른 키가 다음 단계의 답으로 들어가지 않게 잠깐 쉰다.
  if (performance.now() - stepAt < 150) return
  if (step.value === 'confidence') {
    const hit = CONFIDENCE.find((c) => c.key === e.key)
    if (hit) void pickConfidence(hit.value)
  } else if (step.value === 'cause') {
    const hit = CAUSES.find((c) => c.key === e.key)
    if (hit) pickCause(hit.value)
  } else if (step.value === 'result') {
    if (e.key === 'Enter') {
      e.preventDefault()
      emit('next')
    } else if (e.key.toLowerCase() === 'l') speak(sentence.value.en)
    else if (e.key.toLowerCase() === 's') speak(sentence.value.en, 0.6)
  }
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

    <template v-if="step === 'skeleton' || step === 'full'">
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

    <template v-else-if="step === 'confidence'">
      <p class="mine en">{{ full }}</p>
      <p class="label">채점을 보기 전에: 이 답에 얼마나 확신하는가</p>
      <div class="actions">
        <button v-for="c in CONFIDENCE" :key="c.value" class="ghost choice" @click="pickConfidence(c.value)">
          {{ c.label }} <kbd>{{ c.key }}</kbd>
        </button>
      </div>
    </template>

    <template v-else-if="step === 'grading'">
      <p class="mine en">{{ full }}</p>
      <p class="muted">채점하는 중…</p>
    </template>

    <template v-else-if="step === 'cause'">
      <p class="mine en">{{ full }}</p>
      <p class="verdict wrong">틀린 곳이 있다</p>
      <p class="label">설명을 보기 전에: 어디서 틀린 것 같은가</p>
      <div class="actions">
        <button v-for="c in CAUSES" :key="c.value" class="ghost choice" :disabled="busy" @click="pickCause(c.value)">
          {{ CAUSE_LABEL[c.value] }} <kbd>{{ c.key }}</kbd>
        </button>
      </div>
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
          <button class="ghost small" @click="speak(sentence.en, 0.6)">천천히 <kbd>S</kbd></button>
        </dd>
        <template v-if="sentence.ipa">
          <dt>발음</dt>
          <dd class="ipa">{{ sentence.ipa }}</dd>
        </template>
        <template v-if="differs">
          <dt>기준 정답</dt>
          <dd class="en">{{ sentence.en }}</dd>
        </template>
        <template v-if="!skeletonOk">
          <dt>뼈대</dt>
          <dd class="en">
            <span class="miss">{{ skeleton }}</span>
            <span class="muted">→</span>
            <span class="fix">{{ sentence.subject }} {{ sentence.verb }}</span>
          </dd>
        </template>
        <template v-if="grade.verdict === 'wrong' && !accepted">
          <template v-if="selfCause && actual">
            <dt>원인</dt>
            <dd>
              <template v-if="selfCause === actual">{{ CAUSE_LABEL[actual] }}. 맞게 짚었다.</template>
              <template v-else-if="selfCause === 'unknown'">{{ CAUSE_IS[actual] }}.</template>
              <template v-else>{{ CAUSE_SAID[selfCause] }} 짚었지만 {{ CAUSE_IS[actual] }}.</template>
            </dd>
          </template>
          <template v-if="grade.why">
            <dt>왜</dt>
            <dd>{{ grade.why }}</dd>
          </template>
          <template v-if="grade.example">
            <dt>예문</dt>
            <dd class="en">{{ grade.example }}</dd>
          </template>
        </template>
      </dl>

      <p v-if="confidence === 'sure' && grade.verdict === 'wrong' && !accepted" class="notice warn small">
        확실하다고 했는데 틀렸다. 이런 답을 가장 먼저 잡는다.
      </p>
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
      <p v-if="grade.gradedBy === 'rule' && !accepted" class="muted small">
        AI 채점을 쓰지 못해 기준 정답과 낱말을 맞춰 보았다. 연결되면 다시 채점한다. 뜻과 문법이 맞는 다른 표현이면 "내 답도 맞다"를 누른다.
      </p>
    </template>

    <p v-if="error" class="notice bad">{{ error }}</p>
  </div>
</template>
