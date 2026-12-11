# Proposal: 快照遮罩里的链接可激活——表格全屏与 harness 块全屏对齐 ADR 0010

- Change ID: align-snapshot-link-activation-dec11
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：有序链第 2 环；前一环 `align-link-activation-dec11`（提供链接菜单与手势表）。`editor-live-preview`「表格放大全屏查看」另有基线链：`fix-fullscreen-scroll-origin-dec11` → `propose-table-fullscreen-wrap-dec11` → 本 change。

> 节点 1：**通过**。Alex 2026-12-11 对三个对齐 change 逐个回「同意。」；对六个补充点：「同意。」并「其余 5 项我没有异议。」补充点 1 取推荐项（快照里的图片单击打开放大遮罩）。批准范围为本 proposal 的 What Changes 与补充点的推荐项；不再等开工口令。

## Why

- Alex 2026-12-11 dogfood 发现表格全屏里的链接点击无反应。chromium 探针读数：快照里的链接 `cursor` 为 `pointer`、颜色与编辑器相同，普通点击与 ⌘-点击的 `open_external_url` 都是 0 次（ADR 0010 Context）。成因是快照为深克隆，规格只要求「克隆不带事件监听」（`openspec/specs/editor-live-preview/spec.md:991-994`），链接怎么点没有定义；主题 scope 被镜像进快照（`src/overlay-scope.ts:26-39`），手形规则随之生效。
- harness 块全屏的表格快照同一机制（`openspec/specs/harness/spec.md:2572-2574`），读码推断同样无反应，未探针。
- 修复方向由 [ADR 0010](../../../docs/adr/0010-activatable-elements-principle.md) 推出（Consequences 第一项）：快照是只读面，所在标签是下方的编辑器标签，链接与编辑器里同义。

## What Changes

1. **`editor-live-preview`** MODIFIED「表格放大全屏查看」：新增「快照里的可激活元素」一段（内部链接先收遮罩再就地跟随、外链 / 资产弹菜单、图片单击放大、判定复用编辑器同一份实现、监听挂遮罩根不进克隆、元素可聚焦）；两处 `Tab` 表述改为「在可激活元素间循环、不出遮罩」；新增四个场景，既有十七个场景逐条保留。基线是折行 change 的 MODIFIED 全文（见起草注记）。
2. **`harness`** MODIFIED「对话里的代码块与表格全屏查看」：表格快照里的外链与路径链接按手势表激活；新增一个场景，既有十个场景逐条保留。基线是 master `45351620` 上折行 change 的该块终稿全文（含面板折行钮的段落与四个场景）。
3. 代码块全屏不改：代码上下文不产链接，它在第 3 环的注册表里登记为「无可激活元素」。

## Non-goals

- 不改快照的克隆方式、自然尺寸、折行、滚动原点与四条关闭路径（前两个在途 change 的内容）。
- 不给代码块全屏加任何可激活元素。
- 不新增文案（菜单词条由第 1 环登记）。

## Impact

- specs：`editor-live-preview`、`harness`。
- code：`src/table-fullscreen.ts`（克隆时写位置属性、遮罩根委托监听、`Tab` 循环）、`src/harness-panel.ts` 的块全屏装配、`src/link-follow.ts`（导出可供遮罩调用的判定 / 跟随入口）、`src/lightbox.ts`（叠在全屏遮罩上的焦点归还）。实现与 `propose-table-fullscreen-wrap-dec11` 的实现动同一个文件，实现顺序排在它之后。
- tests：改写 `tests/visual/scenes/m240-table-fullscreen.spec.ts`（`Tab` 期望、新增链接场景）、`tests/visual/scenes/m634-harness-block-fullscreen.spec.ts`；真机 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`、`223-harness-block-fullscreen.md`、`227-fullscreen-select-esc.md` 回扫。
- 视觉基线：链接可聚焦不改静态像素；若新场景截了菜单叠遮罩的图，是新增基线，送 Alex 过目后再 `--update`。

## 需 Alex 确认的补充点

1. 快照里的图片单击打开放大遮罩（ADR「只读面普通点击执行主动作」的推论，放大层叠在全屏层之上）。备选：快照里的图片不可激活、不显示手形（与现在一样不响应，只是外观如实）。推荐前者。
2. 在快照里点内部链接会先收起全屏再跳转；点外链只弹菜单、遮罩不收。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 impl-align-snapshot-link-activation-dec11，待评审与合并；折行分支未合并，整档 visual 待其后） | commit 见分支 tip |
| released | 否 | 〔待实现〕 |
| machine PASS | 否 | 〔待实现〕 |
| native PASS | 否 | 〔待实现〕 |
| archived | 否：待归档 | 〔待实现〕 |
