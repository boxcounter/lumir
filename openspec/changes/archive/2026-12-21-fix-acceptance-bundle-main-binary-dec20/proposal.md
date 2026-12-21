# Proposal: 验收 bundle 的主程序换回真二进制——隔离配置改由验收构建在启动最早期自读

- Change ID: fix-acceptance-bundle-main-binary-dec20
- 日期: 2026-12-20
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-20，Alex 逐字）**
>
> 「采纳A」
>
> 节点 1 通过：采用做法 A（编译期开关 `acceptance-bundle` + 开关内校验 bundle id）；做法 B 不选。

## 请 Alex 裁决（已裁：选 A 编译期开关）

只有一条需要你判断，其余都写成了下文「验收判据」里的机器检查。

**1. 生产安装版怎样保证永远不会被外部开关改写配置目录。** 两种做法（详见 [design.md](design.md) §2）：

| 做法 | 生产安装版里有没有这段代码 | 主要风险 |
|---|---|---|
| A. 编译期开关：新 cargo feature `acceptance-bundle`，只有 `build-bundle.mjs` 构建时打开；开关内再校验一次 bundle id | 没有。release 构建一旦带上该开关直接编译失败 | 有人手动给 release 加开关——已被编译期拒绝 |
| B. 运行时判断：所有构建都带这段代码，启动时读到 bundle id 等于验收 id 才去读隔离 token | 有，只是不走 | 生产二进制里留着「读 `/tmp` 文件改配置目录」的路径；把安装版复制一份、改 Info.plist 的 id 再签名就能触发 |

推荐 **A**。理由：安全边界应该靠「代码不存在」而不是「代码不走」；A 的额外代价只是验收构建多传一个 feature，仓里已有同型先例 `acceptance-web`（`src-tauri/Cargo.toml:202-205`）。

## Why

change `add-cron-notification-relaunch` 的真机验收（2026-12-20 下午）里，人工点击「应用退出后的旧通知」两次都没能拉起验收副本。系统日志（usernoted，16:46:03 与 16:49:33）两次都报：

> Failed to find appropriate application to launch for com.lumir.app.acceptance matching BCB59C41-…

原因在验收 bundle 的结构（读 `scripts/acceptance/build-bundle.mjs:30-41、89-138` 坐实）：`Contents/MacOS/lumir`（`CFBundleExecutable`）是一段 shell 包装脚本，它导出隔离用的 `XDG_CONFIG_HOME` / `HOME` 后再 `exec` 改名为 `lumir-bin` 的真二进制。向系统申请通知权限、登记通知来源的是 `lumir-bin`；点击回来时系统要找「与当初申请者匹配的应用」，而 bundle 登记的主程序是那段脚本，于是找不到。补注册 LaunchServices（`lsregister -f`，记录数 0 → 4）之后第二次点击仍是同一报错，说明登记缺失不是根因。

