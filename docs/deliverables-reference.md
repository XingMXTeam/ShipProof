# 交付物参考手册：每个产物文件的例子与字段含义

> README 的 [Step 1 → Step 4 工作流](../README.md) 讲每一步做什么；这份手册逐个文件讲**长什么样、每个字段是什么意思**。
> 例子优先取自仓库内的真实示例项目 [`examples/notice-list/`](../examples/notice-list/)（一个通知列表功能从澄清到交付的完整留痕）；标注「结构示意」的例子按内核源码（`src/`）的实际读写形状节录。
> 路径约定：`<f>` = 功能名；功能目录 = `.harness/tasks/<f>/`。

---

## Step 1 · Plan & Contract（定合同）

### `clarification/questions.md` / `answers.md` / `summary.md`

- **路径**：`.harness/tasks/<f>/clarification/`；**谁写**：planner 提问（questions）、用户原话（answers）、planner 归纳（summary）；**何时**：clarify 阶段，正式文件写定之前。

`summary.md` 真实例子（节录）：

```md
# Clarification summary — notice-list
- **Goal:** a user opening the app sees their notices, newest first, and
  can tell at a glance which are unread and how many.
- **Users:** any signed-in user; no roles differ for this view.
- **Main path:** open the list → scan → (out of scope: open a notice).
- **Edge paths:** no notices; still loading; the load failed (must offer
  retry and must not look like "no notices").
- **Data:** `{ id, title, createdAt (ISO, UTC), read }`; titles are
  user-generated text and may contain markup characters.
```

| 文件 | 含义 |
| :--- | :--- |
| `questions.md` | planner 的澄清问题清单——先挑战问题定义，再问细节 |
| `answers.md` | 用户的**原话**，不加工；后面所有正式文件与它冲突时以它为准 |
| `summary.md` | 确认稿：Goal / Users / Main path / Edge paths / Data / Stack，是写 PRD 的直接输入 |

### `prd.md`

- **路径**：`.harness/tasks/<f>/prd.md`；**谁写**：planner 把确认稿编成合同（或用户带成稿 PRD 用 `fh new <f> --prd <file>` 原文导入，一字不改）；**何时**：clarify。

真实例子（节录，notice-list）：

```md
## 4. Requirements
- REQ-1: Notices are listed newest first; unread notices are visually distinct; the unread count is shown.
- REQ-2: Loading, empty and error are distinct states; the error state offers retry and the empty state offers refresh.
- REQ-3: Notice text is displayed as text — markup in a title is never interpreted.
```

| 章节 | 含义 |
| :--- | :--- |
| 1. Problem | 要解决的问题（不是方案） |
| 2. Users and scenarios | 谁、在什么场景下用 |
| 3. User stories | 用户故事，给 REQ 提供出处 |
| 4. Requirements | **REQ-n 编号合同**：编号永不重编，rubric 逐字引用；按 SPEC §6 只写用户可观察的需求 |
| 5. Non-functional requirements | 性能、键盘可达等非功能约束 |
| 6. What good looks like | 「什么样算好」的人话描述，vision.md 锚点的来源之一 |
| 非目标 / 成功标准 | 明确不做什么、怎么算成功（write-prd 的九节结构其余部分） |

### `vision.md`

- **路径**：`.harness/tasks/<f>/vision.md`；**谁写**：planner；**作用**：质量锚点的唯一出处，rubric 里每个 judge 项必须引用这里的锚点。

真实例子（节录）：

```md
REF-1: A code-host notification inbox — one row per notice, unread rows bold with an accent dot, muted timestamp at the row end, no cards. Applies to L3.
ANTI-1: Card grids with shadows and avatars for one-line items — they halve density and bury the unread signal. Applies to L3.
RL-1: Notice text is never interpreted as markup. (check: command)
RL-2: A failed load never renders as an empty list. (check: command)
```

