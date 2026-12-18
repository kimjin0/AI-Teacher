<script setup lang="ts">
// 회차 하나 (GUIDE 6장).
// 준비(모자란 문장을 AI가 만든다) → 시작(오늘 할 것 · 예측) → (분해 2문항) → 조립 10문장(도중에 짝 대조가 끼어들 수 있다) → 말하기 → 끝.
// AI를 쓸 수 없으면 있는 문장과 규칙으로 만든 짝 대조만으로 끝까지 간다.
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { canContrast, makeContrast, skillNeedingContrast, type ContrastItem } from '../../../core/contrast'
import { chapterOf, skillInfo } from '../../../core/curriculum'
import { CONTENT_FROM_CHAPTER } from '../../../core/progress'
import { drillDue, drillNeed, drillScore, drillToSentence, pickDrills, type Drill } from '../../../core/drill'
import { beforeAfter, contentLine, gateLine, nextUpLine, predictionLine, predictionTrend, selfCauseScore, todayFocus } from '../../../core/goals'
import { generationNeeds, planSession, type PlanItem } from '../../../core/plan'
import { grammarOk } from '../../../core/progress'
import { judgeSkills, needsWork, STATE_LABEL } from '../../../core/skills'
import { SCHEMA, SKILL_IDS, type Session, type SkillId } from '../../../core/types'
import BuildCard from '../components/BuildCard.vue'
import ContrastCard from '../components/ContrastCard.vue'
import DrillCard from '../components/DrillCard.vue'
import SpeakCard from '../components/SpeakCard.vue'
import { ai, aiAvailable, aiContrast, aiDrills, aiGenerate, aiReview } from '../ai'
import { fromInput, isComposing } from '../keys'
import { stopSpeaking } from '../speech'
import { allSessions, data, deviceName, limit, progress, regradePending, reports, saveDrill, saveSentence, saveSession } from '../state'

const emit = defineEmits<{ close: [] }>()

// 회차를 시작한 때의 장과 길이로 끝까지 간다.
const sessionId = crypto.randomUUID()
const startedAt = new Date().toISOString()
const chapter = progress.value.chapter
const wordLimitAtStart = limit.value.limit
const before = judgeSkills(data.attempts)
const wasWaiting = progress.value.waiting
const focus = todayFocus(reports.value)
// 분해 패스는 직전 회차에 하지 않았을 때만 넣는다. 문항은 준비 단계에서 고른다.
const drillTurn = drillDue(allSessions.value)
const drills = ref<Drill[]>([])
const madeDrills = ref(0)
const drillIndex = ref(0)
/** 분해에서 넘어온 조립 문장의 id */
const drilledId = ref<string | null>(null)

const items = ref<PlanItem[]>([])
/** 5장부터: 이번 회차에 그 장에서 배우는 것이 든 문장 수. 3개가 안 되면 통과 회차로 세지 않는다. */
const ownCount = computed(() => {
  const own = chapterOf(chapter).skills
  if (chapter < CONTENT_FROM_CHAPTER) return null
  return items.value.filter((i) => i.sentence.skills.some((id) => own.includes(id))).length
})
const slots = computed(() => ({
  urgent: items.value.filter((i) => i.slot === 'urgent').length,
  chapter: items.value.filter((i) => i.slot === 'chapter').length,
  recheck: items.value.filter((i) => i.slot === 'recheck').length
}))
const recheckSkill = computed(() => items.value.find((i) => i.slot === 'recheck')?.target ?? null)

type Phase = 'prepare' | 'intro' | 'drill' | 'build' | 'making' | 'contrast' | 'speak' | 'end'
const phase = ref<Phase>('prepare')
const index = ref(0)
/** 이번 회차를 위해 AI가 새로 만든 문장 수 */
const made = ref(0)
const generating = ref(false)
let skipGenerating: (() => void) | null = null
/** 회차 총평. undefined: 쓰는 중, null: 없음 */
const review = ref<string | null | undefined>(null)

