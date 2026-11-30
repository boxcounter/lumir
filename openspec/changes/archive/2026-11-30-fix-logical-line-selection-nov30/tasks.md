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
      护栏（composer 仍逐渲染行）。**K3 r1 P2-1 收口**：末行自身软折行用例（`LAST_WRAP_DOC` → 一次
      到行尾 → 全部屏行 band，含末行右缘按最后一个字符判）、续行缩进 / 隐藏 marker 落点的 assoc 与
      非退化坐标断言；反向必红两组（旧 `moveVertically` 路径 5 failed；强制扩选方向 assoc 1 failed）。
- [x] 1.5 回扫既有真机场景 222 / 84 / 66 的「按视觉行」注释与按次配方，按新口径改准或写明不再适用；
      新增一条真机验收场景覆盖「折行选择 → TAB」的端到端链路。真实 vault 只读，使用合成 vault。
      **K3 r1 P2-2/P2-3 收口**：222 正文的旧 `⌃⇧E ×3` 配方改成「第 3 行行首两次 ⌃⇧N」并与步骤
      一致；84 旧「空串」失败签名标成旧视觉行语义、按新语义重写为「卡片 lines 从空白行起，
      漂移后第二层失配 → 第三层 toast」；890 增加 `layoutProbe` dev-server 只读几何探针作当次
      WKWebView 的真实折行前提（源文件正则降级为 fixture 形态检查）；84 的新签名由
      `tests/unit/quote-gesture.test.ts` 的专项用例钉住——用例用真实选区端点调
      `quoteLinesOf` 先断言 2-4 / 3-4，再把真实产物交给 `resolveQuoteAnchor`。

## 2. 验证

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 聚焦层已跑：`pnpm test` 2215/2215 PASS、聚焦单测 88/88 PASS、`tsc`（根 / 单测 /
      tests/visual）PASS、新场景与相关视觉套件 chromium 62/62 PASS、webkit-realua 18 PASS
      （1 skip，CDP 用例按设计只在 Chromium 跑）。全量 `scripts/gate.sh quick` 按 brief 不在本
      mission 执行，留主线集成后统一跑（`GATE RESULT` 原文行届时补）。
      **主线集成批已补读数**：`bash scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，
      退出码 0；单测 2227 pass / 0 fail（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/
      integration-selection-indent-nov30/gate-quick.log`、`gate-unit-tests-detail.log`）。
- [x] 2.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（把行边界改回视觉行、
      把 band 期望扩到整行、把 TAB 行集改多 / 改少、把 composer 改成逻辑行），实测判红；恢复输入后
      判绿。两次读数记进 `.local/reviews/fix-logical-line-selection-nov30/`；无断言变化写「无新增断言」。
      **K3 r1 补测**：`reverse-red-oldpath.log`（旧 `moveVertically`：5 failed / 3 passed，含末行
      折行与续行落点推进目标行内 19→21 的读数）、`reverse-red-assoc.log`（强制扩选方向当 assoc：
      expected -1 / received 1）、`reverse-green.log` / `reverse-green-webkit.log`（8/8）。
- [x] 2.4 真机验收套件在新场景与回扫场景上 PASS；证据落 `.local/acceptance/...`，记录场景 id 与
      `status.txt` 指针；机器 PASS 与 native PASS 分列，不互相替代。**主线集成批已跑**：
      `890-logical-line-selection-tab` PASS 29 断言、`222-image-quote-to-chat` PASS 33、
      `84-quote-card-anchor-loss` PASS 17、`66-code-block-selection` PASS 33；890 / 222 / 66 在
      `fa56dbbe` 上跑；84 的 PASS 使用 `86273ccb` 固化的修正口径（运行发生在该提交前的工作区，
      提交内容即运行所用场景文件；该提交只改 84 / 888 两个场景文件）。
      指针：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-11-30/<场景>/status.txt`
      与同目录 `summary.md`；运行日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/
      integration-selection-indent-nov30/native-master.log`、`native-84-wait.log`。
- [x] 2.5 独立 reviewer 对当前 tip 给出 clean / merge；视觉基线如需更新，先交 Alex 过目，不机械
      `--update`。**K3 r3 clean / merge，P1 / P2 / P3 = 0，评审 tip `8e7c4169`**
      （`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/fix-logical-line-selection-nov30/
      k3-verdict.md`）；其后 84 / 888 的场景口径修正 `86273ccb` 经独立复核 clean / merge
      （同目录 `native-oracle-verdict.md`）；未更新任何视觉基线。
- [x] 2.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写 implemented / released /
      machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
      **已填写并与本文件同批提交**（归档前记录；归档后段待包装器与 `--archived` 后补）。
