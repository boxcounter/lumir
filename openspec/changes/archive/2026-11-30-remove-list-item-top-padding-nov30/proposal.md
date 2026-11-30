# Proposal: 取消编辑表面列表项的 2px 上距

- Change ID: `remove-list-item-top-padding-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草与实现）

> 节点 1（提案评审）：**通过**。Alex 在诊断与方案比较后原话「好，采纳这个方案。请你安排。」（2026-11-30），
> 批准编辑表面取消列表项 2px 上距；随后提出是否需要沉淀 / 更新 UX 规则约定。本提案将 UX 规则更新
> 作为已裁方案的配套合同，不扩大行为范围。
>
> 视觉基线批准：Alex 于 2026-11-30 对四项集中裁决回复「四项都按推荐」，其中包含审阅页中的 5 张
> 列表行盒基线候选。更新后 5 张正式基线与候选逐字节一致；同一测试附带生成但未送审的第 6 张已撤回。
> 同日 Alex 对「批准追加 24px 基线」回复「批准。」（2026-11-30），追加批准第 6 张；更新后 6 张均与候选一致。

## Why

在普通正文后逐键输入 `1` → `1.` 时，字符字号和字形高度不变，但块几何入口把 `1.` 提前视为列表项，
给当前行增加 `padding-top: 2px`，使正在编辑的文本下移。继续输入空格后，marker 又按既有列表样式缩小。
合成 fixture 的逐键探针实测：`1` 与 `1.` 的字号均为 15px、字形高度均为 18px；后者行盒由 25.5px
增至 27.5px、字形 top 下移 2px。证据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/list-marker-height/`。

既有规定优先保证 marker 首字符之后的几何不再变化，却将一次可见跳动集中在列表语义尚未成立的中间态。
有序、无序与嵌套列表共用该规则，因此这是整族输入体验问题，不是 `1.` 的个案。

## What Changes

1. 普通正文、空行与列表项首行的纵向 padding 统一为 0；列表项不再以 2px 上距撑大行盒。
   标题阶梯、正文行高、列表 marker 字号 / 颜色 / 符号、悬挂缩进与编号逻辑不变。
2. 将 UX 规则从「marker 首帧即带最终 2px 上距」改为「普通正文与列表项共用恒定基础行盒」：
   marker 首字符、尾随空白、正文输入、widget 切换和异步扫描均不得改变正在编辑文本的纵向几何。
   其他语法块仍只允许语义成立时的必要局部重排，不以动画掩盖输入期跳变。
3. 更新块几何单测、逐键浏览器场景与既有真机验收场景说明；新增有序列表歧义前缀的完整输入 / 删除序列，
   钉住 `1` → `1.` → `1. ` → 内容及反向删除时的行盒稳定。
4. 更新 `docs/specs/design-tokens-v1.md` 的排版 UX 原则与 `docs/specs/lists.md` 的列表纵向几何合同；
   OpenSpec delta 修改 `editor-live-preview` 的「块边界纵向几何的源码同步稳定性」整条 requirement。

## Non-goals

- 不改 Harness 消息列表的 2px 项间距；那是另一表面、另一 capability。
- 不改列表 marker 的 13.5 / 13 / 12.5px 字号档、颜色、符号、复合编号或水平悬挂缩进。
- 不改标题、引用、代码、表格、横线、软换行、光标宽度或行内装饰几何。
- 不通过延迟 2px 到尾随空格、光标离开补偿或过渡动画保留纵向跳变。
- 未经 Alex 过目，不更新任何视觉基线；不打包发布。

## Impact

- 影响的 specs：`editor-live-preview`。
- 影响的代码 / 文档：编辑器块几何、列表纵向几何合同、设计排版 UX 原则。
- 影响的验证：块几何单测、逐键浏览器几何场景、真机场景 272；既有列表视觉基线可能整体上移 2px。
- 关联约束：编辑 / 渲染布局稳定性、光标行盒合同与视觉基线人肉裁决纪律。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：master 合并 `5e3d6391` | 原实现 `ed6ee9d7`，评审收口 `02cc6d84`，基线 `30f77ad6` / `300b8e8f` |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 是：quick 13/13、visual 15/15，均退出码 0；2035 视觉通过 / 13 跳过 | `.local/reviews/remove-list-item-top-padding-nov30/` 的 `gate-quick-final.log`、`gate-visual-final.log`；反向红绿同目录 |
| native PASS | 是：真机 272 PASS | `.local/acceptance/2026-11-30/272-block-boundary-geometry-nov21/status.txt` 与六段截图 |
| archived | 是：归档提交 `158312f6`，`--archived` PASS | 审计读数见下方归档后记录 |

五要件：节点 1 与 6 张基线均已获 Alex 批准；K3 对 `300b8e8f` clean / merge、P1/P2/P3=0；
tasks 全部完成；上述机器与真机证据有效；归档前 `openspec-archive-check` 与 `validate --all --strict`
须在本记录提交后再取 PASS。CI 观察按批次收尾单独跟进本合并提交，未终态不归档。

合并后 CI 终态：docs `46365871730` **success**；perf `46365871761` **success**；visual
`46365871731` **success**（37m24s，结构 / 计算属性断言通过）。三条均已完成，归档前无未终态 CI。
原始日志：`.local/reviews/remove-list-item-top-padding-nov30/` 的 `ci-visual-master.log`，docs / perf
终态由对应 run 页面与批次 watcher 记录复核。

## 归档后记录

- 归档提交：`158312f677c9114126ee228b7ebad47c8e5130e9`（2026-11-30）。
- 包装器：`editor-live-preview ~ 1 modified`，`Totals: +0, ~1, -0, →0`；归档目录
  `openspec/changes/archive/2026-11-30-remove-list-item-top-padding-nov30/`；`归档后修链 0 处`
  （扫过 3 篇 Markdown / 0 条相对链接），`openspec-links: PASS（721 条相对链接全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived remove-list-item-top-padding-nov30`：
  `PASS（1 条 MODIFIED，对比 16 段；人工恢复 0 段，声明认领 0 段）`，退出码 0。
- 原始日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/remove-list-item-top-padding-nov30/`
  的 `archive.log`、`docs-archive.log`、`audit.log`。
