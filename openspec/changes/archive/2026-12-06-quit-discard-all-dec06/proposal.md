# Proposal: 退出确认提供「放弃全部并退出」两阶段出口

- Change ID: quit-discard-all-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（需求 / 批准），AI agent（起草与实现）
- 节点 1: **通过**（2026-12-06）。Alex 原话：「采纳你的建议。请你安排。」

## Why

当前退出守卫只给两条路：保存全部并退出 / 取消。用户若遇到保存冲突、写失败或不想保存，弹框里没有
可完成的出口——取消只会回到应用，dirty 继续锁死后续的关窗 / 切 vault；「放弃修改」只存在于
逐标签关闭等其它入口。设计评审（`.local/reviews/quit-discard-dec06/design.md`）给出的结论是：
在同一个弹框里增加一条**显式、两阶段确认**的 discard 出口，同时保持普通退出守卫逐字不变。

风险不在 UI，而在备份与退出之间的竞态：dirty 内容的崩溃备份由 debounce 写入，删除备份之后若有
迟到写入，下次启动会重新追问「是否恢复刚刚明确丢弃的内容」；只清后端 dirty 镜像则会绕过守卫。
本 change 的安全边界以这两条为硬约束。

## What Changes

1. **同一个 dialog 的两阶段界面**（`src/quit-dialog.ts`）：
   - 初始：`保存全部并退出`（primary、默认焦点）、`放弃全部并退出…`（danger、与其他动作分离、
     非默认焦点）、`取消`。
   - 第一次 Discard 只把同一个 card 换成第二确认：显示**实时** dirty 标签数，默认焦点 `Cancel`；
     零保存、零清理、零退出。
   - 两个阶段 Escape 都完整取消；确认页收到重复 `quit_blocked` 不重置阶段、不叠遮罩。
   - 最终确认后单飞 busy；重复点击 / Cancel / Escape 不产生第二个请求；失败回到安全动作。
2. **纯逻辑层**（`src/quit-flow.ts`）：新增 `discardAndQuit()`，复用 generation 与单飞；
   不调用 `saveAll`、不以「无 dirty」为条件；新增失败原因 `cleanup` / `busy`；失败时恢复
   备份保护。
3. **备份静默化**（`src/save-controller.ts`）：记录在途备份 promise；`prepareDiscard` 取消待写
   debounce、阻止新备份、await 在途写入；`restoreBackupProtection` 在失败时解除抑制并给仍 dirty
   的路径立即补备份。MUST NOT 用 `forgetBackup` 冒充清理闭环（它只推进请求序号 + fire-and-forget）。
4. **独立后端命令**（`src-tauri/src/commands.rs`）：新增 `app_discard_all_quit(dirty_paths)`——
   逐条删除这些文档的崩溃备份，**全部成功后**才清 `DirtyState` 并 `app.exit(0)`；任一失败立即
   返回、不清镜像、不退出。普通 `app_quit` 的守卫逐字不变，不增加 mode。
5. **前端不做假 clean**：MUST NOT 调用 `markCleanOf` / `documentSetDirty(false)`；dirty 真源保持
   到进程真正退出；vault 内原文件字节不变。
6. **文案**：新增 D1118–D1124（入口 / 第二确认标题与 dirty 数 / 最终确认 / 清理中 / 清理失败 /
   保存中拒绝），接 deck 末位；取消复用 D136、退出被拒复用 D1074。
7. **测试**：quit-flow 单测（单飞 / 失败 / 代次 / 在途 / 后备保护）、save-controller 单测
   （debounce 取消 / await 在途 / 抑制与恢复）、Rust 单测（删完才清镜像 / 失败不清 / 路径校验）、
   Chromium + 真 WebKit 结构场景（两阶段 / 焦点 / Tab / Escape / 重复事件 / busy / 失败 / 三主题
   danger 与 eink 规则）、真机 884 两 dirty 标签 / 零写盘 / 原 pid 消失 / 重启无恢复提示；
   acceptance 套件新增 `do: expectAppGone`（只读 runner 当前实例 pid，场景不能传 pid / shell），
   884 在最终确认后、restart 前用它机器判定原进程已退出（restart 会先 stopApp，重启后的读数
   无法区分「命令退出」与「被收掉」）。
8. **视觉基线**：本轮只产候选（初始 + 第二确认 × 三主题），**不更新**；基线更新留待 Alex 过目。

## Non-goals

- 不放宽普通 `app_quit`、⌘Q、关窗的 dirty 守卫；不给 `app_quit` 增加可选 mode。
- 不提供「部分丢弃」/ 逐标签选择；出口是全部 dirty 文档。
- 不在 discard 路径 flush 标签会话 / 阅读位置；放弃的语义是「不保存任何文档内容」。
- 不清理整个 recovery 目录；只删除本次 dirty 路径对应的备份。
- 不自动重试、不排队补做：busy / 失败后由用户重新确认。
- 不更新视觉基线、不跑完整 visual / 最终真机（主会话负责）。

## Impact

- 影响的 specs：`multi-tabs` 的「退出前的保存全部确认」requirement（整块 MODIFIED，允许第三条
  出口并写明安全顺序）。
- 影响的代码：`src/quit-dialog.ts`、`src/quit-flow.ts`、`src/save-controller.ts`、`src/main.ts`、
  `src/ipc.ts`、`src/copy-data.ts`、`src/style.css`、`src-tauri/src/commands.rs`、
  `src-tauri/src/lib.rs`、`src-tauri/src/recovery.rs`（`discard_in` / `backup_in` / `entry_path`
  扩为 `pub(crate)` 以便无配置目录的单测）。
- 关联约束：REVIEW.md「同一语义两处真源」「断言等价于子串」「读不到当成空」；`openspec/project.md`
  的不改写源文件铁律；`.local/reviews/quit-discard-dec06/design.md` 的安全不变量。

## 节点 2：归档记录

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：已合并 | 最终实现 `330f544c659f85fbb8c4c53092a18e4933b5fe8c`；合并 `1e4aabc8` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：最终整栈 quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0 | `.local/missions/unify-document-navigation-dec06/gate-quick-after-ready-fix.log`；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0（`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`） |
| native PASS | 是：最终整栈 884 / 239 PASS | `.local/acceptance/2026-12-06-ux-navigation-final-r2/884-quit-save-all-dialog/status.txt`、`.local/acceptance/2026-12-06-ux-navigation-final-r2/239-escape-quit-guard/status.txt` |
| archived | 是：归档提交 `2e40f49cd378b563bcfed6a0de006ff2d919047f`，`--archived` PASS、exit 0 | 1 条 MODIFIED / 对比 21 段 / 人工恢复 0 / 声明认领 0；`.local/missions/archive-ux-navigation-dec06/quit-audit.log` |

### 归档前五要件

1. 节点 1 已批；视觉候选由 Alex「批准更新基线」、正式基线由 Alex「批准正式基线」（2026-12-06）。
2. K3 独立终审 clean/merge 绑 `330f544c659f85fbb8c4c53092a18e4933b5fe8c`：`.local/missions/quit-discard-all-dec06/final-independent-review.md`。
3. 实现、反向红、quick 与 native 任务均完成；仅完整视觉与最终归档项在门禁 / 归档时核销。
4. 最新 quick / native 见五态表；视觉更新 2167 passed / 0 failed / exit 0：`.local/missions/unify-document-navigation-dec06/visual-update-final.log`；完整 gate visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0：`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
5. 归档前对账与严格校验随 quick 通过；`docs/backlog.md` 本 change 队列条目唯一。
