// AI 통로 (GUIDE 7장). Claude는 여기 메인 프로세스에서만 부른다.
// API 키는 safeStorage로 암호화해 이 기기에만 두고, 화면(렌더러)에는 "있다/없다"만 알린다.
// 키와 요청·응답 내용은 로그에 남기지 않는다.

import Anthropic from '@anthropic-ai/sdk'
import { app, ipcMain, safeStorage } from 'electron'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { z } from 'zod'
import { AiError, callContrast, callDrill, callGenerate, callGrade, callReview, reasonOf, type Called, type Usage } from '../ai/call'
import {
  DEFAULT_MODEL, isModelId, MODELS, zContrastIn, zDrillIn, zGenerateIn, zGradeIn, zReviewIn,
  type AiFailure, type AiResult, type AiStatus, type AiUsage, type ModelId
} from '../ai/schemas'

const dir = (): string => app.getPath('userData')
const keyFile = (): string => join(dir(), 'ai-key.bin')
const settingsFile = (): string => join(dir(), 'ai-settings.json')
const usageFile = (): string => join(dir(), 'ai-usage.jsonl')

let key: string | null = null
let model: ModelId = DEFAULT_MODEL
let client: Anthropic | null = null
/** 이 기기에서 키를 암호화해 둘 수 있는가. 저장해 보기 전에는 된다고 본다. */
let canEncrypt = true

// safeStorage는 macOS에서 키체인을 읽는다. 키체인이 확인 창을 띄우면 그동안 메인 프로세스가 멈춘다.
// 그래서 앱을 켤 때는 건드리지 않고, 저장된 키 파일이 있을 때만 화면이 뜬 뒤에 읽는다.
let loading: Promise<void> | null = null
const ready = (): Promise<void> => (loading ??= load())

async function load(): Promise<void> {
  try {
    const saved: unknown = JSON.parse(await readFile(settingsFile(), 'utf8'))
    const m = (saved as { model?: unknown }).model
    if (isModelId(m)) model = m
  } catch {
    // 설정 파일이 아직 없다
  }
  let saved: Buffer
  try {
    saved = await readFile(keyFile())
  } catch {
    return // 저장된 키가 없다
  }
  try {
    key = safeStorage.decryptString(saved)
  } catch {
    key = null // 이 기기에서 풀 수 없다. 키를 다시 넣으면 된다.
  }
}

function getClient(): Anthropic | null {
  if (!key) return null
  // 설치된 앱은 Anthropic 주소로만 보낸다. 개발 중에는 ANTHROPIC_BASE_URL로 시험 서버를 가리킬 수 있다.
  client ??= new Anthropic({ apiKey: key, ...(app.isPackaged ? { baseURL: 'https://api.anthropic.com' } : {}) })
  return client
}

function status(): AiStatus {
  return { hasKey: key !== null, canEncrypt, model }
}

async function setKey(input: unknown): Promise<AiResult<AiStatus>> {
  if (typeof input !== 'string') return { ok: false, reason: 'error' }
  const next = input.trim()
  if (!next || next.length > 400 || /\s/.test(next)) return { ok: false, reason: 'auth' }
  canEncrypt = safeStorage.isEncryptionAvailable()
  if (!canEncrypt) return { ok: false, reason: 'error' }

  // 저장하기 전에 키가 살아 있는지 본다. 모델 정보 읽기는 요금이 들지 않는다.
  const probe = new Anthropic({ apiKey: next, ...(app.isPackaged ? { baseURL: 'https://api.anthropic.com' } : {}) })
  try {
    await probe.models.retrieve(model, {}, { timeout: 15_000, maxRetries: 0 })
  } catch (err) {
    const reason = reasonOf(err)
    if (reason === 'auth') return { ok: false, reason }
    // 인터넷이 없어 확인하지 못한 키는 받아 둔다. 틀린 키면 첫 호출에서 드러난다.
    if (reason !== 'offline') return { ok: false, reason }
  }

  await mkdir(dir(), { recursive: true })
  await writeFile(keyFile(), safeStorage.encryptString(next), { mode: 0o600 })
  key = next
  client = null
  return { ok: true, data: status() }
}

