# Tasks: show-list-leading-whitespace-dec12

证据目录（git 外）：`.local/missions/show-list-leading-whitespace-dec12/`。worktree 内产生的证据在清理前复制到主仓 `.local/`（REVIEW.md「证据只在终端跑过」条）。

## 0. 裁决落地

- [ ] 0.1 节点 1 通过后，把 Alex 对 ⚠1、⚠2 的裁决原话写进 `proposal.md`「节点 1」；与推荐不同的，同步改 `specs/editor-live-preview/spec.md`（ADDED 末段「所属项为空」句、任务项 k 的定义）与 design §2、§6。

## 1. 合同

- [ ] 1.1 `docs/specs/lists.md` 按 design §6 改写：适用范围、术语、L1（合并）、L2（只留项首行）、L3 补句、L5、L6 适用范围与组合期装饰款、证伪方式第 1–5 条、与实现的关系第 3 条、已知边界整节；文件头状态行补本 change。
- [ ] 1.2 `docs/specs/editor-caret.md` 按 design §7 改 C6 与输入分布表。
- [ ] 1.3 `rg` 清扫旧表述（REVIEW.md「设定类现状断言只读了一句话」条）：`src/`、`docs/`、`openspec/specs/` 里「真续行…隐藏 / 吞掉行首」「L2 落在正文列」「续行行首缩进」类注释与文字逐处改准（至少 `src/preview/lists.ts` 第 30–36、1405–1410、1436 行附近注释，`docs/specs/editor-caret.md` 第 61 行）。

## 2. 探针先行（IME）

- [ ] 2.1 真机 + 真实输入法（系统拼音，及 Alex 日常输入法）在探针构建或实现首版上跑一次带 `editorWitness` 事务序记录的探针：项内段落行 c = k 的正文起点、行首空白内部（第 1 列）、c < k 的 lazy 行各做「首字符 → 删空 → 起点再退格 → 候选提交 → 一次撤销」。记录：候选所在 DOM 节点（是否落进 `cm-lp-ws` 段）、提交前后正文首字符 x 与 advance、事务序。把真实顺序写进 design §3 第 6 条，标明哪些是记录到的、哪些是推断（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。候选带字距若成立，先定处理办法再进 3.x。

## 3. 实现

- [ ] 3.1 `src/preview/lists.ts` 的 `listLineRender`：项内段落行（design §2.1）不再返回 `hidden`，改返回 `indent`（行首空白区间）；引用边界（行首越过 `>` 或祖先有 `Blockquote`）保持原 `hidden`。`listHiddenRangeAt` / `listContentStartAt` 不改代码，随之在这些行上不命中。
- [ ] 3.2 k 的计算：对所属项 marker 行调用同一份 `listLineRender` 取 `hidden.to` 的列宽（tab 按 4 列制表位），marker 行无正文时 + 1；不另写 marker 宽度规则。
- [ ] 3.3 `build()`：按 X(j) 产出 `cm-lp-ws` 字距段（同宽空格合并、tab 单独一段）与行装饰 `cm-lp-list-ws`（`--lp-ws-indent = X(c)`）；这些行不挂 `cm-lp-list-line`。
- [ ] 3.4 测量：同一次 `requestMeasure` 的 read 段里，在 `scrollDOM` 下用隐藏 span 实测空格与 `tab-size:0` tab 的页面自然宽（各 20 个取平均），随字体 / 字号 / 主题变化重测；不用 canvas 值。
- [ ] 3.5 `src/preview/theme.ts`：`.cm-line.cm-lp-list-ws { padding-inline-start: calc(var(--lp-quote-inset, 0px) + var(--lp-ws-indent)); text-indent: calc(-1 * var(--lp-ws-indent)) }` 与 `.cm-lp-ws` 的 tab 规则。
- [ ] 3.6 不改 `src/enter-indent.ts`、`src/editor.ts` 命令层与 `src/keys.ts`；若 2.1 要求组合期处理，改动落在 `lists.ts` 的组合冻结路径并回写 design。

## 4. 测试与反向必红

