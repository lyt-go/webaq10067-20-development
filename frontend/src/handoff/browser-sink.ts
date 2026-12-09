import { createEntry, runAction } from '@/api/local-service'
import { listRows } from '@/data/local-store'
import type { ChecklistItem, HandoffSinks, PersonalReview } from './types'

/**
 * 交接复查 → 对比分析清单（compare 模块）的落盘端口。
 * 统一走 local-service 的登记/动作流转，保证与工作台同一套校验、编号与持久化。
 * 每条复查结果生成一条 compare 记录，并推进到「待确认」。
 */
export const browserCompareSink: HandoffSinks = {
  landCompareItems(review: PersonalReview, items: ChecklistItem[]): number[] {
    const existingCodes = listRows('compare')
      .map((row) => String(row['登记编号'] ?? ''))
      .filter((code) => /^COMP-\d{4}$/.test(code))
      .map((code) => Number(code.slice(5)))
    let nextCode = existingCodes.length ? Math.max(...existingCodes) + 1 : 1
    const createdIds: number[] = []

    for (const item of items) {
      const resource = review.evidenceScope.resources.find((r) => r.resourceId === item.resourceId)
      const tag = item.tagId ? review.evidenceScope.tags.find((t) => t.tagId === item.tagId) : undefined
      const request = item.requestId
        ? review.evidenceScope.requests.find((q) => q.requestId === item.requestId)
        : undefined
      const registeredCode = `COMP-${String(nextCode).padStart(4, '0')}`
      nextCode += 1

      const values: Record<string, string> = {
        基准剖面: `观测轮次 ${review.roundNo === 1 ? '首办' : `第${review.roundNo}办`} · ${resource?.name ?? item.resourceId}`,
        目标剖面: `交接个人复查 ${review.reviewId}`,
        差异比率: item.ratio && item.ratio.trim() ? item.ratio.trim() : '0',
        登记编号: registeredCode,
        负责人: review.reviewer,
        生效版本: `HANDOFF/${review.shareId}`,
        附注: [
          `只读观测交接复查 ${review.reviewId}`,
          `原申请 ${review.shareId}`,
          `办理轮次 第${review.roundNo}轮`,
          `获准证据资源 ${item.resourceId}`,
          tag ? `标签 ${tag.label}` : '',
          request ? `请求 ${request.url}` : '',
          `复查结论：${item.finding}`,
        ]
          .filter(Boolean)
          .join('；'),
      }

      const result = createEntry('compare', values)
      if (!result.ok) {
        throw new Error(`个人复查结果写入对比分析清单失败：${result.message}`)
      }
      const rows = listRows('compare')
      const created = rows[rows.length - 1]
      if (created) {
        // 提交后的复查清单进入「待确认」，与工作台动作流转保持一致。
        runAction('compare', Number(created.id), '提交确认')
        createdIds.push(Number(created.id))
        item.compareEntryId = Number(created.id)
      }
    }
    return createdIds
  },
}