/** 낼 문장을 정한다. 급한 기술에 낼 새 문장이 모자라면 먼저 AI에게 만들게 한다. */
async function prepare(): Promise<void> {
  const base = { attempts: data.attempts, reports: reports.value, chapter, wordLimit: wordLimitAtStart }
  const needs = aiAvailable() ? generationNeeds({ ...base, sentences: data.sentences }) : []
  // 풀지 않은 분해 문항이 떨어졌으면 새로 만든다.
  const drillCount = drillTurn && aiAvailable() ? drillNeed(data.drills, data.attempts) : 0
  if (needs.length || drillCount) {
    generating.value = true
    const work = (async () => {
      if (drillCount) {
        for (const d of await aiDrills(drillCount, data.drills)) {
          await saveDrill(d)
          madeDrills.value++
        }
      }
      for (const need of needs) {
        const { accepted } = await aiGenerate({ ...need, chapter, wordLimit: wordLimitAtStart, sentences: data.sentences })
        // 확인을 통과한 문장은 저장해 두고 다음에도 쓴다.
        for (const s of accepted) {
          await saveSentence(s)
          made.value++
        }
      }
    })().catch(() => undefined)
    // 기다리지 않고 건너뛸 수 있다. 그 사이 만들어진 문장은 다음 회차에 쓴다.
    await Promise.race([work, new Promise<void>((resolve) => (skipGenerating = resolve))])
    generating.value = false
  }
  items.value = planSession({ ...base, sentences: data.sentences, seed: Date.now() }).items
  drills.value = drillTurn ? pickDrills(data.drills, data.attempts) : []
  phase.value = items.value.length ? 'intro' : 'end'
  void nextTick(() => predictInput.value?.focus())
}
const predicted = ref('')
const predictInput = ref<HTMLInputElement>()
const saveError = ref('')

// 짝 대조
const contrastSkill = ref<SkillId | null>(null)
const contrastItems = ref<ContrastItem[]>([])
const contrastIndex = ref(0)
const contrastDone = new Set<SkillId>()

const mine = computed(() => data.attempts.filter((a) => a.sessionId === sessionId))
const score = (mode: 'build' | 'speak' | 'contrast') => {
  const list = mine.value.filter((a) => a.mode === mode)
  return { ok: list.filter(grammarOk).length, total: list.length }
}
const build = computed(() => score('build'))
const speak = computed(() => score('speak'))
const contrast = computed(() => score('contrast'))
const drill = computed(() => drillScore(mine.value))
/** 이번 회차에 고친 문장: 예전에 틀렸고 오늘 맞힌 것 */
const fixed = computed(() => beforeAfter(data.attempts, data.sentences).filter((p) => p.sessionId === sessionId).slice(0, 3))
const trend = computed(() => predictionTrend(allSessions.value, data.attempts))
const shortOfContent = computed(() => contentLine(allSessions.value, data.attempts, progress.value))
const causes = computed(() => selfCauseScore(mine.value))
const predictedNumber = computed(() => {
  const n = Number(predicted.value)
  return predicted.value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= items.value.length ? n : null
})

const changes = computed(() => {
  const after = judgeSkills(data.attempts)
  // 손볼 것이 생겼거나, 손보던 것이 풀렸거나, 안다가 된 변화만 알린다.
  const worth = (id: SkillId): boolean =>
    before[id].state !== after[id].state &&
    (needsWork(before[id]) || needsWork(after[id]) || after[id].state === 'know' || before[id].state === 'know')
  return SKILL_IDS.filter(worth).map((id) => ({
    id,
    label: skillInfo(id).label,
    from: STATE_LABEL[before[id].state],
    to: STATE_LABEL[after[id].state],
    // 착각 → 안다가 가장 값진 변화다.
    big: before[id].state === 'illusion' && after[id].state === 'know'
  }))
})

const passedChapter = computed(
  () => progress.value.chapter > chapter || progress.value.finished || (progress.value.waiting && !wasWaiting)
)

