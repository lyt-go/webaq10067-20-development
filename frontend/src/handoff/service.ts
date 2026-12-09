import { buildHandoffPackage, decodePackage, encodePackage, PackageError } from './package'
import {
  defaultStorage,
  nextId,
  nowIso,
  randomShareCode,
  randomToken,
  readState,
  writeState,
} from './store'
import type {
  AcceptPackageResult,
  AddReviewItemCommand,
  ApplicationDetail,
  AuditEvent,
  AuditResult,
  ClaimResult,
  ClaimShareCommand,
  ConfirmationReceipt,
  EntryTicket,
  EvidenceScope,
  EvidenceSnapshot,
  Grant,
  HandoffApplication,
  HandoffPackage,
  PackageBuildResult,
  HandoffServiceOptions,
  HandoffState,
  KeyValueStorage,
  ObservationRound,
  OpResult,
  PermissionChangeCommand,
  PersonalReview,
  PublishShareCommand,
  ResumeView,
  ReturnReceiptCommand,
  RevokeGrantCommand,
  StartReviewCommand,
  SubmitReviewCommand,
  UsableResourceView,
  WithdrawResult,
  WithdrawShareCommand,
  IssueEntryCommand,
  RedeemEntryCommand,
  ResumeReviewCommand,
  RemoveReviewItemCommand,
} from './types'

/** 带稳定错误码的业务/授权错误；公共方法会捕获并转成 OpResult。 */
export class HandoffError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'HandoffError'
    this.code = code
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function ok<T>(data: T): OpResult<T> {
  return { ok: true, data }
}

function fail(code: string, message: string): OpResult<never> {
  return { ok: false, code, message }
}

/** 依据当前权限范围从发布快照中切出入场获准证据（冻结副本）。 */
function sliceEvidence(evidence: EvidenceSnapshot, scope: EvidenceScope): EvidenceSnapshot {
  const resourceIds = new Set(scope.resourceIds)
  const tagIds = new Set(scope.tagIds)
  const requestIds = new Set(scope.requestIds)
  const resources = evidence.resources.filter((r) => resourceIds.has(r.resourceId)).map(clone)
  const tags = evidence.tags.filter((t) => tagIds.has(t.tagId)).map(clone)
  const requests = evidence.requests.filter((q) => requestIds.has(q.requestId)).map(clone)
  return {
    ...clone(evidence),
    frozenAt: new Date().toISOString(),
    resourceIds: resources.map((r) => r.resourceId),
    tagIds: tags.map((t) => t.tagId),
    requestIds: requests.map((q) => q.requestId),
    resources,
    tags,
    requests,
  }
}

/** 由选中的资源闭包推导标签/请求范围。 */
function scopeFromResources(evidence: EvidenceSnapshot, resourceIds: string[]): EvidenceScope {
  const chosen = new Set(resourceIds)
  const resources = evidence.resources.filter((r) => chosen.has(r.resourceId))
  const tagIds = new Set<string>()
  const requestIds = new Set<string>()
  for (const resource of resources) {
    for (const tagId of resource.tagIds) tagIds.add(tagId)
    if (resource.requestId) requestIds.add(resource.requestId)
  }
  for (const tag of evidence.tags) {
    if (tag.resourceId && chosen.has(tag.resourceId)) tagIds.add(tag.tagId)
  }
  for (const request of evidence.requests) {
    if (request.via?.startsWith('click') && resources.some((r) => r.kind === 'script')) {
      // 点击加载脚本的请求随点击证据资源一起获准
      if (resources.some((r) => r.resourceId === 'RES-PROFILE-JS' || r.requestId === request.requestId)) {
        requestIds.add(request.requestId)
      }
    }
  }
  return {
    resourceIds: [...chosen],
    tagIds: [...tagIds],
    requestIds: [...requestIds],
  }
}

export class HandoffService {
  private state: HandoffState
  private readonly storage: KeyValueStorage
  private readonly clock: () => string
  private readonly random: () => string
  private readonly sinks: HandoffServiceOptions['sinks']

  constructor(options: HandoffServiceOptions = {}) {
    this.storage = options.storage ?? defaultStorage()
    this.clock = options.clock ?? (() => new Date().toISOString())
    this.random = options.random ?? (() => randomToken(16))
    this.sinks = options.sinks
    this.state = readState(this.storage)
  }

  /** 从持久层重新载入（跨标签页/外部写入后刷新缓存）。 */
  reload(): void {
    this.state = readState(this.storage)
  }

  getState(): HandoffState {
    return clone(this.state)
  }

  resetAll(): OpResult<HandoffState> {
    return this.tx((s) => {
      const fresh = {
        schema: 1 as const,
        seq: 0,
        rounds: [],
        shares: [],
        tickets: [],
        grants: [],
        reviews: [],
        receipts: [],
        audit: [],
      }
      s.rounds = fresh.rounds
      s.shares = fresh.shares
      s.tickets = fresh.tickets
      s.grants = fresh.grants
      s.reviews = fresh.reviews
      s.receipts = fresh.receipts
      s.audit = fresh.audit
      s.seq = 0
      this.persist()
      return clone(s)
    })
  }

  // ---------------------------------------------------------------- 基础工具

  private now(): string {
    return nowIso(this.clock)
  }

  private persist(): void {
    writeState(this.state, this.storage)
  }

  /**
   * 所有变更都在同一个同步临界区里完成「校验 → 改状态 → 落盘」。
   * JS 单线程下不存在语句间穿插；CAS 与状态复查保证后提交者看到先提交者
   * 的结果，撤回后才赎回的旧入口必然被拒。
   */
  private tx<T>(fn: (state: HandoffState) => T): OpResult<T> {
    try {
      const data = fn(this.state)
      this.persist()
      return ok(data)
    } catch (error) {
      if (error instanceof HandoffError || error instanceof PackageError) {
        try {
          this.persist()
        } catch {
          /* 落盘失败不改变业务错误返回 */
        }
        return fail(error.code, error.message)
      }
      return fail('HANDOFF_INTERNAL', error instanceof Error ? error.message : String(error))
    }
  }

