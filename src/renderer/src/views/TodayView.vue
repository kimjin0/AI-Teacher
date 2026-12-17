<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { CHAPTERS, chapterOf } from '../../../core/curriculum'
import { ai } from '../ai'
import { drillDue } from '../../../core/drill'
import {
  beforeAfter, contentLine, gateLine, lengthLine, nextUpLine, ownedSentences, passStreak, predictionLine, predictionTrend, sessionCount, todayFocus
} from '../../../core/goals'
import { PAST_CHAPTERS } from '../../../core/seed'
import { fromInput, isComposing } from '../keys'
import { allSessions, data, limit, progress, reports } from '../state'

const emit = defineEmits<{ start: []; map: [] }>()

const chapter = computed(() => chapterOf(progress.value.chapter))
const focus = computed(() => todayFocus(reports.value))
const evidence = computed(() => data.attempts.filter((a) => a.mode === 'build').length)
const streak = computed(() => passStreak(allSessions.value, data.attempts))
const trend = computed(() => predictionTrend(allSessions.value, data.attempts))
const thenNow = computed(() => beforeAfter(data.attempts, data.sentences).slice(0, 3))
const withDrill = computed(() => drillDue(allSessions.value))
const shortOfContent = computed(() => contentLine(allSessions.value, data.attempts, progress.value))

const path = computed(() => {
  const took = new Map<number, number>()
  for (const p of [...PAST_CHAPTERS, ...progress.value.passed]) took.set(p.chapter, p.sessions)
  return CHAPTERS.map((c) => ({
    id: c.id,
    title: c.title,
    state: c.id < progress.value.chapter || progress.value.finished ? 'done' : c.id === progress.value.chapter ? 'now' : 'later',
    sessions: took.get(c.id)
  }))
})

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.repeat || isComposing(e) || fromInput(e)) return
  if (e.target instanceof HTMLButtonElement) return
  emit('start')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <section class="today">
    <p class="eyebrow">{{ chapter.stage }} · {{ chapter.id }}장</p>
    <h1>{{ chapter.title }}</h1>
    <p class="goal">{{ chapter.goal }}</p>

    <div class="card next">
      <p class="label">오늘 할 것</p>
      <template v-if="focus.length">
        <p v-for="f in focus" :key="f.id" class="line">
          {{ f.label }} <span class="chip state">{{ f.state }}</span>
          <span class="why">{{ f.evidence }}</span>
        </p>
      </template>
      <p v-else-if="evidence === 0" class="line">
        아직 근거가 없다. <span class="why">회차를 하면 무엇을 알고 무엇에 약한지 쌓인다</span>
      </p>
      <p v-else class="line">급한 기술이 없다. <span class="why">{{ chapter.id }}장의 문장으로 간다</span></p>
      <p class="muted">{{ nextUpLine(progress, limit.limit) }}<template v-if="withDrill">. 분해 2문항 먼저</template></p>
      <div class="actions">
        <button class="primary" @click="emit('start')">회차 시작 <kbd>Enter</kbd></button>
        <button class="ghost" @click="emit('map')">지도에서 근거 보기</button>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <p class="label">다음 관문</p>
        <p>{{ gateLine(progress) }}</p>
        <p v-if="shortOfContent" class="muted">{{ shortOfContent }}<template v-if="!ai.hasKey"> 새 장의 문장은 AI가 만든다. 설정에서 API 키를 넣으면 만들어진다.</template></p>
        <p v-if="!limit.atLongest">{{ lengthLine(limit.limit) }}</p>
        <p v-else>문장 길이는 지금 있는 가장 긴 문장({{ limit.limit }}단어)까지 올라왔다.</p>
      </div>
      <div class="card">
        <p class="label">지금까지</p>
        <p>끝낸 회차 <strong>{{ sessionCount(allSessions) }}</strong> (이 장 {{ progress.sessionsInChapter }})</p>
        <p>내 것이 된 문장 <strong>{{ ownedSentences(data.attempts) }}</strong></p>
        <p>문장 길이 <strong>{{ limit.limit }}단어</strong></p>
        <p v-if="streak > 0">통과 기준을 넘은 회차 <strong>{{ streak }}</strong>번 연속</p>
        <p v-if="trend.length">{{ predictionLine(trend) }}</p>
      </div>
    </div>

    <div v-if="thenNow.length" class="card">
      <p class="label">전과 지금</p>
      <dl v-for="p in thenNow" :key="p.sentenceId" class="then-now">
        <dt>{{ p.ko }}</dt>
        <dd class="en"><span class="miss">{{ p.before }}</span> <span class="muted">→</span> <span class="fix">{{ p.after }}</span></dd>
      </dl>
    </div>

    <div class="card">
      <p class="label">지나온 길</p>
      <ol class="path">
        <li v-for="c in path" :key="c.id" :class="c.state">
          <span class="num">{{ c.id }}</span>
          <span class="title">{{ c.title }}</span>
          <span v-if="c.sessions" class="took">{{ c.sessions }}회차</span>
          <span v-else-if="c.state === 'now'" class="took">지금</span>
        </li>
      </ol>
    </div>
  </section>
</template>
