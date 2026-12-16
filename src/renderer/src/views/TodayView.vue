<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { CHAPTERS, chapterOf } from '../../../core/curriculum'
import { gateLine, lengthLine, nextUpLine, ownedSentences, sessionCount } from '../../../core/goals'
import { PAST_CHAPTERS } from '../../../core/seed'
import { fromInput, isComposing } from '../keys'
import { allSessions, data, limit, progress } from '../state'

const emit = defineEmits<{ start: [] }>()

const chapter = computed(() => chapterOf(progress.value.chapter))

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
      <p class="label">다음에 할 것</p>
      <p class="line">{{ nextUpLine(progress, limit.limit) }}</p>
      <button class="primary" @click="emit('start')">회차 시작 <kbd>Enter</kbd></button>
    </div>

    <div class="grid">
      <div class="card">
        <p class="label">다음 관문</p>
        <p>{{ gateLine(progress) }}</p>
        <p v-if="!limit.atLongest">{{ lengthLine(limit.limit) }}</p>
        <p v-else>문장 길이는 지금 있는 가장 긴 문장({{ limit.limit }}단어)까지 올라왔다.</p>
      </div>
      <div class="card">
        <p class="label">지금까지</p>
        <p>끝낸 회차 <strong>{{ sessionCount(allSessions) }}</strong> (이 장 {{ progress.sessionsInChapter }})</p>
        <p>내 것이 된 문장 <strong>{{ ownedSentences(data.attempts) }}</strong></p>
        <p>문장 길이 <strong>{{ limit.limit }}단어</strong></p>
      </div>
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
