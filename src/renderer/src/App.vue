<script setup lang="ts">
import { refreshAi } from './ai'
import { onMounted, ref, watch } from 'vue'
import { data, device, start, user } from './state'
import LoginView from './views/LoginView.vue'
import MapView from './views/MapView.vue'
import SentencesView from './views/SentencesView.vue'
import SessionView from './views/SessionView.vue'
import SettingsView from './views/SettingsView.vue'
import TodayView from './views/TodayView.vue'

type View = 'today' | 'session' | 'map' | 'sentences' | 'settings'
const view = ref<View>('today')

// AI를 쓸 수 있는지 먼저 알아 둔다. 기록이 열리면 밀린 채점을 다시 하기 때문이다.
onMounted(async () => {
  await refreshAi().catch(() => undefined)
  start()
})
// 로그아웃하면 첫 화면으로 돌아간다.
watch(user, (u) => {
  if (!u) view.value = 'today'
})
</script>

<template>
  <div class="shell">
    <p v-if="user === undefined" class="muted">불러오는 중…</p>

    <LoginView v-else-if="user === null || !device" />

    <template v-else>
      <header v-if="view !== 'session'" class="top">
        <span class="brand">AI-Teacher</span>
        <span v-if="data.pending > 0" class="sync" title="인터넷에 연결되면 올라간다">
          이 기기에만 있는 기록 {{ data.pending }}개
        </span>
        <nav>
          <button :class="{ on: view === 'today' }" @click="view = 'today'">오늘</button>
          <button :class="{ on: view === 'map' }" @click="view = 'map'">지도</button>
          <button :class="{ on: view === 'sentences' }" @click="view = 'sentences'">문장</button>
          <button :class="{ on: view === 'settings' }" @click="view = 'settings'">설정</button>
        </nav>
      </header>

      <main>
        <p v-if="data.error" class="notice bad">{{ data.error }}</p>
        <SettingsView v-if="view === 'settings'" />
        <p v-else-if="!data.loaded" class="muted">기록을 불러오는 중…</p>
        <TodayView v-else-if="view === 'today'" @start="view = 'session'" @map="view = 'map'" />
        <MapView v-else-if="view === 'map'" />
        <SessionView v-else-if="view === 'session'" @close="view = 'today'" />
        <SentencesView v-else />
      </main>
    </template>
  </div>
</template>
