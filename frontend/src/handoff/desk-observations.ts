/**
 * 真实图册页（/desk.html）观测记录器。
 *
 * 图册页是独立于 Vue 工作台的多页入口：首开时登记一轮观测（文档请求 +
 * 首开标签 + 页面资源），点击「查看沿线剖面」动态加载 profile.js 后补全
 * 点击事件、脚本请求与三个路线分段资源/标签。数据写入交接聚合所用的同一个
 * localStorage 键，工作台「观测交接」页即可选取这一轮真实证据。
 *
 * 同时直接读取业务条目键（不触发 local-store 的示例播种），把本机工作台
 * 已确认的报告作为「确认记录」展示；另一浏览器没有原记录时读不到任何内容，
 * 页面只保留内置示例路线。
 */
import { nextId, nowIso, readState, writeState } from './store'
import type { ConfirmationRecordRef, ObservationRound } from './types'

const ENTRIES_STORAGE_KEY = 'perf-profile-desk:entries'
const ACTIVE_ROUND_SESSION_KEY = 'perf-desk:active-round'

export interface DeskSegment {
  name: string
  start: number
  finish: number
}

export interface DeskOpenInput {
  url: string
  title: string
}

export interface DeskClickInput {
  segments: DeskSegment[]
  target?: string
  scriptUrl?: string
}

/** 读取本机工作台保存的报告确认记录（只读原始键，避免播种示例）。 */
export function readConfirmationRecords(): ConfirmationRecordRef[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(ENTRIES_STORAGE_KEY)
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const reports = Array.isArray(parsed.report) ? (parsed.report as Record<string, unknown>[]) : []
    return reports
      .filter((row) => row && String(row.status) === '已确认')
      .map((row) => ({
        recordKind: 'report' as const,
        module: 'report' as const,
        rowId: Number(row.id) || undefined,
        code: String(row['登记编号'] ?? ''),
        title: String(row['报告标题'] ?? '性能报告'),
        status: String(row.status),
        confirmedAt: String(row['生成时刻'] ?? ''),
      }))
  } catch {
    return []
  }
}

function rememberActiveRound(roundId: string): void {
  try {
    window.sessionStorage.setItem(ACTIVE_ROUND_SESSION_KEY, roundId)
  } catch {
    /* 隐私模式等场景下忽略 */
  }
}

function activeRoundId(): string | null {
  try {
    return window.sessionStorage.getItem(ACTIVE_ROUND_SESSION_KEY)
  } catch {
    return null
  }
}

/** 图册首开：创建一轮真实观测并落盘。 */
export function recordDeskFirstOpen(input: DeskOpenInput): ObservationRound {
  const state = readState()
  const at = nowIso()
  const roundId = nextId(state, 'OBS-')
  const docRequestId = `${roundId}-REQ-DOC`
  const openTagId = `${roundId}-TAG-OPEN`
  const round: ObservationRound = {
    roundId,
    title: `现场路线图册首开观测`,
    sourcePage: '/desk.html',
    startedAt: at,
    lastEventAt: at,
    events: [
      {
        eventId: `${roundId}-EVT-OPEN`,
        kind: 'first-open',
        at,
        target: 'document',
        resourceId: 'RES-DESK-PAGE',
        payload: { url: input.url, title: input.title },
      },
    ],
    requests: [
      {
        requestId: docRequestId,
        url: input.url && input.url !== '/' ? input.url : '/desk.html',
        kind: 'document',
        at,
        via: 'first-open',
      },
    ],
    tags: [
      {
        tagId: openTagId,
        label: '首开',
        kind: 'event',
        at,
        resourceId: 'RES-DESK-PAGE',
      },
    ],
    resources: [
      {
        resourceId: 'RES-DESK-PAGE',
        name: '真实图册报告页 /desk.html',
        kind: 'page',
        at,
        observed: true,
        requestId: docRequestId,
        tagIds: [openTagId],
        detail: { title: input.title, url: input.url },
      },
    ],
    confirmationRecords: readConfirmationRecords(),
    createdAt: at,
  }
  state.rounds.push(round)
  writeState(state)
  rememberActiveRound(roundId)
  return round
}

