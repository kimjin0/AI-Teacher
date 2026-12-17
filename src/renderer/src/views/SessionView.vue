<script setup lang="ts">
// 회차 하나. 조립 10문장 → 말하기 10문장 → 끝. 한 번에 한 문장만 보여준다.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { chapterOf, skillInfo } from '../../../core/curriculum'
import { gateLine, nextUpLine } from '../../../core/goals'
import { planSession, type PlanItem } from '../../../core/plan'
import { grammarOk } from '../../../core/progress'
import { judgeSkills, needsWork, STATE_LABEL } from '../../../core/skills'
import { SCHEMA, SKILL_IDS, type Session } from '../../../core/types'
import BuildCard from '../components/BuildCard.vue'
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

const plan = planSession({
  sentences: data.sentences,
  attempts: data.attempts,
  reports: reports.value,
  chapter,
  wordLimit: wordLimitAtStart,
  seed: Date.now()
})
const items: PlanItem[] = plan.items

type Phase = 'build' | 'speak' | 'end'
const phase = ref<Phase>(items.length ? 'build' : 'end')
const index = ref(0)
const saveError = ref('')
const saved = ref(false)

const mine = computed(() => data.attempts.filter((a) => a.sessionId === sessionId))
const score = (mode: 'build' | 'speak') => {
  const list = mine.value.filter((a) => a.mode === mode)
  return { ok: list.filter(grammarOk).length, total: list.length }
}
const build = computed(() => score('build'))
const speak = computed(() => score('speak'))

const changes = computed(() => {
  const after = judgeSkills(data.attempts)
  // 손볼 것이 생겼거나, 손보던 것이 풀렸거나, 안다가 된 변화만 알린다.
  const worth = (id: (typeof SKILL_IDS)[number]): boolean =>
    before[id].state !== after[id].state &&
    (needsWork(before[id]) || needsWork(after[id]) || after[id].state === 'know' || before[id].state === 'know')
  return SKILL_IDS.filter(worth).map((id) => ({
    id,
    label: skillInfo(id).label,
    from: STATE_LABEL[before[id].state],
    to: STATE_LABEL[after[id].state]
  }))
})

const passedChapter = computed(
  () => progress.value.chapter > chapter || progress.value.finished || (progress.value.waiting && !wasWaiting)
)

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
    predicted: null,
    build: build.value,
    speak: speak.value,
    drill: null
  }
  try {
    await saveSession(session)
    saved.value = true
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : String(err)
  }
  phase.value = 'end'
}

function next(): void {
  if (index.value + 1 < items.length) {
    index.value++
    return
  }
  index.value = 0
  if (phase.value === 'build') phase.value = 'speak'
  else void finish()
}

function quit(): void {
  stopSpeaking()
  emit('close')
}

function onKey(e: KeyboardEvent): void {
  if (phase.value !== 'end' || e.key !== 'Enter' || e.repeat || isComposing(e) || fromInput(e)) return
  quit()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <section class="session">
    <header class="bar">
      <span class="eyebrow">{{ chapter }}장 · {{ chapterOf(chapter).title }}</span>
      <span v-if="phase !== 'end'" class="count">
        {{ phase === 'build' ? '조립' : '말하기' }} {{ index + 1 }} / {{ items.length }}
      </span>
      <button v-if="phase !== 'end'" class="ghost" @click="quit">그만하기</button>
    </header>

    <div v-if="phase !== 'end'" class="track" aria-hidden="true">
      <span
        v-for="(_, i) in items"
        :key="i"
        :class="{ done: i < index, now: i === index }"
      />
    </div>

    <BuildCard
      v-if="phase === 'build'"
      :key="`b${index}`"
      :item="items[index]!"
      :chapter="chapter"
      :session-id="sessionId"
      @next="next"
    />

    <SpeakCard
      v-else-if="phase === 'speak'"
      :key="`s${index}`"
      :sentence="items[index]!.sentence"
      :chapter="chapter"
      :session-id="sessionId"
      @next="next"
    />

    <div v-else class="end">
      <h1>회차 끝</h1>
      <p v-if="items.length === 0" class="notice">낼 문장이 없다.</p>
      <p v-if="saveError" class="notice bad">회차 기록을 저장하지 못했다. {{ saveError }}</p>

      <div class="grid">
        <div class="card score">
          <p class="label">조립</p>
          <p class="big">{{ build.ok }}<span> / {{ build.total }}</span></p>
        </div>
        <div class="card score">
          <p class="label">말하기</p>
          <p class="big">{{ speak.ok }}<span> / {{ speak.total }}</span></p>
        </div>
      </div>

      <div v-if="passedChapter" class="card pass">
        <p class="label">관문</p>
        <p class="line">{{ chapter }}장 통과 기준을 넘었다.</p>
      </div>

      <div class="card">
        <p class="label">다음 관문</p>
        <p>{{ gateLine(progress) }}</p>
        <p v-if="limit.lastChange > 0">문장 길이가 {{ limit.limit }}단어로 올라갔다.</p>
        <p v-else-if="limit.lastChange < 0">문장 길이를 {{ limit.limit }}단어로 줄였다. 짧은 문장으로 다시 다진다.</p>
        <p v-else>문장 길이는 {{ limit.limit }}단어 그대로다.</p>
      </div>

      <div v-if="changes.length" class="card">
        <p class="label">바뀐 기술 상태</p>
        <ul class="changes">
          <li v-for="c in changes" :key="c.id">
            {{ c.label }} <span class="muted">{{ c.from }} → </span><strong>{{ c.to }}</strong>
          </li>
        </ul>
      </div>

      <div class="card next">
        <p class="label">다음에 할 것</p>
        <p class="line">{{ nextUpLine(progress, limit.limit) }}</p>
      </div>

      <button class="primary" @click="quit">오늘 화면으로 <kbd>Enter</kbd></button>
    </div>
  </section>
</template>
