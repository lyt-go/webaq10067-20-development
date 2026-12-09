<template>
  <section class="page handoff-page" data-testid="handoff-page">
    <header class="page-head">
      <div>
        <h2>只读生产浏览器观测交接</h2>
        <p class="page-desc">
          发布人选取一轮真实首开与点击证据并冻结发布；接收人凭领取入口，只在发布时获准的证据范围内发起个人复查，
          复查结果落入「对比分析」清单。撤回竞争、权限变更、同分享多轮办理与跨轮读取隔离均留痕可追查。
        </p>
      </div>
      <div class="page-actions">
        <a class="btn" href="/desk.html" target="_blank" rel="noopener" data-testid="handoff-open-desk">打开真实图册 /desk.html</a>
        <button class="btn" type="button" data-testid="handoff-refresh" @click="refreshAll">刷新交接数据</button>
        <button class="btn ghost" type="button" data-testid="handoff-reset" @click="onReset">
          {{ confirmReset ? '再次点击确认清空交接数据' : '重置交接数据' }}
        </button>
      </div>
    </header>

    <div v-if="notice" class="handoff-notice" :class="`notice-${notice.kind}`" data-testid="handoff-message" :data-kind="notice.kind">
      {{ notice.text }}
    </div>

    <section class="handoff-card" data-testid="handoff-package-import">
      <h3>跨浏览器接收只读交接包</h3>
      <p class="hint">
        在没有原记录的另一浏览器，打开发布人给出的 <code>?pkg=…</code> 交接链接会自动导入冻结证据；
        也可以粘贴交接链接 / 交接码，或选择导出的交接包文件。导入后仍需「领取」才生成你的办理轮次授权。
      </p>
      <div class="handoff-form-row">
        <input v-model="packageInput" class="handoff-input" data-testid="handoff-package-input" placeholder="粘贴交接链接或交接码" />
        <button class="btn primary" type="button" data-testid="handoff-accept-package" @click="acceptPackageInput">导入交接包</button>
        <label class="btn file-label" data-testid="handoff-package-file-label">
          选择交接包文件
          <input type="file" accept="application/json,.txt,.handoff" data-testid="handoff-package-file" @change="onPackageFile" />
        </label>
      </div>
    </section>

    <div class="handoff-grid">
      <!-- ============================ 发布人 ============================ -->
      <section class="handoff-card" data-testid="handoff-publisher">
        <h3>① 发布人：选取一轮真实首开与点击证据</h3>

        <div class="publisher-form">
          <label class="handoff-field">
            <span>发布人身份</span>
            <input v-model="publisherName" class="handoff-input" data-testid="handoff-publisher-name" placeholder="发布人" />
          </label>
          <label class="handoff-field grow">
            <span>交接标题（可选）</span>
            <input v-model="shareTitle" class="handoff-input" data-testid="handoff-share-title" placeholder="如：北岭图册 12 月真实观测交接" />
          </label>
        </div>

        <label class="handoff-field">
          <span>真实观测轮次（来自 /desk.html 的首开 + 点击记录）</span>
          <select v-model="selectedRoundId" class="handoff-input" data-testid="handoff-round-select" @change="onRoundChange">
            <option value="" disabled>请选择一轮观测</option>
            <option v-for="round in rounds" :key="round.roundId" :value="round.roundId" :data-testid="`handoff-round-option-${round.roundId}`">
              {{ round.roundId }} · {{ round.title }} · 资源 {{ round.resources.length }} / 事件 {{ round.events.length }} · {{ formatDateTime(round.startedAt) }}
            </option>
          </select>
        </label>

        <div v-if="selectedRound" class="round-evidence" data-testid="handoff-round-evidence">
          <p class="hint">勾选本次发布获准的已实际观察资源（默认整轮全选）；发布后证据冻结，接收人只能使用这些资源。</p>
          <div v-if="!selectedRoundHasClick" class="round-incomplete" data-testid="handoff-round-incomplete">
            该轮只有首开记录，还没有点击「查看沿线剖面」的证据。交接要求选取一轮同时包含真实首开与点击的证据；可回到图册页点击按钮补全后刷新列表。
          </div>
          <div class="resource-check-grid">
            <label v-for="resource in selectedRound.resources" :key="resource.resourceId" class="resource-check" :data-testid="`handoff-evidence-resource-${resource.resourceId}`">
              <input
                type="checkbox"
                :value="resource.resourceId"
                :checked="selectedResourceIds.includes(resource.resourceId)"
                :data-testid="`handoff-evidence-check-${resource.resourceId}`"
                @change="toggleResource(resource.resourceId, ($event.target as HTMLInputElement).checked)"
              />
              <span>
                <strong>{{ resource.name }}</strong>
                <small>{{ resource.resourceId }} · {{ resource.kind }} · {{ formatDateTime(resource.at) }}</small>
              </span>
            </label>
          </div>
          <div class="round-extra">
            <span>标签 {{ selectedRound.tags.length }} 个：</span>
            <span v-for="tag in selectedRound.tags" :key="tag.tagId" class="chip" :data-testid="`handoff-round-tag-${tag.tagId}`">{{ tag.label }}</span>
          </div>
          <div class="round-extra">
            <span>请求 {{ selectedRound.requests.length }} 条：</span>
            <code v-for="req in selectedRound.requests" :key="req.requestId" class="chip code-chip" :data-testid="`handoff-round-request-${req.requestId}`">{{ req.url }}</code>
          </div>
          <div v-if="selectedRound.confirmationRecords.length" class="confirm-records-local" data-testid="handoff-round-confirm-records">
            打开图册时查到本机确认记录：
            <span v-for="rec in selectedRound.confirmationRecords" :key="rec.code" class="chip ok-chip">{{ rec.title }}（{{ rec.code }} · {{ rec.status }}）</span>
          </div>
        </div>
        <div v-else class="empty-hint" data-testid="handoff-round-empty">
          还没有观测轮次。请先在同一浏览器打开
          <a href="/desk.html" target="_blank" rel="noopener">真实图册 /desk.html</a>
          并点击「查看沿线剖面」，再回到本页点「刷新交接数据」。
        </div>

        <div class="page-actions">
          <button class="btn primary" type="button" data-testid="handoff-publish" :disabled="!selectedRoundId" @click="doPublish">
            发布只读观测交接（冻结获准证据）
          </button>
        </div>

        <h3 class="section-title">我的分享 / 原申请（{{ shares.length }}）</h3>
        <div v-if="!shares.length" class="empty-state">尚未发布任何观测交接。</div>
        <article
          v-for="share in shares"
          :key="share.shareId"
          class="share-card"
          data-testid="handoff-share-row"
          :data-share-id="share.shareId"
          :data-share-status="share.status"
        >
          <div class="share-head">
            <strong data-testid="handoff-share-title">{{ share.title }}</strong>
            <span class="badge" :class="share.status === 'active' ? 'badge-active' : 'badge-withdrawn'" :data-testid="`handoff-share-status-${share.shareId}`">
              {{ share.status === 'active' ? '分享中' : '已撤回' }}
            </span>
          </div>
          <div class="share-meta">
            <span :data-testid="`handoff-share-id-${share.shareId}`">{{ share.shareId }}</span>
            · 短码 {{ share.code }} · 发布人 {{ share.publisher }}
            · 状态版本 v{{ share.version }} / 权限版本 v{{ share.permissionVersion }}
            · {{ formatDateTime(share.createdAt) }}
          </div>
          <div class="share-evidence-line">
            冻结证据：资源 {{ share.evidence.resourceIds.length }} · 标签 {{ share.evidence.tagIds.length }} · 请求 {{ share.evidence.requestIds.length }}
            （轮次 {{ share.roundId }}）；当前范围：资源 {{ share.scope.resourceIds.length }}
          </div>
          <div class="share-actions">
            <button class="btn" type="button" :data-testid="`handoff-inspect-${share.shareId}`" @click="openInspect(share.shareId)">查看原申请与追查</button>
            <button class="btn" type="button" :data-testid="`handoff-issue-entry-${share.shareId}`" :disabled="share.status !== 'active'" @click="doIssueEntry(share)">生成领取入口</button>
            <button class="btn" type="button" :data-testid="`handoff-export-package-${share.shareId}`" @click="doExportPackage(share)">导出只读交接包</button>
            <button class="btn" type="button" :data-testid="`handoff-permission-${share.shareId}`" @click="togglePermPanel(share.shareId)">变更权限</button>
            <button
              class="btn danger"
              type="button"
              :data-testid="confirmWithdrawId === share.shareId ? `handoff-withdraw-confirm-${share.shareId}` : `handoff-withdraw-${share.shareId}`"
              :disabled="share.status === 'withdrawn'"
              @click="doWithdraw(share)"
            >
              {{ confirmWithdrawId === share.shareId ? '再次点击确认撤回（旧入口立即失效）' : '撤回分享' }}
            </button>
          </div>

          <div v-if="permPanelShareId === share.shareId" class="perm-panel" data-testid="handoff-permission-panel">
            <p class="hint">权限变更只能在发布时冻结的证据范围内收窄或恢复；已领取授权保留入场快照，仍可追查。</p>
            <div class="resource-check-grid">
              <label v-for="resource in share.evidence.resources" :key="resource.resourceId" class="resource-check">
                <input
                  type="checkbox"
                  :checked="permResourceIds.includes(resource.resourceId)"
                  :data-testid="`handoff-perm-check-${resource.resourceId}`"
                  @change="togglePermResource(resource.resourceId, ($event.target as HTMLInputElement).checked)"
                />
                <span><strong>{{ resource.name }}</strong><small>{{ resource.resourceId }}</small></span>
              </label>
            </div>
            <div class="page-actions">
              <button class="btn primary" type="button" data-testid="handoff-permission-apply" @click="applyPermission(share)">应用权限变更</button>
              <button class="btn ghost" type="button" @click="permPanelShareId = ''">取消</button>
            </div>
          </div>

          <div v-if="packageShareId === share.shareId && packageEncoded" class="package-box" data-testid="handoff-package-box">
            <label>交接链接（另一浏览器打开即导入冻结证据）</label>
            <input class="handoff-input" readonly :value="packageUrl" data-testid="handoff-package-url" @focus="($event.target as HTMLInputElement).select()" />
            <div class="page-actions">
              <button class="btn" type="button" data-testid="handoff-copy-package" @click="copyText(packageUrl)">复制链接</button>
              <button class="btn" type="button" data-testid="handoff-download-package" @click="downloadPackage(share)">下载交接包文件</button>
            </div>
          </div>
        </article>
      </section>

      <!-- ============================ 接收人 ============================ -->
      <section class="handoff-card" data-testid="handoff-receiver">
        <h3>② 接收人：领取入口并发起个人复查</h3>

        <div class="claim-form">
          <label class="handoff-field">
            <span>接收人身份</span>
            <input v-model="receiverName" class="handoff-input" data-testid="handoff-receiver-name" placeholder="receiver-1" />
          </label>
          <label class="handoff-field">
            <span>分享编号 / 短码</span>
            <input v-model="shareCodeInput" class="handoff-input" data-testid="handoff-share-code" placeholder="HAND-0001 或 HD-XXXX" />
          </label>
          <label class="handoff-field grow">
            <span>旧入口令牌（?entry= 链接里的 ent_…，可选）</span>
            <input v-model="entryTokenInput" class="handoff-input" data-testid="handoff-entry-token-input" placeholder="ent_…" />
          </label>
          <button class="btn primary claim-btn" type="button" data-testid="handoff-claim" @click="doClaim">领取并进入复查</button>
        </div>
        <p class="hint">
          带入口令牌时按「旧入口赎回」处理：领取提交的瞬间会复查分享状态，撤回之后才进入的旧入口会被拒绝，不会变成获准访问。
        </p>

        <div class="resume-bar">
          <label class="handoff-field grow">
            <span>重开后恢复复查（授权令牌 grt_… 或复查编号 REV-…）</span>
            <input v-model="resumeTokenInput" class="handoff-input" data-testid="handoff-resume-token" placeholder="grt_… / REV-…" />
          </label>
          <button class="btn" type="button" data-testid="handoff-resume-by-token" @click="resumeByInput">恢复办理</button>
        </div>

        <div v-if="resume && resume.found && resume.review" class="review-workspace" data-testid="handoff-review-workspace" :data-status="resume.review.status">
          <div class="review-head">
            <h4>
              个人复查 {{ resume.review.reviewId }}
              <span class="round-tag">第 {{ resume.review.roundNo }} 次办理轮次</span>
            </h4>
            <span class="badge" :class="reviewBadgeClass(resume.review.status)" data-testid="handoff-review-status">{{ reviewStatusText(resume.review.status) }}</span>
          </div>
          <p class="resume-message" data-testid="handoff-review-message">{{ resume.message }}</p>

          <div v-if="resume.phase === 'blocked'" class="blocked-box" data-testid="handoff-review-blocked">
            <strong>明确不能继续办理</strong>
            <p>{{ resume.message }}</p>
            <p class="hint">已填复查条目与入场证据仍保留，可只读核对；原申请中的授权与审计仍可追查。</p>
          </div>

          <div class="evidence-box">
            <h5>入场时获准的证据（重开后按此办理，不得超出）</h5>
            <ul class="evidence-list" data-testid="handoff-review-evidence">
              <li
                v-for="resource in resume.review.evidenceScope.resources"
                :key="resource.resourceId"
                :data-testid="`handoff-allowed-resource-${resource.resourceId}`"
                :data-resource-id="resource.resourceId"
              >
                <strong>{{ resource.name }}</strong>
                <code>{{ resource.resourceId }}</code>
              </li>
              <li v-if="!resume.review.evidenceScope.resources.length" class="empty-state">入场快照中没有资源</li>
            </ul>
            <div class="evidence-tags">
              <span class="hint">获准标签：</span>
              <span v-for="tag in resume.review.evidenceScope.tags" :key="tag.tagId" class="chip" :data-testid="`handoff-allowed-tag-${tag.tagId}`">{{ tag.label }}</span>
              <span v-if="!resume.review.evidenceScope.tags.length" class="hint">无</span>
            </div>
            <div class="evidence-tags">
              <span class="hint">获准请求：</span>
              <code v-for="req in resume.review.evidenceScope.requests" :key="req.requestId" class="chip code-chip" :data-testid="`handoff-allowed-request-${req.requestId}`">{{ req.url }}</code>
              <span v-if="!resume.review.evidenceScope.requests.length" class="hint">无</span>
            </div>
          </div>

          <form v-if="resume.phase === 'in_progress'" class="check-form" data-testid="handoff-check-form" @submit.prevent="addCheckItem">
            <label class="handoff-field">
              <span>采用的获准资源</span>
              <select v-model="itemForm.resourceId" class="handoff-input" data-testid="handoff-check-resource">
                <option value="" disabled>选择证据资源</option>
                <option v-for="resource in resume.review.evidenceScope.resources" :key="resource.resourceId" :value="resource.resourceId" :data-testid="`handoff-check-resource-option-${resource.resourceId}`">
                  {{ resource.name }}（{{ resource.resourceId }}）
                </option>
              </select>
            </label>
            <label class="handoff-field">
              <span>关联标签（可选）</span>
              <select v-model="itemForm.tagId" class="handoff-input" data-testid="handoff-check-tag">
                <option value="">不关联标签</option>
                <option v-for="tag in resume.review.evidenceScope.tags" :key="tag.tagId" :value="tag.tagId">{{ tag.label }}</option>
              </select>
            </label>
            <label class="handoff-field">
              <span>差异比率 %（可选）</span>
              <input v-model="itemForm.ratio" class="handoff-input" data-testid="handoff-check-ratio" placeholder="如 12.5 或 -8.3" />
            </label>
            <label class="handoff-field wide">
              <span>个人复查结论（只能基于所选获准证据）</span>
              <textarea v-model="itemForm.finding" rows="2" class="handoff-input" data-testid="handoff-check-finding" placeholder="记录你对该资源的复查发现"></textarea>
            </label>
            <div class="page-actions">
              <button class="btn primary" type="submit" data-testid="handoff-add-check-item">加入对比分析清单</button>
            </div>
          </form>

          <ul class="check-items" data-testid="handoff-check-items">
            <li
              v-for="item in resume.review.items"
              :key="item.itemId"
              class="check-item"
              :data-testid="`handoff-check-item-${item.itemId}`"
              :data-resource-id="item.resourceId"
            >
              <div class="check-item-main">
                <span class="item-resource">{{ resourceNameOf(resume.review, item.resourceId) }}</span>
                <span class="item-finding">{{ item.finding }}</span>
              </div>
              <div class="check-item-side">
                <span v-if="item.ratio" class="chip">{{ item.ratio }}%</span>
                <button v-if="resume.phase === 'in_progress'" class="link" type="button" :data-testid="`handoff-remove-item-${item.itemId}`" @click="removeCheckItem(item.itemId)">移除</button>
              </div>
            </li>
            <li v-if="!resume.review.items.length" class="empty-state">清单还没有复查条目，先从上方获准证据添加。</li>
          </ul>

          <div v-if="resume.phase === 'in_progress'" class="review-actions">
            <button class="btn primary" type="button" data-testid="handoff-submit-review" @click="submitCurrentReview">
              提交实际复查并落到对比分析清单
            </button>
          </div>

          <div v-if="resume.review.status === 'submitted'" class="submitted-box" data-testid="handoff-review-submitted">
            <p>
              个人复查已提交，{{ resume.review.compareEntryIds.length }} 条结果已写入「对比分析」清单（行号
              {{ resume.review.compareEntryIds.join('、') || '—' }}）。
              <a href="/compare" data-testid="handoff-goto-compare">前往对比分析清单查看 →</a>
            </p>
            <div v-if="resume.receipt" class="receipt-box" :data-testid="`handoff-receipt-${resume.receipt.receiptId}`">
              确认回执 <code>{{ resume.receipt.receiptId }}</code>：
              <span class="badge" :class="resume.receipt.status === 'returned' ? 'badge-active' : 'badge-pending'" :data-testid="`handoff-receipt-status-${resume.receipt.receiptId}`">
                {{ resume.receipt.status === 'returned' ? '回执已返回' : '回执待返回' }}
              </span>
              <button
                v-if="resume.receipt.status === 'pending'"
                class="btn"
                type="button"
                :data-testid="`handoff-return-receipt-${resume.receipt.receiptId}`"
                @click="returnReceipt(resume.receipt.receiptId)"
              >
                确认回执返回
              </button>
            </div>
          </div>
        </div>

        <div v-else class="review-empty" data-testid="handoff-review-empty">
          <p class="hint">领取成功后可发起个人复查；第一个接收人已开始的复查，重开页面会按本机会话令牌自动恢复。</p>
          <button v-if="activeGrant" class="btn primary" type="button" data-testid="handoff-start-review" @click="startCurrentReview">
            发起个人复查（第 {{ activeGrant.roundNo }} 轮）
          </button>
        </div>

        <div class="grant-list" data-testid="handoff-grant-list">
          <h5>本机可见的办理轮次授权</h5>
          <table class="data-table compact">
            <thead>
              <tr><th>轮次</th><th>授权</th><th>接收人</th><th>状态</th><th>入场证据</th><th>操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="grant in state.grants" :key="grant.grantId" :data-testid="`handoff-grant-row-${grant.grantId}`">
                <td>第 {{ grant.roundNo }} 次</td>
                <td><code>{{ grant.grantId }}</code></td>
                <td>{{ grant.claimant }}</td>
                <td>
                  <span class="badge" :class="grant.status === 'claimed' ? 'badge-active' : 'badge-withdrawn'" :data-testid="`handoff-grant-status-${grant.grantId}`">
                    {{ grant.status === 'claimed' ? '有效' : '已撤销' }}
                  </span>
                </td>
                <td>{{ grant.entitlement.resourceIds.length }} 资源 / {{ grant.entitlement.tagIds.length }} 标签 / {{ grant.entitlement.requestIds.length }} 请求</td>
                <td>
                  <button class="link" type="button" :data-testid="`handoff-resume-grant-${grant.grantId}`" @click="resumeGrant(grant.token)">恢复复查</button>
                </td>
              </tr>
              <tr v-if="!state.grants.length"><td colspan="6" class="empty-state">尚未领取任何交接。</td></tr>
            </tbody>
          </table>
        </div>

        <div class="round-reader" data-testid="handoff-round-reader">
          <h5>轮次隔离读取校验</h5>
          <p class="hint">用某一轮的授权令牌读取本轮标签/请求；令牌无效或尝试读取其他轮次都会被拒绝并记审计。</p>
          <div class="handoff-form-row">
            <input v-model="readTokenInput" class="handoff-input" data-testid="handoff-read-token" placeholder="授权令牌 grt_…" />
            <button class="btn" type="button" data-testid="handoff-read-tags" @click="readRoundData('tags')">读取本轮标签</button>
            <button class="btn" type="button" data-testid="handoff-read-requests" @click="readRoundData('requests')">读取本轮请求</button>
            <button class="btn" type="button" data-testid="handoff-read-resources" @click="readRoundData('resources')">读取本轮资源</button>
          </div>
          <div v-if="readResult" class="read-result" data-testid="handoff-read-result" :data-ok="String(readResult.ok)">
            <strong :class="readResult.ok ? 'ok-text' : 'error-text'" data-testid="handoff-read-title">{{ readResult.title }}</strong>
            <ul v-if="readResult.items.length" class="read-items">
              <li v-for="(item, idx) in readResult.items" :key="idx" :data-testid="`handoff-read-item-${idx}`">{{ item.text }}</li>
            </ul>
            <p v-if="readResult.message" class="error-text" data-testid="handoff-read-error">{{ readResult.message }}</p>
          </div>
        </div>
      </section>
    </div>

    <!-- ============================ 原申请详情 / 审计 ============================ -->
    <section v-if="detail" class="handoff-card detail-card" data-testid="handoff-application-detail">
      <div class="detail-head">
        <h3>原申请查明 · {{ detail.share.shareId }} {{ detail.share.title }}</h3>
        <button class="btn ghost" type="button" data-testid="handoff-detail-close" @click="detail = null">关闭</button>
      </div>
      <p class="detail-summary" data-testid="handoff-detail-summary">
        状态 <strong>{{ detail.share.status === 'active' ? '分享中' : '已撤回' }}</strong>
        ；版本 v{{ detail.share.version }} / 权限版本 v{{ detail.share.permissionVersion }}
        ；发布人 {{ detail.share.publisher }} ；发布于 {{ formatDateTime(detail.share.publishedAt) }}
        <template v-if="detail.share.withdrawnAt">；撤回生效于 {{ formatDateTime(detail.share.withdrawnAt) }}（{{ detail.share.withdrawReason }}）</template>
      </p>

      <h4>这一次还能采用哪些已实际观察的资源</h4>
      <div class="table-scroll">
        <table class="data-table" data-testid="handoff-usable-table">
          <thead>
            <tr><th>资源编号</th><th>资源</th><th>类型</th><th>实际观察时刻</th><th>发布获准</th><th>当前范围</th><th>入场快照</th><th>本次可用</th><th>说明</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in detail.usableResources" :key="item.resourceId" :data-testid="`handoff-usable-resource-${item.resourceId}`" :data-usable="String(item.usableNow)">
              <td><code>{{ item.resourceId }}</code></td>
              <td>{{ item.name }}</td>
              <td>{{ item.kind }}</td>
              <td>{{ formatDateTime(item.observedAt) }}</td>
              <td>{{ item.approvedAtPublish ? '是' : '否' }}</td>
              <td>{{ item.inCurrentScope ? '在' : '不在' }}</td>
              <td>{{ item.inEntryEntitlement === null ? '—' : item.inEntryEntitlement ? '在' : '不在' }}</td>
              <td>
                <span class="badge" :class="item.usableNow ? 'badge-active' : 'badge-withdrawn'" data-testid="`handoff-usable-flag-${item.resourceId}`">
                  {{ item.usableNow ? '可采用' : '不可用' }}
                </span>
              </td>
              <td>{{ item.reason }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h4>领取入口（旧入口凭证）</h4>
      <div class="table-scroll">
        <table class="data-table" data-testid="handoff-ticket-table">
          <thead><tr><th>入口</th><th>令牌</th><th>状态</th><th>签发时版本</th><th>关联授权</th><th>说明</th></tr></thead>
          <tbody>
            <tr v-for="ticket in detail.tickets" :key="ticket.ticketId" :data-testid="`handoff-ticket-row-${ticket.ticketId}`" :data-ticket-status="ticket.status">
              <td><code>{{ ticket.ticketId }}</code></td>
              <td><code data-testid="`handoff-ticket-token-${ticket.ticketId}`">{{ ticket.token }}</code></td>
              <td>{{ ticketStatusText(ticket.status) }}</td>
              <td>v{{ ticket.shareVersionAtIssue }}</td>
              <td>{{ ticket.grantId || '—' }}</td>
              <td>
                {{ ticket.rejectReason || (ticket.status === 'redeemed' ? `已于 ${formatDateTime(ticket.redeemedAt)} 赎回` : `签发于 ${formatDateTime(ticket.issuedAt)}`) }}
                <a v-if="ticket.status === 'issued'" :href="entryUrl(ticket.token)" data-testid="`handoff-ticket-link-${ticket.ticketId}`">打开入口链接</a>
              </td>
            </tr>
            <tr v-if="!detail.tickets.length"><td colspan="6" class="empty-state">还没有生成领取入口；接收人也可直接用分享编号领取。</td></tr>
          </tbody>
        </table>
      </div>

      <h4>同一次分享的后续办理轮次与授权</h4>
      <div class="table-scroll">
        <table class="data-table" data-testid="handoff-grant-table">
          <thead><tr><th>轮次</th><th>授权编号</th><th>令牌</th><th>接收人</th><th>状态</th><th>入场版本</th><th>入场证据</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="grant in detail.grants" :key="grant.grantId" :data-testid="`handoff-detail-grant-${grant.grantId}`" :data-grant-status="grant.status">
              <td>第 {{ grant.roundNo }} 次办理</td>
              <td><code>{{ grant.grantId }}</code></td>
              <td><code>{{ grant.token }}</code></td>
              <td>{{ grant.claimant }}</td>
              <td>{{ grant.status === 'claimed' ? '授权有效' : `已撤销：${grant.revokeReason ?? ''}` }}</td>
              <td>v{{ grant.entryVersion }} / 权限v{{ grant.permissionVersionAtEntry }}</td>
              <td>资源 {{ grant.entitlement.resourceIds.length }} · 标签 {{ grant.entitlement.tagIds.length }} · 请求 {{ grant.entitlement.requestIds.length }}</td>
              <td>
                <button class="link" type="button" :data-testid="`handoff-resume-detail-grant-${grant.grantId}`" @click="resumeGrant(grant.token)">恢复该轮复查</button>
                <button v-if="grant.status === 'claimed'" class="link danger-link" type="button" :data-testid="`handoff-revoke-grant-${grant.grantId}`" @click="doRevokeGrant(detail.share.shareId, grant.grantId)">撤销该轮授权</button>
              </td>
            </tr>
            <tr v-if="!detail.grants.length"><td colspan="8" class="empty-state">还没有接收人领取。</td></tr>
          </tbody>
        </table>
      </div>

      <h4>个人复查与确认回执</h4>
      <div class="table-scroll">
        <table class="data-table" data-testid="handoff-review-table">
          <thead><tr><th>复查</th><th>轮次</th><th>复查人</th><th>状态</th><th>条目</th><th>compare 行</th><th>回执</th><th>中止原因</th></tr></thead>
          <tbody>
            <tr v-for="review in detail.reviews" :key="review.reviewId" :data-testid="`handoff-review-row-${review.reviewId}`" :data-review-status="review.status">
              <td><code>{{ review.reviewId }}</code></td>
              <td>第 {{ review.roundNo }} 轮</td>
              <td>{{ review.reviewer }}</td>
              <td>{{ reviewStatusText(review.status) }}</td>
              <td>{{ review.items.length }}</td>
              <td>{{ review.compareEntryIds.join('、') || '—' }}</td>
              <td>{{ review.receiptId || '—' }}</td>
              <td>{{ review.blockReason || '—' }}</td>
            </tr>
            <tr v-if="!detail.reviews.length"><td colspan="8" class="empty-state">还没有个人复查。</td></tr>
          </tbody>
        </table>
      </div>

      <h4>本申请审计轨迹（追加、不可改写）</h4>
      <ol class="audit-list" data-testid="handoff-audit-log">
        <li v-for="event in [...detail.audit].reverse()" :key="event.auditId" :data-testid="`handoff-audit-event-${event.auditId}`" :data-result="event.result">
          <span class="audit-time">{{ formatDateTime(event.at) }}</span>
          <span class="audit-action">{{ event.action }}</span>
          <span class="audit-actor">{{ event.actor }}</span>
          <span class="badge" :class="event.result === 'ok' ? 'badge-active' : 'badge-withdrawn'">{{ event.result }}</span>
          <code class="audit-detail">{{ JSON.stringify(event.detail) }}</code>
        </li>
      </ol>
    </section>

    <section class="handoff-card" data-testid="handoff-audit-all">
      <h3>全部交接审计（最近 {{ state.audit.length }} 条）</h3>
      <ol class="audit-list compact-audit">
        <li v-for="event in recentAudit" :key="event.auditId" :data-testid="`handoff-audit-all-event-${event.auditId}`" :data-result="event.result">
          <span class="audit-time">{{ formatDateTime(event.at) }}</span>
          <span class="audit-action">{{ event.action }}</span>
          <span class="audit-actor">{{ event.shareId ?? '—' }} · {{ event.actor }}</span>
          <span class="badge" :class="event.result === 'ok' ? 'badge-active' : 'badge-withdrawn'">{{ event.result }}</span>
        </li>
        <li v-if="!state.audit.length" class="empty-state">暂无审计事件。</li>
      </ol>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { getHandoffService } from '@/handoff/global-api'
import { formatDateTime, SESSION_STORAGE_KEY } from '@/handoff/store'
import type {
  ApplicationDetail,
  Grant,
  HandoffState,
  PersonalReview,
  ResumeView,
} from '@/handoff/types'

const route = useRoute()
const svc = getHandoffService()

const state = ref<HandoffState>(svc.getState())
const notice = ref<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null)
const confirmReset = ref(false)

