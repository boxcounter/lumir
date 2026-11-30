# Tasks: fix-logical-line-selection-nov30

## 1. 合同与实现

- [x] 1.1 在 `keymap-commands` 的 delta 落地本提案合同：竖向扩选步长 = 源文档逻辑行、普通行行边界
      落点、表格行 / 块级 widget 两条显式例外、band 与 state 逐字符一致、TAB 行集端到端、composer
      反向护栏。living spec 不提前改写，归档时由 `openspec archive` 并入。
- [x] 1.2 实现编辑器的逻辑行扩选 target：`editor.extend-line-up/down` 只走逻辑行边界；表格行沿用
      既有表格行路由与 cell 吸附；块级 replace widget 沿用既有钳制 / 揭示；首末行沿用边界回落；
      `scrollIntoView` 与可见侧 assoc 口径不变。普通 ⌃N / ⌃P 与 composer 的移动路径 MUST NOT 改动。
- [x] 1.3 更新 `D288` / `D289` 的命令说明与键位面板文案；清扫 `src/editor.ts` / `src/keys.ts` 中仍把
      竖向扩选写成「按视觉行 / 同 ⌃N 落点」的现役注释。
- [x] 1.4 新增 / 更新测试：逻辑行扩选（中间行与末行折行、正反向、首末行、隐藏 marker、表格、块级
      widget）、band 逐视觉行覆盖、TAB 端到端（k 次选择 → 恰好 k 行缩进、一次撤销）、composer 反向
      护栏（composer 仍逐渲染行）。
- [x] 1.5 回扫既有真机场景 222 / 84 / 66 的「按视觉行」注释与按次配方，按新口径改准或写明不再适用；
      新增一条真机验收场景覆盖「折行选择 → TAB」的端到端链路。真实 vault 只读，使用合成 vault。

## 2. 验证

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 聚焦层已跑：`pnpm test` 2214/2214 PASS、`tsc`（根 / 单测 / tests/visual）PASS、
      新场景与相关视觉套件 chromium 60/60 PASS、webkit-realua 16 PASS（1 skip）。全量
      `scripts/gate.sh quick` 按 brief 不在本 mission 执行，留主线集成后统一跑（`GATE RESULT`
      原文行届时补）。
- [x] 2.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（把行边界改回视觉行、
      把 band 期望扩到整行、把 TAB 行集改多 / 改少、把 composer 改成逻辑行），实测判红；恢复输入后
      判绿。两次读数记进 `.local/reviews/fix-logical-line-selection-nov30/`；无断言变化写「无新增断言」。
- [ ] 2.4 真机验收套件在新场景与回扫场景上 PASS；证据落 `.local/acceptance/...`，记录场景 id 与
      `status.txt` 指针；机器 PASS 与 native PASS 分列，不互相替代。**遗留**：本 mission 未跑真机
      套件（brief 只要求更新配方与静态校验）；待跑场景 `890-logical-line-selection-tab` 与回扫
      `222-image-quote-to-chat` / `84-quote-card-anchor-loss` / `66-code-block-selection`。
- [ ] 2.5 独立 reviewer 对当前 tip 给出 clean / merge；视觉基线如需更新，先交 Alex 过目，不机械
      `--update`。
- [ ] 2.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写 implemented / released /
      machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