  private audit(
    state: HandoffState,
    action: string,
    fields: { shareId?: string; actor?: string; result?: AuditResult; detail?: Record<string, unknown> } = {},
  ): AuditEvent {
    const event: AuditEvent = {
      auditId: nextId(state, 'AUD-'),
      seq: state.seq,
      at: this.now(),
      shareId: fields.shareId,
      actor: fields.actor ?? 'system',
      action,
      result: fields.result ?? 'ok',
      detail: fields.detail ?? {},
    }
    state.audit.push(event)
    return event
  }

  private findShare(state: HandoffState, shareId: string): HandoffApplication | undefined {
    return state.shares.find((s) => s.shareId === shareId || s.code.toLowerCase() === shareId.trim().toLowerCase())
  }

  private requireShare(state: HandoffState, share: string): HandoffApplication {
    const found = this.findShare(state, share)
    if (!found) throw new HandoffError('SHARE_NOT_FOUND', `没有找到编号或短码为「${share}」的观测交接申请`)
    return found
  }

  private findGrantByToken(state: HandoffState, token: string): Grant | undefined {
    return state.grants.find((g) => g.token === token)
  }

  private authorizeGrant(state: HandoffState, token?: string, grantId?: string): { grant: Grant; share: HandoffApplication } {
    let grant: Grant | undefined
    if (token) grant = this.findGrantByToken(state, token)
    else if (grantId) grant = state.grants.find((g) => g.grantId === grantId)
    if (!grant) {
      this.audit(state, 'access.denied', { actor: token ? `token:${String(token).slice(0, 8)}…` : grantId ?? 'unknown', result: 'denied', detail: { reason: 'invalid_grant' } })
      throw new HandoffError('UNAUTHORIZED', '未授权：领取令牌无效，不能读取该轮次的标签或请求')
    }
    const share = state.shares.find((s) => s.shareId === grant.shareId)
    if (!share) throw new HandoffError('SHARE_NOT_FOUND', '授权对应的交接申请不存在')
    return { grant, share }
  }

  private blockReviewForWithdrawal(state: HandoffState, review: PersonalReview, reason: string): void {
    if (review.status === 'in_progress') {
      review.status = 'blocked'
      review.blockReason = reason
      review.updatedAt = this.now()
      this.audit(state, 'review.blocked', {
        shareId: review.shareId,
        actor: 'system',
        detail: { reviewId: review.reviewId, grantId: review.grantId, reason },
      })
    }
  }

  // ---------------------------------------------------------------- 观测轮次

  /** 直接登记一轮真实观测（图册页记录器 / 测试播种共用）。 */
  registerRound(round: ObservationRound): OpResult<ObservationRound> {
    return this.tx((state) => {
      const existingIndex = state.rounds.findIndex((r) => r.roundId === round.roundId)
      if (existingIndex >= 0) {
        state.rounds[existingIndex] = clone(round)
      } else {
        state.rounds.push(clone(round))
        this.audit(state, 'observation.round.register', {
          detail: { roundId: round.roundId, resources: round.resources.length, events: round.events.length },
        })
      }
      return clone(round)
    })
  }

  listRounds(): ObservationRoundView[] {
    return clone([...this.state.rounds].sort((a, b) => b.startedAt.localeCompare(a.startedAt)))
  }

  // ---------------------------------------------------------------- 发布分享

  publishShare(command: PublishShareCommand): OpResult<HandoffApplication> {
    return this.tx((state) => {
      const round = state.rounds.find((r) => r.roundId === command.roundId)
      if (!round) {
        throw new HandoffError('ROUND_NOT_FOUND', `没有找到观测轮次「${command.roundId}」：请先在真实图册页打开并点击「查看沿线剖面」留下首开与点击证据`)
      }
      if (round.resources.length === 0) {
        throw new HandoffError('ROUND_EMPTY', '该观测轮次没有已实际观察的资源，不能发布只读交接')
      }
      const selected = command.resourceIds && command.resourceIds.length > 0 ? new Set(command.resourceIds) : null
      const resources = round.resources.filter((r) => !selected || selected.has(r.resourceId)).map(clone)
      if (resources.length === 0) {
        throw new HandoffError('EVIDENCE_EMPTY', '发布勾选的证据资源为空，请至少选择一项真实观察资源')
      }
      const resourceIds = resources.map((r) => r.resourceId)
      // 由选中资源闭包推导获准标签/请求，保证快照只含发布时选中的真实证据。
      const tagIds = new Set<string>()
      const requestIds = new Set<string>()
      for (const resource of resources) {
        for (const tagId of resource.tagIds) tagIds.add(tagId)
        if (resource.requestId) requestIds.add(resource.requestId)
      }
      for (const tag of round.tags) {
        if (tag.resourceId && resourceIds.includes(tag.resourceId)) tagIds.add(tag.tagId)
      }
      for (const request of round.requests) {
        if (requestIds.has(request.requestId) || (request.via?.startsWith('click') && resources.some((r) => r.kind === 'script'))) {
          requestIds.add(request.requestId)
        }
      }
      const evidence: EvidenceSnapshot = {
        roundId: round.roundId,
        roundTitle: round.title,
        frozenAt: this.now(),
        resourceIds,
        tagIds: [...tagIds],
        requestIds: [...requestIds],
        resources,
        tags: round.tags.filter((t) => tagIds.has(t.tagId)).map(clone),
        requests: round.requests.filter((q) => requestIds.has(q.requestId)).map(clone),
        note: command.note,
      }
      const share: HandoffApplication = {
        shareId: nextId(state, 'HAND-'),
        code: randomShareCode(this.random),
        publisher: command.publisher?.trim() || '发布人',
        title: command.title?.trim() || `${round.title} · 只读观测交接`,
        roundId: round.roundId,
        evidence,
        scope: { resourceIds: [...resourceIds], tagIds: [...tagIds], requestIds: [...requestIds] },
        status: 'active',
        version: 1,
        permissionVersion: 1,
        origin: 'local',
        createdAt: this.now(),
        publishedAt: this.now(),
      }
      state.shares.push(share)
      this.audit(state, 'share.publish', {
        shareId: share.shareId,
        actor: command.actor ?? share.publisher,
        detail: {
          code: share.code,
          roundId: round.roundId,
          approvedResources: resourceIds.length,
          approvedTags: tagIds.size,
          approvedRequests: requestIds.size,
        },
      })
      return clone(share)
    })
  }

