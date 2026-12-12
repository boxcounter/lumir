# Proposal: 修链接菜单切换的同一性判据，补登记表门禁的旁路缺口

- Change ID: fix-link-menu-identity-and-registry-gaps-dec12
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

两处都是已批规则内的小修，没有新的裁决点（Alex 2026-12-12「采纳你的建议。」）。

**1. 链接菜单「再点同一个链接 = 关闭」把另一个链接误判为同一个。** `src/link-follow.ts` 的菜单身份 key（`menuKeyOf`）只含链接类别与显示文本区间（`kind:labelFrom:labelTo`）。下面两种情形里，另一个链接与菜单开着的那个链接 key 相同：

- 两个 pane 各开一份结构相似的文件，链接落在各自文档的同一偏移上（产品保证一份文件至多在一个 pane 打开，见 `pane-layout` 的「会话所有权」，所以不是「同一文件开两遍」）：另一个 pane 里的链接，区间与类别都相同。
- 菜单开着期间文档被改动（外部重载、agent 写入、程序化改动；另一个 pane 的编辑改不到本文档，一份文件只在一个 pane 里有会话）：原位置上现在是另一条链接，区间恰好相同。

这两种情形下的普通点击都走「切换关闭」分支：只关菜单、不弹新菜单，用户看到的是点了链接没反应。living spec（`activatable-elements` 的「链接菜单」）写的是「对**同一个**链接再普通点击」，没有定义「同一个」，实现取了最弱的判据。

**2. 登记表门禁（change `add-activatable-registry-gate-dec11`）的旁路扫描有三处缺口，跟踪指针判据也过弱。**

- 把 style 对象取别名再赋 `cursor`（`const st = el.style; st.cursor = "pointer"`）绕过现有的 `endsWithStyle` 判据（它只认 `….style` 字面形态）。
- `el.attributeStyleMap.set("cursor", "pointer")` 完全不在旁路清单里。
- `index.html` 不在扫描范围（`scanRepo` 与旁路扫描只走 `src/**`）；那里的 `<style>` 规则、内联 `style` 属性或内联脚本能给元素加手形而不经门禁。
- `DEVIATIONS` 的跟踪指针现在只校验字符串里含「pending-for-alex.md」字样，指针指向的文件是否存在没人看。偏离清单只收等 Alex 裁决的项，裁决记录在 git 外（`.local/reviews/…`），CI 上不存在；清单非空时没有任何机制阻止它静默进入 master（现状靠 `assert.equal(DEVIATIONS.length, 0)` 一条硬断言，但这条断言同时让本地也无法在等裁决期间持有偏离）。

REVIEW.md 第 1 条（断言等价于子串，没有区分度）与第 29 条（只跑 chromium 等于没测）是本次判据设计的约束：每个修复各配常驻反向用例，链接菜单两条用例两个引擎（chromium 与真机同款 UA 的 WebKit）各判一次。

## What Changes

1. **链接菜单身份 key** 同时含：所在 `EditorView`、打开菜单那一刻的文档引用（`view.state.doc` 的对象身份）、链接类别、显示文本区间。四项任一不同即视为另一个链接，普通点击弹新菜单。视图成分是防御性的第二道：在现行产品里同一文档不会同时出现在两个视图里，两个 pane 的情形已被文档成分分开；它让「同一份 `EditorState` 被两个视图持有」这种将来可能出现的形态不会重新撞上这个缺陷。菜单开着、文档未改动时再点同一 pane 的同一链接仍然关闭菜单（既有切换语义不变）。对应 delta：`链接菜单` requirement 补「同一个」的定义与一条场景。
2. **旁路扫描补三种写法**：样式对象别名赋值（含 `setProperty` / `["cursor"]` / `Object.assign` 经别名、别名的别名；别名可经 `<T>` / `as` / `satisfies`、三元 / `||` / `??` 回退、链式赋值、解构传递；`Object.assign` 的 `cursor` 键含字符串键与计算键）、`attributeStyleMap.set("cursor", …)`（含别名）、`index.html` 纳入扫描（`<style>` 规则进静态对账，内联 `style` 属性与内联脚本进旁路判据）。每种写法一条常驻反向用例。
3. **`DEVIATIONS` 跟踪指针改验文件存在**：指针必须指向当下实际存在、位于 `.local/` 之下的普通文件（先按仓库根，再按主检出根解析，因为 `.local/` 在 git 外，worktree 里没有；目录、仓内已有文件、仓库外路径、经 `..` 穿出的路径都不算）；本地文件不存在时给出可读失败信息（路径、查找过的根、补救办法）；CI 上清单非空一律判红并提示「偏离不得进入 master」；当前检出是 master（分支 master，或 detached 且 HEAD 等于本地 master tip）时清单非空同样判红，使非空清单进不了本地 master，等裁决期间的任务分支本地可绿；清单为空时不触发。`assert.equal(DEVIATIONS.length, 0)` 那一条硬断言由这套判据取代。每条判据一条常驻反向用例。对应 delta：`可激活面的声明注册表与普查门禁` requirement 补相应条款与场景。

两个 requirement 都按 MODIFIED 整块替换书写：delta 里的正文与全部既有 scenario 逐字取自 living spec，只在上述位置增补。

## Non-goals

