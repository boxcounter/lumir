# Tasks: fix-panel-bare-url-cjk-dec13

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-panel-bare-url-cjk-dec13/`（`probes/` 修复前后的面板渲染探针、`reverse-red/` 反向必红日志、其余见各项）。

## 1. 合同

- [x] 1.1 根因复核：探针 `probes/probe.mts`（修复前 `probes/probe-before-fix.txt`）实测面板对 `见 https://example.invalid/abc中文说明` 渲染出 `<a href="…/abc中文说明">…/abc中文说明</a>`；粗体 / 斜体 / 删除线内、表格 cell、方括号文本、`www.`、百分号编码、café 后接中文同形。机理 = GFM 路径段 `[^\s<]*` 吞入（与编辑器同源）。
- [x] 1.2 复用判断：边界判据原是 `src/preview/links.ts` 的模块私有函数；抽成导出的 `urlNodeTarget(url, raw)`（含「显式 `Autolink` / `LinkReference` 不裁」判别），`literalLinkOfNode` 与面板 `appendLiteralUrl` 共用。理由与依赖方向见 proposal「根因复核」。
- [x] 1.3 核对面板其它链接化逻辑：`createLinkEl` 三个调用点（裸 URL / 角括号 / 标准链接）与路径候选。结论：**路径候选没有同类吞字问题**（只扫正文文本段、可点范围取索引命中的一段、CJK 只在两端剥离；中文连接两条路径是其模块头注释已登记的已知边界）；角括号与标准链接按合同不收窄。详见 proposal「根因复核」。
- [x] 1.4 合同：ADDED「harness 面板里裸 URL 的文本边界」（输入分布 URL 形态 × 紧随字符类别 × 块 × 强调 × 方括号文本）；MODIFIED「harness 面板里的方括号文本不构成链接」两处措辞（整块复制现行正文）。`openspec validate --strict` 与 `openspec-archive-check.mjs` 门禁模式见 3.1。

## 2. 实现与测试

