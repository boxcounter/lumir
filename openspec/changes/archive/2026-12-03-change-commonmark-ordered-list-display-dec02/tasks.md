# Tasks: change-commonmark-ordered-list-display-dec02

## 1. 规格与合同

- [x] 1.1 `openspec/changes/.../specs/editor-live-preview/spec.md`：新增「有序列表显示编号遵循
      CommonMark」；修改「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」「列表内容
      起点输入的跨层一致性」「块边界纵向几何的源码同步稳定性」的旧表述（整条复制后改，不丢段）
- [x] 1.2 `openspec/changes/.../specs/keymap-commands/spec.md`：「列表行缩进键（TAB / SHIFT+TAB）」
      的显示编号口径改准（整条复制后改，不丢段）
- [x] 1.3 `docs/specs/lists.md`：新增 N1 条款（编号不变量 + 证伪方式）；L2 / L8 / 证伪方式的
      「复合编号」改准

## 2. 实现

- [x] 2.1 `src/preview/lists.ts`：`orderedItemLabel(start, index)` 改为 `start + index − 1`；
      新增 `orderedStart()`（只读组首项 `ListMark` 的源码数字）
- [x] 2.2 删除 `GroupScan.prefix` / `GroupContext.prefix` 与祖先 labels 读取（父前缀无消费者，
      直接切断，不留兼容分支）
- [x] 2.3 同步代码注释口径：`src/preview/lists.ts` 的 `build()`、`src/preview/theme.ts` 的标记
      体系注释（不再称「复合多级编号」）

## 3. 测试（先红后绿）

- [x] 3.1 新增 `tests/unit/list-ordered-numbering.test.ts`：start>1、源码数字不连续 / 重复 1、
      多层、三层、混合 ul / ol、首帧估算与扫描同式
- [x] 3.2 改 `tests/unit/content-restyle.test.ts`（`1.1 / 1.5.1 / 1.5.1.2` → CommonMark 口径）与
      `tests/unit/list-group-estimate.test.ts`（嵌套 `1.1` → `1.`，父 ul 用例改为 `7.`）
- [x] 3.3 改 `tests/visual/scenes/lists.spec.ts`：`3.[x]` → `11.[x]`；新增 CommonMark 编号矩阵
      （含 `98./99./100.` 宽度与正文左缘）与陈旧组重扫用例（首项改号归位、后续项改号不参与、
      两次都不写文档）
- [x] 3.4 改 `tests/visual/scenes/markdown-editing-stability.spec.ts`（嵌套新组 markerText
      `1.1` → `1.`）与 `tests/visual/scenes/render-quote-list.spec.ts` 的口径注释
- [x] 3.5 反向必红实测：把实现临时改回「组内序号 + 父前缀」与「逐项读源码数字」两种错法，
      新断言逐条判红；恢复后判绿。读数：
      旧实现单元 17 条红（`unit-red-reverse.log`）、`lists` 2 条红（`visual-red-reverse.log`）、
      `markdown-editing-stability` 2 条红（`stability-red-reverse.log`）；
      「逐项读源码数字」错法 5 条红（`unit-red-per-item-source.log`）；恢复后全绿

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：`Totals: 41 passed,
      0 failed (41 items)`
- [x] 4.2 `pnpm test`：`ℹ tests 2247 / ℹ pass 2247 / ℹ fail 0`
- [x] 4.3 `pnpm exec tsc --noEmit`：退出码 0
- [x] 4.4 目标视觉场景：`scenes/lists.spec.ts` 22 passed；`scenes/markdown-editing-stability.spec.ts`
      + `scenes/render-quote-list.spec.ts` 145 passed（chromium + webkit-realua）；恢复实现后定向
      复跑 2 + 2 passed（隔离端口 `LUMIR_VISUAL_PORT=4317`）
- [x] 4.5 边界声明与全量读数（归档期回填）：全量 `scripts/gate.sh` 由主会话执行——完整档
      `GATE RESULT: 14/15 PASS（SKIP 0）`（唯一 FAIL 为 `unit-tests` 的 link-suggest 本地计时，
      2246/2247，万文件过滤 37.92ms > 25ms；`visual-regression` PASS，1465s），
      quick 复跑 `GATE RESULT: 13/13 PASS（SKIP 0）`；读数在
      `.local/missions/commonmark-list-display-dec02/{gate-visual,gate-quick-retry,docs-check-merge}.log`。
      本 change 不新增像素基线变化，未执行 `--update`
- [x] 4.6 候选 before/after 截图 + diff 已落主仓
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/commonmark-list-display-dec02/`
      （`before.png` / `after.png` / `diff.png` / `diff.json`：diffPixels 5982 / 532000 = 1.12%）；
      **视觉基线文件未动**
- [x] 4.7 视觉基线裁决：Alex 2026-12-03 核过候选审批图后批准路线 A 的实际显示效果（原话
      「没有异议，这个审批图通过」）；候选 before/after/diff 在主仓
      `.local/reviews/commonmark-list-display-dec02/`。既有像素基线**无需更新**，未执行
      `--update`（原因：受影响的列表正文只存在于 `lists/mixed.md`（无像素断言）与
      `combo.md`（截图目标是 lightbox 遮罩），清点见 `design.md` §6）。批准范围**不扩大**为
      任意额外基线变化——全量视觉若出现候选图之外的红，送回 Alex，不据本次批准自行更新
- [x] 4.8 真机列表场景：**native 不适用**——AX 只暴露源码文本（`AXTextArea.value`），读不到
      显示编号；核实既有 `scripts/acceptance/scenarios/` 中**没有**断言有序列表显示编号的场景
      （120/153/269/43/888 的判据都落在源码与落盘字节），无需回改；未新增场景——显示编号的
      oracle 在 chromium DOM 层，真机场景没有判别力，新增只会造出假覆盖。本 worktree 无
      `src-tauri/target`，未做全量 cargo 构建
- [x] 4.9 节点 2 记录（见 `proposal.md` 的「节点 2：归档记录」五态表）

## 证据指针（主仓 `.local/`，不落 worktree）

- 红态：`.local/probes/commonmark-list-display-dec02/unit-red-reverse.log`、
  `visual-red-reverse.log`、`stability-red-reverse.log`、`unit-red-per-item-source.log`
- 探针脚本（可复跑）：`build-delta.mjs`（delta 生成，整条复制后替换）、`png-diff.mjs`（像素 diff）、
  `probe-parse*.mjs`（lezer 解析形态探针）、`lists.after.ts`（反向实测用的正确实现副本）
- 候选截图：`.local/reviews/commonmark-list-display-dec02/`
