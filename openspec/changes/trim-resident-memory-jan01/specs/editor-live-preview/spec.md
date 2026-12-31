## ADDED Requirements

### Requirement: 公式渲染库按需加载

KaTeX 的 JS 模块 SHALL 只在首个公式需要渲染时加载，MUST NOT 打进启动即执行的主模块：文档里没有公式时，页面 MUST NOT 加载 KaTeX 的 JS 代码（样式表仍随入口样式加载，不在本条范围）。加载完成前，行内与块级公式 SHALL 按完整原文显示，MUST NOT 带失败样式（`.cm-lp-math-fallback`）、MUST NOT 报渲染错误；加载完成后 SHALL 触发一次装饰重建，公式换成渲染结果，无需用户编辑或移动光标。加载中的结果 MUST NOT 写进渲染缓存。加载失败 SHALL 保持原文显示，记一条分类诊断（`render_error`，`kind=katex`、`stage=load`，同一次运行只记首次），MUST NOT 缓存失败态——下一次渲染重新尝试加载。公式的词法、显露、复制与降级口径不变。

#### Scenario: 加载失败保持原文并可重试

- **WHEN** KaTeX 模块加载失败
- **THEN** 公式保持原文、无失败样式，记一条 `stage=load` 诊断；下一次渲染重新发起加载

#### Scenario: 无公式文档不加载 KaTeX

- **WHEN** 启动并打开一篇不含公式的文档
- **THEN** KaTeX 模块未被加载

#### Scenario: 加载前显示原文，加载后渲染

- **WHEN** 打开含 `$E=mc^2$` 与块级 `$$` 公式的文档，KaTeX 尚未加载
- **THEN** 公式先按原文显示且没有失败样式；KaTeX 加载完成后，同一位置出现 `.katex` 渲染结果，文档不变