| 前缀 | 含义 |
| :--- | :--- |
| `REF-n` | 正例锚点：好的样子长什么样、去哪看；judge 对照它打分 |
| `ANTI-n` | 反例锚点：明确不要的样子及理由 |
| `RL-n` | 红线：绝不允许出现的情况；后面的 `(check: …)` 标注它由哪种检查把守 |
| Positioning / Design intent | 定位与设计意图（密度、基调、交互模型），judge 理解 REF 的上下文 |

### `tech-design.md`

- **路径**：`.harness/tasks/<f>/tech-design.md`；**谁写**：planner/architect；**作用**：设计层的主文档——REQ 里不许写的技术决策都落在这里（与 rubric 的 `designRefs` 互为表里）。

结构（notice-list 的实际章节）：Stack（技术栈与不引入什么）/ Architecture（模块与依赖方向）/ Data flow & state（数据流与状态形状）/ Contracts（函数签名级契约）/ Errors（错误如何呈现）/ Tests（测什么、怎么测）/ Run（怎么跑起来）/ Trade-offs（取舍及理由）。

### `plan.md`

- **路径**：`.harness/tasks/<f>/plan.md`；**谁写**：planner；**作用**：把 tech-design 拆成可执行任务的人读版，与 `tasks.json` 一一对应。

真实例子（节录）：

```md
### TASK-1: Notice model
**Goal** — newest-first ordering and the unread count.
**Files** — Create: `src/notice-list.js` (model part) · Tests: `test/model.test.js`
**Contract** — `sortNotices(list)`: newest `createdAt` first, stable, non-mutating. `unreadCount(list)`.
**Verify** — `node --test test/model.test.js` — 3 passing.
```

| 字段 | 含义 |
| :--- | :--- |
| Goal | 这个任务完成时世界上多了什么 |
| Files | 要新建/修改哪些文件、各配什么测试 |
| Contract | 这个任务对外的接口契约（签名、语义、不变量） |
| Verify | 用什么命令验、期望结果是什么 |

### `tasks.json`

- **路径**：`.harness/tasks/<f>/tasks.json`；**谁写**：planner，clarify-done 时被内核装入 state；**作用**：Step 2 的执行清单，一个任务 = 一个原子提交。

真实例子（notice-list 全量）：

```json
[
  { "id": "TASK-1", "title": "Notice model: newest-first sort and unread count", "requirements": ["REQ-1"], "checks": ["node --test test/model.test.js"] },
  { "id": "TASK-2", "title": "Render ready / empty / loading / error states with escaping", "requirements": ["REQ-1", "REQ-2", "REQ-3"], "checks": ["node --test test/render.test.js"] }
]
```

| 字段 | 含义 |
| :--- | :--- |
| `id` | TASK 编号，提交与 state 记录都引用它 |
| `title` | 任务一句话（动词开头、范围单一） |
| `requirements` | 这个任务实现哪几条 REQ——交付时按它对账 |
| `checks` | 任务自带的验收命令，`task-done` 前应全绿 |

### `pages.json`

- **路径**：`.harness/tasks/<f>/pages.json`；**作用**：Step 3 真浏览器走查与截图的页面清单——静态走查只能抓代码，页面级证据靠它枚举。

真实例子（notice-list 全量）：

```json
{
  "baseUrl": "http://localhost:5173",
  "viewport": { "width": 1280, "height": 800 },
  "pages": [
    { "name": "list", "route": "/?state=ready", "waitFor": ".notices__list" },
    { "name": "empty", "route": "/?state=empty", "waitFor": ".notices__empty" },
    { "name": "error", "route": "/?state=error", "waitFor": ".notices__error" }
  ]
}
```

| 字段 | 含义 |
| :--- | :--- |
| `baseUrl` | 本地预览服务地址 |
| `viewport` | 截图/走查的视口尺寸 |
| `pages[].name` | 页面逻辑名，截图与报告按它命名 |
| `pages[].route` | 相对路由（含进入特定状态的查询参数） |
| `pages[].waitFor` | 等这个选择器出现才算页面就绪，防止截到半成品 |

### `rubric.json`

