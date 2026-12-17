<script setup lang="ts">
// 로그인. 계정은 Firebase 콘솔에서 만든다. 여기에는 가입이 없다.
import { nextTick, onMounted, ref } from 'vue'
import { signIn } from '../../../data/firebase'
import { isComposing } from '../keys'
import { device, setDevice, user } from '../state'

const email = ref('')
const password = ref('')
const name = ref(device.value)
const error = ref('')
const busy = ref(false)
const first = ref<HTMLInputElement>()

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  if (!name.value.trim()) {
    error.value = '이 기기의 이름을 적는다.'
    return
  }
  if (user.value) {
    setDevice(name.value)
    return
  }
  if (!email.value.trim() || !password.value) {
    error.value = '이메일과 비밀번호를 적는다.'
    return
  }
  busy.value = true
  try {
    await signIn(email.value.trim(), password.value)
    setDevice(name.value)
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || isComposing(e) || e.repeat) return
  e.preventDefault()
  void submit()
}

onMounted(() => void nextTick(() => first.value?.focus()))
</script>

<template>
  <section class="login">
    <h1>AI-Teacher</h1>
    <p class="muted">두 노트북에서 이어서 공부하려면 같은 계정으로 로그인한다.</p>

    <form class="card" @submit.prevent="submit" @keydown="onKey">
      <template v-if="!user">
        <label class="field">
          <span class="label">이메일</span>
          <input ref="first" v-model="email" type="email" autocomplete="username" spellcheck="false" />
        </label>
        <label class="field">
          <span class="label">비밀번호</span>
          <input v-model="password" type="password" autocomplete="current-password" />
        </label>
      </template>
      <label class="field">
        <span class="label">이 기기의 이름 (예: home, work)</span>
        <input v-model="name" type="text" spellcheck="false" autocomplete="off" maxlength="20" />
      </label>
      <p v-if="error" class="notice bad">{{ error }}</p>
      <button class="primary" type="submit" :disabled="busy">{{ user ? '시작' : '로그인' }} <kbd>Enter</kbd></button>
    </form>
  </section>
</template>