// 发布人表单
const publisherName = ref('发布人')
const shareTitle = ref('')
const selectedRoundId = ref('')
const selectedResourceIds = ref<string[]>([])
const confirmWithdrawId = ref('')
const permPanelShareId = ref('')
const permResourceIds = ref<string[]>([])
const packageShareId = ref('')
const packageEncoded = ref('')
const packageUrl = ref('')
const packageInput = ref('')
const detail = ref<ApplicationDetail | null>(null)

// 接收人表单 / 复查工作台
const receiverName = ref('receiver-1')
const shareCodeInput = ref('')
const entryTokenInput = ref('')
const resumeTokenInput = ref('')
const readTokenInput = ref('')
const activeGrant = ref<Grant | null>(null)
const resume = ref<ResumeView | null>(null)
const itemForm = ref({ resourceId: '', tagId: '', finding: '', ratio: '' })
const readResult = ref<{ ok: boolean; title: string; items: { text: string }[]; message?: string } | null>(null)

const rounds = computed(() =>
  [...state.value.rounds].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
)
const shares = computed(() =>
  [...state.value.shares].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
)
const selectedRound = computed(() => state.value.rounds.find((r) => r.roundId === selectedRoundId.value) ?? null)
const selectedRoundHasClick = computed(() => Boolean(selectedRound.value?.events.some((event) => event.kind === 'click')))
const recentAudit = computed(() => [...state.value.audit].sort((a, b) => b.seq - a.seq).slice(0, 40))