推断（高置信，未单独探针）：只要主程序不是申请者本人，跨进程点击就拉不起应用。安装版的主程序就是真二进制，没有这个问题——所以这是**验收环境**测不到产品修复，不是产品缺陷。证据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/relaunch-unblock-dec20.md`「补记」节。

包装脚本存在的唯一理由是「被系统重新拉起的进程不继承套件的环境变量」（`build-bundle.mjs:35-38`），隔离必须在任何 Lumir 代码运行前建立。把这一步搬进验收构建自己的 `main()` 最前面，同样满足「任何 Lumir 代码运行之前」，主程序也就能换回真二进制。

## What Changes

1. **新 cargo feature `acceptance-bundle`**（默认关）。只有它打开时，`main()` 在调用 `lumir_lib::run()` 之前执行隔离入口；不带它的构建里这段代码不参与编译。
2. **隔离入口的行为**（fail-closed，与现有包装逐条同口径）：
   - 先校验本进程的 bundle id 等于构建期写定的验收 id，且不等于产品 id `com.lumir.app`；不符即拒绝启动。
   - 读固定路径 token `/tmp/lumir-acceptance-isolate`；缺失、不可读、不是绝对路径、规范化后不在 `…/acceptance/env` 或 `…/acceptance/<run>/env` 布局内，任一即拒绝启动。
   - 通过后在进程内设置 `XDG_CONFIG_HOME=<iso>`、`HOME=<iso>/home`（必要时创建 home 目录），再进入 `run()`。
   - 拒绝启动 = stderr 写一行原因并以退出码 78 退出，MUST NOT 回落真实 `~/.config/lumir`。
3. **release 构建拒绝该开关**：`acceptance-bundle` 与非 debug 构建同时出现时编译失败。
4. **验收 bundle 去掉包装**（按 AGENTS.md「变更默认直接切断」：包装的唯一消费者是验收套件，本 change 一并改掉，不留过渡）：`build-bundle.mjs` 改为带 `--features acceptance-bundle` 构建，不再改名、不再写脚本；`lumir-bin` 与 `isolationWrapperScript` / `installIsolationWrapper` / `assertInstalledWrapper` 删除；拉起前的静态前置门 `assertBundleIsolation` 改为核验「主程序是 Mach-O 且含隔离入口标记」。这部分落在 `scripts/acceptance/**`，与另一条在途的套件修复（另一个 worktree）有写入重叠，见「依赖与顺序」。
5. **签名随之简化**：主程序就是真二进制，`codesign --identifier` 钉身份那一步（提交 `10bc5b74`）不再需要，整包 ad-hoc 签名即可；构建后仍须 `lsregister -f` 登记（另一条套件修复负责）。

## 验收判据（全部机器可判）

- **K1 生产无此代码**：`cargo build --release`（不带 feature）产物里检索不到隔离 token 路径字面量 `lumir-acceptance-isolate`（`strings` / 等价检查），由单测或 gate 脚本断言。
- **K2 release 拒绝开关**：`cargo check --release --features acceptance-bundle` 必须失败，且错误信息指向本开关。
- **K3 fail-closed 单测**（隔离入口做成可注入 token 路径与 bundle id 的纯函数）：token 缺失 / 空 / 相对路径 / 含 `..` 逃逸 / 不在验收布局 / bundle id 等于产品 id / bundle id 不等于验收 id，每一种都返回「拒绝」且不改环境变量；合法输入只设置这两个变量。
- **K4 构建产物形状**：`build-bundle.mjs` 构建后 `Contents/MacOS/lumir` 是 Mach-O（不是 `#!/bin/sh`），`codesign -dv` 读到 `Identifier=<验收 id>` 且 `Info.plist` 已绑定；包装脚本与 `lumir-bin` 不存在。
- **K5 真机拉起隔离**：token 指向本次 run 时验收副本的配置落在隔离目录；把 token 删掉后再拉起，进程以 78 退出且真实 `~/.config/lumir` 的 mtime 不变。
- **K6 跨进程点击**：重跑本会话的人工探针（到点通知 → 正常退出 → 点击），usernoted 日志不再出现 `Failed to find appropriate application`，应用日志出现 `cron_click {source: relaunch, ok: true}` 与 `cron_run_started {trigger: click}`。这一条需要 Alex 点一次通知，属 change `add-cron-notification-relaunch` 6.4 的人工段。
- **K7 冷启动合同**：生产构建路径零新增代码，冷启动（ADR 0002 第 6 条 <300ms）不受影响；验收构建的隔离入口只读一个小文件、设两个变量，`scripts/gate.sh` 的 perf 档对生产构建读数无变化。
- 门禁：`scripts/gate.sh quick` 全绿；`openspec validate --all --strict` 与 `bash scripts/docs-check.sh` 通过。

## Non-goals

- 不改产品（生产安装版）的任何启动行为、配置目录解析或通知实现。
- 不改 cron 的任何语义；不改 `add-cron-notification-relaunch` 的产品代码。
- 不处理套件的其他已知问题（AXPress -25202 重试、27.3 菜单栏时钟定位、「暂停等人点击」模式、`lsregister` 登记），它们由另一条套件修复负责。
- 不支持非 macOS 的验收 bundle（现有包装也只服务 macOS）。

## 依赖与顺序

- 本 change 解除 `add-cron-notification-relaunch` tasks 6.4 / 6.5 的阻塞：那边的跨进程点击必须在本 change 落地后才验得到。该 change 的 design §8.2（包装方案）由本 change 取代，其归档记录应指向这里。
- 与在途的套件修复（分支 `relaunch-sign-fix-dec20` 及后续）同改 `scripts/acceptance/build-bundle.mjs` 与 `lib/app.mjs`：实现时先等那条合入 master，再在其上改，避免两处同时改签名步骤。

## Impact

- specs：`app-startup` +1 ADDED（验收构建的配置隔离）。
- 代码：`src-tauri/Cargo.toml`（feature）、`src-tauri/src/main.rs` 与新模块（隔离入口）、`scripts/acceptance/build-bundle.mjs`、`scripts/acceptance/lib/app.mjs`、`scripts/acceptance/build-bundle.test.mjs`、`scripts/acceptance/README.md`。
- 安全：配置目录改写只存在于验收构建；生产构建的配置目录解析（`config::config_dir`，`src-tauri/src/config.rs:2083-2101`）一字不改。

## 节点 2：归档记录（实现完成后填写）

> **归档前记录（2026-12-21）**：五要件与状态分列如下；archived 留待编排方归档后补「归档后」节。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 master，`113f3114` / `06e8731e`） | 独立 reviewer clean / merge，tip 见「五要件 2」 |
| released | 否：本批不打包；本 change 只在验收构建生效（`acceptance-bundle` feature 在 release 构建带开关直接编译失败，见 K2），对发布产物行为零影响 | — |
| machine PASS | 是（`scripts/gate.sh quick` 全绿） | 实现期（`fa07ddb5`）`GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0，`.local/acceptance/2026-12-20-relaunch-sign-fix/gate-quick-2.log`；归档后最终读数见「归档后」节 |
| native PASS | 是：252 跨进程点击 + 拉起隔离；213 冷启动投递 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-21-relaunch-final/252-cron-click-after-exit/steps.md`（判据 1/2 + 末两判据 PASS）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-20-relaunch-sign-fix/selftest-213/213-cron-startup-notification/steps.md`（PASS） |
| archived | 否：待归档 | 归档提交后补 |

### 五要件（归档前）

1. **方案已批准**：节点 1 已通过（Alex 2026-12-20 逐字「采纳A」，选编译期开关 A，做法 B 不选，见 proposal「裁决留痕」）。实现期无静默扩 scope——diff 只含验收构建与套件（`src-tauri/Cargo.toml` feature、`main.rs` / `acceptance_isolation.rs` 隔离入口、`scripts/acceptance/**`），与「What Changes / Non-goals」一致。
2. **独立 reviewer**：非作者 reviewer，结论 clean / merge，绑定 tip `113f3114`（主实现：验收 bundle 主程序换回真二进制）与 `06e8731e`（人工点击标记 since 每次进入重取、宽限 3s；README / Cargo 注释补 MARKER 覆盖后 pid 隔离失效与 acceptance-bundle 仅限打包产物）；tip 之后无再改动。
3. **tasks 完成**：tasks.md 全勾；3.2（真机 K4 / K5）与 3.3（真机 K6）已就地写证据指针，无未勾项。
4. **门禁与真机证据**：machine PASS 与 native PASS 见状态分列（不互相替代）。动过 `src-tauri/**` 隔离入口与 `scripts/acceptance/**`，本地 `scripts/gate.sh quick` 全绿；真机证据 252 跨进程点击（K6）与拉起隔离（K5）可 `ls` 复核。
5. **规格对账（归档前读数）**：`app-startup` +1 ADDED（验收构建的配置隔离）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`bash scripts/docs-check.sh` 通过（含 `scripts/openspec-archive-check.mjs` 门禁模式无静默丢段）；`docs/backlog.md` 归档跟踪队列落本 change 一条（唯一）。
### 归档后 — 2026-12-21：

- 归档提交：`38a45caa`；归档目录 `openspec/changes/archive/2026-12-21-fix-acceptance-bundle-main-binary-dec20/`，并入后的 living spec `openspec/specs/app-startup/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-acceptance-bundle-main-binary-dec20`，exit 0）：`Task status: ✓ Complete`；`app-startup: update`（`+ 1 added`）；`Totals: + 1, ~ 0, - 0, → 0`；`Change 'fix-acceptance-bundle-main-binary-dec20' archived as '2026-12-21-fix-acceptance-bundle-main-binary-dec20'`；`openspec-links: PASS（校验 787 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 1 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`（本 change 只改验收构建与套件，模型接触不到，见 tasks 4.1 豁免）。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-21-fix-acceptance-bundle-main-binary-dec20：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-21）。
- 新建 capability Purpose 核对：不适用（只改既有 `app-startup`，无新建 living spec）。
- 归档后门禁：两 change 归档完成后统一跑 `bash scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual，tests/visual 依赖未装）（2026-12-21）。
