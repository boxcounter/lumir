## ADDED Requirements

### Requirement: 壳层滚动边界与 modeline 贴底

应用壳（`html` / `body` / `#app` / `.app-shell`）SHALL NOT 参与滚动：任一窗口尺寸、任一 pane 配置下，
根滚动器的可滚动范围 MUST 为 0（`document.scrollingElement.scrollHeight - clientHeight === 0`，
即无真实溢出），根滚动位置 MUST 恒为 0（`window.scrollY === 0`、
`document.scrollingElement.scrollTop === 0`）。
modeline SHALL 恒贴视口底缘——静止、内层滚动中、上下越界期间与松手之后，其 `bottom` 与视口底的偏差
MUST NOT 超过 1 CSS px，MUST NOT 被抬高、压低或部分移出视口。

内容区的滚动 SHALL 由最内层滚动容器消费（编辑器主滚动 `.cm-scroller`、预览的块级横滚容器、harness
transcript、文件树等）。到达边界后继续输入的滚动量 SHALL 在「最内层滚动容器 → pane → 根」这条链上被
阻断，MUST NOT 传到根滚动器、MUST NOT 表现为整个壳的位移。阻断 SHALL 有明确且经核对的阻断点：从最内层滚动容器到根之间，SHALL 至少有一个容器的
`overscroll-behavior` 在当前引擎下确实阻断向上传播；该容器的选择与实测依据 SHALL 就地写明，链条上
MUST NOT 存在绕过它的第二条传播路径。判定按每个容器的 `overscroll-behavior-x` /
`overscroll-behavior-y` 计算值逐条核对，MUST NOT 只凭「已给某一层加了一条声明」推定全链成立。阻断方案 MUST NOT 改以
`position: fixed` 承载 modeline、MUST NOT 给根或 `.app-shell` 加 `overflow: hidden`、MUST NOT 用
过渡或动画掩盖位移。

阻断 MUST NOT 改变内层滚动本身：滚动方向、速度、惯性与可达范围不变；长文档的首行与末行仍可滚到；
块级横滚容器（代码块 / 宽表 / 公式 / mermaid）的横向滚动、harness transcript 的跟随滚动、浮层内列表
的滚动行为均不变。`overscroll-behavior` 声明不属于滚动条分档判据：`.cm-scroller` 仍归「原生 overlay
豁免」档，MUST NOT 因此获得 `scrollbar-width` 或 `::-webkit-scrollbar` 声明；`.pane` 的档位不变。

判定面 SHALL 覆盖：单 pane 与双 pane（doc+doc、doc+harness）；长文档（可滚动）与短文档（不足一屏）；
窗口从最小可用宽度到工作区尺寸；向上越界与向下越界；侧栏 pane；三主题（几何逐值相同）；浮层
（大纲 / 快速打开 / 查找 / vault 切换）开合不改变上述不变量。验证分层 SHALL 明确：Chromium 结构断言
只能证明声明值与几何不变量，MUST NOT 被当作 WKWebView 回弹行为的证据；WKWebView 的合成层回弹
MUST 由**手势保持期的像素读数**判定（DOM `getBoundingClientRect` 与 AX bbox 对合成层位移不可见，
2026-11-30 实测），MUST NOT 只凭 AX 几何断言宣称回弹已消除。

#### Scenario: 长文档到底后继续滚动（单 pane）

- **WHEN** 在单 pane 打开一份可滚动的长 md 文档，滚到末行后继续用触控板 / 滚轮向下滚动
- **THEN** `.cm-scroller` 的 `scrollTop` 停在其上限、内容不再前进；`window.scrollY` 与根 `scrollTop`
  保持 0；`.app-shell` 的 top / bottom 与静止时逐值相同；modeline 底缘与视口底偏差 ≤ 1 CSS px；
  松手后不出现任何位移回弹

#### Scenario: 长文档到顶后继续滚动（单 pane）

- **WHEN** 同一文档滚到首行后继续向上滚动
- **THEN** `.cm-scroller` 的 `scrollTop` 停在 0；根滚动位置保持 0；modeline 与 `.app-shell` 的几何
  与静止时逐值相同；标题栏、侧栏与浮层定位基准均不移动

#### Scenario: 短文档不足一屏时越界滚动

- **WHEN** 打开一份不足一屏、`scrollHeight === clientHeight` 的短文档，向上与向下各继续滚动一段
- **THEN** 内层滚动器无位移；根滚动位置保持 0；modeline 与 `.app-shell` 几何不变，界面不出现任何
  竖向抖动

#### Scenario: 双 pane 任一侧越界

- **WHEN** 分栏为两个文档 pane，分别在左 pane 与右 pane 里把文档滚到底后继续滚动
- **THEN** 两侧各自的 `.cm-scroller` 停在上限；另一侧 pane 的滚动位置不变；modeline、标题栏与分隔条
  几何都不移动，根滚动位置保持 0

#### Scenario: doc + harness pane 越界

- **WHEN** 右侧为 harness pane，把 transcript 滚到底后继续滚动（另在 composer 内滚到边界后继续输入滚轮）
- **THEN** transcript 的滚动位置停在上限，跟随 / 未读状态不因越界输入改变；modeline 与文档 pane 的
  几何都不移动，根滚动位置保持 0

#### Scenario: 侧栏滚动不带动壳层

- **WHEN** 文件树长到纵向溢出，滚到底后继续滚动
- **THEN** 文件树的滚动位置停在上限；modeline、标题栏与正文 pane 几何不变；根滚动位置保持 0

#### Scenario: 窗口尺寸跨度下不变量成立

- **WHEN** 把窗口从最小可用宽度逐步调到工作区尺寸（含窄窗下版本号退入 modeline 的档位），在每个尺寸
  重复一次「到底继续滚」
- **THEN** 每个尺寸下根都无真实溢出、`window.scrollY === 0`、modeline 底缘贴视口底（偏差 ≤ 1 CSS px）；
  窗口重排不引入可滚动的根

#### Scenario: 内层滚动与横向滚动不受影响

- **WHEN** 在同一文档里正常向下滚动若干屏、把光标移到首行 / 末行用键盘滚动，再横向滚动一个超宽代码块与
  一张宽表
- **THEN** 纵向滚动按原方向与惯性前进、可到达首行与末行；代码块与宽表的横向滚动照常、可到两端；
  上述滚动过程中 modeline 与壳层几何始终不变

#### Scenario: 浮层开合与浮层内滚动

- **WHEN** 依次打开大纲浮层、快速打开、查找面板与 vault 切换浮层，在各自列表内滚动到底后继续滚动，
  再逐层关闭
- **THEN** 各浮层内滚动正常、越界不带动壳层；浮层相对 modeline / 标题栏的定位不发生偏移；关闭后
  modeline 贴底与根滚动位置为 0 的状态保持不变

#### Scenario: 三主题与滚动条档位不变

- **WHEN** 在 light / dark / eink 三主题下重复「到底继续滚」，并检查 `.cm-scroller` 与 `.pane` 的
  滚动条相关计算样式
- **THEN** 三主题的几何读数逐值相同；`.cm-scroller` 仍无 `scrollbar-width` 与 `::-webkit-scrollbar`
  声明（原生 overlay 豁免档），`.pane` 档位与声明未被本 change 改写；新增的只有越界阻断声明
