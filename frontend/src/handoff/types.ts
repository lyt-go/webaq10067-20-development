/**
 * 生产浏览器观测交接领域模型。
 *
 * 一条「观测轮次」来自真实图册页（/desk.html）的首开与点击证据；
 * 发布人选取一轮并冻结发布为「交接申请（分享）」；接收人凭领取入口
 * （旧入口令牌 / 授权令牌）在获准证据范围内发起个人复查，复查结果落入
 * compare（对比分析清单）。撤回、权限变更、多轮办理与跨轮读取隔离都在
 * 本模型的状态机里留下可追查记录。
 */

export type IsoTimestamp = string

/** 图册页实际发生的网络/资源请求。 */
export interface ObservedRequest {
  requestId: string
  /** 资源地址或加载说明（点击动态加载的脚本在打包后可能是哈希地址）。 */
  url: string
  kind: 'document' | 'script' | 'fetch' | 'image' | 'asset' | 'other'
  at: IsoTimestamp
  /** 触发方式，如 first-open / click:#open。 */
  via?: string
}

/** 观测到的标签（路线分段、事件标记等）。 */
export interface ObservedTag {
  tagId: string
  label: string
  kind: 'route-segment' | 'event' | 'resource' | 'custom'
  at: IsoTimestamp
  resourceId?: string
}

/** 已实际观察到的资源（首开文档、点击加载的脚本、渲染出的路线分段等）。 */
export interface ObservedResource {
  resourceId: string
  name: string
  kind: 'page' | 'script' | 'segment' | 'asset' | 'request'
  at: IsoTimestamp
  /** 必须是真实观察到的资源，而不是内置示例占位。 */
  observed: true
  requestId?: string
  tagIds: string[]
  detail?: Record<string, string>
}

/** 原始观测事件（首开、点击、渲染）。 */
export interface ObservationEvent {
  eventId: string
  kind: 'first-open' | 'click' | 'render' | 'fetch'
  at: IsoTimestamp
  target?: string
  resourceId?: string
  payload?: Record<string, string>
}

/** 工作台里查到的报告确认记录（同源 localStorage 中的 report 已确认行）。 */
export interface ConfirmationRecordRef {
  recordKind: 'report'
  module: 'report'
  rowId?: number
  code: string
  title: string
  status: string
  confirmedAt?: string
}

/** 一轮真实首开 + 点击证据。 */
export interface ObservationRound {
  roundId: string
  title: string
  sourcePage: string
  startedAt: IsoTimestamp
  lastEventAt?: IsoTimestamp
  events: ObservationEvent[]
  requests: ObservedRequest[]
  tags: ObservedTag[]
  resources: ObservedResource[]
  /** 打开图册时从本机工作台查到的确认记录（可能为空 = 另一浏览器只有示例）。 */
  confirmationRecords: ConfirmationRecordRef[]
  createdAt: IsoTimestamp
}

/** 发布时冻结的获准证据快照：之后观测轮次或权限变化都不影响它。 */
export interface EvidenceSnapshot {
  roundId: string
  roundTitle: string
  frozenAt: IsoTimestamp
  resourceIds: string[]
  tagIds: string[]
  requestIds: string[]
  resources: ObservedResource[]
  tags: ObservedTag[]
  requests: ObservedRequest[]
  note?: string
}

export type ShareStatus = 'active' | 'withdrawn'
export type ShareOrigin = 'local' | 'package'

/** 原申请 / 分享：发布人一次交接的根记录。 */
export interface HandoffApplication {
  shareId: string
  /** 便于口头传递的短编号，如 HD-7K2P。 */
  code: string
  publisher: string
  title: string
  roundId: string
  /** 发布时获准的证据（冻结副本，只允许使用这些证据）。 */
  evidence: EvidenceSnapshot
  /** 当前权限范围（只能是发布证据的子集；权限变更可收窄/恢复）。 */
  scope: EvidenceScope
  status: ShareStatus
  /** 分享状态的乐观版本，每次变更 +1，用于并发 CAS。 */
  version: number
  /** 权限版本，每次权限变更 +1；不影响已签发授权的入场快照。 */
  permissionVersion: number
  origin: ShareOrigin
  packageId?: string
  createdAt: IsoTimestamp
  publishedAt: IsoTimestamp
  withdrawnAt?: IsoTimestamp
  withdrawReason?: string
}

