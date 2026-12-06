# Tasks: quit-discard-all-dec06

## 1. 实现

- [x] 1.1 spec delta（`multi-tabs` 的「退出前的保存全部确认」整块 MODIFIED）：第三条两阶段出口、
      备份静默化与删除顺序、普通 `app_quit` 守卫不放宽；保留既有全部场景名。
- [x] 1.2 `src/quit-flow.ts`：新增 `discardAndQuit()`（复用 generation / 单飞，不调用 `saveAll`）、
      失败原因 `cleanup` / `busy`、失败时 `restoreBackupProtection`；`saveAndQuit` 与 discard 互斥。
- [x] 1.3 `src/save-controller.ts`：记录在途备份 promise；`prepareDiscard`（取消 debounce、
      阻止新备份、await 在途）；`restoreBackupProtection`（解除抑制 + 立即补备份）；`hasInFlightSave`。
- [x] 1.4 `src/quit-dialog.ts`：同 card 两阶段（choice / confirmDiscard）、实时 dirty 数、默认焦点
      Save → Cancel、两阶段 Escape、重复 `quit_blocked` 不重置阶段、最终确认单飞 + arm 间隔；
      `src/style.css` 增加 danger 分离样式与 eink 线宽。
- [x] 1.5 `src/ipc.ts` / `src/main.ts` / Rust：`appDiscardAllQuit(paths)` 与 `app_discard_all_quit`；
      后端逐条删除备份、全部成功后才清镜像并 `app.exit(0)`；普通 `app_quit` 的守卫判据
      `quit_allowed` 逐字不变（仅抽出 `run_quit_guarded`，让「守卫接在 exit 前」有机器判据）。
- [x] 1.6 文案 D1118–D1124 接 deck 末位（入口 / 第二确认标题与 dirty 数 / 最终确认 / 清理中 /
      清理失败 / 保存中拒绝）；更新 `文案-Copy.md` 的末位、分配记录与消费点。
- [x] 1.7 单测：`tests/unit/quit-flow.test.ts`（零 saveAll / 单飞 / busy / cleanup / quit /
      reset 代次 / noteQuitBlocked / 互斥）与 `tests/unit/save-controller.test.ts`
      （debounce 取消 / await **同路径全部**在途备份（含较新先完成、较旧仍需等）/ 有保存拒绝 /
      抑制期间不写 / 恢复保护幂等）。
- [x] 1.8 Rust 单测：删完才清镜像 / 删除失败不清镜像 / 越界路径拒绝；既有 `quit_allowed` 保持。
- [x] 1.9 Chromium 场景：两阶段、三动作 danger 分离、实时 dirty 数、焦点与 Tab、两阶段 Escape、
      重复拦截、busy、显式 discard 被拒 + 恢复备份保护、保存中拒绝；三主题 token / eink 规则。
- [x] 1.10 WebKit 场景：第二确认 Cancel 持焦、Escape 完整取消。
- [x] 1.11 真机场景 884 重写为三轮（两 dirty 标签 discard / Save All 正路径 / 失败留场重试）；
      239 的「两条动作」注释同步；`COVERAGE.md` 重新生成。
- [x] 1.12 acceptance 套件新增 `do: expectAppGone`（只读 runner 当前实例 pid，`kill(pid,0)`
      轮询到退出，场景不能传 pid / shell）：884 在最终确认后、restart 前调用；239 的干净 ⌘Q
      路径复用；README 动作表 + `app.test.mjs` / `execute.test.mjs` 自测补齐。

## 2. 验证与收尾

- [x] 2.1 `pnpm test`（2414/2414）、`pnpm build`、Rust `commands::tests::`（51/51）与完整
      `cargo test --lib`（1312 passed / 1 ignored）、`openspec validate --all --strict`（43/43）、
      `docs-check`、acceptance `--check`（325 场景）与套件自测（163/163）通过。
- [x] 2.2 反向红逐项实际验证（删第二确认、默认焦点落 danger、discard 误保存、忽略删除失败、
      放宽 `app_quit`、去掉单飞、未 await 在途备份、Escape 仍退出；返修 r1 追加同路径只等最新、
      `expectAppGone` 恒真、去掉 pid/shell 静态校验），证据落
      `.local/missions/quit-discard-all-dec06/`（README + 11 份日志）。
- [x] 2.3 相关 Chromium / WebKit 场景结构模式通过：Chromium 18/18（两份 quit 场景）、
      WebKit 真机 UA 3/3（`quit-dialog-escape-nov27`）。
- [x] 2.4 初始 / 第二确认 × 三主题候选及正式基线均经 Alex 过目；正式图集中于
      `.local/reviews/final-visual-baselines-dec06/`。
- [x] 2.5 主会话真机 884 / 239 随最终整栈 8/8 PASS，含 `expectAppGone` 原进程退出判据；证据落主仓 `.local/acceptance/2026-12-06-ux-navigation-final-r2/`。
- [x] 2.6 完整 `scripts/gate.sh visual`：`GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0；证据 `.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
- [x] 2.7 节点 2 五态与归档审计完成；独立 reviewer clean/merge。
