<script setup lang="ts">
// 공부한 문장 목록. 한국어만 보이고, 펼치면 영어·발음·듣기·메모가 나온다.
import { computed, ref } from 'vue'
import { skillInfo } from '../../../core/curriculum'
import { speak } from '../speech'
import { data } from '../state'

const chapter = ref<number | null>(null)
const open = ref<string | null>(null)

const chapters = computed(() => [...new Set(data.sentences.map((s) => s.chapter))].sort((a, b) => a - b))
const list = computed(() =>
  chapter.value === null ? data.sentences : data.sentences.filter((s) => s.chapter === chapter.value)
)

function toggle(id: string): void {
  open.value = open.value === id ? null : id
}
</script>

<template>
  <section class="sentences">
    <h1>문장 <span class="muted">{{ list.length }}</span></h1>
    <p class="muted">한국어를 보고 영어를 먼저 떠올린 다음 펼친다.</p>

    <div class="filter">
      <button :class="{ on: chapter === null }" @click="chapter = null">전체</button>
      <button v-for="c in chapters" :key="c" :class="{ on: chapter === c }" @click="chapter = c">{{ c }}장</button>
    </div>

    <ul class="rows">
      <li v-for="s in list" :key="s.id" :class="{ open: open === s.id }">
        <button class="row" :aria-expanded="open === s.id" @click="toggle(s.id)">
          <span class="ko">{{ s.ko }}</span>
          <span class="muted small">{{ s.chapter }}장</span>
        </button>
        <div v-if="open === s.id" class="detail">
          <p class="en">{{ s.en }}</p>
          <p v-if="s.ipa" class="ipa">{{ s.ipa }}</p>
          <div class="listen">
            <button class="ghost small" @click="speak(s.en)">전체</button>
            <button class="ghost small" @click="speak(s.en, 0.6)">천천히</button>
            <button class="ghost small" @click="speak(`${s.subject} ${s.verb}`)">뼈대만</button>
          </div>
          <p class="small"><span class="muted">뼈대</span> {{ s.subject }} {{ s.verb }}</p>
          <p class="chips">
            <span v-for="id in s.skills" :key="id" class="chip">{{ skillInfo(id).label }}</span>
          </p>
          <p v-if="s.note" class="note">{{ s.note }}</p>
        </div>
      </li>
    </ul>
  </section>
</template>
