# Tasks: retire-bare-marker-editing-state

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/`（起草期复现与骨架反向必红读数在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-bare-marker-true-continuation-dec13/`）。

## 0. 起草与裁决

- [x] 0.1 复现：真 lezer + 生产函数逐形态读数；属性测试骨架 3,182 行，c ≥ 1 的项内段落行 482 / 578 行分叉（`tests/unit/bare-marker-true-continuation-dec13.test.ts`，起草期提交 `1785bace`）。
- [x] 0.2 非结构行 Enter / Backspace 的「今天 / 改后 / 普通字母对照」三列实测（design §3.2）。
- [x] 0.3 节点 1：Alex 2026-12-13「那我对提案没有异议，通过，采纳选项 P。」写进 proposal 头部与裁决点 1；编排方代裁 §3.3 写进 design。
- [x] 0.4 ADR 0012 Consequences「非结构行上的按键」一条按选项 P 勘误（头部「修订」行、正文更正、裁决记录追加原话；先例 ADR 0011）。

## 1. 合同

- [x] 1.1 `docs/specs/lists.md`：删「裸 marker 行条款」B1–B4 及其证伪方式；「真空列表无空格空项的活动呈现」移入新节（显露）；新增「非结构行」一节（F1–F3、§3.3 已知边界、转换时刻）；L5 / L6 / L7 / L8 / L10 删去裸行句子；文件头状态行补本 change。
- [x] 1.2 `docs/specs/editor-caret.md` C6 与纯判定表、`docs/specs/replace-widget-contracts.md`（删 `list-marker-bare` 行，`list-marker-first` 的例外指针改到新节）。
- [x] 1.3 `rg` 清扫旧表述（REVIEW.md「设定类现状断言只读了一句话」条）：`裸 marker`、`裸行`、`bareListMarkerLine`、`M461` 在 `src/`、`docs/specs/`、`tests/`、`scripts/acceptance/` 的残留逐处改准或删去；归档目录不动。

## 2. 实现

- [x] 2.1 `src/preview/lists.ts`：删 `bareListMarkerLine`、`bareMarkerBlockDegraded`、`markerLineText`、`paragraphAt`（若无其他消费者）、`listLineRender` 的裸行分支、`ListLayout.build()` 的 `render.bare` 分支与 `cm-lp-bare` 行类、`readTarget` 的 `bare` 取值；`ListLineRender.bare` 字段删去；`BARE_MARKER_RE` 改名并改注释。
- [x] 2.2 `src/enter-indent.ts`：删 `enterBareMarkerLine`、`backspaceBareMarkerLine` 与分派链里的裸行一环，改文件头口径第 0 条与尾部 M461 一节。
- [x] 2.3 `src/editor.ts`：删 markupKeymap 的 `Backspace` 条目与 import；改第 984 行 L6 范围注释。`src/keys.ts` 第 98 行注释同步。
- [x] 2.4 核对 `markerTextAt` 的保留消费者（重编号缩进同步、setext 隔离、`listContentStartAt` 的 setext 分支、`targetExpectsList`）都只在树已认定的结构内部使用，结论写进 `lists.ts` 注释（design §1）。

## 3. 测试与反向必红

- [x] 3.1 守门单元层（design §5.1）：在起草期骨架上改写——不变量 I1（渲染与命令同判）保留（评审 r1 P3-5 后改名 F1-D「F1 对照的区分度」：撤销后不存在裸行分派，它实际检验的是字母对照能区分列表分派）；模型期望改为「按语法树：c = 0 与 c ≥ 1 都不是候选」，即任何非结构行都不按 marker 渲染、不被列表分派；加入 G1–G3 与 F1（形态无关，§3.3 的格只断言新行在同一项段落）；分布扩到前一行 × 引用 × 选区位置。文件按新 change 改名。
  - 落地 `tests/unit/reveal-only-guard.test.ts`（取代 `bare-marker-block.test.ts` 与起草期复现单测）：分布 3,468 行（其中非结构行 962） × 每个光标位；G1–G3 / F1-D（原 I1） / F1 + 定向终态 / 撤销 / 真列表不变 / `>\t` / 多行段落。全量单测 `pass 2821 / fail 0`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/unit-all-r1.log`）。
- [x] 3.2 守门 chromium 层（design §5.2）：新 `tests/visual/scenes/reveal-only-guard.spec.ts`，全部构造 × 每个光标位置，断言一 / 二；独立模型用 `@lezer/markdown` + GFM 在测试进程里解析。
  - 落地 `tests/visual/scenes/reveal-only-guard.spec.ts`（38 个文档 × 每个光标位，读法自检：隐藏字符 / marker / 加粗 / 结构行类累计量均 > 0）：chromium PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/visual-guard-green-r1.log`）。