function showNotice(kind: 'success' | 'error' | 'info', text: string): void {
  notice.value = { kind, text }
}

function refreshAll(): void {
  svc.reload()
  state.value = svc.getState()
}

function refreshDetail(): void {
  if (!detail.value) return
  const res = svc.getApplication(detail.value.share.shareId)
  if (res.ok) detail.value = res.data
}

function writeSession(token: string): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ grantToken: token, at: new Date().toISOString() }))
  } catch {
    /* ignore */
  }
}

function readSessionToken(): string {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return ''
    const parsed = JSON.parse(raw) as { grantToken?: string }
    return parsed.grantToken ?? ''
  } catch {
    return ''
  }
}

function entryUrl(token: string): string {
  return `${window.location.origin}/handoff?entry=${encodeURIComponent(token)}`
}

function extractPackageCode(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  if (trimmed.includes('pkg=')) {
    try {
      const url = new URL(trimmed, window.location.origin)
      return url.searchParams.get('pkg') ?? trimmed
    } catch {
      const match = trimmed.match(/pkg=([^&\s]+)/)
      return match ? decodeURIComponent(match[1]) : trimmed
    }
  }
  return trimmed
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showNotice('success', '链接已复制到剪贴板')
  } catch {
    showNotice('info', '复制失败，请手动选择输入框内容复制')
  }
}

