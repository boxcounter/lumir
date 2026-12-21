# Tasks: fix-acceptance-bundle-main-binary-dec20

节点 1：已通过（Alex 2026-12-20「采纳A」，选编译期开关 A）。实现前须先等套件修复分支 `relaunch-sign-fix-dec20` 合入 master（实现时核对：已在 master，`git branch --merged master` 列出该分支）。

## 1. 产品侧（验收构建专用）

- [x] 1.1 `src-tauri/Cargo.toml` 新增 feature `acceptance-bundle`（默认关），注释写明用途与「生产构建不得带」。
- [x] 1.2 `acceptance-bundle` 与非 debug 构建同时出现时 `compile_error!`。（`src-tauri/src/main.rs`）
- [x] 1.3 新模块实现纯函数判定（token 路径、bundle id、期望 id 可注入），`main.rs` 在 `lumir_lib::run()` 前调用；失败 stderr 一行原因 + 退出码 78。（`src-tauri/src/acceptance_isolation.rs`，`lib.rs` 只对 `test` / 该 feature 编译此模块；bundle id 取 `current_exe()` 上两级的 `Info.plist`，期望 id 为 `option_env!("LUMIR_ACCEPTANCE_BUNDLE_ID")`，缺省 `com.lumir.app.acceptance`）
- [x] 1.4 单测覆盖 K3 全部拒绝分支与合法分支（不改真实进程环境，沿用 `test_support` 的隔离纪律）。（`acceptance_isolation::tests`：纯函数注入，不碰进程环境）
- [x] 1.5 断言 K1：不带 feature 的 release 产物不含 `lumir-acceptance-isolate` 字面量（接入 gate 或单测）；断言 K2：`cargo check --release --features acceptance-bundle` 失败。（源码级防线进 quick：`scripts/acceptance/build-bundle.test.mjs` 的 K1 / K2 用例；产物级读数是分钟级 release 重构建，落成手跑脚本 `scripts/acceptance/check-bundle-feature.sh`，不进 quick）

## 2. 套件侧（`scripts/acceptance/**`）

- [x] 2.1 `build-bundle.mjs` 改为带 `--features acceptance-bundle` 构建，删除改名与包装脚本，删除对 `lumir-bin` 单独钉身份的签名步骤；保留整包 ad-hoc 签名与构建后 `lsregister -f`。
- [x] 2.2 `lib/app.mjs` 的 `assertBundleIsolation` 改为核验主程序是 Mach-O 且含隔离入口标记；删除包装相关判据与 `BUNDLE_ISOLATION_VARS` 的脚本用途。（判据本体 `assertBundleExecutable`：Mach-O 魔数 + 含 token 字面量 + 无残留 `lumir-bin`，构建装后自检与前置门共用；`BUNDLE_ISOLATION_VARS` 与 `lumir-bin` 进程名一并删除）
- [x] 2.3 `build-bundle.test.mjs` 删除包装文本自测，新增产物形状断言（K4）。
- [x] 2.4 `README.md` 同步「隔离包装」相关段落，写明改由验收构建自读 token 及原因（usernoted 匹配不到申请者）。

## 3. 验证

- [x] 3.1 `scripts/gate.sh quick` 全绿（照抄 `GATE RESULT` 行与退出码）。
- [x] 3.2 真机 K4 / K5（纯机器）。K4 的判据已做成自测（`build-bundle.test.mjs`）并在 `build-bundle.mjs` 装后自检里执行；真产物上的 K4 与需要拉起 app 的 K5 留给真机窗口。—— **已验（2026-12-21 真机）**：K4 产物形状由跨进程点击成功背书（主程序确为真二进制，否则 usernoted 按 `CFBundleExecutable` 找不到申请者，点击仍会报 `Failed to find appropriate application`，见 proposal Why）；K5 拉起隔离由 252 场景末两判据背书：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-21-relaunch-final/252-cron-click-after-exit/steps.md` 「真实 ~/.config/lumir 的只读 stat 前后无变化（mtime / size / inode）」与「新进程写入的 cron-state.json 落在套件 env 下（不是真实配置目录）」PASS。
- [x] 3.3 真机 K6（需 Alex 点一次通知），结果同时记入 `add-cron-notification-relaunch` 6.4。—— **已验（2026-12-21 真机）**：252 场景「点击『到点』通知（应用已退出）→ 系统按验收 bundle id 拉起 → 重新附着」后，新进程落 `cron_click {source: relaunch, ok: true, action: run}` 且 `cron_run_started {trigger: click}`、`cron_run_finished {ok: true}` 各一条；usernoted 不再报 `Failed to find appropriate application`。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-21-relaunch-final/252-cron-click-after-exit/steps.md`（判据 1/2 PASS）。
- [x] 3.4 验收场景：复用并更新既有 bundle 场景（169 / 213 / 252）的前置条件说明，不新增场景编号。（252 的「验收隔离」节与基线注释已改；169 / 213 的前置条件只引 README「实例 flavour」，无包装专有表述，无需改）

## 4. AI 入口

- [x] 4.1 不适用：本 change 只改验收构建与套件，用户与 harness 里的模型都接触不到；lumir skill 无需重新生成。