- [x] 3.3 转换时刻：chromium CDP 真引擎组合用例（`para\n1. `、`- a\n  1. `、`para\n+ ` 上组合 `s` → 删空 → 提交「是」），断言组合期 marker 数 0、提交后 1、删回空项后 0，一次撤销复原；普通键入首字的同拍转换另判一次。
  - `list-semantics-dec05.spec.ts`：「转换时刻（S4）」键入同拍 + CDP 组合期 marker 0 / 提交后 1 / 一次撤销回 0（`para\n1. `、`para\n+ `、`- a\n  1. `），PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/visual-affected-r2.log`、`r4.log`）。
- [x] 3.4 改写钉住旧行为的断言（design §6 清单）：`bare-marker-block`、`list-marker-separator-dec05`、`ordered-list-auto-mode`、`list-content-start`、`list-lazy-continuation`、`list-marker-width`、`editing-oracle-model` / `editing-oracle`（单测）；`list-semantics-dec05`、`lists`（M461 用例）、`editing-oracle`（裸 marker Backspace、IME 裸 marker 格）、`markdown-editing-stability`（裸 marker 行盒格）、`quote-list-geometry`（容器内裸候选格）（视觉）。每处写明对应的新条款；覆盖面只改期望、不删形态。
  - 受影响 6 个 spec 两引擎复跑：`350 passed / 5 failed / 9 skipped`（r2：editing-oracle IME 作用面新格 fixture 错——`+ s` 会变成真列表，改 `2. `；stability 反向删除序列与 marker 期望按 S3 / S2 改；webkit 大文档 settle 62ms > 60ms 一次，复跑绿，归环境负载）→ 修后 `267 passed / 9 skipped`（r4，editing-oracle + stability）。前两类归**测试 oracle 缺陷**（期望按旧语义 / fixture 选错），不计产品 FAIL。
- [x] 3.5 反向必红：恢复裸 marker 编辑态（渲染分支 + 两个命令）⇒ 3.1 的 G1 / G2 / G3 / F1 与 3.2 的断言一 / 二各自变红；「未闭合 `**` 也加粗」变异 ⇒ 3.2 断言一红；视觉变异走 `scripts/visual/mutation-check.sh`。红 / 绿两次读数进证据目录。
  - 单元 R1（恢复 `9354b71b` 的 lists.ts + enter-indent.ts，测试链补回裸行 Backspace）：G1–G3 6243 处、F1-D（当时名 I1）878 处、F1 2886 处、期望终态 / 撤销步 / `>\t` 三条均红；恢复后 `pass 9 / fail 0`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/reverse-red-R1-unit-*.log`）。chromium V1（恢复旧 lists.ts，`scripts/visual/mutation-check.sh` 主包哈希 DyvzPGMy → BGJbPjzi → DyvzPGMy）：守门 158 处违例（隐藏树外字符 / 非列表 marker / 签名随光标变）；V2（未闭合 `**` 行加 font-weight 700）：15 处「加粗但不在 StrongEmphasis」；恢复后绿（`visual-reverse-red-V1*.log`、`V2-detail.log`）。
  - 评审 r1 P3-3 补的「守门 F1（真键盘）」格：在 `src/editor.ts` markupKeymap 里重新加回按 marker 分派的 Backspace 条目（`mutation-check.sh` 主包 BMutCPRp → odHdK3Yz → BMutCPRp，未恢复文件数 0）⇒ 该格判红，4 格不同（`para\n1. `、`para\n+ `、`- a\n  1. `、`> para\n> 1. ` 的行尾 Backspace 一次删掉整个 marker，而字母对照只删一个字符）；恢复后两格全绿（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/reverse-red-K1-keymap.log`、`-detail.log`）。

## 4. 真机验收

- [x] 4.1 输入法探针先行（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）：真机 + 系统拼音，在 `para\n1. `、`- a\n  1. ` 上组合「苹果」→ 删空 → 提交，`editorWitness` 记事务序，`layoutProbe` 记组合中 / 提交后的 marker 在场性；把真实顺序写回 design §4 并标明记录到的与推断的。需 Alex 人工操作输入法时由编排方协调时段。
  - 2026-12-13 真机 999r（Alex，系统拼音，`run-manual.sh manual`，编排方起跑）：P1（段落后 `1. `）组合期 `1. ping'guo` 保持原文、marker 0，提交「苹果」即转成列表、一次撤销回原文——PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/evidence-999r-ime-convert-manual-tmp-20261213-174611/`、`-175208/`）。首轮两次提交窗口里空格未送达，归**环境 INVALID（操作时序）**。P2 删空时发现吞字回归，转第 6 节；修复后 999t 复跑 PASS。真实顺序已写回 design §4 / §4.1：组合期装饰冻结，转换发生在提交候选时（记录到的），WebKit 的 pending composition 删除先删 marked text、再删组合前 marker 形可编辑文本（记录到的）。
