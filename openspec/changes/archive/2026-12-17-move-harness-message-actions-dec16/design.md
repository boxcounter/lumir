# Design: move-harness-message-actions-dec16

技术设计说明。节点 1 以 proposal.md 的裁决口径为准；本文记录 DOM 落点、显隐判定、终态时机、时间戳来源与容易改坏的地方。
行号是起草时 worktree 的读数（`src/harness-panel.ts` / `src/harness-panel.css`），实现时以文件实际内容为准。

## 1. 落点与不在范围内的事

- 只影响 `harness` capability：新增「消息底部操作行」并 MODIFIED 五条相关 requirement，不新立 ADR。
- 不动撤回后端语义、复制源、命中区数值（28×28 / 图标 14 / 12 / 底板 24×20 / 20×20）、工具行 / 思考块排版、滚动跟随。
- `.lumir-hp-withdraw:disabled`（`src/harness-panel.css` 约 2170–2173 行）：合并 `fix-eink-focus-shift-dec16` 后，disabled 撤回随最新一轮操作行常驻、以 0.45 不透明度显示（编排方 2026-12-16 裁决）；原「流式中撤回半透明常驻」矛盾在新显隐模型下消解。
- 不新增 CSS token / 色值 / 文案 key：时间继续消费 `--text-3`、micro 字号（10.5px）；操作行沿用既有间距 token。

## 2. 现状读数（改前）

- `createWhoLine(role, at, form)`（约 8528–8566 行）建 `who` 行：`role` + 可选 `when`；`refreshWhoLines` 只遍历 `.lumir-hp-who` 里的 `.lumir-hp-when`，30s 定时器（`whenTimer = window.setInterval(refreshWhoLines, 30_000)`，约 13521 行）与 `applyLabels` 都走它。`whenTextOf(..., form)` 返回带 `· ` 前缀的读数。
- `attachCopyButton(el, source)`（约 8223–8247 行）把 `.lumir-hp-copy` 绝对定位在消息右上角（CSS 约 2031–2080 行：`top:-8px; right:0; opacity:0`，hover / focus-visible 才 `opacity:1`）。`syncCopyTargetWidth` 写 `--lumir-hp-copy-hit-w` 供撤回钮向左让位。
- `syncWithdrawButton`（约 8304–8362 行）把 `.lumir-hp-withdraw` 直接 append 到 `lastUserMessageEl`；CSS 约 2103–2152 行绝对定位 `right: calc(var(--lumir-hp-copy-hit-w, 28px) + 2px); top:-8px`，hover / focus-visible 显形。
- `ensureStreamingMessage`（约 10614–10623 行）建 assistant 流式泡时即 `createWhoLine("assistant", Date.now())`；`finalizeStreamingMessage`（约 10700–10727 行）在轮次终态挂复制钮（`streamingText !== ""` 才挂）。
- `attachStoppedMark`（约 10732–10737 行）/ `attachIncompleteMark`（约 10761–10766 行）/ `attachSteerInterruptedMark`（约 8814–8821 行，落位靠 `steerMarkAnchor` 插在最后一个正文段之后）都把标注另挂成消息内的一段独立文本。
- 两个消费方依赖 `who` 行里的 when：`collectTranscriptMessages`（约 6628–6632 行，消息摘录锚点 `at`）与 `src/message-quote-gesture.ts` 的 `metaOf`（约 173–179 行）。
- `appendSnapshotMessage`（约 12004–12024 行）恢复 assistant 时建 who/思考/正文 + 复制钮 + 标注，随后 `role: tool` 记录经 `ensureToolsBlock` 追加进同一条消息的末尾。

## 3. DOM 结构

每条**终态**消息在底部带一个直接子节点 `.lumir-hp-msg-actions`：

```
<div class="lumir-hp-msg lumir-hp-msg-assistant is-latest-round">
  <div class="lumir-hp-who" data-role="assistant"><span class="lumir-hp-role">Agent</span></div>
  … 思考 / 正文 / 工具块 …
  <div class="lumir-hp-msg-actions">
    <span class="lumir-hp-when" data-ts="…" data-when-form="live|restored">刚刚</span>
    <span class="lumir-hp-stopped|incomplete|steer-interrupted">已停止|未完成|已按你的消息转向</span>（终态标注，可选）
    <button class="lumir-hp-copy" aria-label="复制消息">…</button>
    <button class="lumir-hp-withdraw" aria-label="撤回这一轮">…</button>（仅最后一条用户消息）
  </div>
</div>
```

