# Proposal: 开工预检、人工步骤段与测试版固定身份

- Change ID: add-preflight-human-steps-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 节点 1：Alex 2027-01-01 对方案原型（三项改动演示页与配套伪 diff，主仓 `.local/reviews/preflight-human-steps-jan01/`）的原话：「3项都做」。覆盖下文 What Changes 的三项，含 AGENTS.md「专用测试版按需使用」条补一句固定身份纪律。

## Why

2026-12-30 夜里的无人值守任务做完代码才去真机验收。当时起的是 worktree 里新构建的裸二进制开发版（不在 `.app` 里，没有包标识）。当时的 harness 对没有包标识的程序按解析软链后的完整路径记授权，worktree 路径是新的，所以它是一个没批过的新身份；打包 `.app` 则按包标识记，与路径无关（当前 harness 的规则见 `docs/process/harness/dsh.md`「授权预检的适配」节）。授权弹框无人点，超时，场景拖到第二天。要人做的事没在开工时列出来，也没有工具能在开工时告诉 agent「哪些程序还没批」。

## What Changes

零产品行为变更：不改 `src/**`、`src-tauri/**`，不改任何 living spec，只改验收工具脚本、文档门禁与流程文档。

1. **开工预检**：新增 `scripts/acceptance/preflight-human-steps.mjs`（主干，不含 harness 专有名词）、能力端口 `scripts/acceptance/lib/consent-port.mjs`（含「未知」兜底）、适配注册表 `scripts/acceptance/drivers/index.mjs` 与 DSH 适配 `scripts/acceptance/drivers/dsh/consent.mjs`（只读授权存储；读不懂报「未知」，不报「已批」）。五种状态、汇总行、退出码 0 / 3 / 2。
2. **人工步骤段 + 文档门禁**：新增 `scripts/human-steps-check.mjs`（+ 自测），接入 `scripts/docs-check.sh` 第 12 条；只查活跃 change。`docs/process/openspec-workflow.md` 新增「人工步骤」节，`docs/process/templates/tasks.md` 加空段示例。活跃的 `trim-resident-memory-jan01` 补段（其 5.3 真机已于 2027-01-01 完成）并随之进归档跟踪队列。
3. **测试版固定身份**：新增 `scripts/acceptance/stage-test-build.mjs`（+ 自测）与共用判据 `scripts/acceptance/lib/test-build.mjs`；`build-bundle.mjs` 末尾写构建指纹记录；`lib/app.mjs` 从固定位置起 `.app` 前比对指纹，不一致拒启动（退出码 2）。README「单机无人值守验收」「实例 flavour」改写；AGENTS.md 补一句固定身份纪律。

DSH 专有细节（读哪个文件、身份公式、分组规则）只写进 `docs/process/harness/dsh.md`「授权预检的适配」节。

## 与原型的差异

原型是主仓 `.local/reviews/preflight-human-steps-jan01/` 下的 `index.html` 与 `diff-preview.md`。

### 原型自己列出的 7 处（`diff-preview.md` 第 4 节，Alex 批准时已看到）

1. 授权按路径记只对裸二进制成立，`.app` 按包标识记：预检按两种公式算身份。
2. 第三项大半已存在，`stage-test-build.mjs` 可以不做：Alex 批「3项都做」，做了。
3. 同标识任何副本都算已批、不核签名；ad-hoc 签名下只能比构建指纹，只防拷错不防恶意构建：写进 README 风险段与 AGENTS.md。
4. 预检看不到系统级授权（通知权限、控制 Finder）：写成 Non-goal 与文档边界。
5. 门禁判据约七成 change 命中：接受，靠「无：理由」一行降成本。
6. 活跃的 `trim-resident-memory-jan01` 上线即红：同 PR 补段。
7. 认不出当前会话：适配从不报「本会话允许」，「某会话允许」一律报「仅某会话」。

### 实现期新增的差异（原型未写或写法不同）