/** 点击「查看沿线剖面」：把点击证据与实际渲染的分段资源并入当前轮次（幂等去重）。 */
export function recordDeskClickEvidence(roundId: string | null, input: DeskClickInput): ObservationRound {
  const state = readState()
  const wantedId = roundId ?? activeRoundId()
  const round =
    state.rounds.find((r) => r.roundId === wantedId) ??
    [...state.rounds].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  if (!round) {
    throw new Error('图册观测轮次不存在，请先刷新图册页完成首开记录')
  }
  const at = nowIso()
  const target = input.target ?? '#open'
  const scriptRequestId = `${round.roundId}-REQ-PROFILE`
  const clickTagId = `${round.roundId}-TAG-CLICK`

  if (!round.requests.some((q) => q.requestId === scriptRequestId)) {
    round.requests.push({
      requestId: scriptRequestId,
      url: input.scriptUrl ?? './profile.js（点击后动态 import）',
      kind: 'script',
      at,
      via: `click:${target}`,
    })
  }
  round.events.push({
    eventId: `${round.roundId}-EVT-CLICK-${round.events.filter((e) => e.kind === 'click').length + 1}`,
    kind: 'click',
    at,
    target,
    resourceId: 'RES-PROFILE-JS',
    payload: { dynamicImport: './profile.js' },
  })
  if (!round.tags.some((t) => t.tagId === clickTagId)) {
    round.tags.push({ tagId: clickTagId, label: '点击查看沿线剖面', kind: 'event', at, resourceId: 'RES-PROFILE-JS' })
  }
  const scriptResource = round.resources.find((r) => r.resourceId === 'RES-PROFILE-JS')
  if (!scriptResource) {
    round.resources.push({
      resourceId: 'RES-PROFILE-JS',
      name: '沿线剖面脚本 profile.js（点击实际加载）',
      kind: 'script',
      at,
      observed: true,
      requestId: scriptRequestId,
      tagIds: [clickTagId],
      detail: { trigger: target, loading: 'dynamic-import' },
    })
  } else if (!scriptResource.tagIds.includes(clickTagId)) {
    scriptResource.tagIds.push(clickTagId)
  }

  input.segments.forEach((segment, index) => {
    const segmentResourceId = `RES-SEG-${String(index + 1).padStart(2, '0')}`
    const segmentTagId = `TAG-SEG-${String(index + 1).padStart(2, '0')}`
    if (!round.tags.some((t) => t.tagId === segmentTagId)) {
      round.tags.push({
        tagId: segmentTagId,
        label: segment.name,
        kind: 'route-segment',
        at,
        resourceId: segmentResourceId,
      })
    }
    const existing = round.resources.find((r) => r.resourceId === segmentResourceId)
    const detail = {
      segment: segment.name,
      start: String(segment.start),
      finish: String(segment.finish),
      unit: '米',
    }
    if (existing) {
      existing.detail = detail
      if (!existing.tagIds.includes(segmentTagId)) existing.tagIds.push(segmentTagId)
    } else {
      round.resources.push({
        resourceId: segmentResourceId,
        name: `路线分段 · ${segment.name}（${segment.start}–${segment.finish} 米）`,
        kind: 'segment',
        at,
        observed: true,
        tagIds: [segmentTagId],
        detail,
      })
    }
  })

  round.events.push({
    eventId: `${round.roundId}-EVT-RENDER`,
    kind: 'render',
    at,
    target: '#profile',
    payload: { segments: String(input.segments.length) },
  })
  round.lastEventAt = at
  writeState(state)
  rememberActiveRound(round.roundId)
  return round
}

/** 在图册页渲染「本机工作台确认记录」面板；无原记录时只给示例提示。 */
export function mountConfirmationRecords(container: HTMLElement | null): ConfirmationRecordRef[] {
  if (!container) return []
  const records = readConfirmationRecords()
  container.replaceChildren()
  if (!records.length) {
    const empty = document.createElement('p')
    empty.className = 'confirm-empty'
    empty.setAttribute('data-testid', 'desk-confirm-empty')
    empty.textContent = '未在本浏览器工作台查到报告确认记录：当前仅展示内置示例图册。在保存过报告的工作台打开本地址，即可查到确认记录。'
    container.append(empty)
    return records
  }
  const list = document.createElement('ul')
  list.className = 'confirm-list'
  list.setAttribute('data-testid', 'desk-confirm-list')
  for (const record of records) {
    const item = document.createElement('li')
    item.className = 'confirm-record'
    item.setAttribute('data-testid', 'desk-confirm-record')
    item.setAttribute('data-code', record.code)
    const title = document.createElement('strong')
    title.textContent = record.title
    const meta = document.createElement('span')
    meta.textContent = `${record.code} · ${record.status}${record.confirmedAt ? ` · ${record.confirmedAt}` : ''}`
    item.append(title, meta)
    list.append(item)
  }
  container.append(list)
  return records
}