- 顺序 = 裁决枚举序：时间 →（终态标注）→ 复制 → 撤回；左对齐 flex 行，`align-items:center; gap:4px; min-height:28px`。
- 时间节点 `.lumir-hp-when` 仍带 `data-ts` / `data-when-form`（30s 刷新、语言切换、既有测试选择器只认它）；无 ts 时不建 when 节点（不伪造读数）。
- `who` 行只留 `.lumir-hp-role`；`createWhoLine(role)` 不再接收 at/form（时间改由操作行建）。
- 时间读数在操作行里**不带** `· ` 前缀（那是「角色 · 时间」同行的分隔号）；新增 `whenLabelOf(...)` 复用 `whenTextOf` 的 live / restored 分档与 formatter，只有时不再拼前缀。`whenTextOf` 不变（工具行 / 通知仍用它）。
- 终态标注仍是同一个 class（`lumir-hp-stopped` / `lumir-hp-incomplete` / `lumir-hp-steer-interrupted`）与同一文案 `t("D383")` / `t("D964")` / `t("D1131")`，只改 DOM 落位：`attachStoppedMark` / `attachIncompleteMark` / `attachSteerInterruptedMark` 不再 append 到消息尾，而是放进操作行、紧跟 when 之后。`steerMarkAnchor` 退场（不再有「插在正文段之后」的落位需求）。

### 3.1 恢复路径的工具块顺序

恢复消息时操作行在正文之后创建，但随后 `role: tool` 记录经 `ensureToolsBlock` 追加到同一条消息末尾——必须把 `.lumir-hp-msg-actions` 重新置尾（`ensureMessageActions` 建 / 取后 `el.append(actions)`；`ensureToolsBlock` 把块 `host.append` 后再把操作行移到末尾），否则工具块会落在操作行下面、操作行不再「在消息底部」。live 路径 `finalizeStreamingMessage` 在 `collapseTools()` 之后才建操作行，天然在末位。

## 4. 显隐与「最新一轮」

**最新一轮的判定只有一个来源**：`syncLatestRound()` 取 `lastUserMessageEl`（若仍在 transcript 中；否则退到最后一条非 `is-pending-steer` 的 `.lumir-hp-msg-user`）为锚，给它及其后的全部 `.lumir-hp-msg` 加 `is-latest-round`；其余去掉。调用点：`appendUserMessage`、`appendPendingSteerBubble` / `settlePendingSteerBubble`、`finalizeStreamingMessage`、aborted 无产出标记分支、`renderSnapshotMessages` 末尾、`restoreSnapshot` 改完 `lastUserMessageEl` 之后、`steer_consumed` 搬宿主 / `started_new_turn` / 发送拒绝回滚（`lastUserMessageEl` 换回后）。**MUST NOT** 另建一份「哪些消息属于最新一轮」的独立状态（REVIEW.md「同一语义两处真源」条）。

**CSS**（隐藏用 opacity，预留高度）：

```css
.lumir-hp-msg-actions { display:flex; align-items:center; gap:var(--sp-2); min-height:28px;
  margin-top:var(--sp-1); opacity:0; pointer-events:none;
  transition: opacity var(--dur-ui) var(--ease-standard); }
.lumir-hp-msg.is-latest-round > .lumir-hp-msg-actions,
.lumir-hp-msg:hover > .lumir-hp-msg-actions,
.lumir-hp-msg:focus-within > .lumir-hp-msg-actions { opacity:1; pointer-events:auto; }
```

- **为什么用 opacity 而不是 `visibility:hidden`**：`visibility:hidden` 会把按钮移出 Tab 序，「更早消息键盘聚焦才显示」永远到不了（焦点进不去就触发不了 `:focus-within`）。opacity:0 保留按钮在 Tab 序内，Tab 聚焦其按钮 → 消息 `:focus-within` → 行显形。隐藏态加 `pointer-events:none`，避免看不见的行截获指针命中；hover 消息（含其下方预留区）时行显形并恢复 `pointer-events:auto`。
- 行始终在文档流内（含 min-height 28px + 上距），显隐只改 opacity / pointer-events → **零布局抖动**；`is-copied` 的文案变宽只改行内宽度、不改行高。
- 旧 `.lumir-hp-msg:hover .lumir-hp-copy` / `... .lumir-hp-withdraw { opacity:1 }` 的逐按钮显隐退场；保留两个 `:focus-visible` 选择器（不再写 outline，保持 `selection-focus-style-dec16.spec.ts` 的 53 条静态扫描计数不变）。
- 复制 / 撤回按钮从绝对定位改为 flex 流内项：去掉 `position:absolute; top:-8px; right:...`，保留 28×28 命中盒、padding 与 `::before` 底板（`right:0; bottom:0`）→ `readActionInk` 的底板几何与图标居中口径不变；`--lumir-hp-copy-hit-w` / `syncCopyTargetWidth` 退场（flex gap 承担让位）。
- `.lumir-hp-withdraw:disabled`：合并后 disabled 撤回随最新一轮常驻 0.45（编排方 2026-12-16 裁决）——原「流式中撤回半透明常驻」矛盾在新显隐模型下消解。`pending-steer` 的 `.lumir-hp-steer-cancel` 覆写（`position:relative; width:20px; height:20px; padding:0`）继续生效。

