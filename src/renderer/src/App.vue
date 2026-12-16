<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { data, load } from './state'
import SentencesView from './views/SentencesView.vue'
import SessionView from './views/SessionView.vue'
import TodayView from './views/TodayView.vue'

type View = 'today' | 'session' | 'sentences'
const view = ref<View>('today')

onMounted(load)
</script>

<template>
  <div class="shell">
    <header v-if="view !== 'session'" class="top">
      <span class="brand">AI-Teacher</span>
      <nav>
        <button :class="{ on: view === 'today' }" @click="view = 'today'">오늘</button>
        <button :class="{ on: view === 'sentences' }" @click="view = 'sentences'">문장</button>
      </nav>
    </header>

    <main>
      <p v-if="data.error" class="notice bad">기록을 읽지 못했다. {{ data.error }}</p>
      <p v-else-if="!data.loaded" class="muted">불러오는 중…</p>
      <template v-else>
        <TodayView v-if="view === 'today'" @start="view = 'session'" />
        <SessionView v-else-if="view === 'session'" @close="view = 'today'" />
        <SentencesView v-else />
      </template>
    </main>
  </div>
</template>