function begin(): void {
  if (predictedNumber.value === null) return
  predictInput.value?.blur()
  phase.value = drills.value.length ? 'drill' : 'build'
}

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
    predicted: predictedNumber.value,
    build: build.value,
    speak: speak.value,
    drill: drill.value
  }
  try {
    await saveSession(session)
  } catch (err) {
    saveError.value = err instanceof Error ? err.message : String(err)
  }
  phase.value = 'end'
  void writeReview()
  void regradePending()
}

/** 총평에 넘길 사실. AI는 여기 있는 것만 말할 수 있다. */
function reviewFacts(): string[] {
  const builds = mine.value.filter((a) => a.mode === 'build')
  const facts = [
    `${chapter}장 ${chapterOf(chapter).title}. 문장 길이는 ${wordLimitAtStart}단어까지.`,
    `조립: ${build.value.total}문장 중 ${build.value.ok}문장을 맞혔다.`,
    `말하기: ${speak.value.total}문장 중 ${speak.value.ok}문장이 제한 시간 안에 나왔다.`
  ]
  if (predictedNumber.value !== null) facts.push(`시작할 때 조립 ${predictedNumber.value}문장을 맞힐 것이라고 예측했다.`)
  for (const f of focus) facts.push(`오늘 겨냥한 기술: ${f.label} (${f.state})`)

  const misses = new Map<SkillId, number>()
  for (const a of builds) {
    if (grammarOk(a)) continue
    for (const s of a.skills) if (!s.ok) misses.set(s.id, (misses.get(s.id) ?? 0) + 1)
  }
  for (const [id, n] of misses) facts.push(`틀린 기술: ${skillInfo(id).label} ${n}번`)
  for (const a of builds.filter((x) => !grammarOk(x)).slice(0, 5)) {
    const s = data.sentences.find((x) => x.id === a.sentenceId)
    if (s) facts.push(`틀린 답: "${a.answer}" / 바른 답: "${s.en}"`)
  }
  const sureWrong = builds.filter((a) => a.confidence === 'sure' && !grammarOk(a)).length
  if (sureWrong) facts.push(`확실하다고 했는데 틀린 답이 ${sureWrong}번 있었다.`)
  if (contrast.value.total) facts.push(`짝 대조: ${contrast.value.total}문제 중 ${contrast.value.ok}문제를 맞혔다.`)
  for (const c of changes.value) facts.push(`기술 상태 변화: ${c.label} ${c.from} → ${c.to}`)
  if (causes.value.total) facts.push(`틀린 원인을 ${causes.value.total}번 중 ${causes.value.hit}번 맞게 짚었다.`)
  return facts
}

async function writeReview(): Promise<void> {
  if (!aiAvailable() || build.value.total === 0) return
  review.value = undefined
  review.value = await aiReview(reviewFacts())
}

function advance(): void {
  if (index.value + 1 < items.value.length) {
    index.value++
    phase.value = 'build'
    return
  }
  index.value = 0
  phase.value = 'speak'
}

async function nextBuild(): Promise<void> {
  // 같은 기술에서 세 번 틀렸으면 남은 문장을 멈추고 짝 대조를 끼워 넣는다.
  const skill = skillNeedingContrast(mine.value, contrastDone, aiAvailable())
  if (skill) {
    contrastDone.add(skill)
    let made = makeContrast(skill, Date.now())
    if (!canContrast(skill)) {
      // 규칙으로 만들 수 없는 기술은 AI가 만든다. 못 만들면 짝 대조 없이 이어 간다.
      phase.value = 'making'
      const misses = mine.value
        .filter((a) => a.mode === 'build' && a.skills.some((s) => s.id === skill && !s.ok))
        .map((a) => ({ answer: a.answer, expected: data.sentences.find((s) => s.id === a.sentenceId)?.en ?? '' }))
      made = await aiContrast({ chapter, skill, misses })
    }
    if (made.length) {
      contrastSkill.value = skill
      contrastItems.value = made
      contrastIndex.value = 0
      phase.value = 'contrast'
      return
    }
  }
  advance()
}

