<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MODELS, type AiFailure, type AiUsage, type ModelId } from '../../../ai/schemas'
import { ai, aiUsage, clearAiKey, setAiKey, setAiModel } from '../ai'
import { data, device, logOut, regradePending, setDevice, user } from '../state'
import { canSpeak, setRate, setVoice, speak, speech } from '../speech'

const SAMPLE = 'The book on the table belongs to my sister.'

const name = ref(device.value)
const saved = ref(false)

function saveName(): void {
  if (!name.value.trim()) return
  setDevice(name.value)
  saved.value = true
}

// ── AI ───────────────────────────────────────────────────
// 키는 메인 프로세스로 한 번 넘기고 화면에는 남기지 않는다. 다시 읽을 수 없고, 있는지만 안다.

const KEY_ERROR: Record<AiFailure, string> = {
  auth: '키가 맞지 않는다. Console에서 만든 키를 통째로 붙여 넣었는지 확인한다.',
  rate: '지금은 요청이 많아 확인하지 못했다. 잠시 뒤에 다시 한다.',
  offline: '인터넷에 연결되지 않았다.',
  'no-key': '키가 없다.',
  refusal: '키를 확인하지 못했다.',
  'bad-output': '키를 확인하지 못했다.',
  error: '키를 저장하지 못했다. 이 키로 고른 모델을 쓸 수 있는지 확인한다.'
}
const PROBLEM: Partial<Record<AiFailure, string>> = {
  auth: '마지막 호출에서 키가 거절됐다. 키를 다시 넣는다.',
  rate: '마지막 호출이 사용 한도에 걸렸다. Console에서 한도를 확인한다.',
  offline: '마지막 호출 때 Claude에 연결되지 않았다. 그동안의 답은 규칙으로 채점했고, 연결되면 다시 채점한다.'
}

const key = ref('')
const keyError = ref('')
const busy = ref(false)
const usage = ref<AiUsage | null>(null)

async function saveKey(): Promise<void> {
  if (!key.value.trim() || busy.value) return
  busy.value = true
  keyError.value = ''
  const failed = await setAiKey(key.value)
  key.value = ''
  busy.value = false
  if (failed) keyError.value = KEY_ERROR[failed]
  else void regradePending()
}

async function removeKey(): Promise<void> {
  await clearAiKey()
}

function pickModel(e: Event): void {
  void setAiModel((e.target as HTMLSelectElement).value as ModelId)
}

const waiting = (): number => data.attempts.filter((a) => a.pendingRegrade && a.mode === 'build' && !a.overridden).length

onMounted(async () => {
  usage.value = await aiUsage().catch(() => null)
})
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

    <div v-if="canSpeak" class="card">
      <p class="label">듣기 목소리</p>
      <label class="field">
        <span class="muted small">목소리</span>
        <select :value="speech.chosen" @change="setVoice(($event.target as HTMLSelectElement).value)">
          <option value="">알아서 고르기 ({{ speech.voices[0]?.name ?? '없음' }})</option>
          <option v-for="v in speech.voices" :key="v.name" :value="v.name">
            {{ v.name }} · {{ v.lang }}{{ v.better ? ' · 자연스러운 목소리' : '' }}
          </option>
        </select>
      </label>
      <label class="field">
        <span class="muted small">속도 {{ speech.rate.toFixed(2) }}</span>
        <input type="range" min="0.6" max="1.3" step="0.05" :value="speech.rate" @input="setRate(Number(($event.target as HTMLInputElement).value))" />
      </label>
      <div class="actions">
        <button class="ghost" @click="speak(SAMPLE)">들어 보기</button>
        <button class="ghost" @click="speak(SAMPLE, 0.6)">천천히</button>
      </div>
      <p class="muted small">
        이 기기에 깔린 영어 목소리다. 더 자연스러운 목소리는 macOS의 시스템 설정 → 손쉬운 사용 → 말하기 내용 → 시스템 음성 → 음성 관리에서
        영어의 "고급" 또는 "프리미엄" 목소리를 내려받으면 여기에 나온다. 앱을 다시 켜야 보인다.
      </p>
    </div>

    <div class="card">
      <p class="label">AI 채점 (Claude API)</p>
      <p v-if="ai.hasKey">이 기기에 API 키가 저장돼 있다.</p>
      <p v-else>API 키가 없다. 지금은 기준 정답과 낱말을 맞춰 보는 규칙 채점만 한다.</p>
      <p v-if="ai.hasKey && ai.problem && PROBLEM[ai.problem]" class="notice warn small">{{ PROBLEM[ai.problem] }}</p>
      <p v-if="ai.hasKey && waiting() > 0" class="muted small">나중에 채점하기로 한 답이 {{ waiting() }}개 있다. 연결되면 다시 채점한다.</p>

      <p v-if="!ai.canEncrypt" class="notice bad">이 기기에서는 키를 암호화해 둘 수 없어 저장하지 않는다.</p>
      <template v-else>
        <label class="field">
          <span class="label">{{ ai.hasKey ? '키 바꾸기' : 'API 키' }}</span>
          <input
            v-model="key"
            type="password"
            spellcheck="false"
            autocomplete="off"
            placeholder="sk-ant-…"
            @keydown.enter.stop="saveKey"
          />
        </label>
        <p class="muted small">
          Claude Console에서 만든 키를 넣는다. 키는 암호화해 이 기기에만 두고, 서버에 올리거나 화면에 다시 보여주지 않는다. Claude
          구독과 API 요금은 따로다. Console에서 사용 한도를 걸어 둔다.
        </p>
        <div class="actions">
          <button class="ghost" :disabled="busy || !key.trim()" @click="saveKey">{{ busy ? '확인하는 중…' : '키 저장' }}</button>
          <button v-if="ai.hasKey" class="ghost" @click="removeKey">키 지우기</button>
        </div>
        <p v-if="keyError" class="notice bad">{{ keyError }}</p>
      </template>

      <label class="field">
        <span class="label">모델</span>
        <select :value="ai.model" @change="pickModel">
          <option v-for="m in MODELS" :key="m.id" :value="m.id">
            {{ m.label }} · 100만 토큰당 입력 ${{ m.input }} / 출력 ${{ m.output }}
          </option>
        </select>
      </label>

      <template v-if="usage">
        <p class="label">이번 달 사용량 (이 기기)</p>
        <p v-if="usage.calls === 0" class="muted">아직 호출이 없다.</p>
        <p v-else>
          호출 {{ usage.calls }}번 · 입력 {{ usage.inputTokens.toLocaleString() }} 토큰 · 출력
          {{ usage.outputTokens.toLocaleString() }} 토큰 · 약 ${{ usage.dollars.toFixed(2) }}
        </p>
        <p class="muted small">금액은 토큰 수에 위 가격을 곱한 어림이다. 실제 청구액은 Console에서 본다.</p>
      </template>
    </div>
  </section>
</template>
