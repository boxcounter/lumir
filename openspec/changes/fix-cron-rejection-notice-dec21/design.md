# Design: fix-cron-rejection-notice-dec21

## 1. 锚点：cron 指示钮上方

现状：`cron:notice` 监听（`src/main.ts` 的 `installCronBridge`）对所有 cron 提示统一 `showToast(harnessPaneMount(), …)`；冷启动无 harness pane 时 `harnessPaneMount()` 回落到 `toastOwnerMount()`（活跃 doc pane 的 `.editor-pane`），提示落在正文区右下角。

本 change 只给**两条点击被拒 code**（`cron_click_task_deleted` / `cron_click_notice_stale`）换锚点：新增一个 cron 指示钮锚点解析（返回 modeline 右段的 cron 指示钮 `.modeline-cron`，不存在时回落到既有 `harnessPaneMount()`），监听里按 `payload.code` 分流——两条被拒 code 走 cron 指示钮锚点，其余（`cron_notify_delivery_failed*`）仍走 `harnessPaneMount()`。

定位：提示堆叠容器 `.lumir-toast-stack` 现在是 `position: absolute; bottom: var(--sp-7); right: var(--sp-8)`，包含块是发起 pane 的 `position: relative` 元素。锚到 cron 指示钮「上方」需要一个新的定位模式：容器改为相对 cron 指示钮 `bottom: 100%`（贴钮上沿、向上堆叠）、right 对齐钮右缘。给这个新模式一个独立 class（如 `.lumir-toast-stack--cron`），不污染既有 pane 角锚的几何（`tests/visual/scenes/toast-stack-dec11.spec.ts` 的「旧规则克隆」逐值核对不受影响）。

## 2. 归属：图标 + 前缀 + error 语气共存

被拒提示改 error 语气（`cronNoticeTone` 把两条点击被拒 code 归 error）后，既有 error 形态是 `[✕ 字形][4px 竖条(::before)][文案][× 关闭钮]`、8 秒。本 change 在这之上加归属：

- 图标：在 ✕ 字形之前插一个 cron 图标字形（与 modeline cron 指示钮同款、`aria-hidden`），可见文本不依赖它。
- 前缀：「定时任务：」直接加进 D873 / D874 文案（不是独立 DOM 节点），读屏与可见文本都带归属。

结果形态（error 档 + 归属）：`[cron 图标][✕][4px 竖条][定时任务：这条提醒对应的任务已删除][× 关闭钮]`，8 秒自动消失。

取舍记录：图标与「定时任务」前缀有意重复——图标给不读字的人，前缀给读屏与正文文本；不二选一（Alex 已授权代裁）。

## 3. 面板打开时让位

cron 任务列表面板（`add-cron-task-visibility-dec20` 的浮层）与提示同锚 cron 指示钮、都向上展开。面板打开时提示**让位**：提示堆叠容器在面板打开期间把 `bottom` 提高（提示上移到面板上方），二者纵向堆叠、互不遮盖。让位只挪位置、不改提示的 8 秒计时与文案。被否掉的「叠在面板上」会让 8 秒的提示盖住面板里的暂停 / 立即运行按钮。面板关闭时提示回到紧贴钮上沿的位置。

## 4. 时长与语气：复用 error 档，不新增语气

`src/toast-stack.ts` 的 `LIFETIME_MS` 是时长唯一映射，error 档 = 8000 ms（plain 与 actioned 都是）。本 change 不改这张表、不新增语气档，只把两条点击被拒 code 从 neutral（3500 ms）改判为 error——一次改动同时拿到 8 秒、✕、竖条、关闭钮、`role="alert"` 播报。`cronNoticeTone` 的注释同步改准（原注释把点击被拒归「信息性回执」，本次判定它是一次失败反馈）。

## 5. 视觉保真（视觉合同）

- 布局：提示条 = `[cron 图标] [✕] [4px 竖条] 文案 [× 关闭钮]`；竖条距左缘 8px（沿用 error 既有几何）。
- 图标：cron 图标与 modeline cron 指示钮同款、按 toast 字级（`--fs-ui-s`）缩放，与 ✕ 字形同基线。
- 文案：`--fs-ui-s`，前缀「定时任务：」与正文同款无强调（不另设字重）。
- 锚点：提示右下对齐 cron 指示钮上沿；面板打开时提示整体上移到面板上方，间隙 `--sp-4`。
- 三态主题（light / dark / eink）沿用 error 提示条既有配色（`--text` 底、`--content-bg` 字、竖条 `currentColor`），零新色值。

验收口径按「观感一致」而非逐像素：无原型，实现后并排对照「改前正文区右下 / 改后 cron 指示钮上方」两张截图；视觉基线 `--update` 前截图交 Alex 过目（AGENTS.md 基线纪律）。

## 6. 与 add-cron-task-visibility-dec20 的衔接

本 change 在它合入 master 后实现。锚点依赖它的 `.modeline-cron` 与 cron 任务列表面板（让位的参照物）。它若在收尾期改了 modeline 右段 DOM 或面板展开方式，本 change 的锚点解析与让位须按新 DOM 重做。本 change 不改它交付的任何能力，只复用它的指示钮作为锚点。