function nextContrast(): void {
  if (contrastIndex.value + 1 < contrastItems.value.length) {
    contrastIndex.value++
    return
  }
  advance()
}

async function nextDrill(): Promise<void> {
  if (drillIndex.value + 1 < drills.value.length) {
    drillIndex.value++
    return
  }
  await useDrilled().catch(() => undefined)
  phase.value = 'build'
}

/**
 * 분해에서 맞힌 문장 하나를 이 회차의 조립 문장으로 쓴다 (GUIDE 3장).
 * 지금 장의 범위와 문장 길이 안에 있고, 아직 두 번 조립해 보지 않은 문장일 때만이다.
 */
async function useDrilled(): Promise<void> {
  const solved = new Set(mine.value.filter((a) => a.mode === 'drill' && a.verdict === 'correct').map((a) => a.sentenceId))
  for (const d of drills.value) {
    if (!solved.has(d.id)) continue
    const sentence = drillToSentence(d, chapter, wordLimitAtStart)
    if (!sentence || items.value.some((i) => i.sentence.id === sentence.id)) continue
    if (data.attempts.filter((a) => a.mode === 'build' && a.sentenceId === sentence.id).length >= 2) continue
    // 앞 장의 문장 가운데 맨 뒤의 것과 바꾼다. 급한 기술과 확인 몫은 건드리지 않는다.
    const own = chapterOf(chapter).skills
    const spare = (i: (typeof items.value)[number]): boolean => i.slot === 'chapter' && !i.sentence.skills.some((id) => own.includes(id))
    let at = -1
    items.value.forEach((i, k) => { if (spare(i)) at = k })
    if (at < 0) items.value.forEach((i, k) => { if (i.slot === 'chapter') at = k })
    if (at < 0) return
    if (!data.sentences.some((s) => s.id === sentence.id)) await saveSentence(sentence)
    items.value[at] = { sentence, slot: 'chapter', target: null }
    drilledId.value = sentence.id
    return
  }
}

function nextSpeak(): void {
  if (index.value + 1 < items.value.length) index.value++
  else void finish()
}