async function clearKey(): Promise<AiStatus> {
  await rm(keyFile(), { force: true })
  key = null
  client = null
  return status()
}

async function setModel(input: unknown): Promise<AiStatus> {
  if (isModelId(input)) {
    model = input
    await mkdir(dir(), { recursive: true })
    await writeFile(settingsFile(), JSON.stringify({ model }))
  }
  return status()
}

// ── 사용량 ───────────────────────────────────────────────

async function record(usage: Usage): Promise<void> {
  try {
    await mkdir(dir(), { recursive: true })
    await appendFile(usageFile(), JSON.stringify({ at: new Date().toISOString(), ...usage }) + '\n')
  } catch {
    // 사용량을 적지 못해도 학습은 이어 간다
  }
}

const CACHE_WRITE = 1.25

async function monthUsage(): Promise<AiUsage> {
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const total: AiUsage = { month, calls: 0, inputTokens: 0, outputTokens: 0, dollars: 0 }
  let text = ''
  try {
    text = await readFile(usageFile(), 'utf8')
  } catch {
    return total
  }
  for (const line of text.split('\n')) {
    if (!line) continue
    let u: Partial<Usage> & { at?: string }
    try {
      u = JSON.parse(line) as Partial<Usage> & { at?: string }
    } catch {
      continue
    }
    if (typeof u.at !== 'string') continue
    const at = new Date(u.at)
    if (at.getFullYear() !== now.getFullYear() || at.getMonth() !== now.getMonth()) continue
    const [input, output, cacheRead, cacheWrite] = [u.input ?? 0, u.output ?? 0, u.cacheRead ?? 0, u.cacheWrite ?? 0]
    total.calls++
    total.inputTokens += input + cacheRead + cacheWrite
    total.outputTokens += output
    const price = MODELS.find((m) => m.id === u.model)
    if (price) {
      total.dollars +=
        (input * price.input + cacheWrite * price.input * CACHE_WRITE + cacheRead * price.cacheRead + output * price.output) / 1e6
    }
  }
  return total
}

// ── 호출 ─────────────────────────────────────────────────

function handle<S extends z.ZodType, T>(
  channel: string,
  schema: S,
  run: (client: Anthropic, model: string, input: z.infer<S>) => Promise<Called<T>>
): void {
  ipcMain.handle(channel, async (_event, raw: unknown): Promise<AiResult<T>> => {
    const input = schema.safeParse(raw)
    if (!input.success) return { ok: false, reason: 'error' }
    await ready()
    const c = getClient()
    if (!c) return { ok: false, reason: 'no-key' }
    try {
      const { data, usage } = await run(c, model, input.data)
      void record(usage)
      return { ok: true, data }
    } catch (err) {
      const reason: AiFailure = err instanceof AiError ? err.reason : 'error'
      console.warn(`[ai] ${channel} 실패: ${reason}`)
      return { ok: false, reason }
    }
  })
}

export function setupAi(): void {
  ipcMain.handle('ai:status', async () => (await ready(), status()))
  ipcMain.handle('ai:setKey', async (_event, input: unknown) => (await ready(), setKey(input)))
  ipcMain.handle('ai:clearKey', async () => (await ready(), clearKey()))
  ipcMain.handle('ai:setModel', async (_event, input: unknown) => (await ready(), setModel(input)))
  ipcMain.handle('ai:usage', () => monthUsage())
  handle('ai:grade', zGradeIn, callGrade)
  handle('ai:generate', zGenerateIn, callGenerate)
  handle('ai:contrast', zContrastIn, callContrast)
  handle('ai:review', zReviewIn, callReview)
  handle('ai:drill', zDrillIn, callDrill)
}
