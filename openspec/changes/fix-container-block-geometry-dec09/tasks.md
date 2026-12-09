# Tasks — fix-container-block-geometry-dec09

合同先行（rendering-defect-contract-first.md）：条款 (j) + 属性测试红在先，修复在后。

- [x] 1. 定位合同：living spec「Markdown 渲染保真」第 3 项「容器平移不变量」的「已知边界」其二（块级结构排除面）。
- [x] 2. 补条款：spec delta 加 (j)、收窄「已知边界」其二、新增 Scenario（本 change 的 specs/editor-live-preview/spec.md）。
- [x] 3. 属性测试红：`quote-list-geometry.spec.ts` 加 B1 / B 链用例，master 上判红（chromium 10 条全红；`webkit-realua` 已入 testMatch）。
- [x] 4. 修复：`src/preview/**` 块级容器包装（containerBlockWrappers）随容器平移、块旁竖线、块内行去几何、代码行前缀隐藏；块级公式逐行剥容器前缀（containerMathSource）。B1 的「+1 字号档」原等待 Q 的段落 x 变化（引用内距是固定像素，恒超时、+1 档断言从未执行），改等 L（列表项内引用）的段落 x。
- [x] 5. 属性测试绿：B1–B5 / B 链在 chromium 与 webkit-realua 全绿，三主题 × 默认 / +1 字号档；反向必红：去掉偏移（B1 红）、去掉块旁竖线（B2 红）、平移不收窄（B2 / B3 红）、公式不剥前缀（单测红）。
- [ ] 6. 门禁：`scripts/gate.sh quick` 13/13 PASS；`scripts/gate.sh visual` 14/15（visual-regression 判红：render-codeblock 四张整页基线预期变化待 Alex 过目——侧拍见 proposal「待裁」；同轮另一条结构判据已按条款 (j) 改正并转绿）。Alex 过目后只对 `render-codeblock.spec.ts` 跑 chromium `--update-snapshots=all`，再复跑 visual。
- [x] 7a. 评审 r1 返修：P2-1 只有列表项的容器链（实现 + B1–B5 生成器扩到无序 / 有序 / 嵌套列表项与 L 结尾的块级链，19c64fa0 构建上判红）；P3-1 块旁竖线移到选区层之上（B6，19c64fa0 上判红）；P3-2 首行 `$` 前有正文的公式也剥前缀（单测改为断言源码）；P3-3 节点 1 原话与 /delegate 追加项、基线陈旧读数改用评审口径。
- [ ] 7. 节点 2：五要件逐项填写并归档。
