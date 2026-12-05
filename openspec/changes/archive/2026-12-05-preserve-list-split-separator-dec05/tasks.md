# Tasks: preserve-list-split-separator-dec05

## 1. 保留旧空项的分隔空白

- [x] 1.1 将旧空项保留原分隔空白、适用容器、同一事务与存量不迁移写入 `docs/specs/lists.md` 和 spec delta；保持手动输入门控与空项退出不变。
- [x] 1.2 在 `src/enter-indent.ts` 的既有拆分事务中补齐旧空项分隔空白；与首项合法化共用单一入口，避免双写，保持选区映射、编号、后代缩进和一次 undo。
- [x] 1.3 更新独立编辑模型与单元矩阵，覆盖连续正文起点 Enter、文档首部 / 空行后 / 段落后 / 非首项、引用 / 嵌套 / 组合容器、普通空格 / tab / 多空白、真语法树、选区和 undo/redo。
- [x] 1.4 更新 Chromium 与真机场景：连续拆分后旧空项带分隔空白，caret 进入旧空项仍显示既有 marker；精确落盘、一次 undo 和既有 895 手动输入路径不回归。

## 2. 验证与收尾

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 `pnpm test`、`scripts/gate.sh quick` 与本地完整 `scripts/gate.sh visual` 通过；不更新视觉基线。（2371/2371；quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0）
- [x] 2.3 新增 / 修改的断言逐条做反向必红实测，红 / 绿读数落 `.local/`；真机场景按套件判据做反向验证。（缺补丁 / 双补丁 / 双事务、活动 marker、native 连续拆分 exact 与 undo exact 均红绿实测；证据 `.local/missions/preserve-list-split-separator-dec05/`）
- [x] 2.4 真机 894 及必要的 895 / 153 回归 PASS，证据落 `.local/acceptance/`。（894 最终 42 断言 / 0 失败；895 / 153 分别 18 / 21 断言、0 失败）
- [x] 2.5 节点 2 五态、五要件与失败归因记录完成；独立 reviewer clean/merge、归档前对账与队列唯一性齐全。（K3 clean/merge 绑 `67d976e6`；报告 `.local/reviews/preserve-list-split-separator-dec05/k3-verdict.md`）
- [x] 2.6 归档提交 `017b1dc5` 后执行 `node scripts/openspec-archive-check.mjs --archived preserve-list-split-separator-dec05`，取得 `PASS（1 条 MODIFIED，对比 16 段；人工恢复 0 段，声明认领 0 段）`；实现合并 `fc890901`，push / CI 终态由批次收尾记录。
