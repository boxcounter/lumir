# Proposal: vault 外只读标签的切换与定位

- Change ID: external-vault-tab-navigation-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（裁决），AI agent（起草与实现）

> 节点 1：**通过**（2026-12-06）。Alex 激活 `delegate` 并原话「采纳你的建议。请你安排。」；
> 批准范围为下文的四条行为与自裁结论。自裁记录：① 外部标签的悬停提示保留完整绝对路径，
> 追加一句明确原因（D1115），读屏名 D579 不变；② 外部标签右键首项改为明确英文
> `Switch to Its Vault and Reveal…`（D1116，菜单语言锁定口径不变），内部标签仍用 D322；
> ③ 显式命令本身承担切换预期——当前 workspace 干净时直接切换，不再弹纯确认框；dirty 时复用
> 既有 vault 切换 / Save All 三出口，不写第二套保存逻辑；④ 目标文件不属于任何已注册 vault 时
> 不擅自新增注册项、不切走，只给人话反馈（D1117）。明确不更新视觉基线；无原型。
>
> 实现期修正（2026-12-06 native r1）：真机场景 898 暴露注册表根是 canonicalize 后的
> `/private/tmp/...`，而外部会话路径是用户输入的 `/tmp/...`，原实现按字符串前缀把它误判成
> 「未注册」。修正为消费 `fs_read_external` 已做过的 canonicalize 结果（返回值新增 `path`），
> 归属解析用真实路径；`session.path` 仍保留用户输入（悬停 / 原键查找 / 行号跳转不变）。
> 最终评审另关闭两条 fail-closed 边界：WeakMap 缺映射不退回原始路径；canonical 缺失时读盘后
> 去重整体跳过 canonical 查询，避免 `sessionForPath(undefined)` 误中空工作区占位会话。

## Why

- vault 外只读标签的右键菜单仍显示普通 `Reveal in File Tree`（D322），但它的文件不在当前
  vault 的树里，动作必然落空——菜单承诺了一个做不到的结果。
- 锁形图标只说明「只读」，不说明**为什么**只读；用户看到完整绝对路径后仍不知道原因是
  「文件不在当前 vault」。
- 外部文件常常属于用户已经注册过的另一个 vault。让用户手动打开切换器、找到那个 vault、
  切换、再在树里找文件，是把一次明确意图拆成四步；而应用已经具备切换与定位两份能力。

## What Changes

1. **悬停提示说明只读原因**：vault 外只读标签的 `title` 保留完整绝对路径，追加
   「文件不在当前 vault，因此只读」（D1115）；`aria-label`（D579）不变。
2. **右键菜单首项分流**：vault 内标签仍是 `Reveal in File Tree`（D322）；vault 外只读标签
   改为 `Switch to Its Vault and Reveal…`（D1116，上屏列锁定 en）。四条关闭项与顺序不变，
   右键不激活目标标签的语义不变。
3. **按已注册 vault 解析归属**：用后端 `canonicalize` 后的真实路径（`fs_read_external` 返回的
   `path`；macOS `/tmp` → `/private/tmp`）在 `vault_list` 中做最长根匹配（整段边界，嵌套根
   取子 vault）；已在当前 vault 时只定位，属于另一个已注册 vault 时切换。没有归属时只给一条
   人话提示（D1117），不新增 vault、不切走。外部会话的 `session.path` 仍保留用户输入的原样
   路径（悬停 / 原键查找 / 行号跳转），canonical 路径用于归属解析与跨别名去重。canonical 映射
   缺失时 fail closed：不按原始路径猜归属，只给无归属提示，不切换、不定位。
4. **切换前复用既有 dirty 守卫，成功后定位**：干净路径直接切换（显式命令即预期）；dirty
   路径走既有「保存并切换 / 放弃修改并切换 / 取消」，取消或保存未闭环不切换；只有切换成功
   后才把绝对路径换算成目标 vault 相对路径并调用既有树定位入口。定位不打开文件、不激活标签。

## Non-goals

- 不改 vault 外只读标签的只读语义、锁形图标、关闭项或 D579 读屏名。
- 不改内部标签的 `Reveal in File Tree`（D322）与文件树既有定位行为。
- 不为「无注册归属」自动新增 vault、猜测最近似根或修改注册表。
- 不写第二套保存 / 切换实现，不改 dirty 守卫的三出口。
- 不更新视觉基线，不做原型；像素变化只生成候选供 Alex 过目（本次预计无像素变化）。

## Impact

- specs：`multi-tabs`（标签菜单项分流、外部标签悬停说明）、`vault-workspace`
  （外部文件所属 vault 的最长根解析、无归属、dirty 复用、切换成功后才定位）。
- code：`src/tabs.ts`、`src/main.ts`、`src/vault-switcher.ts`、`src/copy-data.ts`、
  `文案-Copy.md`、`src-tauri/src/fs_io.rs`、`src-tauri/src/commands.rs`、
  `src/bindings/ExternalTextSnapshot.ts`。
- tests：`tests/unit/vault-switcher.test.ts`、`tests/unit/tab-menu.test.ts`、
  `tests/unit/tabs.test.ts`、`tests/unit/copy.test.ts`、
  `tests/visual/scenes/tab-menu.spec.ts`、真机场景 898。
- 关联约束：ADR 0003 §3（不改写源文件）、REVIEW.md「同一语义两处真源」/「断言等价于子串」、
  AGENTS.md「变更默认直接切断」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：已合并 | 最终实现 `1e83e344cdd6a10f53738f0dfbc5a13874ba8a22`；合并 `42bc02ae` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：最终整栈 quick `GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0 | `.local/missions/unify-document-navigation-dec06/gate-quick-after-ready-fix.log` |
| native PASS | 是：最终整栈场景 898 PASS | `.local/acceptance/2026-12-06-ux-navigation-final-r2/898-external-vault-tab-navigation-dec06/status.txt` |
| archived | 是：归档提交 `1b81e7091801420eb6a6ca09d43b1e3134afefe8`，`--archived` PASS、exit 0 | 2 条 MODIFIED / 对比 44 段 / 人工恢复 0 / 声明认领 0；`.local/missions/archive-ux-navigation-dec06/external-audit.log` |

### 归档前五要件

1. 节点 1 已批；实现期 canonical / fail-closed 修正均属原合同，不扩大产品范围；本 change 无像素基线变化。
2. K3 独立终审 clean/merge 绑 `1e83e344cdd6a10f53738f0dfbc5a13874ba8a22`：`.local/missions/external-vault-tab-navigation-dec06/final-independent-review.md`。
3. 实现、反向红、quick 与 native 任务均完成；仅最终归档项在归档时核销。
4. 最新 quick / native 见五态表；完整整栈 gate visual `GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0：`.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
5. 归档前对账与严格校验随 quick 通过；`docs/backlog.md` 本 change 队列条目唯一。