function downloadPackage(share: { shareId: string }): void {
  if (!packageEncoded.value) return
  const blob = new Blob([packageEncoded.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `handoff-${share.shareId}.handoff-code.txt`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
  showNotice('success', '交接包文件已下载，可在另一浏览器导入')
}

function onPackageFile(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => acceptPackageText(String(reader.result ?? ''), '文件交接包')
  reader.readAsText(file)
  input.value = ''
}

function acceptPackageInput(): void {
  acceptPackageText(packageInput.value, '粘贴交接包')
}

function acceptPackageText(text: string, actor: string): void {
  const code = extractPackageCode(text)
  if (!code) {
    showNotice('error', '请先提供交接链接或交接码')
    return
  }
  const res = svc.acceptPackage(code, { actor: receiverName.value || actor })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  refreshAll()
  shareCodeInput.value = res.data.share.shareId
  showNotice(
    res.data.imported ? 'success' : 'info',
    res.data.imported
      ? `交接包已导入：${res.data.share.shareId}，冻结获准资源 ${res.data.share.evidence.resourceIds.length} 项；请点击「领取并进入复查」`
      : `交接包对应的申请 ${res.data.share.shareId} 已在本机存在，直接领取即可`,
  )
}

function onRoundChange(): void {
  selectedResourceIds.value = selectedRound.value ? selectedRound.value.resources.map((r) => r.resourceId) : []
}

function toggleResource(resourceId: string, checked: boolean): void {
  if (checked) {
    if (!selectedResourceIds.value.includes(resourceId)) selectedResourceIds.value = [...selectedResourceIds.value, resourceId]
  } else {
    selectedResourceIds.value = selectedResourceIds.value.filter((id) => id !== resourceId)
  }
}

function doPublish(): void {
  if (!selectedRoundId.value) {
    showNotice('error', '请先选择一轮真实首开与点击观测')
    return
  }
  const res = svc.publishShare({
    roundId: selectedRoundId.value,
    title: shareTitle.value,
    publisher: publisherName.value,
    resourceIds: selectedResourceIds.value,
  })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice(
    'success',
    `交接已发布：${res.data.shareId}（短码 ${res.data.code}），已冻结 ${res.data.evidence.resourceIds.length} 项资源、${res.data.evidence.tagIds.length} 个标签、${res.data.evidence.requestIds.length} 条请求作为唯一获准证据`,
  )
  shareTitle.value = ''
  inspectShare(res.data.shareId)
  refreshAll()
  refreshDetail()
}

function doIssueEntry(share: { shareId: string }): void {
  const res = svc.issueEntry(share.shareId, { actor: publisherName.value })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  const ticket = res.data
  showNotice('success', `已生成领取入口 ${ticket.ticketId}：${entryUrl(ticket.token)}（分享撤回后该旧入口立即失效）`)
  refreshAll()
  refreshDetail()
}

function doExportPackage(share: { shareId: string }): void {
  const res = svc.buildPackage(share.shareId)
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  packageShareId.value = share.shareId
  packageEncoded.value = res.data.encoded
  packageUrl.value = `${window.location.origin}/handoff?pkg=${encodeURIComponent(res.data.encoded)}`
  showNotice('success', `只读交接包已生成（${res.data.packageId}），链接可在另一浏览器打开`)
}

function togglePermPanel(shareId: string): void {
  if (permPanelShareId.value === shareId) {
    permPanelShareId.value = ''
    return
  }
  permPanelShareId.value = shareId
  const share = state.value.shares.find((s) => s.shareId === shareId)
  permResourceIds.value = share ? share.scope.resourceIds.slice() : []
}

function togglePermResource(resourceId: string, checked: boolean): void {
  if (checked) {
    if (!permResourceIds.value.includes(resourceId)) permResourceIds.value = [...permResourceIds.value, resourceId]
  } else {
    permResourceIds.value = permResourceIds.value.filter((id) => id !== resourceId)
  }
}

function applyPermission(share: { shareId: string }): void {
  const res = svc.changePermission(share.shareId, {
    resourceIds: permResourceIds.value,
    actor: publisherName.value,
    reason: '发布人在交接台调整获准资源范围',
  })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice('success', `权限已变更到 v${res.data.permissionVersion}；已有授权的入场快照与审计保持不变、仍可追查`)
  refreshAll()
  refreshDetail()
}

function doWithdraw(share: { shareId: string }): void {
  if (confirmWithdrawId.value !== share.shareId) {
    confirmWithdrawId.value = share.shareId
    showNotice('info', `请再次点击确认撤回 ${share.shareId}：撤回生效后，撤回后进入的旧入口不能获准访问，进行中的复查将明确中止`)
    return
  }
  const res = svc.withdrawShare(share.shareId, { actor: publisherName.value, reason: '发布人在确认回执返回前撤回分享' })
  confirmWithdrawId.value = ''
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice(
    'success',
    `已撤回 ${res.data.share.shareId}：失效待赎回旧入口 ${res.data.rejectedTickets} 个，中止进行中复查 ${res.data.blockedReviews} 个；历史授权与回执仍可追查`,
  )
  refreshAll()
  refreshDetail()
  const sessionToken = readSessionToken()
  if (sessionToken) void loadResume(sessionToken)
}

function inspectShare(shareId: string): void {
  const res = svc.getApplication(shareId)
  if (res.ok) detail.value = res.data
}

function openInspect(shareId: string): void {
  inspectShare(shareId)
  if (detail.value) {
    // 滚动到详情，便于自动化与人工查看。
    requestAnimationFrame(() => {
      document.querySelector('[data-testid="handoff-application-detail"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
}

function doRevokeGrant(shareId: string, grantId: string): void {
  const res = svc.revokeGrant(shareId, grantId, { actor: publisherName.value, reason: '权限变更：撤销该办理轮次授权' })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice('success', `授权 ${grantId}（第 ${res.data.roundNo} 轮）已撤销，原授权记录保留可追查`)
  refreshAll()
  refreshDetail()
  const sessionToken = readSessionToken()
  if (sessionToken) void loadResume(sessionToken)
}

function doClaim(): void {
  const token = entryTokenInput.value.trim()
  const share = shareCodeInput.value.trim()
  const claimant = receiverName.value.trim() || '接收人'
  if (!token && !share) {
    showNotice('error', '请填写分享编号/短码，或粘贴领取入口令牌')
    return
  }
  const res = token ? svc.redeemEntry(token, { claimant }) : svc.claimShare({ share, claimant })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  const { grant, share: shareRecord } = res.data
  activeGrant.value = grant
  readTokenInput.value = grant.token
  resumeTokenInput.value = grant.token
  shareCodeInput.value = shareRecord.shareId
  entryTokenInput.value = ''
  writeSession(grant.token)
  showNotice(
    'success',
    `领取成功：${shareRecord.shareId} 第 ${grant.roundNo} 次办理轮次 ${grant.grantId}，入场获准证据 ${grant.entitlement.resourceIds.length} 项资源`,
  )
  refreshAll()
  void loadResume(grant.token)
}

async function loadResume(token: string): Promise<void> {
  if (!token) return
  const res = svc.resumeReview({ grantToken: token })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  resume.value = res.data
  const grant = state.value.grants.find((g) => g.token === token)
  if (grant) activeGrant.value = grant
  if (res.data.review) itemForm.value = { resourceId: res.data.review.evidenceScope.resources[0]?.resourceId ?? '', tagId: '', finding: '', ratio: '' }
  refreshAll()
}

function resumeByInput(): void {
  const value = resumeTokenInput.value.trim()
  if (!value) {
    showNotice('error', '请填写授权令牌 grt_… 或复查编号 REV-…')
    return
  }
  if (value.startsWith('REV-')) {
    const res = svc.resumeReview({ reviewId: value })
    if (!res.ok) {
      showNotice('error', res.message)
      return
    }
    resume.value = res.data
    if (res.data.grant) activeGrant.value = res.data.grant
    if (res.data.review) itemForm.value = { resourceId: res.data.review.evidenceScope.resources[0]?.resourceId ?? '', tagId: '', finding: '', ratio: '' }
    return
  }
  readTokenInput.value = value
  void loadResume(value)
}

function resumeGrant(token: string): void {
  resumeTokenInput.value = token
  readTokenInput.value = token
  writeSession(token)
  void loadResume(token)
}

function startCurrentReview(): void {
  if (!activeGrant.value) {
    showNotice('error', '请先领取入口')
    return
  }
  const res = svc.startReview({ grantToken: activeGrant.value.token, reviewer: receiverName.value })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice('success', `个人复查 ${res.data.review.reviewId} 已开始，只能引用入场快照中的获准证据`)
  void loadResume(activeGrant.value.token)
}

function addCheckItem(): void {
  if (!resume.value?.review) return
  const res = svc.addReviewItem({
    reviewId: resume.value.review.reviewId,
    item: {
      resourceId: itemForm.value.resourceId,
      tagId: itemForm.value.tagId || undefined,
      finding: itemForm.value.finding,
      ratio: itemForm.value.ratio,
    },
  })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice('success', '复查条目已加入对比分析清单（交接侧）；提交后正式写入 compare 模块')
  itemForm.value = { ...itemForm.value, finding: '', ratio: '', tagId: '' }
  void loadResume(activeGrant.value?.token ?? resume.value.grant?.token ?? '')
}

function removeCheckItem(itemId: string): void {
  if (!resume.value?.review) return
  const res = svc.removeReviewItem({ reviewId: resume.value.review.reviewId, itemId })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  void loadResume(activeGrant.value?.token ?? resume.value.grant?.token ?? '')
}

function submitCurrentReview(): void {
  if (!resume.value?.review) return
  const reviewId = resume.value.review.reviewId
  const res = svc.submitReview({ reviewId })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice(
    'success',
    `实际复查已提交：${res.data.review.items.length} 条结果写入对比分析清单（compare 行 ${res.data.compareEntryIds.join('、')}），确认回执 ${res.data.receipt.receiptId} 待返回`,
  )
  void loadResume(activeGrant.value?.token ?? resume.value.grant?.token ?? '')
  refreshDetail()
}

function returnReceipt(receiptId: string): void {
  const res = svc.returnReceipt(receiptId, { actor: receiverName.value })
  if (!res.ok) {
    showNotice('error', res.message)
    return
  }
  showNotice('success', `回执 ${receiptId} 已返回并记入审计`)
  const token = activeGrant.value?.token ?? readSessionToken()
  if (token) void loadResume(token)
  refreshDetail()
}

function readRoundData(kind: 'tags' | 'requests' | 'resources'): void {
  const token = readTokenInput.value.trim()
  if (!token) {
    readResult.value = { ok: false, title: '读取被拒绝', items: [], message: '请先填写本轮授权令牌 grt_…' }
    return
  }
  if (kind === 'tags') {
    const res = svc.readRoundTags(token)
    if (!res.ok) {
      readResult.value = { ok: false, title: '标签读取被拒绝（跨轮/未授权）', items: [], message: res.message }
      return
    }
    readResult.value = {
      ok: true,
      title: `本轮获准标签 ${res.data.length} 个`,
      items: res.data.map((t) => ({ text: `${t.label}（${t.tagId}）` })),
    }
  } else if (kind === 'requests') {
    const res = svc.readRoundRequests(token)
    if (!res.ok) {
      readResult.value = { ok: false, title: '请求读取被拒绝（跨轮/未授权）', items: [], message: res.message }
      return
    }
    readResult.value = {
      ok: true,
      title: `本轮获准请求 ${res.data.length} 条`,
      items: res.data.map((q) => ({ text: `${q.url}（${q.requestId}，${q.kind}）` })),
    }
  } else {
    const res = svc.readGrantEvidence(token)
    if (!res.ok) {
      readResult.value = { ok: false, title: '资源读取被拒绝（跨轮/未授权）', items: [], message: res.message }
      return
    }
    readResult.value = {
      ok: true,
      title: `本轮获准资源 ${res.data.resources.length} 项`,
      items: res.data.resources.map((r) => ({ text: `${r.name}（${r.resourceId}）` })),
    }
  }
}

function onReset(): void {
  if (!confirmReset.value) {
    confirmReset.value = true
    showNotice('info', '再点一次将清空本机全部交接分享、授权、复查与审计（不影响 compare 清单）')
    return
  }
  svc.resetAll()
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY)
  } catch {
    /* ignore */
  }
  confirmReset.value = false
  resume.value = null
  detail.value = null
  activeGrant.value = null
  readResult.value = null
  selectedRoundId.value = ''
  selectedResourceIds.value = []
  refreshAll()
  showNotice('success', '交接数据已重置')
}

function resourceNameOf(review: PersonalReview, resourceId: string): string {
  return review.evidenceScope.resources.find((r) => r.resourceId === resourceId)?.name ?? resourceId
}

function reviewStatusText(status: PersonalReview['status']): string {
  if (status === 'in_progress') return '复查进行中'
  if (status === 'submitted') return '复查已提交'
  return '复查已中止'
}

function reviewBadgeClass(status: PersonalReview['status']): string {
  if (status === 'submitted') return 'badge-active'
  if (status === 'blocked') return 'badge-withdrawn'
  return 'badge-pending'
}

function ticketStatusText(status: string): string {
  if (status === 'issued') return '待赎回（旧入口有效）'
  if (status === 'redeemed') return '已领取'
  return '已失效/拒绝'
}

onMounted(() => {
  refreshAll()
  // 交接链接 ?entry=ent_…：预填入口令牌，由接收人显式领取（领取事务内做撤回复查）。
  const entry = route.query.entry
  if (typeof entry === 'string' && entry) {
    entryTokenInput.value = entry
    showNotice('info', '已从交接链接载入旧入口令牌；点击「领取并进入复查」时会再次校验分享是否仍有效')
  }
  // 跨浏览器交接包 ?pkg=…：自动导入冻结证据。
  const pkg = route.query.pkg
  if (typeof pkg === 'string' && pkg) {
    acceptPackageText(pkg, '交接链接')
  }
  // 重开页面：按本机会话令牌恢复第一个接收人的已开始复查。
  const sessionToken = readSessionToken()
  if (sessionToken) {
    readTokenInput.value = sessionToken
    resumeTokenInput.value = sessionToken
    const grant = state.value.grants.find((g) => g.token === sessionToken)
    if (grant) activeGrant.value = grant
    void loadResume(sessionToken)
  }
})
</script>

<style scoped>
.handoff-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: 16px;
  align-items: start;
}
.handoff-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  margin-bottom: 16px;
}
.handoff-card h3 {
  margin: 0 0 12px;
  font-size: 17px;
  color: #173c32;
}
.handoff-card h4 {
  margin: 18px 0 10px;
  font-size: 15px;
  color: #173c32;
}
.handoff-card h5 {
  margin: 14px 0 8px;
  font-size: 13px;
  color: #50665e;
}
.handoff-notice {
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 14px;
  font-size: 13px;
  border: 1px solid;
}
.notice-success { background: #ecf6ee; border-color: #b7dcc0; color: #1d6b35; }
.notice-error { background: #fdeceb; border-color: #f0c2bd; color: #b42318; }
.notice-info { background: #eef4fb; border-color: #c4d8f0; color: #1f4e79; }
.handoff-form-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.handoff-form-row .handoff-input { flex: 1 1 220px; }
.handoff-input {
  width: 100%;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px 10px;
  font: inherit;
  font-size: 13px;
  background: #fff;
}
.publisher-form, .claim-form, .resume-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}
.handoff-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); flex: 1 1 160px; }
.handoff-field.grow { flex: 2 1 240px; }
.handoff-field.wide { flex-basis: 100%; }
.hint { font-size: 12px; color: var(--muted); line-height: 1.7; margin: 6px 0; }
.empty-hint { font-size: 13px; color: #8a6d3b; background: #fdf6e3; border: 1px dashed #d9c48a; border-radius: 8px; padding: 12px; }
.round-incomplete { font-size: 12px; color: #8a5a12; background: #fdf0d9; border: 1px solid #e6c98f; border-radius: 8px; padding: 8px 10px; margin: 8px 0; line-height: 1.6; }
.empty-state { color: var(--muted); font-size: 13px; text-align: center; padding: 14px; }
.resource-check-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px; margin: 8px 0; }
.resource-check {
  display: flex; gap: 8px; align-items: flex-start;
  border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; cursor: pointer; background: #fafcfb;
}
.resource-check input { margin-top: 3px; }
.resource-check strong { display: block; font-size: 13px; color: #192e27; }
.resource-check small { display: block; font-size: 11px; color: var(--muted); margin-top: 2px; word-break: break-all; }
.round-extra { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12px; margin: 6px 0; }
.chip {
  display: inline-block; background: #e6ede7; color: #344e40; border-radius: 999px;
  padding: 2px 10px; font-size: 11px; margin: 2px 0;
}
.chip.code-chip { font-family: monospace; background: #eef2f7; color: #334155; }
.ok-chip { background: #dce9cc; color: #163e32; }
.confirm-records-local { font-size: 12px; color: #1d6b35; margin-top: 8px; }
.section-title { margin-top: 20px; }
.share-card { border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 12px; background: #fcfdfc; }
.share-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.share-head strong { font-size: 15px; }
.share-meta, .share-evidence-line { font-size: 12px; color: var(--muted); margin: 6px 0; line-height: 1.7; word-break: break-all; }
.share-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.share-actions .btn { min-height: 34px; padding: 4px 10px; font-size: 12px; }
.btn.danger { border-color: #d98c86; color: #b42318; background: #fff; }
.btn.danger:hover { background: #fdeceb; }
.badge { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 11px; white-space: nowrap; }
.badge-active { background: #dce9cc; color: #163e32; }
.badge-withdrawn { background: #fdeceb; color: #b42318; }
.badge-pending { background: #fdf0d9; color: #8a5a12; }
.perm-panel { margin-top: 10px; border-top: 1px dashed var(--border); padding-top: 10px; }
.package-box { margin-top: 10px; border-top: 1px dashed var(--border); padding-top: 10px; }
.package-box label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
.file-label { position: relative; overflow: hidden; cursor: pointer; }
.file-label input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.claim-btn { align-self: flex-end; }
.review-workspace { border: 1px solid #b7d0c2; border-radius: 10px; padding: 14px; margin: 12px 0; background: #f7faf8; }
.review-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.review-head h4 { margin: 0; font-size: 15px; }
.round-tag { font-size: 11px; background: #e6ede7; border-radius: 6px; padding: 2px 8px; color: #344e40; margin-left: 6px; }
.resume-message { font-size: 12px; color: #344e40; margin: 8px 0; }
.blocked-box { background: #fdeceb; border: 1px solid #f0c2bd; border-radius: 8px; padding: 12px; margin: 10px 0; }
.blocked-box strong { color: #b42318; }
.blocked-box p { font-size: 13px; margin: 6px 0 0; line-height: 1.7; }
.evidence-box { background: #fff; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; margin: 10px 0; }
.evidence-list { list-style: none; margin: 6px 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px; }
.evidence-list li { border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font-size: 12px; background: #fbfdfb; }
.evidence-list strong { display: block; font-size: 12px; }
.evidence-list code { font-size: 10px; color: var(--muted); }
.evidence-tags { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-top: 4px; }
.check-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 10px 0; }
.check-form .wide { grid-column: 1 / -1; }
.check-items { list-style: none; margin: 10px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.check-item { display: flex; justify-content: space-between; gap: 10px; border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; background: #fff; font-size: 13px; }
.check-item-main { min-width: 0; }
.item-resource { display: block; font-size: 11px; color: #175849; font-weight: 700; }
.item-finding { line-height: 1.6; word-break: break-word; }
.check-item-side { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.review-actions { margin-top: 8px; }
.submitted-box { background: #ecf6ee; border: 1px solid #b7dcc0; border-radius: 8px; padding: 12px; font-size: 13px; line-height: 1.8; }
.receipt-box { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.review-empty { border: 1px dashed var(--border); border-radius: 10px; padding: 14px; margin: 12px 0; }
.grant-list, .round-reader { margin-top: 14px; }
.data-table.compact th, .data-table.compact td { padding: 7px 8px; font-size: 12px; }
.read-result { margin-top: 10px; border: 1px solid var(--border); border-radius: 8px; padding: 10px; background: #fff; font-size: 13px; }
.read-items { margin: 6px 0; padding-left: 18px; max-height: 180px; overflow: auto; }
.ok-text { color: #1d6b35; }
.error-text { color: #b42318; }
.danger-link { color: #b42318; }
.detail-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.detail-summary { font-size: 13px; line-height: 1.8; color: #344e40; }
.audit-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 360px; overflow: auto; }
.audit-list li { display: grid; grid-template-columns: 150px 1fr 160px auto; gap: 8px; align-items: center; font-size: 12px; border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px; background: #fbfdfb; }
.audit-list.compact-audit li { grid-template-columns: 150px 1fr 220px auto; }
.audit-time { color: var(--muted); font-family: monospace; }
.audit-action { font-weight: 700; color: #173c32; }
.audit-actor { color: var(--muted); word-break: break-all; }
.audit-detail { grid-column: 1 / -1; font-size: 11px; color: #50665e; word-break: break-all; }
@media (max-width: 1100px) {
  .handoff-grid { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .audit-list li, .audit-list.compact-audit li { grid-template-columns: 1fr; }
  .claim-btn { align-self: stretch; }
}
</style>
