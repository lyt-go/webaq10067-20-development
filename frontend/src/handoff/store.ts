import type { HandoffState, KeyValueStorage } from './types'

/** 交接聚合在 localStorage 中的键（与业务条目键 perf-profile-desk:entries 分离）。 */
export const HANDOFF_STORAGE_KEY = 'perf-profile-desk:handoff:v1'

/** 接收人重开页面时恢复当前复查会话的键。 */
export const SESSION_STORAGE_KEY = 'perf-profile-desk:handoff-session'

export function emptyState(): HandoffState {
  return {
    schema: 1,
    seq: 0,
    rounds: [],
    shares: [],
    tickets: [],
    grants: [],
    reviews: [],
    receipts: [],
    audit: [],
  }
}

/** 浏览器 localStorage 适配器；在无 DOM 环境（Node 自检）回退到内存。 */
export function defaultStorage(): KeyValueStorage {
  try {
    const candidate = (globalThis as { localStorage?: KeyValueStorage }).localStorage
    if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      return candidate
    }
  } catch {
    /* 访问 localStorage 抛错时使用内存存储 */
  }
  return memoryStorage()
}

export function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return {
    getItem(key) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    setItem(key, value) {
      map.set(key, value)
    },
  }
}

export function readState(storage: KeyValueStorage = defaultStorage()): HandoffState {
  const fallback = emptyState()
  let raw: string | null = null
  try {
    raw = storage.getItem(HANDOFF_STORAGE_KEY)
  } catch {
    return fallback
  }
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw) as Partial<HandoffState>
    return {
      ...fallback,
      ...parsed,
      schema: 1,
      seq: Number.isFinite(parsed.seq) ? Number(parsed.seq) : 0,
      rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
      shares: Array.isArray(parsed.shares) ? parsed.shares : [],
      tickets: Array.isArray(parsed.tickets) ? parsed.tickets : [],
      grants: Array.isArray(parsed.grants) ? parsed.grants : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    }
  } catch {
    return fallback
  }
}

export function writeState(state: HandoffState, storage: KeyValueStorage = defaultStorage()): void {
  storage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(state))
}

/** 单调递增序号生成带前缀的稳定编号，如 HAND-0001。 */
export function nextId(state: HandoffState, prefix: string): string {
  const seq = ++state.seq
  return `${prefix}${String(seq).padStart(4, '0')}`
}

export function nowIso(clock?: () => string): string {
  return clock ? clock() : new Date().toISOString()
}

/** 生成随机令牌/短码；优先使用密码学随机源。 */
export function randomToken(bytes = 16, random?: () => string): string {
  if (random) return random()
  try {
    const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto
    if (cryptoObj?.getRandomValues) {
      const arr = new Uint8Array(bytes)
      cryptoObj.getRandomValues(arr)
      return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
    }
  } catch {
    /* fall through */
  }
  let out = ''
  for (let i = 0; i < bytes; i += 1) out += Math.floor(Math.random() * 256).toString(16).padStart(2, '0')
  return out
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function randomShareCode(random?: () => string): string {
  if (random) return random().slice(0, 8)
  let code = ''
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
  }
  return code
}

/** ISO 时间转中文展示格式（本地时区）。 */
export function formatDateTime(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** base64url 编解码（Unicode 安全，浏览器与 Node 22 均可运行）。 */
export function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeBase64Url(encoded: string): string {
  const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=')
  const binary = typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('binary')
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}