export interface EvidenceScope {
  resourceIds: string[]
  tagIds: string[]
  requestIds: string[]
}

export type EntryTicketStatus = 'issued' | 'redeemed' | 'rejected'

/** 领取入口凭证（旧入口）：发布人生成、接收人凭令牌进入。 */
export interface EntryTicket {
  ticketId: string
  /** 入口令牌，出现在交接链接 ?entry= 中。 */
  token: string
  shareId: string
  claimant?: string
  status: EntryTicketStatus
  /** 入口签发时分享的版本（用于识别撤回后才进入的旧入口）。 */
  shareVersionAtIssue: number
  issuedAt: IsoTimestamp
  redeemedAt?: IsoTimestamp
  grantId?: string
  rejectReason?: string
}

export type GrantStatus = 'claimed' | 'revoked'

/** 领取授权：同一次分享的一次后续办理（办理轮次），彼此隔离。 */
export interface Grant {
  grantId: string
  /** 授权令牌，接收人重开页面时凭它恢复复查。 */
  token: string
  shareId: string
  /** 同一次分享的第几次办理（1、2 …）。 */
  roundNo: number
  ticketId?: string
  claimant: string
  status: GrantStatus
  /** 领取入场时分享版本 / 权限版本。 */
  entryVersion: number
  permissionVersionAtEntry: number
  /** 入场时获准的证据快照：重开后按它办理。 */
  entitlement: EvidenceSnapshot
  claimedAt: IsoTimestamp
  revokedAt?: IsoTimestamp
  revokeReason?: string
}

export type ReviewStatus = 'in_progress' | 'submitted' | 'blocked'

/** 一条个人复查清单结果，必须引用获准范围内的资源/标签/请求。 */
export interface ChecklistItem {
  itemId: string
  resourceId: string
  tagId?: string
  requestId?: string
  finding: string
  ratio?: string
  createdAt: IsoTimestamp
  /** 落入 compare 模块后的行 id。 */
  compareEntryId?: number
}

/** 接收人的个人复查（对比分析清单的交接侧草稿/结果）。 */
export interface PersonalReview {
  reviewId: string
  shareId: string
  grantId: string
  roundNo: number
  reviewer: string
  status: ReviewStatus
  /** 开始复查时从授权入场快照复制的证据范围。 */
  evidenceScope: EvidenceSnapshot
  items: ChecklistItem[]
  createdAt: IsoTimestamp
  updatedAt: IsoTimestamp
  submittedAt?: IsoTimestamp
  compareEntryIds: number[]
  receiptId?: string
  blockReason?: string
}

export type ReceiptStatus = 'pending' | 'returned'

/** 复查提交后的确认回执（可能在返回前分享被撤回）。 */
export interface ConfirmationReceipt {
  receiptId: string
  shareId: string
  reviewId: string
  grantId: string
  status: ReceiptStatus
  issuedAt: IsoTimestamp
  returnedAt?: IsoTimestamp
  returnActor?: string
}

export type AuditResult = 'ok' | 'denied' | 'error'

/** 追加式审计轨迹：授权变更、撤回、拒绝访问都可追查。 */
export interface AuditEvent {
  auditId: string
  seq: number
  at: IsoTimestamp
  shareId?: string
  actor: string
  action: string
  result: AuditResult
  detail: Record<string, unknown>
}

/** 交接聚合根状态（持久化到一个 localStorage 键）。 */
export interface HandoffState {
  schema: 1
  seq: number
  rounds: ObservationRound[]
  shares: HandoffApplication[]
  tickets: EntryTicket[]
  grants: Grant[]
  reviews: PersonalReview[]
  receipts: ConfirmationReceipt[]
  audit: AuditEvent[]
}

