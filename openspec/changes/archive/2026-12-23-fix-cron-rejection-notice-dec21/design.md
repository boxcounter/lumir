# Design: fix-cron-rejection-notice-dec21

## 1. 锚点：cron 指示钮上方，无有效任务时回退 modeline 右端

现状：`cron:notice` 监听（`src/main.ts` 的 `installCronBridge`）对所有 cron 提示统一 `showToast(harnessPaneMount(), …)`；冷启动无 harness pane 时 `harnessPaneMount()` 回落到 `toastOwnerMount()`（活跃 doc pane 的 `.editor-pane`），提示落在正文区右下角。

本 change 只给**两条点击被拒 code**（`cron_click_task_deleted` / `cron_click_notice_stale`）换锚点。新增一个 cron 锚点解析：cron 指示钮 `.modeline-cron` 在场（有有效任务）时锚它；不在场（无任何有效任务——`task_unknown` 删掉唯一任务的情形）时回退锚 modeline 右端（始终存在），MUST NOT 回落正文区。监听里按 `payload.code` 分流——两条被拒 code 走 cron 锚点，其余（`cron_notify_delivery_failed*`）仍走 `harnessPaneMount()`（投递失败保持原锚点与 error 语气，不在本 change 改动面内）。

定位：提示堆叠容器 `.lumir-toast-stack` 现在是 `position: absolute; bottom: var(--sp-7); right: var(--sp-8)`，包含块是发起 pane 的 `position: relative` 元素。锚到 cron 指示钮 / modeline 右端「上方」需要一个新的定位模式：cron 堆叠（`.lumir-toast-stack--cron`）用 `position: fixed`（与 cron 面板同坐标系）、挂在 `document.body`，`right` / `bottom` 由 `main.ts` 按锚点 `getBoundingClientRect()` inline 写入——右下对齐锚点右缘、自锚点上沿向上堆叠。取 fixed + inline 坐标而非「堆叠容器塞进 `.modeline-cron` 按钮、相对锚点 `bottom: 100%`」：`<button>` 不能容纳 `<div>`（非法 HTML），且提示条点击会冒泡到按钮误切面板。独立 class 不污染既有 pane 角锚的几何（`tests/visual/scenes/toast-stack-dec11.spec.ts` 的「旧规则克隆」逐值核对不受影响）。

锚点 / 面板几何变化时的重新同步（`main.ts` 的 `installCronToastSync`）：cron 堆叠**装配期就建好空容器**（live region 先于消息存在，与 pane 堆叠同口径），并对 cron 面板（`#lumir-cron-popover`）、锚点（`.modeline-cron`）、modeline 右段（`.modeline-right`）与 cron 堆叠自身挂 `ResizeObserver`，复用 `window resize` 监听，并在 `cron:state`（指示钮显隐 / 读数）经 `onIndicatorChange` 回调重同步——任何几何变化都重新定位，提示始终贴着锚点。

## 2. 归属与收口：图标 + 前缀 + neutral 语气 + 动作按钮 / 常驻可关闭

被拒提示保持 neutral 语气（`cronNoticeTone` 不动，仍是 `add-eink-error-markers-dec11` 的「信息性回执」口径），带归属图标与「定时任务：」前缀。收口按「有无有效任务」分两档：

- **有有效任务**（cron 指示钮在场）：带动作按钮「打开定时任务」（回调打开 cron 面板，复用 `add-cron-task-visibility-dec20` 的指示钮 / 面板打开路径）；8 秒自动消失（neutral × 有动作 = 8000ms，`toast-stack.ts` 既有规则）。形态 `[cron 图标][定时任务：这条提醒对应的任务已删除][打开定时任务]`。
- **无有效任务**（指示钮隐藏，`task_unknown` 删掉唯一任务）：不加动作按钮（面板无处可开）；改常驻可关闭（`sticky=true` + `dismissible=true`，用户点关闭钮或 Esc 才消失）。不带动作按钮会落到 neutral 3.5s——正是 Alex 抱怨的时长；常驻可关闭是 toast-stack 既有 `isClosable` 的 `sticky && dismissible` 分支，不新增时长档。形态 `[cron 图标][定时任务：这条提醒对应的任务已删除][× 关闭钮]`。

图标在文案之前（与 modeline cron 指示钮同款、`aria-hidden`）；「定时任务：」前缀直接加进 D873 / D874 文案（不是独立 DOM 节点），读屏与可见文本都带归属。

取舍记录：图标与「定时任务」前缀有意重复——图标给不读字的人，前缀给读屏与正文文本；不二选一（Alex 已授权代裁）。