- [x] 4.2 改写真机场景 `153-ordered-list-auto-mode` 为改后语义（段落后 `1. ` 原样显示、Enter 换行、Backspace 删一个字符、首字后成为列表、精确落盘字节与一次撤销）；`node scripts/acceptance/coverage.mjs` 重生成、`node scripts/acceptance/run.mjs --check` 通过。
- [x] 4.3 跑 4.2 场景（实现构建 PASS；修订前构建跑一次作反向必红）。真机纪律：先查锁与在场实例，属他人就等；安装版只用 `--pause-installed`。
  - 2026-12-13 实现构建（tip `1b5bc0bf`，DSH 驱动）：153 `PASS 42.9s`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance/rescan-r2/153-ordered-list-auto-mode/`）。修订前代码（`9354b71b` 的 `lists.ts` / `enter-indent.ts` / `editor.ts` 临时装回，跑完即恢复）反向必红：153 `FAIL`（「只删一个字符」判红：实际 `普通段落\n\n`，旧口径一次删掉整个 `1. `）、272 `FAIL`（反向删除终态 `词\n后续`）、999s `FAIL`（`marker_count: 0` 三条判红——旧口径光标驻留时补画 marker）（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance-reverse-red-oldcode.log`、`acceptance/reverse-red-oldcode/`）。
  - 首轮回扫（r1）在场景 100 中途按编排方要求 SIGINT 中止让出机器，归类**环境 INVALID**，不计产品。
- [x] 4.4 回扫：`100`、`120`、`120w`、`153`、`255`、`260`、`271`、`272`、`894`、`895`，按改后语义核对期望，改过的写明原因，全部重跑取 PASS。
  - 2026-12-13 r2：`结论：10/10 PASS`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance-rescan-r2.log`，证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance/rescan-r2/`）。改过期望的：153（用例 4，S3）、272（反向删除改逐字符三次，S3）；894 / 895 / 260 只改文字口径，期望不变。
  - 评审 r1 P2-1：最终代码 tip（HEAD `361de5ad`，代码 `6d7ef37a`，含收窄后的组合前缀守卫）上真机补跑 271：`PASS 17.9s`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance-271-final-r1.log`，证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/acceptance/271-final/`）。

## 6. 实现期发现：组合删空吞掉组合前的 marker 形文本（999r P2）