- 不改链接菜单的任何其他行为（锚点、焦点交还、阅读位置、关闭路径、快照遮罩里的菜单）。快照遮罩路径的 `open()` 不带 key，本来就不参与切换判据，不动。
- 不新增手形规则、不改登记表的任何登记值、不改普查场景。
- 不把 `.local` 里的裁决记录搬进 git，也不给 CI 造一份假文件。
- 不做真机操作：本 change 无真机场景（行为判据在 chromium + 真机同款 UA 的 WebKit 视觉场景里，单测在 node）。
- 旁路扫描的已知边界（函数参数别名、`||=` / `??=`、`attributeStyleMap.append`、大写 `CURSOR:` 等）不在本 change 内补，见 `design.md`。

## Impact

- 影响的 specs：`activatable-elements`（MODIFIED：链接菜单；可激活面的声明注册表与普查门禁）
- 影响的代码/系统：`src/link-follow.ts`（key 的构造）；`tests/unit/activatable-registry.test.ts`（旁路扫描与偏离判据）；`tests/visual/scenes/` 新增一个场景并挂进 `tests/visual/playwright.config.ts` 的 webkit 项目
- 关联约束：ADR 0010（手势与外观）；REVIEW.md 第 1 条（断言需有区分度）、第 29 条（WebKit 引擎必须判一次）

## 节点 1：批准依据

Alex 2026-12-12「采纳你的建议。」（建议内容即上节「What Changes」的两处小修；已批规则内、无新裁决点，故提案按小修写）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `1dbd39cc`；分支 `fix-link-menu-identity-and-registry-gaps-dec12`） | 实现提交 `e773831d`（link-follow）、`7a19ac34`（登记表门禁）；失败测试先行提交 `e8b169d7`、`0657788f` |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 评审 r1 返修后（含 `git merge master`）：quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-link-menu-identity-and-registry-gaps-dec12/13-quick-after-merge.log`）；相关单 spec（link-menu-identity / link-menu-viewport / activatable-link-menu / popup-nav-matrix / activatable-census，chromium + webkit-realua）279 passed（`14-*.log`）；持锁整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`15-visual-run3-gate.log`，14 skipped   2972 passed (46.9m)）。返修前的两次整档：第一次 `GATE RESULT: 16/17 PASS（SKIP 0）`、退出码 1，唯一失败是 popup-nav-matrix「quick-open 组合期让路」，归类「已归因：测试竞态，已修」（评审 r1：`open()` 在游标仍为 -1 时返回，120ms 去抖后的补帧才把游标放到 0；单独提交 `5f06ca66` 修测试，把后续等待改 130ms 的变异 ×10 两引擎全绿），不计产品缺陷；第二次 `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0 |
| native PASS | 是：回扫 12 / 12m / 12v / 152t 4/4 PASS（`4dcd300e`） | `.local/acceptance/2026-12-12/small-fixes/` 4 场景 status.txt = PASS |
| archived | 是（归档提交 `3a6dc7b5`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 47 段 / 0 丢段），读数见「归档后」 |

未发生项写「否」/「不适用」+ 原因；失败项按四类归因，不混算。

### 归档前五要件事实

1. 方案已批准：Alex 2026-12-12「采纳你的建议。」（节点 1，见上）。
2. 独立 reviewer 结论：r1 可合并（绑 `f2a13280`，评审卷 `.local/reviews/dogfood-dec11/review-small-fixes-r1.md`）→ r1-delta 可合并（绑 `4dcd300e`，评审卷 `.local/reviews/dogfood-dec11/review-small-fixes-r1-delta.md`）；lead 裁定的返修（P2-1 / P2-2 / P3-1 / P3-2 / P3 与 popup-nav 竞态）已在同一分支落地（tasks §4）。
3. tasks：`tasks.md` 3.3 之外全勾；3.3 随本记录勾选。
4. 门禁：见上表 machine PASS；无真机项。
5. 规格对账：`node scripts/openspec-archive-check.mjs` PASS（含在 docs-check 里）；`validate --all --strict` 含在 `openspec-validate` 门禁里 PASS；归档队列条目待归档时处理。

### 归档后 — 2026-12-13：

- 合并提交：`1dbd39cc`（`git merge --no-ff`；分支基于 master `660ef916`，合并时解 `tests/visual/playwright.config.ts` testMatch 冲突——link-menu-identity 与 image-reveal 取并集）。
- 归档提交：`3a6dc7b5`（父提交 `1dbd39cc`）；归档目录 `openspec/changes/archive/2026-12-13-fix-link-menu-identity-and-registry-gaps-dec12/`，并入后的 living spec `openspec/specs/activatable-elements/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-link-menu-identity-and-registry-gaps-dec12`，exit 0）：`Task status: ✓ Complete`；`activatable-elements: update`（`~ 2 modified`）；`Totals: + 0, ~ 2, - 0, → 0`；`Change 'fix-link-menu-identity-and-registry-gaps-dec12' archived as '2026-12-13-fix-link-menu-identity-and-registry-gaps-dec12'`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-fix-link-menu-identity-and-registry-gaps-dec12：2 条 MODIFIED，对比 47 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13）。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-13）。
- 新建 capability Purpose 核对：不适用（只改既有 `activatable-elements`，无新建 living spec）。