## 3. 面板打开时让位

cron 任务列表面板（`add-cron-task-visibility-dec20` 的浮层）是 `position: fixed; inset: auto 14px 36px auto`（右下、距视口右 14px、底 36px，向上展开），提示堆叠右下对齐 cron 指示钮右缘、自其上沿向上。面板打开时提示**让位**：提示堆叠的 `bottom` 提高到面板上沿上方（`calc(<面板上沿距视口底>px + var(--sp-4))`），二者纵向堆叠、互不遮盖；面板关闭时回位到紧贴锚点上沿。面板开合 / 内容填充（refresh 异步渲染改变高度）经 `#lumir-cron-popover` 的 `ResizeObserver` 重新定位（§1），间隙唯一真源是 CSS token `--sp-4`，JS 不写死像素。让位只挪位置、不改提示的 8 秒计时与文案。被否掉的「叠在面板上」会让 8 秒的提示盖住面板里的暂停 / 立即运行按钮。

**与 pane 堆叠的互不遮盖**：cron 提示堆叠与 pane 提示堆叠（`.lumir-toast-stack`，右下 `bottom: var(--sp-7)`）位置接近，同时在场时 pane 提示会被盖住。`syncPaneStackLift` 在 cron 提示或面板在 modeline 右端上方时，把 `--toast-cron-lift` 写成挡位最高点相对 modeline 上沿的高度（CSS calc 引用 `--sp-7` / `--sp-4`），pane 堆叠 `bottom` 改为 `calc(var(--sp-7) + var(--toast-cron-lift, 0px))` 上移避开；两者清空后恢复原值。

## 4. 时长与语气：保持 neutral，收口分两档

`src/toast-stack.ts` 的 `LIFETIME_MS` 是「语气 × 有无动作按钮」的唯一时长映射：neutral 有动作 = 8000 ms、无动作 = 3500 ms。本 change 不改这张表、不新增语气档、也不改 `cronNoticeTone`（两条点击被拒 code 保持 neutral，「信息性回执」口径不变）：8 秒由「neutral + 一个动作按钮」从既有规则里直接拿到；无有效任务时用「sticky + dismissible」拿到常驻可关闭（`isClosable` 的既有分支、无计时）。被否掉的「单独加时长」会为两条文案在唯一映射里开例外，代价大于收益。

## 5. 视觉保真（视觉合同）

- 布局（有有效任务）：提示条 = `[cron 图标] 文案 [打开定时任务 动作钮]`；无 ✕ / 竖条（neutral 语气）。
- 布局（无有效任务）：提示条 = `[cron 图标] 文案 [× 关闭钮]`；常驻、无自动消失计时（sticky + dismissible）。
- 图标：cron 图标与 modeline cron 指示钮同款、按 toast 字级（`--fs-ui-s`）缩放，与正文同基线。
- 文案：`--fs-ui-s`，前缀「定时任务：」与正文同款无强调（不另设字重）。
- 动作钮：沿用既有 `.toast-action` 样式（透明底、`--border` 描边、`font: inherit`），文案「打开定时任务」。
- 关闭钮：沿用既有 `.toast-close`（`isClosable` 的 `sticky && dismissible` 分支），读屏名取既有「关闭提示」文案。
- 锚点：有指示钮时提示右下对齐 cron 指示钮上沿；无指示钮时对齐 modeline 右端上沿；面板打开时提示整体上移到面板上方，间隙 `--sp-4`。
- 三态主题（light / dark / eink）沿用提示条既有配色（`--text` 底、`--content-bg` 字），零新色值。

验收口径按「观感一致」而非逐像素：无原型，实现后并排对照「改前正文区右下 / 改后 cron 指示钮上方」两张截图；视觉基线 `--update` 前截图交 Alex 过目（AGENTS.md 基线纪律）。

## 6. 与 add-cron-task-visibility-dec20 的衔接

本 change 在它合入 master 后实现。锚点依赖它的 `.modeline-cron` 与 cron 任务列表面板（让位的参照物），动作按钮「打开定时任务」的回调依赖它的面板打开路径——它合入前本 change 不得实现。无有效任务时（指示钮隐藏）本 change 的回退分支（锚 modeline 右端 + 无动作钮 + 常驻可关闭）不依赖面板，但仍须在它合入后实现，因为「有无有效任务」的判定来自指示钮的在场。它若在收尾期改了 modeline 右段 DOM、面板打开路径或面板展开方式，本 change 的锚点解析、动作回调与让位须按新 DOM 重做。本 change 不改它交付的任何能力，只复用它的指示钮与面板。