- [x] 2.1 `src/preview/links.ts`：导出 `urlNodeTarget`，`literalLinkOfNode` 改经它取目标（等价重构）。
- [x] 2.2 `src/harness-panel.ts`：`appendLiteralUrl` 经 `urlNodeTarget` 取锚的目标与文本，边界之后的尾部交 `appendText`（路径候选与正文同口径）；锚内部（标准链接显示文本）照旧整段落地；`ctx` 经 `renderBracketText` / `URL` 分支透传。
- [x] 2.3 回扫既有面板链接相关期望（只读核对，无需改）：`tests/unit/harness-bracket-link.test.ts`、`harness-transcript-render.test.ts`、`harness-path-link.test.ts`、`literal-link.test.ts` 修复后全绿（128 / 128）；全仓 `rg` 「裸 URL / www 紧跟 CJK / 全角」在 `tests/`、`scripts/acceptance/`、`src/` 里只命中编辑器侧的 `url-cjk-boundary-nov21.spec.ts`、`literal-link.test.ts`、`paste-url.test.ts`、场景 269 与 `render-link/links.md`——**没有任何面板侧的既有期望含此形态**；面板视觉 / 场景（`m460-harness-transcript-link-and-time`、`m634-harness-block-fullscreen`、`activatable-*`、`fix-activatable-deviations-dec12`、场景 152 / 152b / 152t）的输入只有 ASCII 裸 URL、`[文字](url)`、路径，DOM 与修复前逐节点相同。
- [x] 2.4 属性测试 `tests/unit/harness-bare-url-cjk.test.ts`（12 条）：模型法（控制文档占位符 + 按构造给出的期望，不引用被测渲染器）——URL 形态 35 种（4 种带路径主干 × 8 种非 CJK 延续 + 仅主机 / www / 邮箱）× 紧随字符 13 类 × 强调 4 × 块 5 = 9 060 用例（仅主机 / 邮箱形态的「CJK 后接另一个 URL」不属同一节点，排除 2 类，见生成器注释）；紧贴强调闭合 6 270 用例；**紧贴 CJK 之前的 ASCII 尾随标点**（2.7）8 800 用例；与 lezer 自身尾随标点规则的对拍；方括号文本（`[甲 X 乙]` / `[X]` / `[X][r]` / `![甲 X 乙]`）× 块 × 形态 × 紧随字符；角括号 / 标准链接目标与显示文本 / 标准图片与代码不收窄；尾部路径候选与正文同口径；绝对判据（锚不含任何 CJK / 全角，且 café 等非 CJK 确在锚里）；生成器自检（带路径形态的 CJK 确被 GFM 吞进同一 URL 节点）；与编辑器 `literalLinkOfNode` 同判据对照（含 ASCII 标点紧贴 CJK 的边缘形态）；单一真源守卫（面板源码引入 `urlNodeTarget`、不自带 CJK 判据）。
- [x] 2.5 反向必红（读数；日志在 `reverse-red/`；每次变异后 `git checkout -- <文件>` 恢复并核对 `git status` 干净；单测层读源码即跑，不经 build，无陈旧产物风险）：
  - M1 面板还原到修复前（`git show e50ae3a8:src/harness-panel.ts` 直写）→ 新测试 `pass 5 / fail 7`：主分布 `共 7920 条违例 / 9060 个用例`、紧贴闭合 `5940 / 6270`、尾部路径候选 `363 / 385`，另绝对判据、方括号文本、编辑器同判据对照、单一真源守卫红。（首次变异用的是被截断的 `git show` 输出，文件加载失败、不是有效红，弃用重做；日志 `M1-panel-prefix.log` 为废读数、`M1-panel-prefix-r2.log` 为有效读数。）
  - M2 `urlNodeTarget` 恒返回原文（两侧同时退化）→ 新测试 `共 7920 / 9060`、`5940 / 6270`、`363 / 385`，编辑器 `literal-link.test.ts` 的 CJK 用例同红（`fail 8`）；编辑器同判据对照在 M2 下**不红**（两侧一致地错），这一条只拦分叉——M1 才是它的反向必红。
  - M3 `CJK_BOUNDARY` 改成「任意非 ASCII」（过度收窄）→ `共 4160 / 9060`、`2880 / 6270`、`176 / 385`，绝对判据红（café 等不再留在锚里）、编辑器 Unicode 路径用例红（`fail 6`）。
  - M4 面板丢掉尾部（锚后文字不落地）→ `363 / 385`、`5940 / 6270`、`7920 / 9060`，方括号文本用例红（`fail 4`）。
  - M5 `Autolink` 分支也收窄 → 仅「角括号不收窄」一条红（`共 825 / 1980`）。M6 标准链接目标也收窄 → 仅「标准链接」一条红（`825 / 3960`）。（两条变异首版用的字符类含 `U+3000–303F`，同时触发单一真源守卫，读数被污染；改用 Han + 少量全角后重做，日志 `-r2`。）
  - M7 面板内自带一份等价的 CJK 判据（行为与编辑器逐字相同）→ **只有单一真源守卫红**（`pass 30 / fail 1`），行为用例全绿——证明守卫对「悄悄复制第二份真源」有区分度。
  - M8 方括号文本里的 URL 不走收窄 → 方括号文本一条红（`共 9060 / 9060`），其余绿。
  - M9 标准图片分支改为产锚 → 仅图片 / 代码一条红。M10 无路径形态用例的期望改为把后继 URL 当正文 → 仅该条红。M11 生成器自检期望改为「GFM 不吞 CJK」→ 仅自检一条红。
  - 恢复后 `pass 12 / fail 0`（`reverse-red/final-green.log`；加尾随标点两条后面板测试为 14 条）。
  - **尾随标点维度（2.7）的反向必红**（`reverse-red/T*.log`，每次变异后文件还原、`git status` 核对；读数是「面板测试 + 编辑器 literal-link 测试」合跑）：T1 不补剔（`return raw.slice(0, match.index)`）→ `fail 3`，面板主分布 `共 4800 条违例 / 8800 个用例`、lezer 对拍红、编辑器用例红；T2 `)` 一律剔（去掉配对计数）→ `fail 3`，`900 / 8800`；T3 去掉实体引用分支 → `fail 3`，`900 / 8800`；T4 剔除集合去掉 `_` → `fail 3`，`300 / 8800`；T5 剔除集合加入 `-`（过度剔除）→ `fail 3`，`300 / 8800`。恢复后 `pass 34 / fail 0`（`T-final-green.log`）。
  - 测试自身缺陷登记（不计产品 FAIL）：尾随标点首版模型把仅主机 / 邮箱形态后的 `_` `-` 当成「标点紧贴 CJK」，实际它们是域名字符（`example.invalid_` 让 lezer 判定不是 URL，`example.invalid-` 延长域名）；仅主机后的 `/` 是路径起点。已在模型里排除 / 归位。
  - 测试自身缺陷登记（不计产品 FAIL）：模型首版把「仅主机 / 邮箱 + 中文 + 另一个 URL」当成同一节点（实际是两个 `URL` 节点，第二个照常成锚），改为按形态区分并另写一条用例；路径候选对照首版把 `中文https://…` 当对照正文（正文里它本身会成锚），改为排除该类。