/** 统一操作结果：业务/授权失败返回 ok:false 与稳定错误码。 */
export type OpResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

export interface PublishShareCommand {
  roundId: string
  title?: string
  publisher?: string
  /** 发布人勾选的证据资源；缺省表示整轮真实证据全部获准。 */
  resourceIds?: string[]
  note?: string
  actor?: string
}

export interface IssueEntryCommand {
  actor?: string
  claimant?: string
}

export interface RedeemEntryCommand {
  claimant?: string
}

export interface ClaimShareCommand {
  /** 分享编号 HAND-0001 或短码 HD-XXXX。 */
  share: string
  claimant?: string
}

export interface WithdrawShareCommand {
  actor?: string
  reason?: string
  /** 可选 CAS：与当前 version 不符则拒绝，模拟并发更新冲突。 */
  expectedVersion?: number
}

export interface PermissionChangeCommand {
  actor?: string
  reason?: string
  resourceIds?: string[]
  tagIds?: string[]
  requestIds?: string[]
  expectedPermissionVersion?: number
}

export interface RevokeGrantCommand {
  actor?: string
  reason?: string
}

export interface StartReviewCommand {
  grantToken?: string
  grantId?: string
  reviewer?: string
}

export interface AddReviewItemCommand {
  reviewId?: string
  grantToken?: string
  item: {
    resourceId: string
    tagId?: string
    requestId?: string
    finding: string
    ratio?: string
  }
}

export interface RemoveReviewItemCommand {
  reviewId: string
  itemId: string
}

export interface SubmitReviewCommand {
  reviewId?: string
  grantToken?: string
}

export interface ResumeReviewCommand {
  reviewId?: string
  grantToken?: string
}

export interface ReturnReceiptCommand {
  actor?: string
}

export type ResumePhase = 'none' | 'in_progress' | 'submitted' | 'blocked'

export interface ResumeView {
  found: boolean
  canContinue: boolean
  phase: ResumePhase
  message: string
  review?: PersonalReview
  grant?: Grant
  share?: HandoffApplication
  receipt?: ConfirmationReceipt
}

export interface ClaimResult {
  share: HandoffApplication
  grant: Grant
  ticket?: EntryTicket
}

export interface WithdrawResult {
  share: HandoffApplication
  changed: boolean
  rejectedTickets: number
  blockedReviews: number
}

export interface AcceptPackageResult {
  share: HandoffApplication
  imported: boolean
  packageId: string
}

export interface PackageBuildResult {
  packageId: string
  encoded: string
}

export interface UsableResourceView {
  resourceId: string
  name: string
  kind: string
  observedAt: string
  /** 原申请中属于已实际观察的资源。 */
  observed: true
  /** 发布时是否获准。 */
  approvedAtPublish: boolean
  /** 当前权限范围是否包含（权限变更后）。 */
  inCurrentScope: boolean
  /** 指定授权入场快照是否包含。 */
  inEntryEntitlement: boolean | null
  /** 本次（当前状态 + 指定授权）是否还能采用。 */
  usableNow: boolean
  reason: string
}

export interface ApplicationDetail {
  share: HandoffApplication
  tickets: EntryTicket[]
  grants: Grant[]
  reviews: PersonalReview[]
  receipts: ConfirmationReceipt[]
  audit: AuditEvent[]
  usableResources: UsableResourceView[]
}

/** 复查提交时把清单结果落到对比分析模块的端口（浏览器层接 local-service）。 */
export interface HandoffSinks {
  landCompareItems?: (review: PersonalReview, items: ChecklistItem[]) => number[]
}

export interface HandoffServiceOptions {
  storage?: KeyValueStorage
  clock?: () => IsoTimestamp
  random?: () => string
  sinks?: HandoffSinks
}

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 可移植的只读交接包（跨浏览器传递发布时冻结的证据）。 */
export interface HandoffPackage {
  kind: 'perf-handoff-package'
  schema: 1
  packageId: string
  createdAt: IsoTimestamp
  share: HandoffApplication
}
