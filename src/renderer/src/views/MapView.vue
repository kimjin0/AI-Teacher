<script setup lang="ts">
// 지도 (GUIDE 5장, 10장). 기술마다 상태를 색으로 보여주고, 누르면 근거(최근 10번의 기회와 실제 내 답)가 나온다.
import { computed, ref } from 'vue'
import { skillInfo } from '../../../core/curriculum'
import { STATE_LABEL, type SkillReport, type SkillState } from '../../../core/skills'
import { SKILL_IDS, type Confidence, type SkillId } from '../../../core/types'
import { data, progress, reports } from '../state'

const ORDER: SkillState[] = ['illusion', 'unknown', 'shaky', 'know', 'insufficient']
const SAYS: Record<SkillState, string> = {
  illusion: '안다고 생각하지만 틀리고 있다',
  unknown: '설명부터 다시',
  shaky: '오늘 할 것',
  know: '그만 연습해도 된다',
  insufficient: '아직 모른다. 더 봐야 한다'
}
const CONFIDENCE: Record<Confidence, string> = { sure: '확실', unsure: '애매', guess: '찍음' }

const open = ref<SkillId | null>(null)

const groups = computed(() =>
  ORDER.map((state) => ({
    state,
    // 아직 가지 않은 장의 기술은 기회가 생기기 전까지 보여주지 않는다.
    skills: SKILL_IDS.filter((id) => reports.value[id].recent.length > 0 || skillInfo(id).chapter <= progress.value.chapter)
      .map((id) => reports.value[id])
      .filter((r) => r.state === state)
  })).filter((g) => g.skills.length > 0)
)

const sentences = computed(() => new Map(data.sentences.map((s) => [s.id, s])))

function summary(r: SkillReport): string {
  if (r.recent.length === 0) return '아직 기회가 없었다'
  return `최근 ${r.recent.length}번 중 ${r.correct}번 맞혔다`
}

function detail(r: SkillReport) {
  return [...r.recent].reverse().map((o) => ({
    key: o.attemptId,
    ok: o.ok,
    answer: o.answer,
    expected: sentences.value.get(o.sentenceId)?.en ?? '',
    confidence: o.confidence ? CONFIDENCE[o.confidence] : '',
    date: o.at.slice(5, 10).replace('-', '/')
  }))
}

function toggle(id: SkillId): void {
  open.value = open.value === id ? null : id
}
</script>

<template>
  <section class="map">
    <h1>지도</h1>
    <p class="muted">기술마다 최근 10번의 기회를 본다. 누르면 그때의 내 답이 나온다.</p>

    <div v-for="g in groups" :key="g.state" class="group">
      <h2>
        <span :class="['dot', g.state]" /> {{ STATE_LABEL[g.state] }}
        <span class="muted">{{ SAYS[g.state] }}</span>
      </h2>
      <ul class="skills">
        <li v-for="r in g.skills" :key="r.id" :class="['skill', g.state, { open: open === r.id }]">
          <button class="row" :aria-expanded="open === r.id" @click="toggle(r.id)">
            <span class="name">{{ skillInfo(r.id).label }}</span>
            <span class="marks" aria-hidden="true">
              <i v-for="o in r.recent" :key="o.attemptId" :class="[o.ok ? 'ok' : 'no', { sure: o.confidence === 'sure' }]" />
            </span>
            <span class="muted small">{{ summary(r) }}</span>
          </button>
          <div v-if="open === r.id" class="detail">
            <p class="small">{{ skillInfo(r.id).why }}</p>
            <p v-if="r.state === 'illusion'" class="small">확실하다고 한 답이 {{ r.sureWrong }}번 틀렸다.</p>
            <p v-if="r.recent.length === 0" class="muted small">이 기술을 요구하는 문장을 아직 풀지 않았다.</p>
            <table v-else class="evidence">
              <tbody>
                <tr v-for="e in detail(r)" :key="e.key" :class="e.ok ? 'ok' : 'no'">
                  <td class="mark">{{ e.ok ? '○' : '✕' }}</td>
                  <td>
                    <span class="en">{{ e.answer }}</span>
                    <span v-if="!e.ok && e.expected" class="expected en">{{ e.expected }}</span>
                  </td>
                  <td class="muted small">{{ e.confidence }}</td>
                  <td class="muted small">{{ e.date }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </li>
      </ul>
    </div>

    <p class="muted small legend">
      <i class="ok sure" /> 맞음 <i class="no sure" /> 틀림 <i class="ok" /> 흐린 칸은 "확실"이라고 하지 않은 답
    </p>
  </section>
</template>
