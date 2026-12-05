# Proposal: 列表正文起点拆分时保留旧空项的分隔空白

- Change ID: preserve-list-split-separator-dec05
- 日期: 2026-12-05
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 节点 1：**通过**（2026-12-05）。Alex 原话「采纳你推荐的方案，请你安排。」；批准范围为：保留手动输入 `1.` → `1.s` 的分隔空白门控，调整 Enter 正文起点拆分留下无空格旧空项的规则，只改显式编辑事务，不做存量迁移。

## Why

在 `1. alpha` 的正文起点连续按 Enter，当前生产命令依次得到 `1.\n2. alpha`、`1.\n2.\n3. alpha`。上游 CodeMirror 拆分时删除旧行光标前的尾随空白，旧 item 因正文下移而变空，同时失去 marker 后的分隔空白。

这些无空格空项在已有列表中是合法 CommonMark，但会命中 `require-list-marker-separator-dec05` 的活动原文例外：非活动行显示 marker，caret 进入后显示 `5.` 原文并取消悬挂缩进。手动输入门控解决了真实问题，不应撤回；需要修正的是 Enter 产生无空格旧空项的源码生成规则。

## What Changes

1. **旧空项保留分隔空白**：已有有序项在首个非空 Paragraph 内容起点拆分、且原项正文全部移至新 item 时，命令 SHALL 在原 marker 后保留拆分前的分隔空白（普通空格 / tab / 多空白），普通形态为 `1. \n2. alpha`。规则适用于文档首部、空行后、段落后、非首项、引用、嵌套及组合容器，不再只覆盖首项合法化形态。
2. **同一事务与单一补丁入口**：旧空项与新 item 的分隔空白、必要空行、前缀、编号及后代缩进继续合并在一次 Enter 事务中。既有首项合法化路径不得与通用补丁重复插入分隔空白；一次 undo 完整还原文档与选区。
3. **稳定呈现由源码形态自然成立**：Lumir 新生成的旧空项带 `[ \t]`，caret 进入时不命中无空格原文例外，既有 marker 与悬挂缩进保持稳定。相同文档与选区的稳定终态不依赖输入历史。
4. **覆盖连续拆分**：新增连续正文起点 Enter 的精确源码、真语法树、marker、选区与 undo/redo 判据，并更新真机场景验证 WKWebView 的逐字落盘和活动行呈现。

## Non-goals

- 不撤回或绕过手动输入的分隔空白门控；输入 `1.` 时不自动补空格，继续输入 `s` 仍得到普通文本 `1.s`。
- 不全局格式化、不迁移存量无空格空项；直接装载的 `5.` 在活动行仍按既有原文例外处理。
- 不改变真正空项上的 Enter 退出、嵌套凸级、Backspace、IME、显示编号或 CommonMark 解析规则。
- 不改变目标列表内部 tight / loose，不扩大必要空行规则的适用面，不引入新的渲染状态或编辑历史特判。
- 不处理其他 Markdown 构造，不更新视觉基线，不打包发布。

## Impact

- 影响的 specs：`editor-live-preview` 的「有序列表 Enter 的结构连续性与稳定终态」。
- 影响的代码/系统：`src/enter-indent.ts` 的拆分事务补丁；`docs/specs/lists.md`；独立编辑模型、单元 / Chromium 场景与真机场景 894。
- 关联约束：ADR 0003 §3 源文件铁律；`docs/process/rendering-defect-contract-first.md`；REVIEW.md「同一语义两处真源」「断言等价于子串」。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：实现待完成 | 待填 commit |
| released | 否：本批不打包 | 不适用 |
| machine PASS | 否：待门禁 | 待填 GATE RESULT 与日志 |
| native PASS | 否：待真机 | 待填场景与 `.local/acceptance/` 指针 |
| archived | 否：待归档 | 待填归档提交与 `--archived` 读数 |

归档前补五要件事实与指针；归档后补包装器输出、修链读数、归档提交和 `--archived` 审计。失败按产品缺陷 / 测试 oracle 缺陷 / 环境 INVALID / 需求或视觉迭代分列。
