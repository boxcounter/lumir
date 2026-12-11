# Tasks: add-eink-error-markers-dec11

> 状态：节点 1 已通过（2026-12-11，见 proposal）；实现批完成（分支 impl-eink-error-markers-dec11，起点 master `1551bf33`，评审 r1 后已 `git merge master` 到 `3951ba55`；提示条堆叠 change 已合入并归档）。证据目录 `.local/missions/impl-eink-error-markers-dec11/`（git 外）。

## 1. 共享样式层（三主题）

- [x] 1.1 在 `src/style.css` 新增错误标记的共享规则（左条 3px / 5px、字重、「✕」生成内容、错态输入框 2px），颜色取 `--danger`，不新增色值与灰度（评审 r1 P3-4：线宽字面量分散在各组件规则，lead 接受现状，spec 不要求单一来源） — 共享层在 style.css「错误态的非色彩标记——共享层」块：✕ 生成内容（`content: "✕" / ""`）+ `--fw-semibold`；左条 / 2px 边线按组件落各自样式表，零新色值
- [x] 1.2 `src/settings-panel.css`：字段错误句、行级错误句、错态输入框、横幅、底栏错误状态取共享规则
- [x] 1.3 `src/harness-panel.css`：`.lumir-hp-error` 与 `.lumir-hp-imgcard.is-error` 取共享规则 — 图片卡错态取 2px 边线（与错态输入框同口径）
- [x] 1.4 其他面（文件树重命名错误 `.ft-edit-error`、崩溃备份横幅 `.recovery-banner`、退出确认失败状态）取共享规则，逐面核对 — 崩溃备份横幅只在第一段放 ✕（两段各放会把 1200 宽并排的两段挤成两行，persistence-health V4c 守；实现期 lead 代裁）；退出确认失败行 / 重命名错误句空串时不画；`.lumir-set-auto-effective.is-bad` 不在 spec 的错误面清单内，未改
- [x] 1.5 三主题计算样式断言：标记在三主题同构；light 与 dark 的错误色仍是各自 `--danger`；eink 无彩色 — m734 末尾三主题用例 + eink-error-markers-dec11.spec.ts（harness / toast / 文件树 / 合成节点三主题）

## 2. 设置面板指引

- [x] 2.1 汇总横幅：列出每处错误（字段显示名加原因），点击跳转并聚焦，粘顶 — 汇总横幅取代旧「通用错误横幅」（沿用 data-banner="field-errors" 与 D867，改为带计数）；条目与底栏 N 同源 `fieldErrorEntries`（顺带把改前漏计的网页访问错误计入；实现期 lead 代裁）；未选中 provider 的错误点击后先切 provider 再聚焦；评审 r1 P3-6：实测 11 条 × 900×700 时横幅槽 260px、跳转目标被盖住，改为条目列表限高 22vh 内部滚动（滚动条归原生 overlay 档，已登记 scrollbar-registry）+ 跳转后按横幅槽重叠量回滚兜底；m734「汇总条目很多」用例守，反向必红见 6.3 证据；既有像素基线不变
- [x] 2.2 底栏错误态与「转到第一处」「转到说明」动作；写盘失败改为底栏错误态加粘顶横幅 — 新 PanelMode `saveFailed`（编辑即回 dirty / clean）
- [x] 2.3 新增文案键（中英各一）进文案表，并过现有文案门禁 — D1183–D1186 四条新键 + D867 改为带计数；D1169–D1182 已被 master / 在途分支占用，让位；error 提示条关闭钮读屏名复用 D961「关闭提示」

## 3. harness 错误行

- [x] 3.1 错误行标记；错误之后追加内容时标记保持 — 评审 r1 P3-5：harness 用例补齐 spec 场景后半段（再发一条开新一轮 → 助手回复 + 一次失败的工具调用），错误行标记仍在、助手正文不带、工具失败行仍是 SVG ✕
- [x] 3.2 重试钮位置与样式回归 — 重试钮 DOM / 样式未动（`.lumir-hp-error .lumir-hp-retry-btn` 规则不变），harness-turn-retry 场景全绿

## 4. 错误提示条