- **路径**：`.harness/tasks/<f>/rubric.json`；**谁写**：planner/evaluator 侧（developer 看不到评分细则）；**作用**：整份合同的判卷标准，Step 3 的一切裁决都来自它。

结构例子（节录自真实 rubric 的形状）：

```json
{
  "version": 1,
  "feature": "generate-loop",
  "layerWeights": true,
  "policy": { "minEssentialPerLayer": 1, "minPitfallsPerLayer": 1 },
  "requirements": [
    { "id": "REQ-1", "description": "Home page: central prompt input, ≥4 example prompt cards, and a project grid." }
  ],
  "designRefs": [
    { "id": "DES-1", "serves": ["REQ-1"], "description": "…" }
  ],
  "items": [
    { "id": "RB-1", "requirement": "REQ-1", "layer": "L1-function", "level": "essential",
      "kind": "command", "command": "pnpm exec playwright test e2e/generate-home.spec.ts",
      "description": "Home shows central prompt, ≥4 example cards, and the project region", "weight": 3 }
  ],
  "qualityWaivers": [
    { "requirement": "REQ-2", "reason": "…why no visual judge applies…" }
  ],
  "e2eCategories": { "core": 2, "negative": 2, "boundary": 1, "crossFeature": 1, "persistence": 1, "uiJourney": 1 }
}
```

顶层字段：

| 字段 | 含义 |
| :--- | :--- |
| `version` | rubric 格式版本 |
| `feature` | 所属功能名 |
| `layerWeights` | 是否分层计分：`true` 用默认层权重（L1 0.4 / L2 0.25 / L3 0.2 / L4 0.15），也可直接给对象 |
| `policy` | 覆盖门禁配额：`minEssentialPerLayer` / `minPitfallsPerLayer` 每层至少几条；另有 `minPitfallsPerRequirement`、`layerNA`（某层不适用时写理由豁免） |
| `requirements` | 需求层：`id` + `description`，可选 `constraints`（升格的硬约束，含 category/reason/批准记录，见 SPEC §6.3） |
| `designRefs` | 设计层（v0.14）：`id`（DES-n）+ `serves`（服务哪条 REQ）+ `description`；技术项下沉到这里，不占 REQ |
| `items` | 检查项层，字段见下表 |
| `qualityWaivers` | 质量豁免：`requirement` + `reason`——某 REQ 没有 judge 项时必须在此说明，否则覆盖门禁报错 |
| `e2eCategories` | E2E 用例分类配额（见 `e2e-cases.json`） |

items 字段：

| 字段 | 含义 |
| :--- | :--- |
| `id` | RB 编号，唯一 |
| `requirement` | 验哪条 REQ（覆盖门禁靠它算分母） |
| `designRef` | （可选）实际验的是哪个 DES；只挂它不挂 REQ 的项不许是 essential |
| `origin` | （可选，v0.15）这条检查的出处：`user` 用户亲口要的 / `planner` 模型从 REQ 推导的 / `evaluator` 经 replan 建议进入的 / `human` 人手加的；不写按「未标记」处理 |
| `layer` | `L1-function` 功能 / `L2-robustness` 健壮与红线 / `L3-ui` 界面 / `L4-interaction` 交互；首段决定层权重桶 |
| `level` | `essential` 核心（得 0 或未验证 = 一票否决）/ `important` 计分 / `optional` 可选 / `pitfall` 红线哨兵（1=干净、0=踩线即否决，不计分） |
| `kind` | 判定方式：`command` 跑命令 / `grep` 查文本 / `file` 查文件 / `verify` 读 verify 记录 / `scan` 代码扫描 / `judge` AI 裁判看证据 |
| `command` | kind=command 时跑的命令 |
| `check` | kind=verify 时引用的 verify 检查 id（unit/e2e/typecheck/lint/build…） |
| `path` / `pattern` / `expect` | kind=grep 时：查哪里、查什么正则、期望 `present` 或 `absent` |
| `anchor` | kind=judge 时引用的 vision 锚点（REF/ANTI/RL） |
| `evidence` | kind=judge 时证据文件路径，evaluator 把 `{score, note}` 写进去 |
| `verify` | 验证模式：`static`（缺省，内核判）/ `interactive`（reviewer 真浏览器实操）/ `human`（人签字） |
| `assert` | verify=interactive 必填：`steps` 动作清单 + `expect` 做完应出现的可观察状态 |
| `dimension` / `minScore` | kind=scan 时：扫哪个维度、最低分 |
| `description` | 这条查什么的人话；judge 项里它常就是判分标准本身 |
| `weight` | 层内加权分的份额：层分 = Σ(得分×weight) ÷ Σ(weight)（只算已验证的非 pitfall 项）；救不了 veto——essential 得 0 照样判死；不写时按 level 给默认值（essential 1 / important 0.7 / optional 0.3 / pitfall 0.9） |

