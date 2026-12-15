## ADDED Requirements

### Requirement: 普通段落首行不缩进且左对齐

md 模式 live preview 下，普通正文段落（`.cm-lp-paragraph-start` 起始行）SHALL 无首行缩进（computed `text-indent` 为 `0px`），段落首字的横坐标 SHALL 落在段落内容左缘（行盒左缘 + `padding-left`）上，偏差小于 0.5px；段落 SHALL 左对齐（computed `text-align` 为 `start`，右侧不齐）。本条只是渲染，MUST NOT 改写 Markdown 源码：局部选区复制得到所选源码文本，整篇复制与 `state.doc` 逐字等于源文件。来由：2026-09-06 用户裁决取消 `2em` 首行缩进（`docs/design-parity-contract/README.md`）。首字下沉的尺寸与主题配色不在本条判据内。

#### Scenario: 段首与内容左缘对齐

- **GIVEN** 文档含标题、两个普通段落（其中一段由两条物理源码行组成）、短段与两级列表
- **WHEN** 在 1280×900 与 640×480 视口打开该文档，读第二段的首字 Range 横坐标与段落 computed style
- **THEN** `text-indent` 为 `0px`，`text-align` 为 `start`，首字横坐标与「段落左缘 + padding-left」相差小于 0.5px

#### Scenario: 复制得到源码

- **GIVEN** 同一文档，剪贴板先写入独立 sentinel
- **WHEN** 用 DOM Range 选中该段前 8 字后按 `⌘C`；再在段内点击后整篇复制
- **THEN** 前者剪贴板等于该段源码前 8 字；后者剪贴板与 `state.doc` 都逐字等于源文件（含空行、多物理行与列表缩进）

### Requirement: 表格 cell 内同行 $$ 渲染为行内公式

grid 表格里，完全落在**单个 cell slot** 内的同行 `$$...$$` SHALL 按行内公式渲染（`.cm-lp-math-inline` widget，KaTeX 非 display 模式），MUST NOT 产生 `.katex-display` 或块级 `.cm-lp-math-block`——display 样式是块级居中加外边距，与 cell 文本流冲突。光标进入该公式时 SHALL 显露含 `$$` 定界符的完整源码，离开 cell 后恢复渲染。词法上配成一对、但跨越 cell slot 边界（中间隔着隐藏的 `|`）的 `$$` MUST NOT 渲染，两侧 cell 保持原文，与单 `$` 的跨 slot 保护同口径；同一表格内其他单 slot 公式不受影响。表格之外的 `$$` SHALL 仍走块级公式路径。以上都 MUST NOT 改写文档。

#### Scenario: cell 内 $$ 渲染与编辑

- **GIVEN** 文档为 `| 公式 | 值 |` / `| --- | --- |` / `| $$y$$ | z |`
- **WHEN** 打开文档
- **THEN** 该 cell 内有 1 个 `.cm-lp-math-inline` 与 1 个 `.katex`，可见文本不含 `$$`，`.katex-html` 文本为 `y`；表格内 `.katex-display` 与 `.cm-lp-math-block` 都为 0 个
- **WHEN** 点击该公式
- **THEN** widget 消失，cell 显示 `$$y$$`，文档不变
- **WHEN** 点击 `z` 所在 cell
- **THEN** 行内公式恢复为 1 个，文档不变

#### Scenario: 跨 slot 的 $$ 不配对

- **GIVEN** 文档为 `| $$a | b$$ |` / `| --- | --- |` / `| $x+1$ | $$z$$ |`
- **WHEN** 打开文档
- **THEN** 表头行仍是 2 个 cell，分别含 `$$a` 与 `b$$`，表头行无 `.cm-lp-math-inline` 与 `.katex`；数据行有 2 个 `.cm-lp-math-inline` 与 2 个 `.katex`；文档不变

#### Scenario: 表外 $$ 仍为块级

- **GIVEN** 文档含标题、独行 `$$E=mc^2$$` 与一张 cell 内为 `$$y$$` 的表格
- **WHEN** 打开文档
- **THEN** 全文有 1 个 `.cm-lp-math-block`，其内 1 个 `.katex-display`；有 1 个 `.cm-lp-math-inline`，其内无 `.katex-display`；文档不变