- [ ] 4.1 单测 `tests/unit/list-lazy-continuation.test.ts`：design §5.1 的输入分布；`HIDDEN_CASES` 删去「真续行整段藏」一格并改为反向断言（`hidden === null`、`indent` 端点）；k 对拍独立模型；引用内同形行 `hidden` 与修订前逐值相同。
- [ ] 4.2 单测 `tests/unit/list-content-start.test.ts`：项内段落行任意位置为 false；上游 Enter 续行缩进与文字起点 Backspace 结果钉住（design §4 第 5、6 行的实测值）。
- [ ] 4.3 新 chromium 属性测试 spec（结构 / 几何断言，无像素基线）：design §5.2 的生成器、几何读法（元素 / Range 矩形）、容差（≤ 0.5px；c ∈ {0, k} 与项首行对拍修订前读数 ≤ 0.1px）、L3 复测、交互（⌃F / ⌃B / ⌃D / 点击 / 选区 / 剪贴板）、CDP 组合；栏宽 1280 / 640 / 320；32px 字号与改字体后重读。
- [ ] 4.4 改写依赖旧语义的既有断言：`tests/visual/scenes/lists.spec.ts`（第 52 行 mixed.md 对齐组按 ⚠2 结果改 fixture 或分组；第 359–383 行 L1/L2/L3 用例改为 X(c) 判据；第 708–721 行对照用例核对）、`cursor-motion.spec.ts`（续行原子步）、`logical-line-selection-nov30.spec.ts`（`CONT_DOC` 的「hidden indent」续行）、`editing-oracle.spec.ts`（lazy / 续行同形对照格）、`lists-hanging-indent.spec.ts`、`markdown-editing-stability.spec.ts` 中统计 `.cm-lp-list-line` 的断言。每处改动写明对应 L 条款。
- [ ] 4.5 反向必红（design §5.3 每条，变异走 `scripts/visual/mutation-check.sh`），红 / 绿两次读数进证据目录。

## 5. 真机验收

- [ ] 5.1 只读几何探针：照 `layoutProbe` / `editorWitness` 模式新增 dev-only 注入（`LUMIR_ACCEPTANCE_PORT` + 专用开关，`apply: "serve"`，不 dispatch / 不改选区与文档），读法移植探针分支 `scripts/acceptance/driver/probe-grid-driver.mjs`，只取元素 / Range 矩形，不用 `coordsAtPos`；`scripts/acceptance/README.md` 动作表登记。
- [ ] 5.2 新增真机场景（编号按 README 规则取未占用号，如 `12f-list-leading-whitespace-dec12`）+ 合成 fixture：Alex 现场两次 Ctrl-D 路径、0 / 1 / 3 / 6 空格与 tab、第二段、三档深度、软折行长行、中文续行；步骤与判据见 design §5.4（几何 ≤ 0.5px、绘制光标 ≤ 1.1px、落盘字节、一次撤销）。`node scripts/acceptance/coverage.mjs` 重生成、`node scripts/acceptance/run.mjs --check` 通过。
- [ ] 5.3 跑新场景：实现构建 PASS；对修订前 master 构建跑一次作反向必红（预期非标准缩进与光标列断言 FAIL）。
- [ ] 5.4 回扫既有场景的期望（逐条核对，不只新增）：`120`、`255`、`271`、`888`、`893`、`894`、`895`、`153`、`158`、`269`、`43`、`59`、`100`、`261`；含续行文本的 `editor: has/not` 断言按「AX 文本含行首空白」改准；改过期望的场景重跑取 PASS。

## 6. 视觉基线

- [ ] 6.1 列出含列表的 PNG 基线 spec（至少 `render-codeblock.spec.ts`、`render-quote-list.spec.ts`、`markdown-combo.spec.ts`、`typography.spec.ts`、`app-main.spec.ts`，以 `rg` 与 design §5.5 的扫描脚本补全），逐个跑 `scripts/visual/run.sh --stale-check <spec>`，记录退出码。预期零差异（标准缩进逐值相同）；非零退出逐张看差异图并归因，**不得 `--update`**，差异截图交 Alex 过目（基线更新是人肉裁决点）。
- [ ] 6.2 本地 `scripts/gate.sh visual` 一次（改了 `src/preview/**` 与 `src/style` 相关面），照抄 `GATE RESULT` 原文行与退出码。

## 7. 验证

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 7.2 `bash scripts/docs-check.sh` 通过；`scripts/gate.sh quick` 照抄 `GATE RESULT` 原文行与退出码
- [ ] 7.3 新增 / 修改的断言逐条做**反向必红**实测（4.5、5.3 汇总），两次读数记进证据；无断言变化写「无新增断言」。
- [ ] 7.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