> **标准要不要人审？审哪几条？** 标准主体是模型生成的（人确认的是 REQ，items 是 planner 推导的），逐条审 38 条不现实。审核面被收敛成一小份清单：`fh clarify-done` 时内核会打印 **origin 审核清单**——`origin` 为 `planner` 或未标记的 essential/pitfall 条目，也就是「模型私加的、又能一票否决的」那几条，人只需看这几条。用户亲口要的（user）、人手加的（human）、经 replan 答复过的（evaluator）核心项不重复审。为什么这套设计成立、有哪些已知逻辑漏洞（如 origin 是自报的、REQ 编译误读是全链最薄一环），完整论证在 [SPEC §6.8](../SPEC.md)。

### `e2e-cases.json`

- **路径**：`.harness/tasks/<f>/e2e-cases.json`；**作用**：端到端用例的台账，rubric 的 `e2eCategories` 配额对着它验分母。

真实例子（节录）：

```json
[
  { "id": "E2E-1", "category": "core", "mapsTo": "REQ-1", "blocking": true, "severity": "critical",
    "route": "/?state=ready", "steps": ["open /?state=ready"],
    "expect": ["first row is the newest notice (n3)", "two rows are bold with a dot", "badge reads 2"] },
  { "id": "E2E-3", "category": "negative", "mapsTo": "REQ-2", "blocking": true, "severity": "critical",
    "route": "/?state=error", "steps": ["open /?state=error"],
    "expect": ["danger-colored message", "Retry button", "no 'No notices yet' text"] }
]
```

| 字段 | 含义 |
| :--- | :--- |
| `id` | E2E 编号 |
| `category` | 六类：core 核心路径 / negative 反例 / boundary 边界 / crossFeature 跨功能 / persistence 持久化 / uiJourney 界面旅程 |
| `mapsTo` | 对应哪条 REQ |
| `blocking` | 是否阻断级：core 与 negative 每类至少一条 blocking，它挂了整轮就挂 |
| `severity` | critical / major / minor |
| `route` / `steps` / `expect` | 入口路由、操作步骤、每步应观察到的结果（写成可判定的人话断言） |

### （可选）原型与老仓库红线

- **UI 原型试衣间**：0→1 新界面时 `ui-variants-studio` 产出的 3–5 套可点击 HTML，选中的一套成为 vision 的 REF 来源。
- **`brownfield-contract.md`**（模板在 `templates/standards/`）：老仓库专用，字段三级——`frozen` 禁改名/改型、`additive-only` 只许新增可选字段、`free` 自由演进；外加网关信封与组件白名单。

---

## Step 2 · Isolated Build（隔离实现）

### `state.json`

- **路径**：`.harness/tasks/<f>/state.json`；**谁写**：只有内核写（原子 write-then-rename）；**作用**：文件即状态——杀掉进程、换会话，靠它断点续跑。

结构示意（按 `src/state.js` 的 `createState`）：