  listShares(): HandoffApplication[] {
    return clone([...this.state.shares].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
  }

  getApplication(share: string): OpResult<ApplicationDetail> {
    return this.tx((state) => this.buildDetail(state, this.requireShare(state, share)))
  }

  private buildDetail(state: HandoffState, share: HandoffApplication): ApplicationDetail {
    const tickets = state.tickets.filter((t) => t.shareId === share.shareId).map(clone)
    const grants = state.grants.filter((g) => g.shareId === share.shareId).map(clone)
    const reviews = state.reviews.filter((r) => r.shareId === share.shareId).map(clone)
    const receipts = state.receipts.filter((r) => r.shareId === share.shareId).map(clone)
    const audit = state.audit.filter((a) => a.shareId === share.shareId).sort((a, b) => a.seq - b.seq).map(clone)
    return {
      share: clone(share),
      tickets,
      grants,
      reviews,
      receipts,
      audit,
      usableResources: this.buildUsableResources(share, null),
    }
  }

  /**
   * 从原申请查明：这一次还能采用哪些「已实际观察」的资源。
   * 不传令牌时按分享当前权限范围计算；传接收人授权令牌时再叠加入场快照。
   */
  usableResources(share: string, grantToken?: string): OpResult<UsableResourceView[]> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      let entitlement: EvidenceSnapshot | null = null
      let grantStatus: Grant['status'] | null = null
      if (grantToken) {
        const authorized = this.authorizeGrant(state, grantToken)
        if (authorized.share.shareId !== shareRecord.shareId) {
          throw new HandoffError('FORBIDDEN_OTHER_ROUND', '该令牌属于另一次分享的办理轮次，不能查询本申请的资源')
        }
        entitlement = authorized.grant.entitlement
        grantStatus = authorized.grant.status
      }
      return this.buildUsableResources(shareRecord, entitlement, grantStatus)
    })
  }

  private buildUsableResources(
    share: HandoffApplication,
    entitlement: EvidenceSnapshot | null,
    grantStatus: Grant['status'] | null = null,
  ): UsableResourceView[] {
    const scopeSet = new Set(share.scope.resourceIds)
    const entrySet = entitlement ? new Set(entitlement.resourceIds) : null
    const withdrawn = share.status === 'withdrawn'
    const revoked = grantStatus === 'revoked'
    return share.evidence.resources.map((resource) => {
      const inCurrentScope = scopeSet.has(resource.resourceId)
      const inEntryEntitlement = entrySet ? entrySet.has(resource.resourceId) : null
      // 令牌查询面向「这一轮复查」：已开始复查按入场快照办理；撤回/撤销才是硬停止。
      // 无令牌的发布人查询面向「当前还能新领/新办什么」：以当前权限范围为准。
      const governingSet = entrySet ?? scopeSet
      let usableNow = governingSet.has(resource.resourceId)
      let reason: string
      if (withdrawn) {
        usableNow = false
        reason = '分享已撤回生效：资源仍可按入场快照只读追查，但不能再用于复查办理'
      } else if (revoked) {
        usableNow = false
        reason = '该接收人的授权已被权限变更撤销，不能继续办理'
      } else if (entrySet && !entrySet.has(resource.resourceId)) {
        usableNow = false
        reason = '该资源不在本次领取入场时获准的证据内，不能用于这一轮复查'
      } else if (!entrySet && !inCurrentScope) {
        usableNow = false
        reason = '权限变更后已不在当前获准范围；原授权快照仍可追查'
      } else if (entrySet) {
        reason = '在本次领取入场时获准的证据内，重开复查可继续采用（权限后续变更不影响入场快照）'
      } else {
        reason = '发布时获准且在当前权限范围内，可用于新的个人复查'
      }
      return {
        resourceId: resource.resourceId,
        name: resource.name,
        kind: resource.kind,
        observedAt: resource.at,
        observed: true,
        approvedAtPublish: true,
        inCurrentScope,
        inEntryEntitlement,
        usableNow,
        reason,
      }
    })
  }

  // ---------------------------------------------------------------- 领取入口与领取

  /** 发布人生成一个旧入口凭证（领取链接 ?entry=token）。 */
  issueEntry(share: string, command: IssueEntryCommand = {}): OpResult<EntryTicket> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      if (shareRecord.status === 'withdrawn') {
        throw new HandoffError('SHARE_WITHDRAWN', '分享已撤回，不能再生成领取入口；撤回后进入的旧入口也不会变成获准访问')
      }
      const ticket: EntryTicket = {
        ticketId: nextId(state, 'TKT-'),
        token: `ent_${randomToken(12, this.random)}`,
        shareId: shareRecord.shareId,
        claimant: command.claimant?.trim() || undefined,
        status: 'issued',
        shareVersionAtIssue: shareRecord.version,
        issuedAt: this.now(),
      }
      state.tickets.push(ticket)
      this.audit(state, 'entry.issue', {
        shareId: shareRecord.shareId,
        actor: command.actor ?? shareRecord.publisher,
        detail: { ticketId: ticket.ticketId, shareVersionAtIssue: ticket.shareVersionAtIssue },
      })
      return clone(ticket)
    })
  }

  /** 凭旧入口令牌领取：赎回与分享状态复查在同一事务内，撤回后必拒。 */
  redeemEntry(token: string, command: RedeemEntryCommand = {}): OpResult<ClaimResult> {
    return this.tx((state) => {
      const ticket = state.tickets.find((t) => t.token === token.trim())
      if (!ticket) {
        this.audit(state, 'claim.denied', { actor: 'receiver', result: 'denied', detail: { reason: 'ticket_not_found' } })
        throw new HandoffError('TICKET_NOT_FOUND', '领取入口不存在或令牌有误，不能获得访问授权')
      }
      const shareRecord = this.requireShare(state, ticket.shareId)
      if (ticket.status === 'redeemed') {
        this.audit(state, 'claim.denied', {
          shareId: shareRecord.shareId,
          actor: command.claimant ?? 'receiver',
          result: 'denied',
          detail: { ticketId: ticket.ticketId, reason: 'ticket_already_redeemed', grantId: ticket.grantId },
        })
        throw new HandoffError('TICKET_ALREADY_USED', `该领取入口已被领取（授权 ${ticket.grantId ?? ''}），不能重复领取`)
      }
      if (ticket.status === 'rejected') {
        this.audit(state, 'claim.denied', {
          shareId: shareRecord.shareId,
          actor: command.claimant ?? 'receiver',
          result: 'denied',
          detail: { ticketId: ticket.ticketId, reason: 'ticket_rejected', rejectReason: ticket.rejectReason ?? undefined },
        })
        throw new HandoffError('TICKET_REJECTED', `该领取入口已失效：${ticket.rejectReason ?? '分享已撤回'}`)
      }
      // 关键并发不变量：提交时再次确认分享仍有效，而不是只看入口签发时的状态。
      if (shareRecord.status !== 'active') {
        ticket.status = 'rejected'
        ticket.rejectReason = '分享已撤回，撤回后进入的旧入口不能转为获准访问'
        this.audit(state, 'claim.denied', {
          shareId: shareRecord.shareId,
          actor: command.claimant ?? 'receiver',
          result: 'denied',
          detail: { ticketId: ticket.ticketId, reason: 'share_withdrawn_after_entry' },
        })
        throw new HandoffError('SHARE_WITHDRAWN', '分享已撤回：撤回之后才进入的旧入口不能变成获准访问')
      }
      const grant = this.createGrant(state, shareRecord, ticket, command.claimant)
      ticket.status = 'redeemed'
      ticket.redeemedAt = this.now()
      ticket.grantId = grant.grantId
      this.audit(state, 'grant.claim', {
        shareId: shareRecord.shareId,
        actor: command.claimant ?? grant.claimant,
        detail: { ticketId: ticket.ticketId, grantId: grant.grantId, roundNo: grant.roundNo },
      })
      return { share: clone(shareRecord), grant: clone(grant), ticket: clone(ticket) }
    })
  }

  /** 接收人直接凭分享编号/短码领取（无旧入口令牌时）。 */
  claimShare(command: ClaimShareCommand): OpResult<ClaimResult> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, command.share)
      if (shareRecord.status !== 'active') {
        this.audit(state, 'claim.denied', {
          shareId: shareRecord.shareId,
          actor: command.claimant ?? 'receiver',
          result: 'denied',
          detail: { reason: 'share_withdrawn' },
        })
        throw new HandoffError('SHARE_WITHDRAWN', '分享已撤回，不能领取该观测交接')
      }
      // 直接领取也留一张已赎回入口凭证，保证每次领取动作都可追查。
      const ticket: EntryTicket = {
        ticketId: nextId(state, 'TKT-'),
        token: `ent_${randomToken(12, this.random)}`,
        shareId: shareRecord.shareId,
        claimant: command.claimant?.trim() || undefined,
        status: 'redeemed',
        shareVersionAtIssue: shareRecord.version,
        issuedAt: this.now(),
        redeemedAt: this.now(),
      }
      const grant = this.createGrant(state, shareRecord, ticket, command.claimant)
      ticket.grantId = grant.grantId
      state.tickets.push(ticket)
      this.audit(state, 'grant.claim', {
        shareId: shareRecord.shareId,
        actor: command.claimant ?? grant.claimant,
        detail: { ticketId: ticket.ticketId, grantId: grant.grantId, roundNo: grant.roundNo, via: 'share-code' },
      })
      return { share: clone(shareRecord), grant: clone(grant), ticket: clone(ticket) }
    })
  }

  private createGrant(state: HandoffState, share: HandoffApplication, ticket: EntryTicket | undefined, claimant?: string): Grant {
    const roundNo = state.grants.filter((g) => g.shareId === share.shareId).length + 1
    // 入场时获准的证据 = 发布冻结证据 ∩ 当前权限范围，之后权限变化不改动本快照。
    const entitlement = sliceEvidence(share.evidence, share.scope)
    const grant: Grant = {
      grantId: nextId(state, 'GR-'),
      token: `grt_${randomToken(16, this.random)}`,
      shareId: share.shareId,
      roundNo,
      ticketId: ticket?.ticketId,
      claimant: claimant?.trim() || ticket?.claimant || '接收人',
      status: 'claimed',
      entryVersion: share.version,
      permissionVersionAtEntry: share.permissionVersion,
      entitlement,
      claimedAt: this.now(),
    }
    state.grants.push(grant)
    return grant
  }

  // ---------------------------------------------------------------- 撤回与权限变更

  /** 发布人撤回分享（CAS 可选）。撤回使旧入口失效、进行中复查明确中止。 */
  withdrawShare(share: string, command: WithdrawShareCommand = {}): OpResult<WithdrawResult> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      if (command.expectedVersion !== undefined && command.expectedVersion !== shareRecord.version) {
        this.audit(state, 'share.withdraw.conflict', {
          shareId: shareRecord.shareId,
          actor: command.actor ?? shareRecord.publisher,
          result: 'denied',
          detail: { expected: command.expectedVersion, actual: shareRecord.version },
        })
        throw new HandoffError('VERSION_CONFLICT', `分享状态已变更（当前版本 v${shareRecord.version}），请刷新后再撤回`)
      }
      if (shareRecord.status === 'withdrawn') {
        return { share: clone(shareRecord), changed: false, rejectedTickets: 0, blockedReviews: 0 }
      }
      shareRecord.status = 'withdrawn'
      shareRecord.withdrawnAt = this.now()
      shareRecord.withdrawReason = command.reason?.trim() || '发布人撤回观测交接'
      shareRecord.version += 1

      let rejectedTickets = 0
      for (const ticket of state.tickets) {
        if (ticket.shareId === shareRecord.shareId && ticket.status === 'issued') {
          ticket.status = 'rejected'
          ticket.rejectReason = '分享已撤回，旧入口不得转为获准访问'
          rejectedTickets += 1
        }
      }
      let blockedReviews = 0
      for (const review of state.reviews) {
        if (review.shareId === shareRecord.shareId && review.status === 'in_progress') {
          this.blockReviewForWithdrawal(state, review, `分享已于 ${shareRecord.withdrawnAt} 撤回生效，按规则不能继续办理；入场时获准的证据仍可只读追查`)
          blockedReviews += 1
        }
      }
      this.audit(state, 'share.withdraw', {
        shareId: shareRecord.shareId,
        actor: command.actor ?? shareRecord.publisher,
        detail: { reason: shareRecord.withdrawReason, rejectedTickets, blockedReviews, version: shareRecord.version },
      })
      return { share: clone(shareRecord), changed: true, rejectedTickets, blockedReviews }
    })
  }

  /**
   * 权限变更：只能在发布时冻结证据范围内收窄/恢复；生成新权限版本，
   * 已签发授权的入场快照与审计保持不变（原有授权仍可追查）。
   */
  changePermission(share: string, command: PermissionChangeCommand): OpResult<HandoffApplication> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      if (shareRecord.status === 'withdrawn') {
        throw new HandoffError('SHARE_WITHDRAWN', '分享已撤回，不能再变更权限；历史授权仍可在原申请中追查')
      }
      if (command.expectedPermissionVersion !== undefined && command.expectedPermissionVersion !== shareRecord.permissionVersion) {
        throw new HandoffError('VERSION_CONFLICT', `权限版本已变更（当前 v${shareRecord.permissionVersion}），请刷新后重试`)
      }
      const evidenceIds = new Set(shareRecord.evidence.resourceIds)
      const tagEvidenceIds = new Set(shareRecord.evidence.tagIds)
      const requestEvidenceIds = new Set(shareRecord.evidence.requestIds)

      let nextScope: EvidenceScope
      if (command.resourceIds !== undefined) {
        const invalid = command.resourceIds.filter((id) => !evidenceIds.has(id))
        if (invalid.length) {
          throw new HandoffError('EVIDENCE_NOT_APPROVED', `权限变更不能超出发布时获准的证据范围：${invalid.join('、')}`)
        }
        nextScope = scopeFromResources(shareRecord.evidence, command.resourceIds)
      } else {
        nextScope = { ...shareRecord.scope }
      }
      if (command.tagIds !== undefined) {
        const invalid = command.tagIds.filter((id) => !tagEvidenceIds.has(id))
        if (invalid.length) throw new HandoffError('EVIDENCE_NOT_APPROVED', `标签不在发布时获准范围内：${invalid.join('、')}`)
        nextScope.tagIds = [...new Set(command.tagIds)]
      }
      if (command.requestIds !== undefined) {
        const invalid = command.requestIds.filter((id) => !requestEvidenceIds.has(id))
        if (invalid.length) throw new HandoffError('EVIDENCE_NOT_APPROVED', `请求不在发布时获准范围内：${invalid.join('、')}`)
        nextScope.requestIds = [...new Set(command.requestIds)]
      }

      const before = clone(shareRecord.scope)
      shareRecord.scope = nextScope
      shareRecord.permissionVersion += 1
      shareRecord.version += 1
      this.audit(state, 'permission.change', {
        shareId: shareRecord.shareId,
        actor: command.actor ?? shareRecord.publisher,
        detail: {
          reason: command.reason,
          permissionVersion: shareRecord.permissionVersion,
          before,
          after: clone(nextScope),
          preservedGrants: state.grants.filter((g) => g.shareId === shareRecord.shareId).length,
        },
      })
      return clone(shareRecord)
    })
  }

  /** 撤销某一次办理轮次的授权（权限变更的强形式）；记录保留可追查。 */
  revokeGrant(share: string, grantId: string, command: RevokeGrantCommand = {}): OpResult<Grant> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      const grant = state.grants.find((g) => g.grantId === grantId && g.shareId === shareRecord.shareId)
      if (!grant) throw new HandoffError('GRANT_NOT_FOUND', `没有找到 ${shareRecord.shareId} 下的授权轮次 ${grantId}`)
      if (grant.status === 'revoked') return clone(grant)
      grant.status = 'revoked'
      grant.revokedAt = this.now()
      grant.revokeReason = command.reason?.trim() || '发布人变更权限并撤销该轮授权'
      for (const review of state.reviews) {
        if (review.grantId === grant.grantId && review.status === 'in_progress') {
          this.blockReviewForWithdrawal(state, review, `该轮授权已被撤销：${grant.revokeReason}，不能继续办理`)
        }
      }
      this.audit(state, 'grant.revoke', {
        shareId: shareRecord.shareId,
        actor: command.actor ?? shareRecord.publisher,
        detail: { grantId: grant.grantId, roundNo: grant.roundNo, reason: grant.revokeReason },
      })
      return clone(grant)
    })
  }

  // ---------------------------------------------------------------- 个人复查

  startReview(command: StartReviewCommand): OpResult<{ review: PersonalReview; resumed: boolean }> {
    return this.tx((state) => {
      const { grant, share } = this.authorizeGrant(state, command.grantToken, command.grantId)
      if (grant.status === 'revoked') {
        throw new HandoffError('GRANT_REVOKED', `第 ${grant.roundNo} 轮授权已被撤销（${grant.revokeReason ?? '权限变更'}），不能发起复查`)
      }
      const existing = state.reviews
        .filter((r) => r.grantId === grant.grantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      if (existing) {
        if (existing.status === 'blocked' && share.status === 'active' && grant.status === 'claimed') {
          // 极端情况下状态已恢复（不会发生在撤回流程；保留显式分支）
          existing.status = 'in_progress'
          existing.blockReason = undefined
          existing.updatedAt = this.now()
        }
        return { review: clone(existing), resumed: true }
      }
      if (share.status === 'withdrawn') {
        throw new HandoffError('REVIEW_BLOCKED', '分享已撤回生效，不能发起新的个人复查；入场时获准的证据仅供只读追查')
      }
      const review: PersonalReview = {
        reviewId: nextId(state, 'REV-'),
        shareId: share.shareId,
        grantId: grant.grantId,
        roundNo: grant.roundNo,
        reviewer: command.reviewer?.trim() || grant.claimant,
        status: 'in_progress',
        evidenceScope: clone(grant.entitlement),
        items: [],
        createdAt: this.now(),
        updatedAt: this.now(),
        compareEntryIds: [],
      }
      state.reviews.push(review)
      this.audit(state, 'review.start', {
        shareId: share.shareId,
        actor: review.reviewer,
        detail: { reviewId: review.reviewId, grantId: grant.grantId, roundNo: grant.roundNo, scopeResources: review.evidenceScope.resourceIds.length },
      })
      return { review: clone(review), resumed: false }
    })
  }

  /** 提交前/办理中的统一准入：撤回或授权撤销生效即明确拒绝继续。 */
  private requireReviewWritable(state: HandoffState, review: PersonalReview): { grant: Grant; share: HandoffApplication } {
    const grant = state.grants.find((g) => g.grantId === review.grantId)
    if (!grant) throw new HandoffError('GRANT_NOT_FOUND', '复查对应的领取授权不存在')
    const share = state.shares.find((s) => s.shareId === review.shareId)
    if (!share) throw new HandoffError('SHARE_NOT_FOUND', '复查对应的交接申请不存在')
    if (review.status === 'submitted') {
      throw new HandoffError('REVIEW_ALREADY_SUBMITTED', `复查 ${review.reviewId} 已提交，结果已落入对比分析清单，不能再修改`)
    }
    if (review.status === 'blocked') {
      throw new HandoffError('REVIEW_BLOCKED', review.blockReason || '复查已中止，不能继续办理')
    }
    if (share.status === 'withdrawn') {
      this.blockReviewForWithdrawal(state, review, `分享已于 ${share.withdrawnAt ?? '此前'} 撤回生效，按规则不能继续办理`)
      throw new HandoffError('REVIEW_BLOCKED', '分享已撤回：撤回生效后不能继续个人复查；入场时获准的证据仍可只读查看')
    }
    if (grant.status === 'revoked') {
      this.blockReviewForWithdrawal(state, review, `第 ${grant.roundNo} 轮授权已被撤销，不能继续办理`)
      throw new HandoffError('REVIEW_BLOCKED', '该轮授权已因权限变更被撤销，不能继续个人复查')
    }
    return { grant, share }
  }

  private loadReview(state: HandoffState, command: { reviewId?: string; grantToken?: string }): PersonalReview {
    if (command.reviewId) {
      const review = state.reviews.find((r) => r.reviewId === command.reviewId)
      if (!review) throw new HandoffError('REVIEW_NOT_FOUND', `没有找到复查 ${command.reviewId}`)
      if (command.grantToken) {
        const { grant } = this.authorizeGrant(state, command.grantToken)
        if (grant.grantId !== review.grantId) {
          this.audit(state, 'access.denied', { shareId: review.shareId, result: 'denied', detail: { reason: 'cross_round_review' } })
          throw new HandoffError('FORBIDDEN_OTHER_ROUND', '不能使用其他办理轮次的令牌操作本轮复查')
        }
      }
      return review
    }
    if (command.grantToken) {
      const { grant } = this.authorizeGrant(state, command.grantToken)
      const review = state.reviews.filter((r) => r.grantId === grant.grantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      if (!review) throw new HandoffError('REVIEW_NOT_FOUND', '该授权轮次还没有已开始的个人复查')
      return review
    }
    throw new HandoffError('VALIDATION_FAILED', '需要提供复查编号或授权令牌')
  }

  addReviewItem(command: AddReviewItemCommand): OpResult<PersonalReview> {
    return this.tx((state) => {
      const review = this.loadReview(state, command)
      this.requireReviewWritable(state, review)
      const item = command.item
      const resourceId = item.resourceId?.trim()
      if (!resourceId || !review.evidenceScope.resourceIds.includes(resourceId)) {
        throw new HandoffError('EVIDENCE_NOT_APPROVED', `资源「${resourceId ?? ''}」不在入场时获准的证据范围内，只能使用发布时获准的证据`)
      }
      if (item.tagId && !review.evidenceScope.tagIds.includes(item.tagId)) {
        throw new HandoffError('EVIDENCE_NOT_APPROVED', `标签「${item.tagId}」不属于本轮获准证据，不能读取或引用其他轮次的标签`)
      }
      if (item.requestId && !review.evidenceScope.requestIds.includes(item.requestId)) {
        throw new HandoffError('EVIDENCE_NOT_APPROVED', `请求「${item.requestId}」不属于本轮获准证据，不能读取其他轮次的请求`)
      }
      const finding = item.finding?.trim()
      if (!finding) throw new HandoffError('VALIDATION_FAILED', '复查结论不能为空')
      const checklistItem = {
        itemId: nextId(state, 'ITEM-'),
        resourceId,
        tagId: item.tagId?.trim() || undefined,
        requestId: item.requestId?.trim() || undefined,
        finding,
        ratio: item.ratio?.trim() || undefined,
        createdAt: this.now(),
      }
      review.items.push(checklistItem)
      review.updatedAt = this.now()
      return clone(review)
    })
  }

  removeReviewItem(command: RemoveReviewItemCommand): OpResult<PersonalReview> {
    return this.tx((state) => {
      const review = this.loadReview(state, { reviewId: command.reviewId })
      this.requireReviewWritable(state, review)
      const index = review.items.findIndex((i) => i.itemId === command.itemId)
      if (index < 0) throw new HandoffError('ITEM_NOT_FOUND', `没有找到复查清单项 ${command.itemId}`)
      review.items.splice(index, 1)
      review.updatedAt = this.now()
      return clone(review)
    })
  }

  /** 提交实际复查：结果经 sink 写入 compare 对比分析清单，并签发确认回执。 */
  submitReview(command: SubmitReviewCommand): OpResult<{ review: PersonalReview; receipt: ConfirmationReceipt; compareEntryIds: number[] }> {
    return this.tx((state) => {
      const review = this.loadReview(state, command)
      this.requireReviewWritable(state, review)
      if (review.items.length === 0) {
        throw new HandoffError('CHECKLIST_EMPTY', '对比分析清单至少需要一条基于获准证据的复查结果才能提交')
      }
      // 先把结果落到 compare 清单（浏览器层走统一 local-service），再定稿交接状态。
      let compareEntryIds: number[] = []
      if (this.sinks?.landCompareItems) {
        compareEntryIds = this.sinks.landCompareItems(clone(review), clone(review.items)) ?? []
      }
      review.compareEntryIds = compareEntryIds
      review.status = 'submitted'
      review.submittedAt = this.now()
      review.updatedAt = review.submittedAt
      const receipt: ConfirmationReceipt = {
        receiptId: nextId(state, 'RCPT-'),
        shareId: review.shareId,
        reviewId: review.reviewId,
        grantId: review.grantId,
        status: 'pending',
        issuedAt: this.now(),
      }
      state.receipts.push(receipt)
      review.receiptId = receipt.receiptId
      this.audit(state, 'review.submit', {
        shareId: review.shareId,
        actor: review.reviewer,
        detail: {
          reviewId: review.reviewId,
          grantId: review.grantId,
          roundNo: review.roundNo,
          itemCount: review.items.length,
          compareEntryIds,
          receiptId: receipt.receiptId,
        },
      })
      return { review: clone(review), receipt: clone(receipt), compareEntryIds: [...compareEntryIds] }
    })
  }

  /** 确认回执返回（可在分享撤回之后补记，审计不断链）。 */
  returnReceipt(receiptId: string, command: ReturnReceiptCommand = {}): OpResult<ConfirmationReceipt> {
    return this.tx((state) => {
      const receipt = state.receipts.find((r) => r.receiptId === receiptId)
      if (!receipt) throw new HandoffError('RECEIPT_NOT_FOUND', `没有找到确认回执 ${receiptId}`)
      if (receipt.status === 'returned') return clone(receipt)
      receipt.status = 'returned'
      receipt.returnedAt = this.now()
      receipt.returnActor = command.actor?.trim() || 'confirmation-channel'
      this.audit(state, 'receipt.return', {
        shareId: receipt.shareId,
        actor: receipt.returnActor,
        detail: { receiptId: receipt.receiptId, reviewId: receipt.reviewId },
      })
      return clone(receipt)
    })
  }

  /**
   * 重开复查：按入场时获准的证据判断能否继续；撤回已生效则明确不能继续。
   * 这是接收人重开页面时的唯一入口查询。
   */
  resumeReview(command: ResumeReviewCommand): OpResult<ResumeView> {
    return this.tx((state) => {
      let review: PersonalReview | undefined
      if (command.reviewId) review = state.reviews.find((r) => r.reviewId === command.reviewId)
      else if (command.grantToken) {
        const { grant } = this.authorizeGrant(state, command.grantToken)
        review = state.reviews.filter((r) => r.grantId === grant.grantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      }
      if (!review) {
        return { found: false, canContinue: false, phase: 'none', message: '还没有已开始的个人复查，请先领取入口并发起复查' } as ResumeView
      }
      const grant = state.grants.find((g) => g.grantId === review.grantId)
      const share = state.shares.find((s) => s.shareId === review.shareId)
      const receipt = state.receipts.find((r) => r.receiptId === review.receiptId)
      const base = { review: clone(review), grant: grant ? clone(grant) : undefined, share: share ? clone(share) : undefined, receipt: receipt ? clone(receipt) : undefined }

      if (review.status === 'submitted') {
        return { ...base, found: true, canContinue: false, phase: 'submitted', message: '复查已提交，个人复查结果已落到对比分析清单；确认回执可在原申请中追查' }
      }
      if (review.status === 'blocked') {
        return { ...base, found: true, canContinue: false, phase: 'blocked', message: review.blockReason || '复查已中止，不能继续办理' }
      }
      if (share && share.status === 'withdrawn') {
        this.blockReviewForWithdrawal(state, review, `分享已于 ${share.withdrawnAt ?? '此前'} 撤回生效，重开后不能继续办理；可按入场时获准的证据只读查看已观察资源`)
        return { ...base, review: clone(review), found: true, canContinue: false, phase: 'blocked', message: `分享已撤回并生效（${share.withdrawnAt ?? ''}）：本次复查不能继续；入场时获准的证据与已填结果仍可只读查看` }
      }
      if (grant && grant.status === 'revoked') {
        this.blockReviewForWithdrawal(state, review, `第 ${grant.roundNo} 轮授权已被撤销，重开后不能继续办理`)
        return { ...base, review: clone(review), found: true, canContinue: false, phase: 'blocked', message: '该轮授权已因权限变更被撤销：复查不能继续，原授权记录仍可追查' }
      }
      return { ...base, found: true, canContinue: true, phase: 'in_progress', message: '可按领取入场时获准的证据继续办理个人复查' }
    })
  }

  // ---------------------------------------------------------------- 轮次隔离读取

  /** 读取本授权轮次入场快照中的获准证据（资源/标签/请求同源冻结）。 */
  readGrantEvidence(grantToken: string): OpResult<EvidenceSnapshot> {
    return this.tx((state) => {
      const { grant } = this.authorizeGrant(state, grantToken)
      return clone(grant.entitlement)
    })
  }

  readRoundTags(grantToken: string): OpResult<EvidenceSnapshot['tags']> {
    return this.tx((state) => {
      const { grant } = this.authorizeGrant(state, grantToken)
      return clone(grant.entitlement.tags)
    })
  }

  readRoundRequests(grantToken: string): OpResult<EvidenceSnapshot['requests']> {
    return this.tx((state) => {
      const { grant } = this.authorizeGrant(state, grantToken)
      return clone(grant.entitlement.requests)
    })
  }

  /** 显式按资源 id 读取：越权读取其他轮次资源一律拒绝并留审计。 */
  readRoundResource(grantToken: string, resourceId: string): OpResult<UsableResourceView | { resource: import('./types').ObservedResource }> {
    return this.tx((state) => {
      const { grant, share } = this.authorizeGrant(state, grantToken)
      const resource = grant.entitlement.resources.find((r) => r.resourceId === resourceId)
      if (!resource) {
        this.audit(state, 'access.denied', {
          shareId: share.shareId,
          actor: `grant:${grant.grantId}`,
          result: 'denied',
          detail: { reason: 'resource_outside_round', resourceId, roundNo: grant.roundNo },
        })
        throw new HandoffError('FORBIDDEN_OTHER_ROUND', `资源「${resourceId}」不属于第 ${grant.roundNo} 轮入场获准范围，未授权者不得读取其他轮次的标签或请求`)
      }
      return { resource: clone(resource) }
    })
  }

  /** 凭令牌访问指定办理轮次：令牌所属轮次与目标不一致即拒绝。 */
  readGrantRound(grantToken: string, grantId: string): OpResult<Grant> {
    return this.tx((state) => {
      const { grant } = this.authorizeGrant(state, grantToken)
      if (grant.grantId !== grantId) {
        this.audit(state, 'access.denied', { result: 'denied', actor: `grant:${grant.grantId}`, detail: { reason: 'cross_round_grant', targetGrantId: grantId } })
        throw new HandoffError('FORBIDDEN_OTHER_ROUND', '不能用本轮令牌读取其他办理轮次的标签或请求')
      }
      return clone(grant)
    })
  }

  getReviewByToken(grantToken: string): OpResult<PersonalReview> {
    return this.tx((state) => clone(this.loadReview(state, { grantToken })))
  }

  // ---------------------------------------------------------------- 跨浏览器交接包

  buildPackage(share: string): OpResult<PackageBuildResult> {
    return this.tx((state) => {
      const shareRecord = this.requireShare(state, share)
      const pkg = buildHandoffPackage(shareRecord, this.clock)
      const encoded = encodePackage(pkg)
      this.audit(state, 'package.build', { shareId: shareRecord.shareId, actor: shareRecord.publisher, detail: { packageId: pkg.packageId } })
      return { packageId: pkg.packageId, encoded }
    })
  }

  acceptPackage(encoded: string, command: { actor?: string } = {}): OpResult<AcceptPackageResult> {
    return this.tx((state) => {
      let pkg: HandoffPackage
      try {
        pkg = decodePackage(encoded)
      } catch (error) {
        if (error instanceof PackageError) throw error
        throw new HandoffError('PACKAGE_INVALID', '交接包无法解析')
      }
      const existing = state.shares.find((s) => s.shareId === pkg.share.shareId)
      if (existing) {
        return { share: clone(existing), imported: false, packageId: pkg.packageId }
      }
      const shareRecord = clone(pkg.share)
      shareRecord.origin = 'package'
      shareRecord.packageId = pkg.packageId
      state.shares.push(shareRecord)
      this.audit(state, 'package.accept', {
        shareId: shareRecord.shareId,
        actor: command.actor ?? '接收人',
        detail: { packageId: pkg.packageId, importedResources: shareRecord.evidence.resourceIds.length },
      })
      return { share: clone(shareRecord), imported: true, packageId: pkg.packageId }
    })
  }
}

/** 列表视图用的轮次类型（与领域模型同构，单独命名避免循环导出歧义）。 */
export type ObservationRoundView = import('./types').ObservationRound
