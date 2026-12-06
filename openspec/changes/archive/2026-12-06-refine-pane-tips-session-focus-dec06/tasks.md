# Tasks: refine-pane-tips-session-focus-dec06

## 1. 实现

- [x] 1.1 `src/workspace-tips.ts`：五条 tips（Outline / Quick Open / Knowledge links / Split Pane /
  Close Pane），删除 Quote / Harness 旧条目，键位从默认绑定表派生。
- [x] 1.2 `src/key-glyphs.ts`：`glyphOfToken` 可选 `spaced`（默认 false），tips 用 `⇧ ⌘ O`；默认
  字形与键位面板不受影响。
- [x] 1.3 `src/harness-panel.ts` / `.css`：删除 D346 长提示，空态增加两条紧凑 tips（⌘⇧A + Quote
  to chat），复用既有容器 / token；旧文案零消费者后清理。
- [x] 1.4 `src/harness-panel.ts`：显式新建会话成功且世代 / vault 匹配、preserve 之后聚焦 composer；
  失败 / 迟到 / 切 vault / 历史恢复不聚焦。
- [x] 1.5 更新单测 / Chromium / 视觉场景 / 真机场景 897 与 COVERAGE；新增或修改断言逐条反向必红。

## 2. 验证与收尾

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 `pnpm test`、`pnpm build`、`scripts/docs-check.sh`、acceptance `--check`/COVERAGE 通过。
- [x] 2.3 相关 Chromium 场景通过；像素变化只生成候选，不更新基线。
- [x] 2.4 主会话真机场景 897 随最终整栈 8/8 PASS；证据落 `.local/acceptance/2026-12-06-ux-navigation-final-r2/`。
- [x] 2.5 完整 `scripts/gate.sh visual`：`GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0；证据 `.local/missions/unify-document-navigation-dec06/gate-visual-final.log`。
- [x] 2.6 节点 2 五态、五要件与归档审计完成；独立 reviewer clean/merge。