```json
{
  "version": 2, "feature": "notice-list", "title": "…", "phase": "clarify",
  "createdAt": 1730000000000, "updatedAt": 1730000000000,
  "macroCycle": { "current": 1, "max": 3 },
  "consecutivePasses": 0, "clarificationComplete": false,
  "tasks": [ { "id": "TASK-1", "title": "…", "requirements": ["REQ-1"], "status": "pending", "attempts": 0, "commitSha": null } ],
  "history": [ { "event": "prd-imported", "at": "…" } ],
  "lastEvaluation": null, "lastReview": null, "lastFailure": null,
  "prd": { "source": "imported", "numberingComplete": true, "missingNumbers": [], "purityFindings": [] },
  "rubricBaseline": { "…": "clarify 锁定时各 item 的 level 快照" },
  "rubricHash": "…", "baseSha": "…"
}
```

| 字段 | 含义 |
| :--- | :--- |
| `phase` | 当前阶段：clarify → implement → evaluate → review → verify → done/paused，`fh next` 是它的纯函数 |
| `macroCycle` | 大循环计数与预算上限（返修轮次），触顶自动 paused 等人 |
| `tasks[]` | 每个任务的 status（pending/done/failed）、attempts 次数、commitSha（该任务落在哪次提交——证据与代码的绑定） |
| `history[]` | 只追加的事件流水（prd-imported、clarify-done、gate-failed…），审计轨迹 |
| `lastEvaluation` / `lastReview` | 最近一轮验收/审查的结论摘要（verdict、score、报告路径） |
| `prd` | 导入来源、编号完整性、缺号清单，以及纯度 lint 的 findings（v0.14） |
| `rubricBaseline` / `rubricHash` | clarify 锁定时 rubric 的 level 快照与指纹——replan 想放松标准时拿它比对，放松必须人类批准 |
| `baseSha` | 锁定合同时的 git HEAD，`fh done` 拒绝把步骤记在早于它的提交上 |

### 代码与测试（非 harness 文件）

Step 2 的主体产物就是业务代码本身与三类测试（单元 / API 集成 / Playwright E2E），按 tasks.json 一个任务一个原子提交落在隔离分支/worktree 上；提交信息与 TASK 编号对应，state.tasks[].commitSha 与之互证。

---

## Step 3 · 3-Layer Verification & Remediation（三层验真）

### `.harness/verify.json` 与 `.harness/verify/last.json`

- **作用**：verify 清单声明「这个项目靠哪些命令证明自己能跑」；`fh verify` 真跑并把结果连同 git HEAD 落盘，rubric 的 kind=verify 项只认这份记录，不认口头自报。

```json
// verify.json（清单）
{ "checks": [ { "id": "unit", "command": "npm test" }, { "id": "build", "command": "npm run build" } ] }

// verify/last.json（运行记录，结构示意）
{ "runs": { "unit": { "id": "unit", "command": "npm test", "status": "passed",
  "exitCode": 0, "durationMs": 4210, "at": 1730000000000, "sha": "9c752fc…",
  "tail": "…最后 5 行输出…", "log": ".harness/verify/unit.log" } }, "updatedAt": 1730000000000 }
```

| 字段 | 含义 |
| :--- | :--- |
| `checks[].id` / `command` | 检查编号（rubric 的 `check` 引用它）与要跑的命令 |
| `runs.<id>.status` / `exitCode` | passed/failed 与真实退出码——内核亲眼所见，不是转述 |
| `runs.<id>.sha` | 运行时的 git HEAD：代码一改，旧记录自动对不上 |
| `runs.<id>.tail` / `log` | 输出尾巴与完整日志路径，报告里可点开追溯 |

### `evaluation/report-*.json`（另有 `report.json` 为最新一份的副本）

- **路径**：`.harness/tasks/<f>/evaluation/`；**谁写**：内核的裁决引擎（evaluator 只提供 judge 证据，分数由内核算）。

结构示意（按 `src/evaluate.js` 的 `evaluateRubric` 输出）：

```json
{
  "at": 1730000000000, "verdict": "fail", "verdictReason": "veto",
  "score": 0.83, "passScore": 0.8,
  "layers": { "L1": { "score": 1, "weight": 0.4 }, "L3": { "score": 0.5, "weight": 0.2 } },
  "vetoed": [ { "id": "RB-5", "reason": "pitfall triggered: …" } ],
  "unverified": ["RB-9"],
  "results": [
    { "id": "RB-1", "requirement": "REQ-1", "level": "essential", "kind": "command",
      "verify": "static", "layer": "L1-function", "status": "pass", "score": 1, "detail": "…" }
  ]
}
```

