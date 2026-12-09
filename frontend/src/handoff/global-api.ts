import { browserCompareSink } from './browser-sink'
import { HandoffService } from './service'

/**
 * 浏览器内的交接服务单例：接入真实 compare 清单落盘端口。
 * Vue 视图与 window 全局观测交接 API 共用同一实例。
 */
let singleton: HandoffService | null = null

export function getHandoffService(): HandoffService {
  if (!singleton) {
    singleton = new HandoffService({ sinks: { landCompareItems: browserCompareSink.landCompareItems } })
  }
  return singleton
}

/**
 * 把交接服务挂到 window，便于工作台页面内的自动化复查/并发验证直接调用：
 *   window.perfHandoff.publishShare({ roundId })
 *   window.perfHandoff.redeemEntry(token) / withdrawShare(id) ...
 * 所有方法都返回 { ok, data } 或 { ok:false, code, message }，不抛异常。
 */
export function installHandoffGlobal(): void {
  if (typeof globalThis === 'undefined') return
  const api = getHandoffService()
  const target = globalThis as unknown as Record<string, unknown>
  target.perfHandoff = api
  target.handoffService = api
  target.HandoffService = HandoffService
  if (!target.perfHandoffReady) {
    target.perfHandoffReady = true
    // 同浏览器其他标签页写入交接状态时，本页缓存随之刷新。
    window.addEventListener('storage', (event) => {
      if (event.key === 'perf-profile-desk:handoff:v1') {
        api.reload()
      }
    })
  }
}
