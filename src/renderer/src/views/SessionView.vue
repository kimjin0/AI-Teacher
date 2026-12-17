<script setup lang="ts">
// 회차 하나 (GUIDE 6장).
// 시작(오늘 할 것 · 예측) → 조립 10문장(도중에 짝 대조가 끼어들 수 있다) → 말하기 → 끝.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { makeContrast, skillNeedingContrast, type ContrastItem } from '../../../core/contrast'
import { chapterOf, skillInfo } from '../../../core/curriculum'
import { gateLine, nextUpLine, selfCauseScore, todayFocus } from '../../../core/goals'
import { planSession, type PlanItem } from '../../../core/plan'
import { grammarOk } from '../../../core/progress'
import { judgeSkills, needsWork, STATE_LABEL } from '../../../core/skills'
import { SCHEMA, SKILL_IDS, type Session, type SkillId } from '../../../core/types'
import BuildCard from '../components/BuildCard.vue'
import ContrastCard from '../components/ContrastCard.vue'
import SpeakCard from '../components/SpeakCard.vue'
import { fromInput, isComposing } from '../keys'
import { stopSpeaking } from '../speech'
import { data, deviceName, limit, progress, reports, saveSession } from '../state'

const emit = defineEmits<{ close: [] }>()

// 회차를 시작한 때의 장과 길이로 끝까지 간다.
const sessionId = crypto.randomUUID()
const startedAt = new Date().toISOString()
const chapter = progress.value.chapter
const wordLimitAtStart = limit.value.limit
const before = judgeSkills(data.attempts)
const wasWaiting = progress.value.waiting
const focus = todayFocus(reports.value)

const plan = planSession({
  sentences: data.sentences,
  attempts: data.attempts,
  reports: reports.value,
  chapter,
  wordLimit: wordLimitAtStart,
  seed: Date.now()
})
const items: PlanItem[] = plan.items
const slots = {
  urgent: items.filter((i) => i.slot === 'urgent').length,
  chapter: items.filter((i) => i.slot === 'chapter').length,
  recheck: items.filter((i) => i.slot === 'recheck').length
}
const recheckSkill = items.find((i) => i.slot === 'recheck')?.target ?? null

type Phase = 'intro' | 'build' | 'contrast' | 'speak' | 'end'
const phase = ref<Phase>(items.length ? 'intro' : 'end')
const index = ref(0)
const predicted = ref('')
const predictInput = ref<HTMLInputElement>()
const saveError = ref('')

// 짝 대조
const contrastSkill = ref<SkillId | null>(null)
const contrastItems = ref<ContrastItem[]>([])
const contrastIndex = ref(0)
const contrastDone = new Set<SkillId>()

const mine = computed(() => data.attempts.filter((a) => a.sessionId === sessionId))
const score = (mode: 'build' | 'speak' | 'contrast') => {
  const list = mine.value.filter((a) => a.mode === mode)
  return { ok: list.filter(grammarOk).length, total: list.length }
}
const build = computed(() => score('build'))
const speak = computed(() => score('speak'))
const contrast = computed(() => score('contrast'))
const causes = computed(() => selfCauseScore(mine.value))
const predictedNumber = computed(() => {
  const n = Number(predicted.value)
  return predicted.value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= items.length ? n : null
})

const changes = computed(() => {
  const after = judgeSkills(data.attempts)
  // 손볼 것이 생겼거나, 손보던 것이 풀렸거나, 안다가 된 변화만 알린다.
  const worth = (id: SkillId): boolean =>
    before[id].state !== after[id].state &&
    (needsWork(before[id]) || needsWork(after[id]) || after[id].state === 'know' || before[id].state === 'know')
  return SKILL_IDS.filter(worth).map((id) => ({
    id,
    label: skillInfo(id).label,
    from: STATE_LABEL[before[id].state],
    to: STATE_LABEL[after[id].state],
    // 착각 → 안다가 가장 값진 변화다.
    big: before[id].state === 'illusion' && after[id].state === 'know'
  }))
})

