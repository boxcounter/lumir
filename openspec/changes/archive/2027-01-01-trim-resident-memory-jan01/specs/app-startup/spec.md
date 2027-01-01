## ADDED Requirements

### Requirement: 首启面不独占合成层

首启模式的启动面 SHALL 以 `position: absolute` 覆盖整窗，MUST NOT 用 `position: fixed`：首启面要停留到用户选好 vault，WKWebView 会把整窗 fixed 层提升为独立合成层，真机实测多占约 18MB 图形内存。`html` / `body` / `#app` 均为 100% 高且 body 不滚动，absolute 与 fixed 的几何相同；首启面的外观、居中与拖拽带口径不变。非首启的启动态只停留到树就绪，定位不受本条约束。

#### Scenario: 首启面用 absolute 定位

- **WHEN** 真正首次启动，首启面在场
- **THEN** `#startup` 的计算样式 `position` 为 `absolute`，盒子覆盖整个 viewport

#### Scenario: 非首启启动面不变

- **WHEN** 非首启启动，启动面在场
- **THEN** `#startup` 的计算样式 `position` 为 `fixed`