- [x] 4.1 `ToastTone` 增加 `error`：前缀字形、提示条内竖条（伪元素，不用 border 与 box-shadow）、关闭钮；把关闭钮与 Esc 监听的条件放宽到 error 语气；自动消失 8000ms；关闭钮走 `removeToast`，取消计时 — 关闭钮 / Escape 判据收在 src/toast-stack.ts `isClosable`；焦点在条内关闭时回还焦点
- [x] 4.2 `errorText(...)` 调用点逐个归类（列清单并附证据）：失败出口切到 `error`，本地轻提示保持原语气（归类规则是起草假设，动手前由 lead 复核） — 清单与证据：`.local/missions/impl-eink-error-markers-dec11/4.2-toast-classification.md`；第二轮按 lead 2026-12-12 代裁（规则本意 = 后端失败）把经 `errorMessage` 的后端失败 toast 也切到 error；评审 r1 P2-1 后再补后端事件 / 固定文案类（cron 投递失败 D553 / D554、D1050、D471）；剪贴板失败与通知点击被拒保持原语气（proposal 节点 1「实现期 lead 代裁」）；归类门禁 `tests/unit/error-toast-tone.test.ts`（源码扫描 + 间接出口 + 白名单，反向必红 4 组见 6.3 证据）
- [x] 4.3 `showToast` 创建提示条元素时按 tone 设置 `role="alert"`（仅 error；堆叠 change 不建播报映射函数）；在 src/toast-stack.ts 的 `LIFETIME_MS` 加 `error: { plain: 8000, actioned: 8000 }`（`ToastTone` 真源同在该文件）

## 5. 验收场景与视觉基线

- [x] 5.1 新增 / 更新 `tests/visual/scenes` 结构断言（三主题标记、汇总横幅、写盘失败、error 提示条的时长 / 关闭 / 计时取消）
- [x] 5.2 回扫既有断言：`persistence-health-nov23.spec.ts` 的 `assertBannerContrast`、`m734-settings-panel.spec.ts` 里读 `.lumir-set-status` 文本的断言 — assertBannerContrast（V4a 等）全绿；m734 读 `.lumir-set-status` 文本的断言全绿（✕ 是生成内容不进文本）；另有 render-link.spec.ts:66 因 error 提示条多出 ✕ 与关闭钮，整条 toHaveText 改为比文案节点并补 data-tone 断言
- [x] 5.3 现有会变的 5 张 light 基线，逐张出新旧对照：`m734-settings-panel.spec.ts-snapshots/05-add-duplicate-chromium-darwin.png`、`09-validation-error-chromium-darwin.png`；`persistence-health-nov23.spec.ts-snapshots/recovery-banner-chromium-darwin.png`、`recovery-banner-element-chromium-darwin.png`；`tree-menu.spec.ts-snapshots/inline-rename-invalid-chromium-darwin.png` — lead 2026-12-12 按 Alex 授权代为过目准许后 --update（基于 master 上 Base URL 已进基础区的布局；差异 = 方案 B 标记 + 汇总横幅）
- [x] 5.4 新增基线候选（新建，同样送 Alex 过目）：设置面板字段错误 × light / dark / eink；harness 错误行 × 三主题；error 提示条 × 三主题 — 新建 9 张：m734 `11-field-error-{light,dark,eink}`、eink-error-markers-dec11 的 `harness-error-row-*` 与 `toast-error-*`
- [x] 5.5 复核「不受影响」清单（`m734` 的 `01`-`04`、`06`-`08`、`10`；`quit-save-all-dialog-nov27` 的 `quit-dialog-*`、`quit-discard-confirm-*`）：用 `expectScreenshot` 调用与用例内错误选择器的交集法重做一遍，发现新增受影响项补进 5.3 — 全量视觉门禁复核：除 5.3 的 5 张外没有其它像素基线判红
- [x] 5.6 `--update` 前，新旧截图放进 `.local/reviews/dogfood-dec11/` 并**停下报告**，等 Alex 过目后才更新基线；与 `propose-provider-base-url-visible-dec11` 实现批在 `m734` `05`、`09` 上的交叠，后合并方重截 — 过目材料 `.local/reviews/dogfood-dec11/baselines/impl-eink-error-markers-dec11/`（含 rebased-on-master/）；base url 交叠已按「后合并方重截」在本分支重截
- [x] 5.7 新增 / 更新真机验收场景（`scripts/acceptance`），真机时段另行申报 — 场景 264e-settings-blocked-summary-jump（起草时编号 994，按 lead 23:50 编号约定改名为 264e、item 264；早期提交说明里的 994 不改写历史）（只写不跑；`--check` 通过）。真机时段未申报（lead 规定本批不操作真机）
- [x] 5.8 本地跑 `scripts/gate.sh visual`（动过 `src/style.css`）

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 的 `GATE RESULT` 原文行记入证据 — 见 proposal 节点 2 表与证据目录 gate-visual*.txt
- [x] 6.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（删掉标记规则 / 把标记误加到提示句 / 去掉汇总横幅的某一条 / 把 error 计时改成 3.5 秒或不取消计时），实测判红；恢复输入后判绿。两次读数记进证据。 — 9 组变异全部判红、恢复判绿：`.local/missions/impl-eink-error-markers-dec11/6.3-reverse-red.txt`
- [x] 6.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