| 字段 | 含义 |
| :--- | :--- |
| `verdict` | pass / fail / incomplete 三态裁决 |
| `verdictReason` | 裁决原因的固定词表：veto / unverified / score / below-pass-score |
| `score` / `passScore` | 加权总分与及格线；分数只算已验证项 |
| `layers` | 每层的得分与层权重 |
| `vetoed[]` | 被一票否决的项及原因（essential 得 0、pitfall 触发、或核心项未验证 fail-closed） |
| `unverified[]` | 没验到的项清单——incomplete 的依据，不烧返修预算 |
| `results[]` | 逐项结果：status（pass/fail/unverified）、score（0/0.5/1，未验证为 null）、detail（判定依据人话） |

### judge 证据文件 `evaluation/judge-rb-<n>.json`

- **谁写**：evaluator（独立上下文）；**作用**：judge 项的唯一合法输入——没有它，该项记 unverified。

真实例子（notice-list replay，RB-6 得 0 分那次）：

```json
{
  "score": 0,
  "note": "Density and hierarchy match REF-1 …, but long titles are cut off: .notice__title is nowrap + ellipsis … The PRD says long titles wrap, never clip. Essential item not met.",
  "artifacts": [".harness/tasks/notice-list/evaluation/render-ready.html"],
  "heuristics": ["H-UI-6.4", "H-UI-7.1"],
  "rubricRefinementSuggestions": [
    { "type": "refine", "item": "RB-6", "problem": "'no clipping' had no viewport or measurement …", "suggestion": "name the viewports (375px and 1280px) and the measurement …" }
  ]
}
```

| 字段 | 含义 |
| :--- | :--- |
| `score` | 只能取 0 / 0.5 / 1 |
| `note` | 判定理由，必须回指锚点与具体证据，不许只写「很好」 |
| `artifacts` | 证据产物路径（截图/HTML 快照等）；引用了不存在的文件，整份证据作废 |
| `heuristics` | 引用的评测启发式编号（见 `docs/evaluation-heuristics.md`） |
| `rubricRefinementSuggestions` | 验收官对标准的收紧建议（走 replan，只紧不松） |

### `review/` 审查包与审查报告

- **作用**：verify=interactive/human 的项在静态验收判不了，由 reviewer 在新上下文里真操作浏览器后回填结论；`fh review-pack` 打包待审项与其产物的 SHA-256，`fh review-merge` 合并时逐个校验哈希——审查之后代码被改过一个字节，旧结论立刻作废。
- **包内每项的字段**：item id、要执行的 `assert.steps` 与 `expect`、被审产物清单 `[{path, sha256}]`；**reviewer 回填**：`score`（0/0.5/1）、结论说明与新证据路径。合并被拒的常见原因：哈希不一致、结论与分数矛盾、证据缺失。

### `replan-decisions.json`（改标准的议事记录）

- **路径**：`.harness/tasks/<f>/replan-decisions.json`；**谁写**：planner；**何时**：eval fail/veto 后、remediate 之前。

它存在的原因：验收挂了有两种病因——代码没做好（走 remediate 改代码），和**标准本身有问题**（写得含糊没法判、漏了一类缺陷）。最先发现标准问题的是判分的 evaluator，它可以在 judge 证据里附 `rubricRefinementSuggestions`（编号 RS-n，含 problem 与 suggestion）。内核把建议收进待答复清单；**只要还有没答复的建议，remediate 被直接拦住**，planner 必须先在这个文件里逐条表态：

真实格式（notice-list 的实际记录）：

```json
[
  { "id": "RS-1", "decision": "accepted", "note": "RB-6 now names 375px and 1280px and the scrollWidth > clientWidth measurement (H-UI-6.4)." }
]
```