- **「已拒绝」计入要人，退出码 3**：原型只说「单列，不申请，报给 Alex」，没说退出码。实现把它计入需要人的项（退出码 3），并在 `PREFLIGHT HUMAN` 行单列「已拒绝 N 项（不申请，报给 Alex）」；`PREFLIGHT RESULT` 行多一段「已拒 N」（为 0 时不出现）。理由：被拒的程序本次跑不了，报退出码 0 会让人以为可以开跑。
- **指纹范围**：原型写「主程序 + 嵌入 dist 清单」。实现是「主程序 + `Contents/` 下逐项清单」（Info.plist、MacOS 下全部文件、Frameworks 含软链指向、Resources；只排除 `_CodeSignature`）；裸二进制只有它本身。理由：前端 dist 编译期嵌进主程序，主程序哈希已覆盖；其余文件替换也应判不一致。
- **指纹记录按目标分文件**：原型写一份 `fingerprint.json`。实现写 `Lumir.app.fingerprint.json` 与 `lumir.fingerprint.json` 两份；`build-bundle.mjs` 在构建产物旁写同名记录。理由：两种测试版共用一份记录时，拷入开发版会让打包测试版起不来。
- **开发版拷到固定位置**：原型目录图里有 `test-build/lumir`，但 AGENTS.md 那句写的是「开发版只从主仓已批路径起」。实现提供 `--kind dev` 把裸二进制拷到 `test-build/lumir`，作为可选路径；AGENTS.md 那句保持原型原文（主仓已批路径），套件的 dev flavour 启动路径不变。
- **拷入先校验后替换**：原型写「撤销旧登记 → 拷入 → 登记新位置」。实现先拷进固定位置下的临时目录并校验指纹，全部通过后才撤旧登记、替换、登记新位置、写记录（先校验、后替换，失败回滚）；任一步失败，固定位置与系统登记原样不动。
- **固定位置在主仓**：`.local/acceptance/test-build/` 取主仓根（git common dir 的父目录），在 worktree 里跑也落主仓，worktree 清掉后固定身份仍在。原型没说落在哪个仓。
- **指纹判据单独成文件** `scripts/acceptance/lib/test-build.mjs`：`app.mjs` 要用它，而 `stage-test-build.mjs` 引用了 `app.mjs`，放进 stage 脚本会循环引用。
- **stage 多两个参数** `--app` / `--bin`：产物不在缺省 target dir 时直接指定。
- **AGENTS.md 那句**：照原型 3c 原文，改了一处：括号里的「DSH 按包标识记、不核签名」整句换成「当前 harness 的授权方式见其附录」，附 `docs/process/harness/` 链接。这不只是去掉专有名词：「按包标识记、不核签名」这条事实也一并挪进 DSH 附录，因为它是某个 harness 的记账方式，不是通用事实。句末照原型 3c 之后的撤销说明补一句「撤销：在当前 harness 的授权设置里撤掉该身份的总是允许」（原型写的是 DSH 设置，同样换成中性说法）。
- **勾了别的 change 的任务**：`trim-resident-memory-jan01` 的 5.3（真机：公式文档渲染、首启面观感）已于 2027-01-01 真机 PASS（证据主仓 `.local/acceptance/2027-01-01-trim-resident-memory/status.txt`），本 change 把它勾上并补「人工步骤」段。勾上后它的任务全部完成，现有归档队列门禁要求它在 `docs/backlog.md` 有一条跟踪条目，因此同批加了「归档跟踪队列」一节一行。原型只写了「补段」。
- **存储校验**：除原型列的缺文件 / 坏 JSON / 两份文件 / 版本不对外，还按 DSH schema 的三条附加约束判「未知」：记录里的 id 与所在键不一致、同一记录既总是允许又总是拒绝、`migrated` 不是布尔值。

## Non-goals

- 不替人批准、不发起授权申请；预检只读。
- 不识别系统级授权（通知权限、控制 Finder）。
- 门禁只查段在不在、格式对不对，不查内容对不对；不回溯已归档 change。
- 不改套件对非固定位置 `.app` 的既有启动路径；不在转接驱动上补暂停。

## Impact

无 capability 的 spec 增量，因此没有 `specs/` 目录（`skip_specs: true`）。不影响用户可见功能，AI 入口豁免（见 tasks）。

## 节点 2：归档记录

机器 + 独立评审放行（openspec-workflow「节点 2」五要件）。

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01「3项都做」（对象：方案原型 `.local/reviews/preflight-human-steps-jan01/index.html` 的三项）。
2. 独立 reviewer：非作者 reviewer 三轮：r1、r2 changes-requested → r3 clean / merge，绑定 tip fe768395（主仓 `.local/reviews/add-preflight-human-steps-jan01-r1.md` … `-r3.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见下表 machine PASS / native PASS。
5. 规格对账：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`validate --all --strict` PASS；归档跟踪队列恰一条（docs-check）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 5b1eb7a6（分支 tip fe768395） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | fe768395 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（主仓 `.local/missions/preflight-human-steps-jan01/gate-quick-r3.log`）；合并后 master quick 同结果、退出码 0（`gate-quick-master-merged.log`）；远端 docs-check success（run 53079899837） |
| native PASS | 不适用 | 只改验收工具与文档门禁，不碰桌面；真实授权存储只读冒烟见 `real-store-smoke.txt` |
| archived | 是 | 归档提交 60d5f352；`--archived` PASS（2027-01-01） |

**归档后**

- 归档提交：60d5f352。
- 包装器输出：无 specs/ 增量（`skip_specs: true`），`Task status: ✓ Complete`；`归档后修链 0 处`；`openspec-links: PASS`；`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，2027-01-01。