- [x] 6.1 定位：witness 事务序证明删除来自组合期 DOM 回读，不是尾随 keyCode 229 keydown；999t 对照（Alex 真机）确认普通文字不被吞、marker 形被吞——本 change 暴露的回归（design §4.1；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/evidence-999r-ime-convert-manual-tmp-20261213-175208/`、`evidence-999t-ime-swallow-compare-tmp-20261213-183248/`）。
- [x] 6.2 合同：lists.md L6 补「组合删除不越过组合起点」；delta MODIFIED「列表内容起点输入的跨层一致性」补同一不变量与场景。
- [x] 6.3 实现：`src/composition-prefix-guard.ts`（transaction filter，编排方定 B）+ `src/editor.ts` md 扩展装配。
- [x] 6.4 属性测试 + 回读层用例 + 反向必红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/reverse-red-G1-guard-off.log`：单元 3 红、chromium 8/8 红，恢复后主包哈希回到变异前）；chromium + WebKit 16 passed。
  - 整档 visual r2（tip `802276ec`）抓到守卫的过度约束：`editor-transition-matrix` 五格「settling / deleteBackward」（compositionend 之后同一同步拍内的行合并 Backspace）被收窄、换行未删——**产品回归，本 change 引入**。修法 `4860dd63`：只约束 CM 的组合期 DOM 回读（`input.type.compose`，含 compositionend 后 50ms 内那次 flush），显式命令照常；单元补「显式编辑命令不受约束」用例（7 条全绿），matrix + guard 两 spec 25 passed。真机吞字事务的标签核对：999t 修复前 c2 的吞字回读 `[[17,20,""]]` 标签为 `input.type.compose`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/evidence-999t-ime-swallow-compare-tmp-20261213-183248/witness/`），收窄后的守卫仍覆盖。反向必红 r2（主包 BMutCPRp → CrLFD5Hu → BMutCPRp）：单元 3 红、chromium 9/9 红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/reverse-red-G1-guard-off-r2.log`）。
- [x] 6.5 原生终判：修复构建 `bd520c9a` 上 Alex 重跑 999t PASS——c1 `  ab `、c2 `  1. ` 删空后 doc 都逐字节不变（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/evidence-999t-ime-swallow-compare-tmp-20261213-184755/`；修复前同一现场 c2 被吞，`evidence-999t-ime-swallow-compare-tmp-20261213-183248/`）。
  - 评审 r1 P2-1：最终代码（HEAD `9e94406a`，含收窄到 `input.type.compose` 的守卫）上 Alex 再跑 999t PASS：c1 `  ab `、c2 `  1. ` 删空后 doc 都逐字节不变（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/evidence-999t-ime-swallow-compare-tmp-20261213-213601/`）。
- [x] 6.6 999r P2 后半（删空后再组合提交 → 嵌套有序列表）：修复前因吞字未能判定；修复后由 999t c2 的真机读数（`  1. ` 保留）+ chromium CDP 真引擎用例「删空后再组合并提交」（`tests/visual/scenes/composition-prefix-guard.spec.ts`：组合期 marker 0、提交「苹果」后该行 marker 1 且为 `cm-lp-list-line`）覆盖；WKWebView 上「提交即转列表」已由 999r P1 真机 PASS 证明，同一机制。

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（`Totals: 34 passed, 0 failed (34 items)`；随整档门禁的 openspec-validate 项 PASS）
- [x] 5.2 `scripts/gate.sh quick` 照抄 `GATE RESULT` 原文行与退出码：tip `bd520c9a` 上 `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/gate-quick-r3.log`）；最终 tip 的 quick 各项随 5.3 的 visual 档一并 PASS
- [x] 5.3 改了 `src/preview/**`：按 `/tmp/lumir-visual-gate.queue` 排队，在最终 tip 跑 `scripts/gate.sh visual`，照抄 `GATE RESULT` 与退出码；不得 `--update`（如有基线差异，截图交 Alex 过目）
  - 最终代码 tip `6d7ef37a`：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0；visual-regression `3070 passed / 17 skipped`（50.2m），无基线变更、未 `--update`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/retire-bare-marker-editing-state/gate-visual-r3.log`）。
  - 前两轮：r1（tip `f15a3225`）`16/17 PASS`，m264 一条旧期望未改（测试 oracle 缺陷，`13831e21` 修）；r2（tip `802276ec`）`16/17 PASS`，editor-transition-matrix settling/deleteBackward 五格被组合前缀守卫误收窄（产品回归，`4860dd63` 修，见 6.4）。
- [x] 5.4 新增 / 修改的断言逐条做**反向必红**实测（汇总 3.2 起草期骨架、3.5、4.3、6.4 r2），两次读数记进证据。
- [x] 5.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