const passedChapter = computed(
  () => progress.value.chapter > chapter || progress.value.finished || (progress.value.waiting && !wasWaiting)
)

function begin(): void {
  if (predictedNumber.value === null) return
  predictInput.value?.blur()
  phase.value = 'build'
}

async function finish(): Promise<void> {
  stopSpeaking()
  const session: Session = {
    schema: SCHEMA,
    id: sessionId,
    startedAt,
    endedAt: new Date().toISOString(),
    device: deviceName(),
    chapter,
    wordLimit: wordLimitAtStart,
    predicted: predictedNumber.value,
    build: build.value,
    speak: speak.value,
    drill: null
  }
  try {
    await saveSession(session)
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : String(err)
  }
  phase.value = 'end'
}

function advance(): void {
  if (index.value + 1 < items.length) {
    index.value++
    phase.value = 'build'
    return
  }
  index.value = 0
  phase.value = 'speak'
}

function nextBuild(): void {
  // 같은 기술에서 세 번 틀렸으면 남은 문장을 멈추고 짝 대조를 끼워 넣는다.
  const skill = skillNeedingContrast(mine.value, contrastDone)
  if (skill) {
    contrastDone.add(skill)
    contrastSkill.value = skill
    contrastItems.value = makeContrast(skill, Date.now())
    contrastIndex.value = 0
    phase.value = 'contrast'
    return
  }
  advance()
}

function nextContrast(): void {
  if (contrastIndex.value + 1 < contrastItems.value.length) {
    contrastIndex.value++
    return
  }
  advance()
}

function nextSpeak(): void {
  if (index.value + 1 < items.length) index.value++
  else void finish()
}

