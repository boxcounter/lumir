# Tasks: propose-toast-stack-dec11

## 1. 纯逻辑模块与单测

- [x] 1.1 新增零 DOM 模块（暂拟 `src/toast-stack.ts`）：自动消失时长映射 `lifetimeMs(tone, hasActions)`（无动作 3500、有动作 8000）、合并键（文案 + 语气）、瞬态上限收起次序判定（输入每条的 `kind / tone / remainingMs`，输出要收起的 id，口径见 design.md §5） 〔已完成：`src/toast-stack.ts`〕
- [x] 1.2 单测（`tests/unit/`）：覆盖 neutral / success 优先收起、现有瞬态没有 neutral / success 时收起其它语气里剩余最短者、同值取先进入、常驻与带动作不参与且不计数、时长映射、合并键区分语气；对每条做反向必红（去掉优先级判断、把带动作算进瞬态，对应用例必须判红，恢复后判绿） 〔已完成：`tests/unit/toast-stack.test.ts` 10 条；反向必红读数见 `.local/reviews/dogfood-dec11/toast-impl/reverse-red-readings.txt`〕

## 2. 提示条创建与生命周期（`src/main.ts`）

- [x] 2.1 pane 装配处（`paneAssemblies` 登记处，:437-487 一带）为每个 pane 的挂载元素创建堆叠容器（`role="status"`、`aria-atomic="false"`）；`showToast` 在所属挂载元素下找不到容器时同步补建（兜底） 〔已完成：`createPaneHandle` 的 doc 与 harness 两个分支；声明顺序坑——类名常量必须在 `createPaneLayout` 之前声明，已在注释里写明〕
- [x] 2.2 `showToast` 追加到堆叠容器而不是挂载元素；保持返回值仍是提示条元素，`data-sticky-text` 属性保留
- [x] 2.3 统一移除函数 `removeToast(el)`：取消计时、移除元素；自动消失、上限收起、关闭钮 `dismiss`、点击常驻提示、动作钮点击全部改走它；计时句柄与到期时刻存 WeakMap
- [x] 2.4 合并：无动作提示命中同堆叠同文案同语气时不新建，计数 +1（`.toast-count` span，文本 `×N`），瞬态重置计时，返回既有元素并调用新调用的 `onDismiss`
- [x] 2.5 既有去重分流：常驻且带动作按钮的提示保持原去重（范围与行为不变，不显示计数）；无动作按钮的提示由 2.4 取代
- [x] 2.6 瞬态上限：新瞬态进入使同堆叠瞬态数超过 3 时，按 1.1 的判定收起一条（经 `removeToast`）；常驻与带动作的自动消失提示不参与
- [x] 2.7 自动消失时长改读 1.1 的映射，不在 `showToast` 里再写 3500 / 8000 字面量

## 3. 样式（`src/style.css`）

- [x] 3.1 `.lumir-toast, .toast-surface` 的 `position / bottom / right / max-width / z-index` 挪到堆叠容器，容器 `display: flex; flex-direction: column; align-items: flex-end; gap: var(--sp-4); pointer-events: none`；提示条 `pointer-events: auto; max-width: 100%`
- [x] 3.2 实现前先落盘「改前」单条提示条几何读数（瞬态、带动作、常驻各一，light 与 eink），作为 3.3 与 4.4 的基准 〔已完成：改前读数 `.local/reviews/dogfood-dec11/toast-impl/pre-change-single-toast-geometry.json`，改后 `post-change-single-toast-geometry.json`，16 项（light / eink × 视口宽 1200 / 700 × 瞬态 / 带动作自消 / 常驻带动作 / 常驻无动作）x、y、宽、高、距底、距右逐值全等；场景里改用「旧规则克隆」比较，机器无关〕

## 4. 测试与场景

