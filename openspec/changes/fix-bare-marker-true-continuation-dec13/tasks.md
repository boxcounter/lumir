# Tasks: fix-bare-marker-true-continuation-dec13

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-bare-marker-true-continuation-dec13/`。

## 0. 复现与裁决

- [x] 0.1 复现：真 lezer + 生产 `listLineRender` / `bareListMarkerLine` / `enterBareMarkerLine` / `backspaceBareMarkerLine` 逐形态读数（proposal「Why」表）；结论与立项描述不一致（c = 1 档同样分叉，分叉面 = c ≥ 1 的全部项内段落行），已报编排方。
- [ ] 0.2 语义取向裁决（A / A′ / B，见 proposal「裁决点」）；裁决原话与日期写进 proposal 头部。裁 A′ 或 B 时重写 spec 增量与下列 1.x–3.x。

## 1. 合同

- [ ] 1.1 `docs/specs/lists.md`：B1 补「列表项段落里的候选」段与不变量 I1–I3 原文、证伪方式；L1 / L3 / L5 / L6 各补一句裸候选编辑态的例外指针；「与实现的关系」写明 `listLineRender` 编辑态先问 `bareListMarkerLine`；文件头状态行补本 change。
- [ ] 1.2 `rg` 清扫旧表述（REVIEW.md「设定类现状断言只读了一句话」条）：`src/preview/lists.ts` 中「项内段落行没有隐藏区间」「裸行分支只在非列表项行」类注释、`src/enter-indent.ts` 头注释里 `para\n1. ` 的举例范围，逐处改准。

## 2. 实现

- [ ] 2.1 `src/preview/lists.ts` 的 `listLineRender`：`editing` 为真时先取 `bareListMarkerLine`（且未被 `bareMarkerBlockDegraded` 降级），命中即返回裸候选渲染；否则走既有项内段落行 / 引用续行 / 项首行分支。项首行（`info.first`）不受影响（`bareListMarkerLine` 已排除）。
- [ ] 2.2 `ListLayout.build()`：`render.bare` 分支在「`info.item` 存在」分支之前判定（`render.info` 在裸候选编辑态为 null 或不再被消费，二选一，实现时以单测钉住）。
- [ ] 2.3 `src/enter-indent.ts` 不改；`listHiddenRangeAt` / `listContentStartAt` 不改代码，随 `listLineRender` 自然同判。

## 3. 测试与反向必红

- [x] 3.1 新增 `tests/unit/bare-marker-true-continuation-dec13.test.ts`：复现用例 + 属性测试骨架（分布 3,182 行，独立模型对拍）。与取向无关的行已断言且绿；c ≥ 1 的两条以 `todo` 标记（修复前必红：482 / 578 行违例）。
- [x] 3.2 骨架的反向必红（`.local/missions/fix-bare-marker-true-continuation-dec13/reverse-red-*.log`）：M1 关掉渲染层裸候选分支 ⇒ 与取向无关的 I1 与模型对拍各 236 处红；M2 让 `bareListMarkerLine` 排除全部项内段落行（含 c = 0）⇒ 模型对拍 360 处红（I1 仍绿，说明 I1 本身不定取向，取向由模型钉）；M3 门控失效（非编辑态也走候选）⇒ I3 红；恢复后 `pass 4 / fail 0 / todo 2`（`restored.log`）。
- [ ] 3.3 裁决后：模型对 c ≥ 1 项内段落行给出取向期望，去掉两条 `todo`；实现后全绿。
- [ ] 3.4 核对并改写依赖旧语义的既有断言：`tests/unit/list-leading-whitespace-dec12.test.ts`、`list-lazy-continuation.test.ts`、`list-content-start.test.ts`、`bare-marker-block.test.ts` 中以 marker 形文本做项内段落行、且断言编辑态 `hidden === null` / 非内容起点的样本；每处写明对应条款。
- [ ] 3.5 实现后的反向必红：把 `listLineRender` 恢复为先走项内段落行分支 ⇒ 3.3 的 c ≥ 1 用例红；恢复后绿。
- [ ] 3.6 chromium 真编辑器场景（`tests/visual/scenes/` 下新增或并入 `list-semantics-dec05.spec.ts`）：`- a\n  2. x`、`  1. `、` 2. x`、`> - a\n>   2. x` 光标驻留 / 离开，断言 marker widget 数、`cm-lp-bare` 行类、隐藏区间原子步、离开后 L1 间隙几何（与 `list-leading-whitespace-dec12.spec.ts` 同读法）；真键盘 Enter / Backspace 的文档与选区；进出编辑态 marker 左缘差值只记录不判。反向必红走 `scripts/visual/mutation-check.sh`。

## 4. 真机验收

- [ ] 4.1 新增真机场景（编号按 `scripts/acceptance/README.md` 规则取未占用号）+ 合成 fixture：上表四种形态的驻留渲染、Enter、内容起点 Backspace、精确落盘字节与一次撤销。`node scripts/acceptance/coverage.mjs` 重生成、`node scripts/acceptance/run.mjs --check` 通过。
- [ ] 4.2 跑新场景（实现构建 PASS；修订前构建跑一次作反向必红）。真机纪律：先查锁与在场实例，属他人就等；安装版只用 `--pause-installed`。
- [ ] 4.3 回扫既有列表场景（至少 `120`、`120w`、`153`、`255`、`261`、`271` 与含裸 marker 的场景，以 `rg` 补全），按原期望重跑取 PASS；需改期望的逐条写明原因。

## 5. 验证

- [ ] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 5.2 `scripts/gate.sh quick` 照抄 `GATE RESULT` 原文行与退出码
- [ ] 5.3 改了 `src/preview/**`：按 `/tmp/lumir-visual-gate.queue` 排队，在最终 tip 跑 `scripts/gate.sh visual`，照抄 `GATE RESULT` 与退出码；不得 `--update`
- [ ] 5.4 新增 / 修改的断言逐条做**反向必红**实测（汇总 3.2、3.5、3.6、4.2），两次读数记进证据。
- [ ] 5.5 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