| 字段 | 含义 |
| :--- | :--- |
| `id` | 建议编号 RS-n，与 evaluator 证据里的建议一一对应 |
| `decision` | 只能 `accepted` / `rejected` |
| `note` | 理由；**rejected 不写理由不算数**，内核在 `fh replan-done` 时打回 |

planner 把 accepted 的建议改进 rubric.json 后跑 `fh replan-done`，内核当场验三件事：每条建议都有答复、覆盖门禁仍达标、新 rubric 与 clarify 锁定的 baseline 比对**没有放松**（删 essential/pitfall、降级都算放松，放松必须有人类确认标记）。全过才记 `replanned` 事件并放行 remediate。一句话：**它是「改考卷」的议事记录——谁提议、批没批、为什么，全程留痕**；没有它，中途改 rubric 就是无痕改卷。

### 返修产物

remediate 的返修以定向提交落盘（如 `fix(RB-27)`），只改被否的项指向的代码，不顺手重构。

---

## 易混对照：verify.json / last.json / judge-rb-*.json / report-*.json

这四个文件最容易混。一条链分清：**前三个是「证据」，最后一个是「裁决」**——它们在一次验收里是先后被生产、被消费的关系：

```
fh verify 真跑命令 ──→ verify/last.json（原料 1）
evaluator 看产品写 ──→ evaluation/judge-rb-*.json（原料 2）
        └──────┬──────┘
        fh eval 汇总：现场跑 command/grep + 读上面两份原料
               ↓
        evaluation/report-*.json（裁决成品）
```

| 文件 | 谁写 | 粒度 | 里面是什么 | 角色 |
| :--- | :--- | :--- | :--- | :--- |
| `.harness/verify.json` | 人 / planner | 项目级一份 | 要跑哪些命令（`checks[].id` + `command`），不含任何结果 | 声明（体检项目单） |
| `.harness/verify/last.json` | 内核（真跑后落盘） | 项目级一份 | 每条命令的真实结果：status、退出码、耗时、输出尾巴 + 运行时 git HEAD 的 sha | 证据（化验结果单） |
| `evaluation/judge-rb-<n>.json` | evaluator（独立上下文） | 每条 judge 项一份 | 单项的分数意见：`score`（0/0.5/1）+ 回指锚点的 `note` + `artifacts` 截图路径 | 证据（专科意见书） |
| `evaluation/report-<时间戳>.json` | 内核（裁决引擎） | 每次 eval 一份 | 全项 `results[]` + 总分 + 分层分 + `vetoed[]` + `unverified[]` + 最终 `verdict` | 裁决（体检总报告） |

三个关键区别，记住就不会混：

1. **粒度不同**：verify 两份是**项目级**（整个仓库共用一份，管「这个项目整体能不能跑」）；judge 证据与 report 是**功能级**（每个 feature 一套，管「这个功能做没做到合同」）。
2. **时效不同**：last.json 绑定运行时的 git HEAD——代码一改、HEAD 一变，旧记录自动过期，verify 项会因此判未验证；judge 证据有保鲜期——写在最新代码改动之前的证据算 stale，该项记 unverified；report 是历史快照，永不过期，每次 eval 新生成一份（`report.json` 是最新一份的副本）。
3. **追责路径**：在 report 里看到某项 fail，顺 `results[].detail` 往回查出处——verify 项查 last.json，judge 项查对应的 judge-rb 文件，command/grep 项就是 eval 当场跑的那条命令/正则。每一分都有出处，这是这套分工的目的。

---

## Step 4 · Sign-Off, Ship & Learn（签字、上线、沉淀）

### 离线 HTML 验收报告

- **产物**：单文件 HTML（真实样例：[`examples/visual-studio-acceptance-report.html`](../examples/visual-studio-acceptance-report.html)，可下载双击打开）；**内容构成**：总裁决与分层分、逐项结果、桌面/移动端真机截图（Base64 内嵌）、verify 记录、原子提交清单、30 秒签字清单（审美/文案/上线风险等只能人拍板的项）。
- 它不是新数据，是 Step 3 全部证据的一页打包——签字人不需要打开任何其他文件。