- [x] 4.1 `tests/unit/overlay-width-registry.test.ts`：盘点集合与登记表按 design.md §10 调整 〔已完成：`.lumir-toast` 与 `.toast-surface` 不再被「绝对定位 + 阴影」盘点；预期集合 18 → 16，`.lumir-toast-stack` 登记进 exempt bounded 条目〕
- [x] 4.2 新增视觉场景（几何与结构断言，不新增像素基线）：覆盖 design.md §9 列出的各项 〔已完成：`tests/visual/scenes/toast-stack-dec11.spec.ts` 16 条；复审 r1 后补：被上限收起的提示不留悬空计时、带动作的同文案提示另成一条、动作钮回调、harness pane 与 doc pane 各自堆叠〕
- [x] 4.3 回扫约 40 个引用 `.lumir-toast` 的视觉场景：凡断言同文案提示出现 N 条的按合并规则改准；确认 `persistence-health-nov23.spec.ts` 的 `data-sticky-text` 选择器不受影响 〔已完成：全量视觉套件回扫抓到一处真回归——harness pane 的堆叠容器建在面板 attachTo 之前，DOM 序（= Tab 序）早于面板内容，`persistence-health-nov23` 的 V9 / V10（Tab 到常驻提示关闭钮）判红；容器改为 attachTo 之后创建，两条转绿〕
- [x] 4.4 单条提示条几何改前改后逐值相等；既有基线 `tests/visual/baselines/tab-close-confirm-toast-chromium-darwin.png` 零更新。若任何既有基线被动，视为单条几何不等价，修实现，不更新基线；确需更新时先把新旧截图放到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/toast-baselines/` 并停下报告，等 Alex 过目后再 `--update`，不得自行执行 〔已完成：`tab-close-confirm-toast-chromium-darwin.png` 与全部既有基线零更新（视觉回归套件无像素差异、`git status` 无 png 变化）；单条几何改前改后 16 项逐值全等〕
- [x] 4.5 新增真机验收场景（两条常驻提示互不遮盖，按钮都可点），并回扫 `scripts/acceptance/scenarios/230b-lazy-and-external-readonly.md` 对提示条的引用 〔已完成（只写不跑）：`scripts/acceptance/scenarios/119s-toast-stack-two-sticky.md`，用 `node.bbox above` 断言两条常驻提示的按钮互不遮盖；119、230b 的提示条引用已回扫，判据（pixel 相对取色 / 文案）与堆叠无冲突，未改动。真机未复验，见场景「已知边界」〕

## 5. 文档同步

- [x] 5.1 `docs/specs/overlay-visibility.md` 新增 O7「同一 pane 内多条提示条互不遮盖」与对应检查项，现有 O1 到 O6 不动 〔已完成：现有 O7 已被「内容更新不得移动持焦输入框」占用，本条新增为 **O8**，检查项第 7 条；其余条文不动〕
- [x] 5.2 删除 `docs/backlog.md` 里「`.lumir-toast` 缺读屏语义」条目（本 change 修复它，修复 PR 必须同批删除条目），跑 `scripts/backlog-check.mjs` 确认出口门禁仍绿 〔已完成：`scripts/backlog-check.mjs` PASS〕

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过 〔`Totals: 39 passed, 0 failed (39 items)`〕
- [x] 6.2 `pnpm test` 与 `tests/visual` 的 tsc 通过；`scripts/gate.sh quick` 与 `scripts/gate.sh visual` 本地绿，报告照抄 `GATE RESULT` 原文行与退出码 〔`GATE RESULT: 16/16 PASS（SKIP 0）`，退出码 0，日志 `/tmp/gate-visual-impl-toast-3.log`；`pnpm test` 即其中 unit-tests 门禁〕
- [x] 6.3 真机验收场景（4.5）PASS：119s-toast-stack-two-sticky / 119-toast-anchor-pane / 230b-lazy-and-external-readonly 全 PASS（51 断言），证据 `.local/acceptance/2026-12-11/`（各场景 `status.txt` = PASS）
- [x] 6.4 新增 / 修改的断言逐条做反向必红实测：把容器改回各自绝对定位，几何不相交断言必须判红；去掉合并，计数断言必须判红；去掉收起，上限断言必须判红；两次读数进证据 〔已完成：读数 `.local/reviews/dogfood-dec11/toast-impl/reverse-red-readings.txt`——去掉普通语气优先 / 带动作算进瞬态 / 提示条改回各自绝对定位 / 不合并 / 合并不重置计时 / 不收起 / 容器不关 pointer-events / 不在装配时建容器 / 容器 bottom 14→16 / 间距 8→12 各判红，恢复后判绿；复审补充 4 个变异（不取消计时 / 带动作的也合并 / harness 堆叠不在装配时建 / 动作钮点击不移除）同样判红，读数追加在同一文件〕
- [x] 6.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因，不混算 〔已填：`proposal.md` 节点 2 五态表与首轮 3 条红的四类归因〕
