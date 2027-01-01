# Tasks: trim-resident-memory-jan01

> 证据落主仓 `.local/reports/resident-memory-dec31/`（git 外）。

## 1. 机器断言

- [x] 1.1 单测：KaTeX 未加载时 renderMath 返回 pending、pending 不入缓存、加载后渲染成功（tests/visual/scenes/math.spec.ts「KaTeX 未加载时返回 pending」）
- [x] 1.2 视觉场景：既有 math 系列场景全绿（math / m111 / m113 / m119 / partial-tree-math，visual-targeted-1.log 与 gate all）
- [x] 1.3b r2 评审后补：「只记首次」按条数判（长文两个公式、两次失败加载，诊断恰 1 条；去掉守卫 ⇒ 2 条判红，visual-r3-no-once3.log）；单测改 try/finally 复位
- [x] 1.3a 浏览器内挂起 KaTeX 模块：加载中显示原文、无失败样式，放行后不经输入自动渲染；模块 500 ⇒ 原文 + 一条 stage=load 诊断；首启期文档不可滚动（trim-resident-memory-jan01.spec.ts）
- [x] 1.3 结构断言：首启面 computed position 为 absolute、非首启为 fixed；无公式文档不加载 KaTeX 库代码；含公式文档就绪后渲染（tests/visual/scenes/trim-resident-memory-jan01.spec.ts）
- [x] 1.4 反向必红（证据目录 revred-*.log）：首启面改回 fixed ⇒「absolute 定位」红（revred-mut.log，r1 前版本测试文件，断言未变）；KaTeX 改回急加载 ⇒「无公式文档不加载」红（revred-mut3.log）。r1 评审后补：去掉 katexReadyBridge ⇒ 6 例红；去掉行内 / 块级 widget 的 ready 判等各 4 例红；去掉失败时清 loading ⇒「加载失败不缓存失败态」红；去掉失败诊断 ⇒「stage=load 诊断」红（revred-r2-*.log）；恢复后全绿（visual-r2.log）。探针改判库内部函数名 `__renderToDomTree`：原用 `KaTeX parse error` 串会误中本仓 math.ts 的错误码分类（oracle 缺陷，已修）

## 2. 实现

- [x] 2.1 `src/preview/math.ts` 懒加载 KaTeX；`livePreview.ts` 就绪桥（katexReadyBridge）与块级公式字段监听 previewRefresh
- [x] 2.2 `src/startup-surface.css` 首启面 absolute

## 3. 读数

- [x] 3.1 本机 perf 内存：修前 gate 262.06 / 264.72MB（12-30 / 12-31）、探针 260–273MB；修后 gate 226.56MB（gate-all-br1-resident-memory.json），探针 226–227MB；footprint 145 → 127MB

## 4. AI 入口

- [x] 4.1 豁免：不新增工具 / 命令 / 参数；公式渲染时机与首启面定位对模型不可见

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（35 passed）
- [x] 5.2 `scripts/gate.sh all`：32592833 与 616822f8 均 `GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）` 退出码 0，内存 max 226.56 / 229.09MB（gate-all-br1.log、gate-all-br2.log）；最终 tip 见 gate-all-br3.log
- [x] 5.3 真机：公式文档渲染、首启面观感（2027-01-01 08:58 完成，PASS；证据主仓 `.local/acceptance/2027-01-01-trim-resident-memory/`：status.txt、math-rendered.webp、first-run.webp）

## 人工步骤

- [x] H1 批准测试版应用访问。时点：实际 2027-01-01 08:58 申请，Alex 在场批准。对应 5.3。备注：前一夜无人值守时申请过一次，无人点同意、超时未批，故改到 Alex 在场时重新申请