### 4.1 pending steer 气泡

待注入气泡沿用「时间从 who 行移走」：DOM = who（角色）→ body → 既有待注入 meta 行（文案 + cancel）→ 底部操作行（时间 + 复制）。它的 `lastUserMessageEl` 语义不变（仍不动撤回目标）。操作行显隐按最新一轮（它在锚之后，常驻）。

## 5. 流式期间不渲染、终态才出现

- **live assistant**：`ensureStreamingMessage` 只建 who（角色）并用 `stampMessageMoment(el, Date.now(), "live")` 把时刻记在消息根；**不建操作行**。`finalizeStreamingMessage` 在重渲正文、折叠工具块之后 `ensureMessageActions(el)`（这一步才出现操作行），`streamingText !== ""` 时 `attachCopyButton(el, streamingText)`。done / aborted / error 三个出口都经这一个 finalize。
- **aborted 且无任何流式产出**：`finalizeStreamingMessage()` 返回 null → 仍建一条 assistant 标记消息（who + 操作行（时间）+ `attachStoppedMark`）。
- **error**：`finalizeStreamingMessage()` 后 `attachIncompleteMark(el)` 只在有正文时挂（既有判定不变）；标注落进操作行。首字节前失败、没有流式消息时仍只有既有错误行（不新造空气泡）。
- **只有工具调用、没有正文**：流式泡由 `ensureStreamingMessage` 在 tool_call / 批准路径建出；终态 finalize 时 `streamingText === ""` → 不挂复制钮，但仍 `ensureMessageActions`（保留时间节点）。
- **恢复路径**：assistant 消息是终态，建消息时就 `ensureMessageActions`（时间 + 可选标注），有正文时 `attachCopyButton`。
- **「操作行出现 = 结束」**：判据即「该消息是否已有 `.lumir-hp-msg-actions`」；流式期间 `document.querySelector('.lumir-hp-msg-assistant .lumir-hp-msg-actions')` 不存在。

## 6. 时间戳来源与消息摘录取 `at`

- 消息根 `data-msg-ts` / `data-msg-when-form` 由 `stampMessageMoment` 在创建消息时写入（流式消息也在创建时写，终态建操作行时读它）；`.lumir-hp-when` 节点仍带 `data-ts` / `data-when-form`（既有刷新读它，既有测试选择器也认它）。两份只在创建 / 建 when 这一处写（单一出口），不在别处改。
- `collectTranscriptMessages` 与 `src/message-quote-gesture.ts` 的 `metaOf` 改从消息根 `data-msg-ts` 读 `at`——这样流式消息（操作行尚未渲染）也仍可归属 `at`，摘录不会退化成 role-only；`who` 行的角色读取不变。
- `refreshWhoLines` 改名 / 改扫：仍重绘 `.lumir-hp-who` 的角色文案，同时重算 `.lumir-hp-msg-actions > .lumir-hp-when` 的文本（按 `data-ts` / `data-when-form`）；`decidedApprovals` 的 when 不变。`applyLabels` 调它的路径不变。

## 7. 命中区与几何不变量

- 复制钮 28×28 命中盒 / 24×20 可见底板 / 14×14 图标，撤回 28×28 / 20×20 / 12×12：CSS 的 padding、`::before` 位置与尺寸不改；flex 项 `flex:none`。
- 相邻动作间 gap ≥ 2px（flex `gap:4px`）；`is-copied` 变宽时后续撤回自然右移，不重叠。
- 目标文字命中：操作行在正文 / 工具块下方，不在任何正文文本之上；`readMessageTextRects` 现在会包含操作行里的时间文本（不再是「无字」）——新的结构断言逐条核对动作矩形与所有消息文本矩形不相交。
- hover / focus 只切 opacity / pointer-events；「显现 / 隐藏 / success」前后消息的 `getBoundingClientRect` 与正文 / 相邻消息几何逐值不变。
- 既有口径不变：`aria-label` `复制消息` / `撤回这一轮`、`title` 后果说明、撤回双激活源预览、`is-withdraw-preview` 轮廓、tail notice 不预览。

## 8. 视觉保真

（裁决来自 Alex 文字口径，无独立 HTML 原型；以下为可对账的逐项口径，供实现与 reviewer 并排看截图。）

