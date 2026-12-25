# 状态切换不挤动相邻元素

## Why

激活标签的文字加粗会改变自然宽度。电子墨水主题中，按键捕获按钮改用粗边框时挤窄搜索框。图片卡出错时增加边框宽度也可能使输入区重新排布。既有电子墨水主题规则约束焦点与悬停等伪类，未覆盖通过类名或属性表达的状态。

## What Changes

- 将纯状态强调的布局稳定性扩展到三主题。预留激活标签文字所需的自然宽度，不按字符数估算宽度；电子墨水主题不在切换时变更标签边框宽度。
- 按键捕获与图片错误态保留视觉强调，不增加边框占位。用浏览器测量真实操作前后的布局，配套静态检查及逐条例外。
- 不调整复制反馈、当前库名、作用域选择与计划步骤的表现；有意的内容变化、展开收起和滚动不在修复范围内。

## Impact

只涉及 ui-design-system、标签与两处状态样式和本地门禁。没有新操作、配置、存储或命令；不更改真机像素采样。

## 提案评审

2026-12-25 Alex：「我们只做第一项，第二项不做，并且撤销，就是清理它」。第一项为本布局规则及三处修复。原稿所述激活态特设外描边不是最终方案，按全体标签预留同宽边框核验。

## 节点 2：归档前核对（2026-12-25）

机器 + 独立评审放行。批准依据见上；两名非作者对 `3f79656400e24339e609f41f1ff8722e2e67c8c5` 复核 clean / merge，含第一轮静态放行条件与存量例外修订。记录与日志在 `.local/missions/stable-ui-dec25/` 的 `README.md` 与下列文件。任务 7 项均勾选。

| 状态 | 证据 |
|---|---|
| implemented | `3f79656400e24339e609f41f1ff8722e2e67c8c5`，仅改变标签、捕获与图片卡状态强调，不改操作语义。 |
| released | 否：本批不打包。 |
| machine PASS | `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`，退出码 0（`visual.log`，`aa6126a4`）；其后只改静态单测与文档，`GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0（`quick-final.log`）。 |
| native PASS | 不适用：无新增原生行为，布局以 Chromium 与 WebKit 的几何与像素测试判定，不视作原生真机通过。 |
| archived | 否：待归档，事后结果见下文。 |

- `pre-archive.log`：archive-check PASS，1 份 ADDED 增量，0 条 MODIFIED，归档队列 1 项且唯一；`validate --all --strict` 34 项通过。
- 测试夹具问题：首轮普通点击替换标签，不能作为复现依据，改用多标签手势。产品缺陷：原版标签与捕获 26 项、图片卡 6 项在几何处判红；`red-tabs-real.log`、`red-img.log` 可复核。
- 新版：`final-geometry.log` 两引擎三主题 36 项通过；`static-original.log` 与 `static-fixed.log` 以相同最终规则比对原版和修复版，前者报 5 处违规，后者 35 项通过。无基线更新。

## 归档后审计

- 归档提交 `8546739143d08d0da65591296fa14858cb14ca4f`。包装器：`Task status: ✓ Complete`；`Totals: + 1, ~ 0, - 0, → 0`；`Specs updated successfully.`；`归档后修链 0 处`，836 条仓内链接通过，`openspec-archive: lumir skill 无变化`。
- archived：是。2026-12-25 16:56 CST，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-25-state-switch-geometry-dec17：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`。该审计只计 MODIFIED；另逐字比对新增 requirement 与三条场景，均原样进入 `openspec/specs/ui-design-system/spec.md`。
- 本地证据：`.local/missions/stable-ui-dec25/archive.log`、`.local/missions/stable-ui-dec25/audited.log`。
