# Tasks: add-eink-error-markers-dec11

> 状态：节点 1 已通过（2026-12-11，见 proposal），尚未实现。依赖 `propose-toast-stack-dec11` 先落（见 proposal「依赖与先后」）。

## 1. 共享样式层（三主题）

- [ ] 1.1 在 `src/style.css` 新增错误标记的共享规则（左条 3px / 5px、字重、「✕」生成内容、错态输入框 2px），颜色取 `--danger`，不新增色值与灰度
- [ ] 1.2 `src/settings-panel.css`：字段错误句、行级错误句、错态输入框、横幅、底栏错误状态取共享规则
- [ ] 1.3 `src/harness-panel.css`：`.lumir-hp-error` 与 `.lumir-hp-imgcard.is-error` 取共享规则
- [ ] 1.4 其他面（文件树重命名错误 `.ft-edit-error`、崩溃备份横幅 `.recovery-banner`、退出确认失败状态）取共享规则，逐面核对
- [ ] 1.5 三主题计算样式断言：标记在三主题同构；light 与 dark 的错误色仍是各自 `--danger`；eink 无彩色

## 2. 设置面板指引

- [ ] 2.1 汇总横幅：列出每处错误（字段显示名加原因），点击跳转并聚焦，粘顶
- [ ] 2.2 底栏错误态与「转到第一处」「转到说明」动作；写盘失败改为底栏错误态加粘顶横幅
- [ ] 2.3 新增文案键（中英各一）进文案表，并过现有文案门禁

## 3. harness 错误行

- [ ] 3.1 错误行标记；错误之后追加内容时标记保持
- [ ] 3.2 重试钮位置与样式回归

## 4. 错误提示条

- [ ] 4.1 `ToastTone` 增加 `error`：前缀字形、提示条内竖条（伪元素，不用 border 与 box-shadow）、关闭钮；把关闭钮与 Esc 监听的条件放宽到 error 语气；自动消失 8000ms；关闭钮走 `removeToast`，取消计时
- [ ] 4.2 `errorText(...)` 调用点逐个归类（列清单并附证据）：失败出口切到 `error`，本地轻提示保持原语气（归类规则是起草假设，动手前由 lead 复核）
- [ ] 4.3 `showToast` 创建提示条元素时按 tone 设置 `role="alert"`（仅 error；堆叠 change 不建播报映射函数）；在 src/toast-stack.ts 的 `LIFETIME_MS` 加 `error: { plain: 8000, actioned: 8000 }`（`ToastTone` 真源同在该文件）

## 5. 验收场景与视觉基线

- [ ] 5.1 新增 / 更新 `tests/visual/scenes` 结构断言（三主题标记、汇总横幅、写盘失败、error 提示条的时长 / 关闭 / 计时取消）
- [ ] 5.2 回扫既有断言：`persistence-health-nov23.spec.ts` 的 `assertBannerContrast`、`m734-settings-panel.spec.ts` 里读 `.lumir-set-status` 文本的断言
- [ ] 5.3 现有会变的 5 张 light 基线，逐张出新旧对照：`m734-settings-panel.spec.ts-snapshots/05-add-duplicate-chromium-darwin.png`、`09-validation-error-chromium-darwin.png`；`persistence-health-nov23.spec.ts-snapshots/recovery-banner-chromium-darwin.png`、`recovery-banner-element-chromium-darwin.png`；`tree-menu.spec.ts-snapshots/inline-rename-invalid-chromium-darwin.png`
- [ ] 5.4 新增基线候选（新建，同样送 Alex 过目）：设置面板字段错误 × light / dark / eink；harness 错误行 × 三主题；error 提示条 × 三主题
- [ ] 5.5 复核「不受影响」清单（`m734` 的 `01`-`04`、`06`-`08`、`10`；`quit-save-all-dialog-nov27` 的 `quit-dialog-*`、`quit-discard-confirm-*`）：用 `expectScreenshot` 调用与用例内错误选择器的交集法重做一遍，发现新增受影响项补进 5.3
- [ ] 5.6 `--update` 前，新旧截图放进 `.local/reviews/dogfood-dec11/` 并**停下报告**，等 Alex 过目后才更新基线；与 `propose-provider-base-url-visible-dec11` 实现批在 `m734` `05`、`09` 上的交叠，后合并方重截
- [ ] 5.7 新增 / 更新真机验收场景（`scripts/acceptance`），真机时段另行申报
- [ ] 5.8 本地跑 `scripts/gate.sh visual`（动过 `src/style.css`）

## 6. 验证

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 6.2 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 的 `GATE RESULT` 原文行记入证据
- [ ] 6.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（删掉标记规则 / 把标记误加到提示句 / 去掉汇总横幅的某一条 / 把 error 计时改成 3.5 秒或不取消计时），实测判红；恢复输入后判绿。两次读数记进证据。
- [ ] 6.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