- [x] 2.6 真机验收场景 `152c-harness-bare-url-cjk-dec13` + mock fixture `harness-mock-bare-url-cjk.json`（合成内容，`example.invalid`）；`coverage.mjs --write` 重生成 `COVERAGE.md`；`run.mjs --check` 得 `CHECK PASS 152c-harness-bare-url-cjk-dec13`、`coverage.mjs --check` 得 `COVERAGE PASS（379 个场景 / 317 个 item）`。真机读数见 3.4。

- [x] 2.7 **收窄处补剔尾随标点**（实现期新增的编辑器行为变化；lead 2026-12-13 依据 Alex「确定 bug 直接修」口径代裁并入，并已当面知会 Alex；见 proposal What Changes 第 4 条）：`src/preview/links.ts` 的 `bareUrlTarget` 在真的发生收窄时对前缀补做 GFM 尾随标点规则（`trimTrailingPunctuation`，按 `@lezer/markdown` 1.8.1 `autolinkURLEnd` 的循环逐条复刻；核对结论：lezer 只修剪匹配到的整段节点的末尾，未收窄时不补做，不重复）。测试：面板 `tests/unit/harness-bare-url-cjk.test.ts` 增「紧贴 CJK 之前的 ASCII 标点」（7 形态 × 22 后缀 × 紧随字符 × 块）与「与 GFM 自身尾随标点规则对拍」；编辑器 `tests/unit/literal-link.test.ts` 增「裸 URL 紧贴 CJK 之前的尾随标点」（剔除 14 种 / 保留 8 种 / 与无中文写法对照）。`literal-link.test.ts` 既有用例（含 `?q=` 保留）全绿 `pass 20 / fail 0`。spec：`harness` ADDED 改写 + 1 条 Scenario，`editor-live-preview` MODIFIED 一段 + 1 条 Scenario。
- [x] 2.8 评审 r1（`.local/reviews/fix-panel-bare-url-cjk-dec13-r1.md`，clean-with-nits 绑 `21845b78`）P3 处置：**P3-1** 选「MODIFIED 整块改准」——「对话面板」requirement 的三处「URL 原文」改为指向新 requirement 的取值边界（不在 ADDED 里写「细化」，那会让 living 里新旧并存，REVIEW.md「设定类现状断言」条）；**P3-2** 「与编辑器同判据」写窄为「对编辑器入选为字面链接的带 scheme 形态相等」，并列三种有意例外（www. / 邮箱、`[[https://…]]` 内、标准链接显示文本内）；**P3-3** 计数改为实测 35 形态 / 9 060 / 6 270（2.4）。