function quit(): void {
  stopSpeaking()
  emit('close')
}

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.repeat || isComposing(e)) return
  if (phase.value === 'intro') {
    e.preventDefault()
    begin()
  } else if (phase.value === 'end' && !fromInput(e)) quit()
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  void prepare()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <section class="session">
    <header class="bar">
      <span class="eyebrow">{{ chapter }}장 · {{ chapterOf(chapter).title }}</span>
      <span v-if="phase === 'build' || phase === 'speak'" class="count">
        {{ phase === 'build' ? '조립' : '말하기' }} {{ index + 1 }} / {{ items.length }}
      </span>
      <span v-else-if="phase === 'drill'" class="count">분해 {{ drillIndex + 1 }} / {{ drills.length }}</span>
      <span v-else-if="phase === 'contrast'" class="count">
        짝 대조 {{ contrastIndex + 1 }} / {{ contrastItems.length }}
      </span>
      <button v-if="phase !== 'end'" class="ghost" @click="quit">그만하기</button>
    </header>

    <div v-if="phase === 'build' || phase === 'speak' || phase === 'contrast'" class="track" aria-hidden="true">
      <span v-for="(_, i) in items" :key="i" :class="{ done: i < index, now: i === index }" />
    </div>

    <div v-if="phase === 'prepare'" class="card">
      <template v-if="generating">
        <p class="line">새 문장을 만드는 중…</p>
        <p class="muted small">오늘 할 기술에 낼 새 문장이 모자라 AI가 만들고 있다. 만든 문장은 저장해 두고 다시 쓴다.</p>
        <button class="ghost" @click="skipGenerating?.()">있는 문장으로 시작</button>
      </template>
      <p v-else class="muted">회차를 준비하는 중…</p>
    </div>

    <div v-else-if="phase === 'making'" class="card">
      <p class="line">짝 대조를 만드는 중…</p>
    </div>

    <div v-else-if="phase === 'intro'" class="intro">
      <div class="card">
        <p class="label">오늘 할 것</p>
        <template v-if="focus.length">
          <p v-for="f in focus" :key="f.id" class="line">
            {{ f.label }} <span class="chip state">{{ f.state }}</span>
            <span class="why">{{ f.evidence }}</span>
          </p>
        </template>
        <p v-else class="line">급한 기술이 없다. {{ chapter }}장의 문장으로 간다.</p>
        <ul class="mix">
          <li v-if="drills.length">분해 {{ drills.length }}문항 먼저</li>
          <li v-if="slots.urgent">급한 기술 {{ slots.urgent }}문장</li>
          <li v-if="slots.chapter">{{ chapter }}장까지의 문장 {{ slots.chapter }}개<template v-if="ownCount !== null"> (그중 {{ chapter }}장에서 배우는 것 {{ ownCount }}개)</template></li>
          <li v-if="slots.recheck && recheckSkill">"안다" 확인 {{ slots.recheck }}문장 ({{ skillInfo(recheckSkill).label }})</li>
          <li>{{ wordLimitAtStart }}단어까지</li>
          <li v-if="made">새 문장 {{ made }}개를 만들었다</li>
          <li v-if="madeDrills">새 분해 문항 {{ madeDrills }}개를 만들었다</li>
        </ul>
        <p v-if="chapter < 8" class="muted small">이번 한국어에는 꾸미는 절(who, that)이 없다. 주어 + 동사를 먼저 쓴다.</p>
        <p v-else class="muted small">꾸미는 말이 길어도 주어 + 동사를 먼저 쓴다.</p>
      </div>

      <div class="card">
        <label class="field">
          <span class="label">예측: 조립 {{ items.length }}문장 중 몇 개를 맞힐 것 같은가</span>
          <input
            ref="predictInput"
            v-model="predicted"
            class="number"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            maxlength="2"
            :placeholder="`0 ~ ${items.length}`"
          />
        </label>
        <button class="primary" :disabled="predictedNumber === null" @click="begin">시작 <kbd>Enter</kbd></button>
      </div>
    </div>

    <template v-else-if="phase === 'drill'">
      <p class="notice">영어 문장을 읽고 뼈대를 찾는다. 꾸미는 말을 걷어 내면 주어와 동사가 남는다.</p>
      <DrillCard :key="`d${drillIndex}`" :drill="drills[drillIndex]!" :chapter="chapter" :session-id="sessionId" @next="nextDrill" />
    </template>

    <template v-else-if="phase === 'build'">
      <p v-if="items[index]!.sentence.id === drilledId" class="notice">방금 분해한 문장이다. 이번에는 한국어를 보고 만든다.</p>
      <BuildCard :key="`b${index}`" :item="items[index]!" :chapter="chapter" :session-id="sessionId" @next="nextBuild" />
    </template>

    <template v-else-if="phase === 'contrast' && contrastSkill">
      <p class="notice">
        <strong>{{ skillInfo(contrastSkill).label }}</strong>에서 세 번 틀렸다. 설명 대신 짝으로 비교해 본다. 끝나면 조립을 이어 간다.
      </p>
      <ContrastCard
        :key="`c${contrastSkill}${contrastIndex}`"
        :item="contrastItems[contrastIndex]!"
        :chapter="chapter"
        :session-id="sessionId"
        @next="nextContrast"
      />
    </template>

    <SpeakCard
      v-else-if="phase === 'speak'"
      :key="`s${index}`"
      :sentence="items[index]!.sentence"
      :chapter="chapter"
      :session-id="sessionId"
      @next="nextSpeak"
    />

    <div v-else class="end">
      <h1>회차 끝</h1>
      <p v-if="items.length === 0" class="notice">낼 문장이 없다.</p>
      <p v-if="saveError" class="notice bad">회차 기록을 저장하지 못했다. {{ saveError }}</p>

      <div class="grid">
        <div class="card score">
          <p class="label">조립</p>
          <p class="big">{{ build.ok }}<span> / {{ build.total }}</span></p>
          <p v-if="predictedNumber !== null" class="muted small">
            예측 {{ predictedNumber }} · 실제 {{ build.ok }}
            <template v-if="predictedNumber === build.ok">. 정확히 맞혔다</template>
            <template v-else-if="predictedNumber < build.ok">. 생각보다 {{ build.ok - predictedNumber }}개 더 맞혔다</template>
            <template v-else>. 생각보다 {{ predictedNumber - build.ok }}개 덜 맞혔다</template>
          </p>
        </div>
        <div class="card score">
          <p class="label">말하기</p>
          <p class="big">{{ speak.ok }}<span> / {{ speak.total }}</span></p>
          <p v-if="contrast.total" class="muted small">짝 대조 {{ contrast.ok }} / {{ contrast.total }}</p>
          <p v-if="drill" class="muted small">분해 {{ drill.ok }} / {{ drill.total }}</p>
        </div>
      </div>

      <div v-if="review !== null" class="card">
        <p class="label">총평</p>
        <p v-if="review === undefined" class="muted">쓰는 중…</p>
        <p v-else class="review">{{ review }}</p>
      </div>

      <div v-if="passedChapter" class="card pass">
        <p class="label">관문</p>
        <p class="line">{{ chapter }}장 통과 기준을 넘었다.</p>
      </div>

      <div v-for="c in changes.filter((x) => x.big)" :key="`big${c.id}`" class="card turned">
        <p class="label">착각이 풀렸다</p>
        <p class="big">{{ c.label }}</p>
        <p>확실하다고 하고 틀리던 것을 이제 확실하게 맞힌다.</p>
      </div>

      <div v-if="changes.length" class="card">
        <p class="label">바뀐 기술 상태</p>
        <ul class="changes">
          <li v-for="c in changes" :key="c.id" :class="{ big: c.big }">
            {{ c.label }} <span class="muted">{{ c.from }} → </span><strong>{{ c.to }}</strong>
          </li>
        </ul>
      </div>

      <div v-if="fixed.length" class="card">
        <p class="label">전과 지금</p>
        <dl v-for="p in fixed" :key="p.sentenceId" class="then-now">
          <dt>{{ p.ko }}</dt>
          <dd class="en"><span class="miss">{{ p.before }}</span> <span class="muted">→</span> <span class="fix">{{ p.after }}</span></dd>
        </dl>
      </div>

      <div class="card">
        <p class="label">다음 관문</p>
        <p>{{ gateLine(progress) }}</p>
        <p v-if="shortOfContent" class="muted">{{ shortOfContent }}<template v-if="!ai.hasKey"> 새 장의 문장은 AI가 만든다. 설정에서 API 키를 넣으면 만들어진다.</template></p>
        <p v-if="limit.lastChange > 0">문장 길이가 {{ limit.limit }}단어로 올라갔다.</p>
        <p v-else-if="limit.lastChange < 0">문장 길이를 {{ limit.limit }}단어로 줄였다. 짧은 문장으로 다시 다진다.</p>
        <p v-else>문장 길이는 {{ limit.limit }}단어 그대로다.</p>
        <p v-if="causes.total">틀린 원인을 {{ causes.total }}번 중 {{ causes.hit }}번 맞게 짚었다.</p>
        <p v-if="trend.length > 1">{{ predictionLine(trend) }}</p>
      </div>

      <div class="card next">
        <p class="label">다음에 할 것</p>
        <p class="line">{{ nextUpLine(progress, limit.limit) }}</p>
      </div>

      <button class="primary" @click="quit">오늘 화면으로 <kbd>Enter</kbd></button>
    </div>
  </section>
</template>