function quit(): void {
  stopSpeaking()
  emit('close')
}

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.repeat || isComposing(e)) return
  if (phase.value === 'intro') {
    e.preventDefault()
    begin()
  } else if (phase.value === 'end' && !fromInput(e)) quit()
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  void nextTick(() => predictInput.value?.focus())
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <section class="session">
    <header class="bar">
      <span class="eyebrow">{{ chapter }}장 · {{ chapterOf(chapter).title }}</span>
      <span v-if="phase === 'build' || phase === 'speak'" class="count">
        {{ phase === 'build' ? '조립' : '말하기' }} {{ index + 1 }} / {{ items.length }}
      </span>
      <span v-else-if="phase === 'contrast'" class="count">
        짝 대조 {{ contrastIndex + 1 }} / {{ contrastItems.length }}
      </span>
      <button v-if="phase !== 'end'" class="ghost" @click="quit">그만하기</button>
    </header>

    <div v-if="phase === 'build' || phase === 'speak' || phase === 'contrast'" class="track" aria-hidden="true">
      <span v-for="(_, i) in items" :key="i" :class="{ done: i < index, now: i === index }" />
    </div>

    <div v-if="phase === 'intro'" class="intro">
      <div class="card">
        <p class="label">오늘 할 것</p>
        <template v-if="focus.length">
          <p v-for="f in focus" :key="f.id" class="line">
            {{ f.label }} <span class="chip state">{{ f.state }}</span>
            <span class="why">{{ f.evidence }}</span>
          </p>
        </template>
        <p v-else class="line">급한 기술이 없다. {{ chapter }}장의 문장으로 간다.</p>
        <ul class="mix">
          <li v-if="slots.urgent">급한 기술 {{ slots.urgent }}문장</li>
          <li v-if="slots.chapter">{{ chapter }}장 {{ slots.chapter }}문장</li>
          <li v-if="slots.recheck && recheckSkill">"안다" 확인 {{ slots.recheck }}문장 ({{ skillInfo(recheckSkill).label }})</li>
          <li>{{ wordLimitAtStart }}단어까지</li>
        </ul>
        <p class="muted small">이번 한국어에는 꾸미는 말(who, that)이 없다. 주어 + 동사를 먼저 쓴다.</p>
      </div>

      <div class="card">
        <label class="field">
          <span class="label">예측: 조립 {{ items.length }}문장 중 몇 개를 맞힐 것 같은가</span>
          <input
            ref="predictInput"
            v-model="predicted"
            class="number"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            maxlength="2"
            :placeholder="`0 ~ ${items.length}`"
          />
        </label>
        <button class="primary" :disabled="predictedNumber === null" @click="begin">시작 <kbd>Enter</kbd></button>
      </div>
    </div>

    <BuildCard
      v-else-if="phase === 'build'"
      :key="`b${index}`"
      :item="items[index]!"
      :chapter="chapter"
      :session-id="sessionId"
      @next="nextBuild"
    />

    <template v-else-if="phase === 'contrast' && contrastSkill">
      <p class="notice">
        <strong>{{ skillInfo(contrastSkill).label }}</strong>에서 세 번 틀렸다. 설명 대신 짝으로 비교해 본다. 끝나면 조립을 이어 간다.
      </p>
      <ContrastCard
        :key="`c${contrastSkill}${contrastIndex}`"
        :item="contrastItems[contrastIndex]!"
        :chapter="chapter"
        :session-id="sessionId"
        @next="nextContrast"
      />
    </template>

    <SpeakCard
      v-else-if="phase === 'speak'"
      :key="`s${index}`"
      :sentence="items[index]!.sentence"
      :chapter="chapter"
      :session-id="sessionId"
      @next="nextSpeak"
    />

    <div v-else class="end">
      <h1>회차 끝</h1>
      <p v-if="items.length === 0" class="notice">낼 문장이 없다.</p>
      <p v-if="saveError" class="notice bad">회차 기록을 저장하지 못했다. {{ saveError }}</p>

      <div class="grid">
        <div class="card score">
          <p class="label">조립</p>
          <p class="big">{{ build.ok }}<span> / {{ build.total }}</span></p>
          <p v-if="predictedNumber !== null" class="muted small">
            예측 {{ predictedNumber }} · 실제 {{ build.ok }}
            <template v-if="predictedNumber === build.ok">. 정확히 맞혔다</template>
            <template v-else-if="predictedNumber < build.ok">. 생각보다 {{ build.ok - predictedNumber }}개 더 맞혔다</template>
            <template v-else>. 생각보다 {{ predictedNumber - build.ok }}개 덜 맞혔다</template>
          </p>
        </div>
        <div class="card score">
          <p class="label">말하기</p>
          <p class="big">{{ speak.ok }}<span> / {{ speak.total }}</span></p>
          <p v-if="contrast.total" class="muted small">짝 대조 {{ contrast.ok }} / {{ contrast.total }}</p>
        </div>
      </div>

      <div v-if="passedChapter" class="card pass">
        <p class="label">관문</p>
        <p class="line">{{ chapter }}장 통과 기준을 넘었다.</p>
      </div>

      <div v-if="changes.length" class="card">
        <p class="label">바뀐 기술 상태</p>
        <ul class="changes">
          <li v-for="c in changes" :key="c.id" :class="{ big: c.big }">
            {{ c.label }} <span class="muted">{{ c.from }} → </span><strong>{{ c.to }}</strong>
          </li>
        </ul>
      </div>

      <div class="card">
        <p class="label">다음 관문</p>
        <p>{{ gateLine(progress) }}</p>
        <p v-if="limit.lastChange > 0">문장 길이가 {{ limit.limit }}단어로 올라갔다.</p>
        <p v-else-if="limit.lastChange < 0">문장 길이를 {{ limit.limit }}단어로 줄였다. 짧은 문장으로 다시 다진다.</p>
        <p v-else>문장 길이는 {{ limit.limit }}단어 그대로다.</p>
        <p v-if="causes.total">틀린 원인을 {{ causes.total }}번 중 {{ causes.hit }}번 맞게 짚었다.</p>
      </div>

      <div class="card next">
        <p class="label">다음에 할 것</p>
        <p class="line">{{ nextUpLine(progress, limit.limit) }}</p>
      </div>

      <button class="primary" @click="quit">오늘 화면으로 <kbd>Enter</kbd></button>
    </div>
  </section>
</template>
