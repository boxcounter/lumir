# Tasks: fix-linked-image-arrow-wrap-dec13

## 1. 探针与外观

- [x] 1.1 探针定位换行原因并测三种图片（小徽章 / 中等 / 满栏宽），两引擎读数：`.local/missions/fix-linked-image-arrow-wrap-dec13/probe-{chromium,webkit-realua}.json`
- [x] 1.2 两个候选外观截图（A 右下角外侧 / B 右上角内侧）交 lead 与 Alex 选定：Alex 2026-12-13 选 A

## 2. 实现

- [x] 2.1 `src/preview/links.ts` 新增 `soleImageOfLink`（显示内容恰好是一张标准图片的语法判据）
- [x] 2.2 `src/preview/link-mark.ts`：尾标元素单一出处，`LinkMarkWidget` 与 `ImageWidget` 共用
- [x] 2.3 `src/preview/livePreview.ts` 链接分支：命中时就地落带尾标的图片装饰、剪掉子树、不再出链接尾标 widget；表格 cell 与被选区触及的图片不走这里
- [x] 2.4 `src/preview/attachments.ts` `ImageWidget`：尾标贯穿加载中 / 终态 / 占位三种形态；窄图挂载盒钉宽复用引用钮的钉宽逻辑；几何缓存按带尾标另记一键；`eq` 计入尾标、`updateDOM` 原地增删（进出显露态不重建、不重读）
- [x] 2.5 `src/preview/theme.ts`：带尾标的挂载盒与预留块让出 1em，尾标绝对定位在挂载盒右下角外侧
- [x] 2.6 套在可激活链接里的图片显示链接手形（`.cm-lp-image-linked-active .cm-lp-image-zoom`，按住 ⌃ 时 default）；不可激活的链接保留放大光标（lead 2026-12-13 并入）
- [x] 2.7 评审 r1 P2-1：手形扩到可激活链接里的任何图片（Image 分支经 `enclosingImageLink` 取外层标准链接的可激活与否；文字 + 图片、多张图等形态不画尾标、只带手形）

## 3. 规格与登记

- [x] 3.1 delta：`editor-live-preview` MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」、`attachment-display` MODIFIED「图片显示宽度的时序无关性」（整块复制现行正文后增改）
- [x] 3.2 `docs/specs/image-reading.md` §2 补带尾标的宽度口径
- [x] 3.3 `tests/unit/replace-widget-registry.test.ts` 与 `docs/specs/replace-widget-contracts.md` 的 `image-local` / `image-remote` 两条同步；`tests/unit/activatable-registry.ts` 新增「套在外链里的图片」一条、编辑器图片一条排除它；普查 fixture 加入套外链的徽章（修前判红读数 `.local/missions/fix-linked-image-arrow-wrap-dec13/50-red-cursor-census.log`），普查全绿

## 4. 测试与验证

- [x] 4.0a 评审 r1-delta 返修：delta 按合入 master（b0a84db3 起）后的 living spec 整块重抄再增改（`openspec-archive-check --change` PASS）；显露态图片同取链接手形（修前判红 `72-red-revealed.log`）；普查逐个点击改按「登记选择器 + 文档序」现取元素——WebKit 失败时诊断读到被打标的链接 mark 元素属性被移除（`71-diag-readonly.log`），改后 readonly-doc 两引擎 ×20 与 inert 反向必红 ×20 全绿（`74-` / `75-*.log`）
- [x] 4.0 评审 r1 返修：混合形态用例 + 普查 fixture 加「外链图文 + 图片」（修前判红 `60-red-r1-census.log`）；vault 外文档不可激活分支用例 + 普查 readonly-doc 新增一条图片登记；反向必红 m9a / m9b / m10d / m10e 全红（`30-mutations-readings.md` 末节）

- [x] 4.1 失败测试先行：`tests/visual/scenes/linked-image-arrow-dec13.spec.ts`（chromium + webkit-realua），修前判红读数 `.local/missions/fix-linked-image-arrow-wrap-dec13/10-red.log`
- [x] 4.2 单测：`tests/unit/image-widget.test.ts`（尾标参与相等性）、`tests/unit/bracket-link-shape.test.ts`（`soleImageOfLink` 正反例）
- [x] 4.3 新增断言逐条反向必红（`scripts/visual/mutation-check.sh`）：读数 `.local/missions/fix-linked-image-arrow-wrap-dec13/30-mutations-readings.md`
- [x] 4.4 像素基线：候选 `.local/reviews/dogfood-dec11/baselines/fix-linked-image-arrow-wrap-dec13/linked-image-arrow-rendered-chromium-darwin.candidate.png` 经 lead 代过目放行（2026-12-13，依 Alex 授权）后 `--update`，入库文件与候选 sha256 相同（8593ea53…）
- [x] 4.5 门禁：整档 visual 在 `91eb89a7` 上 `GATE RESULT: 16/17 PASS（SKIP 0）`、退出码 1（唯一 FAIL 是 tsc-unit：单测文件引用了 tests/unit 不可解析的 `@lezer/common` 类型；visual-regression PASS，3035 passed / 17 skipped）；`57a0a7a5` 只改这一处类型后 quick `GATE RESULT: 15/15 PASS（SKIP 0）`、退出码 0。日志 `.local/missions/fix-linked-image-arrow-wrap-dec13/42-gate-visual.log`、`42-gate-visual-regression.log`、`43-gate-quick.log`
  - 评审 r1 返修并合入 master 后：整档 visual `9e71ab09` `GATE RESULT: 17/17 PASS（SKIP 0）`、退出码 0（`67-gate-visual.log`）；上一轮 `8c679806` 16/17（webkit 普查 readonly-doc 一次探针超时，单跑 8/8 未复现，按时序加固后 10/10）见 `65-gate-visual*.log`
  - 评审 r1-delta 返修并再次合入 master 后：整档 visual `cab43727` `GATE RESULT: 17/17 PASS（SKIP 0）`、退出码 0（持锁，`80-gate-visual.log`）；quick 同 tip 15/15、退出码 0（`78-gate-quick.log`）
- [x] 4.6 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（36 passed，quick 的 openspec-validate 项同读数）
- [x] 4.7 真机场景 222i PASS（`3e8e3a05`，`.local/acceptance/2026-12-13/badge-arrow-final2/`）；222h / 12m PASS（`35b800bc`，`.local/acceptance/2026-12-13/badge-arrow-final/`，其后 src 未变）
- [x] 4.8 节点 2 记录已按 `proposal.md` 的五态表填写（见 proposal.md）
