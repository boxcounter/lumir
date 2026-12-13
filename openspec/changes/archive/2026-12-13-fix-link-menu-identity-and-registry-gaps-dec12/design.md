# Design: fix-link-menu-identity-and-registry-gaps-dec12

本 change 的判据设计已在 proposal 与 delta 里写全；本文只记旁路扫描的**已知边界**：扫描器是静态的、按文件内名字记账，下面这些写法它**看不见**，评审 r1（2026-12-12）列出并经 lead 裁定「不做」。它们不是被遗忘的缺口，是明确放弃的范围。

## 旁路扫描的已知边界（不做）

| 写法 | 为什么放过 | 兜底 |
|---|---|---|
| 函数参数取别名：`function f(st: CSSStyleDeclaration) { st.cursor = … }` | 要做跨函数的调用点分析才能知道参数是不是样式对象；静态扫描不做数据流 | 普查场景（`activatable-census`）按计算样式遍历，手形元素没登记仍判红 |
| 类字段 / 对象属性持有 style 后再写 cursor（`this.st = el.style; this.st.cursor = …`） | 同上，别名经属性传递 | 同上 |
| `el.style.cursor ||= …` / `??=`（逻辑赋值运算符） | 扫描只认 `=`；旧判据同样不认，本 change 不扩 | 同上 |
| `el.attributeStyleMap.append("cursor", …)` | `cursor` 不是列表属性，`append` 对它抛 TypeError，写不进去 | 无需兜底 |
| 大写属性名 `CURSOR: POINTER`（CSS 属性名不区分大小写） | `src/**/*.css` 与 `index.html` 的扫描按小写匹配；旧判据同样不认 | 普查场景 |
| 事件属性里的 `style['cursor']=`（HTML 内联脚本里的方括号写法） | HTML 事件属性只按 `style.cursor =` / `setProperty` / `attributeStyleMap.set` 三种形态正则判 | 普查场景 |
| 指向 `src` 之外样式表的 `<link rel="stylesheet">` | 扫描范围是 `src/**` 与 `index.html` 本体，不跟随外链 | 目前 `index.html` 没有外链样式表；加一条前先登记 |

别名按**文件内名字**记账而不分作用域：同名标识符在别的作用域里指向非样式对象时会误报。这是有意的（宁可误报，改个名字即可），评审 r1 已确认可接受。

## 登记表门禁层与普查层的分工

静态层（本文讨论的单测）拦「源码里能看见的写法」，普查层（视觉场景）按真实计算样式拦「看不见的写法」。两层都在门禁里，静态层的边界由普查层兜住——所以上表的「兜底」列都指向它；静态层的目的是在源码层给出更早、更具体的失败信息，不是唯一防线。
