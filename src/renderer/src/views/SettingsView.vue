<script setup lang="ts">
import { ref } from 'vue'
import { data, device, logOut, setDevice, user } from '../state'

const name = ref(device.value)
const saved = ref(false)

function saveName(): void {
  if (!name.value.trim()) return
  setDevice(name.value)
  saved.value = true
}
</script>

<template>
  <section class="settings">
    <h1>설정</h1>

    <div class="card">
      <p class="label">계정</p>
      <p>{{ user?.email }}</p>
      <p v-if="data.pending > 0" class="muted small">
        이 기기에만 있는 기록이 {{ data.pending }}개 있다. 인터넷에 연결되면 올라간다. 그 전에 로그아웃하면 올라가지 않을 수 있다.
      </p>
      <p v-else class="muted small">기록이 모두 서버에 올라가 있다.</p>
      <button class="ghost" @click="logOut">로그아웃</button>
    </div>

    <div class="card">
      <label class="field">
        <span class="label">이 기기의 이름</span>
        <input v-model="name" type="text" spellcheck="false" autocomplete="off" maxlength="20" @input="saved = false" />
      </label>
      <p class="muted small">기록에 어느 노트북에서 했는지 남긴다. 앞으로 하는 기록부터 적용된다.</p>
      <button class="ghost" @click="saveName">{{ saved ? '저장했다' : '저장' }}</button>
    </div>
  </section>
</template>
