# Design: 修复全屏查看初始滚动位置缺陷

## 缺陷机制（已探针证实）

打开全屏的时序由 `src/overlay-state.ts:50-54` 决定：load → show → focus。
load（`src/table-fullscreen.ts:160-161`）在遮罩仍 hidden（display:none）时执行 `panel.scrollLeft = 0`；
show（`:163`）之后才 `overlay.hidden = false`。

对 display:none 的元素，它没有关联的渲染盒。按 CSSOM View 规范，设置 scrollLeft 时
「若元素没有关联的盒、没有关联的滚动盒、或没有溢出，则终止这些步骤」——即空操作
（[CSSOM View Module Level 1 的 scrollLeft 定义](https://drafts.csswg.org/cssom-view/#dom-element-scrollleft)）。
关闭时（hide，`src/table-fullscreen.ts:164-170`）`overlay.hidden = true` 销毁渲染盒，浏览器保存滚动位置；
下次 show 时恢复。

探针读数（chromium / webkit 两引擎一致泄漏；产物在 `.local/probes/fs-scroll-dec11/`）：
- 表格：`probe-b-module.json` —— A 滚到 324，B 打开 323（chromium）；A 315，B 314（webkit）。
- 代码块：`probe-d-codeblock.json` —— 两引擎 A 166，B 166。
- 最小 DOM：`probe-a-dom.json` —— 隐藏期间赋 0 无效、再显示恢复旧值。
- 修复时序：`probe-c-fix-timing.json` —— show 之后同步赋 0，等一个渲染帧后仍为 0（两引擎）。

## 修复方向：把清零从 load 移到 show 之后

在 show() 里 `overlay.hidden = false` 之后同步执行 `panel.scrollTop = 0; panel.scrollLeft = 0`。

为什么有效：probe-c 场景 1 实测，`overlay.hidden=false; panel.scrollLeft=0;` 同一同步块内赋 0，
等一个渲染帧后读数仍为 0（不会被「恢复」覆盖）。而放在 load（hidden 时）是空操作。

为什么不是更晚（rAF 之后）：probe-c 场景 1/2 证明同步赋 0 已生效，无需延迟到下一帧；
延迟会引入不必要的时序窗口，且 show 之后立刻持焦（focus）的语义不变。

## 与「打开即持焦」「关闭清选区」的时序关系

- 打开即持焦：状态机顺序是 load → show → focus（`src/overlay-state.ts:51-53`）。清零从 load 挪到 show，
  不改变 focus 在 show 之后的顺序。focus 落在 overlay（position:fixed、tabIndex=-1），不触发内容器的滚动，
  与清零无交互。show 内清零发生在 focus 之前，焦点语义不变。
- 关闭清选区：hide() 在 `overlay.hidden = true` 之前先 clearSelectionWithin（`src/table-fullscreen.ts:164-170`
  的注释：隐藏一个仍持有选区的子树会触发异步选区搬迁）。这条是选区层面的，与本缺陷（滚动层面）无关，
  修复不碰 hide()。清零只发生在下一次 show，与 hide 的清选区动作天然错开，无冲突。

## 测试计划

### 属性测试 / 视觉场景

现有场景假绿的原因：`tests/visual/scenes/m240-table-fullscreen.spec.ts:228-255` 的 5.6 是
「宽表滚到中间 → 关 → 开窄表」。窄表无横向溢出，恢复的 scrollLeft 被钳到 0，所以读数恒 0，掩盖缺陷。

新增/改的视觉场景要覆盖「宽表 → 宽表」：
- 打开宽表 A，滚到非原点，关闭，打开宽表 B，断言 B 的 panel.scrollLeft === 0 且 panel.scrollTop === 0。
- 对称覆盖代码块：代码块 A → 代码块 B（含超长行、code_block_wrap=false），断言 panel.scrollLeft === 0。
- 保留「宽表 → 窄表」旧场景作对照（它验证的是窄表无溢出，不是验证滚动原点）。

反向必红：临时把清零挪回 load（或去掉 show 里的清零）重跑，断言「宽表 → 宽表」场景判红；恢复后判绿。
两次读数进证据。

### 真机验收场景

现有场景 40（表格全屏）与 62（代码块全屏）都没有滚动原点断言。新增一条（或扩展 40/62）：
打开宽表 A 全屏 → 横向滚到中间 → 关闭 → 打开宽表 B 全屏 → 断言初始滚动位置为原点。

观察方法：AX 不暴露滚动位置（`scripts/acceptance/README.md` 已知边界），且 AX 文本对滚出内容照样有节点，
所以不能靠「哪个 cell 可见」判断。需要给全屏内容器（`.lumir-table-fs-panel` / `.lumir-codeblock-fs-panel`）
接一个滚动位置读数通道（复用 scroll-probe 的注入模式，或验收 dev-server 探针）。这是实现期要落的一个小探针，
本提案只登记这个依赖。

反向必红：对未修复构建（或临时回退）跑该场景，断言判红；修复后判绿。