### `.harness/project-rules.json`

- **谁写**：`fh learn` 从全部功能的历史失败报告里提炼出重复犯的错误类别，先以提案形式存在 `.harness/learnings.json`；人（orchestrator 角色）执行 `fh learn adopt <L-id>` 采纳后才落盘生成本文件——**从没采纳过，这个文件就不存在**，这也是它平时看不到的原因。
- **作用**：项目级永久红线。每次 eval 时内核把它合并进**当前功能的 rubric** 一起判，命中即 veto，不再靠单个功能的 rubric 记得写。

真实格式（顶层是 `{ "items": [...] }`，例子取自测试用例的实际写入）：

```json
{
  "items": [
    { "id": "PR-1", "level": "pitfall", "kind": "grep", "path": "src", "pattern": "console\\.log",
      "expect": "absent", "description": "No console.log left in shipped code",
      "source": "L-9f3ac2 grep:absent:console\\.log" }
  ]
}
```

| 字段 | 含义 |
| :--- | :--- |
| `id` | `PR-n`，采纳时按已有条数顺序编号（PR-1、PR-2…）；内核校验必须以 `PR-` 开头 |
| `level` | **只能是 `pitfall`**——项目规则只许否决、不许计分，写别的校验直接报错 |
| `kind` | **只能是确定性四种**：`grep` / `command` / `scan` / `verify`；不许 judge（项目红线必须机器可判，不能靠 AI 意见） |
| 检查字段 | 与 rubric item 同形：grep 用 `path`/`pattern`/`expect`，command 用 `command`，scan 用 `dimension`/`minScore`，verify 用 `check` |
| `description` | 这条红线防的是什么（从原失败项继承） |
| `source` | 出处：提炼它的 learnings 提案 id（`L-<失败签名哈希>`）+ 失败签名——哪类失败、犯过几次都可回溯到 learnings.json 与原始报告 |
| （加载时附加） | 内核读取时强制 `weight: 1` 并标记 `projectRule: true`，不需要也不应该手写进文件 |

### `.harness/overview/`（长期记忆）

- **谁写**：`sync-overview` 在合并后更新；**内容**：项目现状总览（已交付功能、当前状态、关键决策），让下一个会话/下一个功能不用重读全部历史就能接上——与 state.json 的区别是：state 是给机器的精确状态，overview 是给人看的叙事摘要。

---

## 一页速查：产物 → 步骤 → 谁写 → 验什么

| 产物 | 步骤 | 谁写 | 它的存在证明了什么 |
| :--- | :--- | :--- | :--- |
| clarification/ 三件套 | 1 | planner + 用户 | 需求被问清且用户确认过 |
| prd.md | 1 | planner（或导入） | REQ 合同成立、编号完整 |
| vision.md | 1 | planner | 质量有锚点，不是凭感觉 |
| tech-design.md / plan.md | 1 | planner | 设计与任务拆分可执行 |
| tasks.json | 1→2 | planner | 工作被切成原子任务且挂回 REQ |
| pages.json | 1→3 | planner | 要走查的页面被枚举 |
| rubric.json | 1→3 | planner/evaluator | 判卷标准先于代码冻结 |
| e2e-cases.json | 1→3 | planner | E2E 分母受控、分类配额达标 |
| state.json | 全程 | 内核 | 进度可断点续跑、每步有 SHA |
| verify.json / last.json | 3 | 内核真跑 | 构建/测试在某个 HEAD 上真的通过 |
| evaluation/report-*.json | 3 | 内核裁决 | 三态裁决与 veto 有据可查 |
| judge-rb-*.json | 3 | evaluator | 语义判断有证据、有锚点 |
| review/ 审查包与报告 | 3 | reviewer | 交互项被真操作过且防篡改 |
| HTML 验收报告 | 4 | 内核打包 | 人签字时看的是同一批证据 |
| project-rules.json | 4 | fh learn + 人采纳 | 踩过的坑变成永久防线 |
| overview/ | 4 | sync-overview | 项目记忆跨会话延续 |
