# 性能剖析分析台

登记性能剖析剖面，核对操作前后的资源传输时间序列及脚本加载差异。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── index.html           工作台入口（/，挂载 Vue 应用）
│   ├── desk.html            现场路线图册多页入口（/desk.html，真实首开+点击观测）
│   ├── desk.js / profile.js 图册页交互与路线分段（点击时动态加载 profile.js）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/views/HandoffView.vue        只读生产浏览器观测交接台（发布人/接收人）
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/handoff/         观测交接领域：轮次证据、分享申请、领取入口、授权轮次、
│   │                        个人复查、确认回执、撤回/权限变更、审计与跨浏览器交接包
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，多页构建 app+desk）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 剖析剖面 | `profile` | 剖析剖面 | 剖面名称、采集时刻、页面URL |
| 资源捆包 | `bundle` | 资源捆包 | 捆包名称、文件数量、总体积 |
| 拆包分片 | `chunk` | 拆包分片 | 分片编号、所属捆包、分片尺寸 |
| 加载时序 | `waterfall` | 加载时序 | 请求编号、资源路径、耗时毫秒 |
| 脚本开销 | `scriptcost` | 脚本开销 | 脚本路径、解析耗时、执行耗时 |
| 布局偏移 | `layout` | 布局偏移 | 偏移分数、触发元素、记录时刻 |
| 绘制事件 | `paint` | 绘制事件 | 事件类型、涉及元素、发生时刻 |
| 缓存策略 | `cache` | 缓存策略 | 资源路径、缓存命中、过期策略 |
| 预加载项 | `prefetch` | 预加载项 | 目标路径、预载策略、触发时机 |
| 字体加载 | `font` | 字体加载 | 字体名称、文件格式、加载耗时 |
| 图片加载 | `image` | 图片加载 | 图片路径、原始尺寸、压缩比 |
| 三方脚本 | `thirdparty` | 三方脚本 | 脚本来源、注入方式、加载后果 |
| DOM节点 | `dom` | DOM节点 | 节点标签、子节点数、渲染时刻 |
| 懒加载项 | `lazy` | 懒加载项 | 组件路径、可见阈值、触发滚动 |
| 摇树结果 | `tree` | 摇树结果 | 入口模块、移除导出、回收体积 |
| 性能报告 | `report` | 性能报告 | 报告标题、覆盖版本、生成时刻 |
| 性能基线 | `baseline` | 性能基线 | 基线版本、测量指标、基线数值 |
| 对比分析 | `compare` | 对比分析 | 基准剖面、目标剖面、差异比率 |

## 只读生产浏览器观测交接（`/handoff` 与 `/desk.html`）

性能报告原本只保存在当前浏览器的 `localStorage`（`perf-profile-desk:entries`）：在保存过报告的工作台同一浏览器打开
真实图册页 `/desk.html`，页面会直接读取已确认的报告并展示「本机工作台报告确认记录」；在没有原记录的另一浏览器打开同一地址，
读不到条目，只呈现内置的三段示例路线（北坡 / 山脊 / 东谷）。

在此基础上新增了**只读观测交接**闭环（领域代码在 `frontend/src/handoff/`，交接数据单独持久化在
`perf-profile-desk:handoff:v1`，接收会话键为 `perf-profile-desk:handoff-session`）：

1. **真实证据轮次**：`/desk.html` 首开时登记一轮观测（首开事件、文档请求、图册页面资源）；点击
   「查看沿线剖面」动态加载 `profile.js` 后补全点击事件、脚本请求与三个路线分段资源/标签。每轮证据带稳定资源编号
   （`RES-DESK-PAGE`、`RES-PROFILE-JS`、`RES-SEG-01..03`）。
2. **发布人选取与冻结**：在 `/handoff` 选择一轮同时含首开与点击的真实轮次，勾选获准资源后发布为交接申请
   （`HAND-xxxx` + 短码）。发布时把资源/标签/请求冻结成证据快照，之后轮次变化或权限收窄都不影响已发布快照。
3. **领取与旧入口竞争**：发布人可生成领取入口（`TKT-xxxx` + `ent_…` 令牌，链接形如
   `/handoff?entry=ent_…`）。赎回在单个同步事务内完成「入口状态 + 分享状态」复查并做 CAS：分享撤回后才进入的旧入口
   一律拒绝（`SHARE_WITHDRAWN` / `TICKET_REJECTED`），不会生成授权；同一入口不能重复领取。
4. **多轮办理与隔离**：同一次分享可被多个接收人领取，每次领取生成递增的办理轮次授权（`GR-xxxx`，第 N 次办理），
   授权自带「入场时获准证据」快照与 `grt_…` 令牌。凭令牌只能读取本轮快照内的标签/请求/资源；跨轮或无效令牌返回
   `FORBIDDEN_OTHER_ROUND` / `UNAUTHORIZED` 并写 `access.denied` 审计。
5. **权限变更与撤回**：`changePermission` 只能在发布证据范围内收窄/恢复并递增权限版本，已签发授权的入场快照与审计
   保持不变、仍可在原申请详情中追查；`withdrawShare`（支持 `expectedVersion` CAS）使未赎回入口失效、把进行中的
   复查置为 `blocked`，但保留授权、复查、对比清单与回执记录。
6. **个人复查落对比清单**：接收人发起 `REV-xxxx` 复查后，只能引用入场快照内的资源/标签/请求添加结论；提交时经
   `browser-sink.ts` 走统一 `local-service` 在 `compare`（对比分析）模块生成「待确认」清单行（附注含分享/轮次/证据/
   复查编号），并签发 `RCPT-xxxx` 确认回执（可在撤回后补记返回，审计不断链）。
7. **重开恢复**：接收会话令牌保存在本机；重开 `/handoff` 自动 `resumeReview`：分享仍有效则按入场快照继续办理；
   撤回已生效或授权被撤销则明确展示「不能继续」（`handoff-review-blocked`），冻结证据与已填条目仍可只读核对。
   原申请详情的「这一次还能采用哪些已实际观察的资源」表逐资源给出发布获准、当前范围、入场快照与本次可用性及原因。
8. **跨浏览器交接包**：发布人可导出只读交接包（base64url 编码的冻结申请，链接 `/handoff?pkg=…` 或 `.handoff-code.txt`
   文件）；另一浏览器打开链接/导入文件即获得与发布时一致的真实证据，再领取、复查并写入本机对比清单——不依赖后端。

页面内同时挂载了全局 API `window.perfHandoff`（即 `HandoffService` 单例，所有方法返回
`{ ok:true,data }` 或 `{ ok:false,code,message }`），便于工作台内的自动化复查与并发/授权场景直接驱动；
关键界面均带 `data-testid="handoff-*"` 与 `data-testid="desk-*"` 钩子。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `perf-profile-desk:entries` 这一项，或调用 `resetModule(模块)`。