## 3. 验证与门禁

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：`Totals: 36 passed, 0 failed (36 items)`；`node scripts/openspec-archive-check.mjs` 门禁模式：`PASS（扫过 10 份 delta，27 条 MODIFIED，对比 618 段，无静默丢段；归档队列 0 项已完成 change 均有唯一条目）`（读数含本 change 的 1 条 MODIFIED；tasks 全勾后的归档队列条目见 5.1）。
- [x] 3.2 `scripts/gate.sh quick`（非沙箱）：第一轮（代码 tip `dd3fc3dc`，评审 r1 绑定的实现）`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`gate-quick.log`）；加尾随标点与 spec 返修后在**代码 tip `f193eca4`** 重跑：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`EXIT=0`，`gate-quick-r2.log`）。本 worktree 先 `pnpm install --frozen-lockfile` 与 `pnpm --dir tests/visual install --ignore-workspace`，`tsc-visual` 为 PASS 而非 SKIP。
- [x] 3.3 视觉档：`scripts/gate.sh visual`（按 `/tmp/lumir-visual-gate.queue` 排队，**在最终代码 tip `f193eca4` 上实跑**）。**必须实跑**：`src/preview/links.ts` 在 `src/preview/**` 触发面内，且本 change 含尾随标点剔除这一**编辑器行为变化**（链接装饰区间 / `title` / ⌘⏎ 目标）——不能以「等价重构」为由豁免。`src/style.css`、`tests/visual/scenes/**`、基线零改动。读数（`GATE RESULT` 原文 + 退出码）回来再勾。
  - **第一次整档**（队列 10:05 取得锁、10:57 释放，tip `92dc4703`，其中代码同 `f193eca4`；日志 `gate-visual-run1.log`）：`GATE RESULT: 16/17 PASS（SKIP 0）`，退出码 1。唯一 FAIL 是 `visual-regression`（`3019 passed / 16 skipped / 1 failed`，50.0m）里的 `scenes/wikilink-suggestion.spec.ts:865` 「compositionend：DOM 已是最终候选而 state 仍旧…」（候选列表 `rows` 为空，期望 `[Alpha, Beta]`，断言行 896）。归类：**环境（负载）flake，不计产品 FAIL**——① 本 change 的 diff 不碰 wikilink 建议与其依赖（`git diff --name-only e50ae3a8 HEAD` 只有 `src/harness-panel.ts`、`src/preview/links.ts`、测试、场景与 openspec 制品）；② 同一用例单跑 3/3 PASS（`visual-rerun-wikilink-{1,2,3}.log`）；③ 加 8 路空转 CPU 负载单跑 `--repeat-each=30` 复现 `1 failed / 29 passed`（第 25 次，断言行 905，同一用例的另一条时序断言，`visual-rerun-wikilink-stress.log`）。按先例（change `fix-link-menu-identity-and-registry-gaps-dec12` 3.3「第一次 16/17 因负载 flake 判红，第二次 17/17 PASS」）重排整档，
  - **第二次整档**（代码 tip `f193eca4`，docs 提交 `a75213d4` 之后；队列 11:53 取得锁、12:48 释放；日志 `gate-visual-run2.log`）：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`EXIT=0`）；`visual-regression` PASS（`3020 passed / 16 skipped`，52.5m，含整页像素，零基线差异、零 `--update`）。lead 2026-12-13 要求保持重跑整档、不放行半绿；`wikilink-suggestion.spec.ts:865` 的负载 flake 由 lead 另行登记 finding。
- [x] 3.4 真机场景 152c（编排方授权；起跑前 `/tmp/lumir-acceptance-rmachine.lock`、`/tmp/lumir-device.lock` 不存在，`ps` 无在场 Lumir 实例，安装版未运行，因此未用 `--pause-installed`；驱动 `LUMIR_CU_BIN=scripts/acceptance/drivers/dsh/bin.mjs`，dev flavour，隔离配置与合成 vault；每次跑后 `STRAY-SCAN none`、跑批锁已释放）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-panel-bare-url-cjk-dec13/native/`：
  - run1（修复后代码，`run1-postfix-oracle-defect`）`FAIL 29.6s`：1 条断言 FAIL、其余 PASS——**测试 oracle 缺陷，不计产品 FAIL**：我把裸 URL 锚的目标写成 `help="…abc152c"`，真机 AX 里 title 与可访问名相同的锚没有 `help`，该断言恒红、配对的反向断言（help 不含中文）修复前也恒绿。产品读数正确（AXLink 文本与 `URL:` 都止于 `abc152c`、`中文说明 尾152c。` 是锚后独立静态文本）。改判 AXLink 的 `URL:` 属性（中文被 AX 百分号编码，修复前为 `…abc152c%E4%B8%AD%E6%96%87…`）。
  - run2（修复后代码，改 oracle 后，`run2-postfix`）**PASS**：`status.txt` = PASS，15 条 PASS（前置 2 + settle 步 12 条断言 + 截图 1）。
  - run3（`src/harness-panel.ts` 与 `src/preview/links.ts` 还原为 `e50ae3a8` 版，`run3-prefix`）**FAIL**：settle 步 12 条断言里 **8 条判红**（段落 / café / 百分号编码 / 方括号文本 / 表格 cell 的锚文本、目标 URL 属性、反向「URL 属性不含百分号编码的中文」、锚后独立静态文本）；4 条修复前同样绿，登记为「不承担区分度」：方括号在场锚点、角括号自动链接不收窄 ×2、标准链接目标不收窄（它们是 I3 不收窄的对照，修复前后都应绿）。两条前置与截图同样 PASS。还原后 `git diff HEAD` 对 `src/**` 为空。
  - 跑批前后 `ls` 两把锁均不存在，`ps` 无 `target/debug/lumir` / `tauri dev`。
  - **补尾随标点行后（2.7）**：场景新增一段 `https://example.invalid/pun152c.中文` 与 `https://example.invalid/par152c(b)中文`、5 条断言（锚文本整值止于 `pun152c`、锚后静态文本 `.中文 与`、反向 `URL:` 不含 `pun152c.`、配对括号锚含 `(b)`、其后正文 `中文 收尾。`）。run4（最终实现）**PASS**，settle 步 17 条断言全 PASS（共 20 条 PASS：前置 2 + settle 17 + 截图 1；`native/run4-postfix-trim`）。run5（`bareUrlTarget` 变异为只收窄 CJK、不补剔尾随标点）**FAIL**：只有新增的 3 条判红（锚文本整值、锚后静态文本、反向 `URL:`），配对括号两条与其余 11 条绿（`native/run5-cjk-cut-without-trim`，变异后文件已还原、`git diff HEAD` 核对）。新增行的「修复前（e50ae3a8）」读数不另跑：修复前面板连中文一并吞进锚，这些行必然更红（run3 已覆盖同一机理）。

## 4. 收尾

- [x] 4.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因，不混算；独立评审、合并与归档后部分由编排方补。
- [x] 4.2 `docs/backlog.md` 归档跟踪队列落本 change 一条记录（tasks 全勾后 docs-check 强制）。