| 表面 | 口径 |
|---|---|
| 操作行位置 | 消息底部、正文 / 思考 / 工具块之下；与正文同宽（消息 max-inline-size 内）；左对齐 |
| 操作行节奏 | `min-height:28px`、`margin-top:2px`、`gap:4px`；始终占位（隐藏时不塌陷） |
| 时间读数 | micro 字号 10.5px、`--text-3`、常规字重、无 `· ` 前缀；live / restored 两档与既有文本逐字一致（去掉前缀） |
| 终态标注 | 与时间同行、紧跟时间之后；沿用既有 `.lumir-hp-stopped` / `.lumir-hp-incomplete` / `.lumir-hp-steer-interrupted` 的 `--text-3` 与 10.5px（原 12px 的独立行改为同行 micro） |
| 复制 / 撤回钮 | 视觉与改前逐值相同（图标 / 底板 / 颜色 / hover）；改为流内 flex 项，不再贴右上角 |
| 显隐 | 最新一轮 opacity 1；更早消息默认 opacity 0（占位）→ hover / `:focus-within` opacity 1（0.12s 既有 `--dur-ui` 过渡）；不位移任何内容 |
| 主题 | light / dark / eink 只用既有 token（`--text-3` / `--agent-bg` / `--hover` / `--ok` / `--dur-ui`）；eink 不新增色 / 阴影 / 描边 |
| 手感 / 审美 | 行高观感、时间与按钮的密度归 Alex 过目（并排截图），不靠模型自评；视觉基线 `--update` 属人肉裁决点（第 9 节） |

## 9. 测试、验收与基线

- **新增视觉 spec** `tests/visual/scenes/harness-message-action-row-dec16.spec.ts`（`// Guards:` 指向本条新增 / MODIFIED 的 requirement 标题）：
  - 操作行结构：每条终态消息底部有 `.lumir-hp-msg-actions`（直接子节点，位于最后一个正文 / 工具块之后）；who 行无 when；操作行内容按角色 / 是否最后一条用户消息区分（时间 + 复制 / + 撤回）；时间文本 = 预期 label（`data-ts` + `data-when-form` 仍在）。
  - 显隐：最新一轮 `opacity:1`、`pointer-events:auto`；更早消息默认 `opacity:0`、`pointer-events:none`，仍占高（`min-height:28px`，行高 / 正文 / 相邻消息几何与隐藏前逐值相同）；hover 与 Tab 聚焦（`:focus-within`）显形；隐藏态 `elementFromPoint` 落在该预留区不命中按钮；Tab 能把焦点送进更早消息的复制钮且不依赖 hover。
  - 流式：发 `text_chunk` / `reasoning_chunk` / `tool_call` 后该轮 assistant 消息**没有**操作行；`done` / `aborted` / `error` 后出现；只有 tool_call、无正文的轮次终态仍有 when 节点、无 copy 按钮。
  - 终态标注：aborted 的「已停止」、error 的「未完成」、steer 的「已按你的消息转向」都在 `.lumir-hp-msg-actions` 内、与 when 同行（同一行容器的子节点），不在正文末尾。
  - 几何 / 命中：复制 / 撤回 28×28、不重叠（gap ≥ 2）、不覆盖任何消息文本矩形（含新出现的时间文本）；`is-copied` 变宽后仍不重叠；hover / success 前后布局稳定；既有 `harness-action-targets-nov27.spec.ts` 继续全绿。
  - 既有断言改准：`m351` / `harness-typography-nov23` / `m460` 读操作行里的 when；`m383` 终态 `msgChildClasses` 以 `lumir-hp-msg-actions` 结尾（流式期不带）；`harness-steer-wiring` 改 `attachSteerInterruptedMark` 的落位断言、`steerMarkAnchor` 退场。
  - 每条新增 / 修改断言逐条做反向必红（把 when 放回 who 行 / 隐藏用 display:none / 隐藏态 pointer-events 不放 / 流式期提前建操作行 / 标注落回正文末尾 / 去掉最新一轮 class 等），红 / 绿两次读数落 `.local/`。
- **真机验收场景**（`scripts/acceptance`）：真实 WKWebView 里发送一轮 → 终态后操作行出现（时间 / 复制 / 撤回的可访问名在 AX 中，仅最新一轮常驻）；再生产下一轮后上一轮默认隐藏、hover / Tab 聚焦才显形；流式期间无操作行。若 AX 读不到计算样式 / 显隐，按既有只读 dev-only 探针先例补一个只读探针（不改 DOM / 焦点 / 选区）并同步 `COVERAGE.md` 与反向必红。
- **基线**：会改变含消息区的整页 / 元素基线。先跑出旧 / 新截图（写到 `.local/reviews/harness-message-action-row-dec16/`）并停下报告，由 Alex 过目后才 `scripts/visual/run.sh --update`；按 `git log -1 -- <png>` 核对含该元素的整页基线一并更新。
