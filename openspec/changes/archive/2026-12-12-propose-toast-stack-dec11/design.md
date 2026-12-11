# Design: propose-toast-stack-dec11

技术设计说明。节点 1 评审以 proposal.md 为准；本文记录实现期的取舍与易错面，供实现 worker 与归档评审对账。现状断言对着 master 当前提交核对（`098ba92a`）。

术语：**提示条**即代码里的 toast。**堆叠容器**指每个 pane 右下角承载提示条的一个 div。**常驻型**指没有自动消失计时的提示条，与语气无关。**瞬态**指会自动消失且没有动作按钮的提示条。**语气**即 `ToastTone`（现有 neutral 与 success，`src/main.ts:1947`）。

## 1. 现状机制

- `showToast(owner, text, actions, sticky, tone, onDismiss, options)`（`src/main.ts:2007-2114`）：常驻提示按文案去重（:2016-2028）；创建元素、按需加 ✓ 前缀、文案 span、动作钮、关闭钮（仅常驻且 `dismissible`）；常驻提示在元素上记 `data-sticky-text` 并绑点击关闭；`owner.append(el)`（:2111）；非常驻提示用 `setTimeout` 在 3500ms（无动作）或 8000ms（有动作）后 `el.remove()`（:2112）。`setTimeout` 的句柄没有保存，无法取消。
- 归属：`toastOwnerMount()`（活跃 doc pane 的 `.editor-pane`）与 `harnessPaneMount()`（harness pane 的挂载元素）（:1971-1981）。pane 装配处创建挂载元素并登记到 `paneAssemblies`（:437-487）。
- 调用方依赖返回的元素本身：`src/main.ts:2332` 给元素加守卫类，`src/save-controller.ts:1094` 把元素登记进集合并在需要时 `el.remove()`，`src/save-controller.ts:629` 用 `container.querySelectorAll` 批量撤下守卫类提示。堆叠容器必须让这些调用保持有效：元素仍是 `.lumir-toast`，仍是 `shell.editor` 的后代。

## 2. DOM 与样式形态

```
.editor-pane / harness 挂载元素
  └─ div.lumir-toast-stack        （暂拟类名；role="status" aria-atomic="false"；pane 装配时创建）
       ├─ div.lumir-toast.toast-surface   （最早的在最上）
       ├─ …
       └─ div.lumir-toast.toast-surface   （最新的在最下，贴原位置）
```

- 容器：`position: absolute; bottom: var(--sp-7); right: var(--sp-8); max-width: 70%; display: flex; flex-direction: column; align-items: flex-end; gap: var(--sp-4); z-index: 10; pointer-events: none`。位置、最大宽度、层级沿用现有提示条规则的取值（`src/style.css:1193-1207`），`--sp-4` 是 8px，与「定稿 gap 8」注释一致。
- 提示条：去掉 `position/bottom/right/max-width/z-index`，改为 `max-width: 100%; pointer-events: auto`，其余（内边距、配色、圆角、阴影、字号、内部 flex）不动。
- 单条等价：容器在 `align-items: flex-end` 的纵向 flex 里，单个子项按内容收缩、上限为容器宽度（pane 宽的 70%），底边与右边与原绝对定位的 `bottom/right` 相同。验收用「同一输入下改前改后 `getBoundingClientRect` 逐值相等」判，不靠肉眼。
- `pointer-events: none` 的容器避免空容器或容器外沿挡住下面的正文与按钮；提示条自身 `auto`。
- 阴影：`--shadow-raise` 留在提示条上（eink 下该档为 none），容器不带阴影。

## 3. 生命周期：统一移除与计时

所有「移除一条提示条」的路径共用一个 `removeToast(el)`：自动消失计时、上限收起、关闭钮的 `dismiss`、点击常驻提示、动作钮点击（现有代码是各自 `el.remove()`）。它负责取消该条的计时器并 `el.remove()`。计时器句柄保存在元素到计时器的 WeakMap 里。这样有两个收益：合并重置计时与上限收起时能取消旧计时；对方 change 的关闭钮（让 error 提示可以提前关）调同一个函数，不会留悬空计时去操作已移除的元素。

自动消失时长由一处映射决定：`lifetimeMs(tone, hasActions)`。现状：无动作 3500，有动作 8000，两种语气都一样。常驻提示不走这条（没有计时）。对方 change 在映射里加「error → 8000」。合并重置计时读同一个映射；剩余可见时间 = 该条计时到期时刻减当前时刻，到期时刻随每次重置更新（保存在同一个 WeakMap 条目里）。

## 4. 合并与既有去重的分流

| 类别 | 命中条件 | 处置 |
|---|---|---|
| 无动作按钮，瞬态 | 同堆叠已有文案、语气都相同的瞬态 | 不新建；既有条显示 `×N`；计时重置；返回既有元素；调用新调用的 `onDismiss` |
| 无动作按钮，常驻 | 同堆叠已有文案、语气都相同的常驻（类别必须相同，常驻不并进瞬态） | 不新建；`×N`；无计时可重置；返回既有元素；调用新调用的 `onDismiss`（取代旧的按文案去重） |
| 带动作按钮，常驻 | 同文案（旧规则按整个编辑器列查找） | 沿用旧去重：返回既有元素，不显示计数，调用新调用的 `onDismiss` |
| 带动作按钮，自动消失 | — | 不合并，不去重，每次各自成条 |

为什么带动作按钮的不显示计数：旧注释已说明，命中去重时新调用的回调（动作与 `onDismiss`）被丢弃，对「关标签确认」链路这意味着本次提问拿不到自己的答复，所以旧代码就地调 `onDismiss` 报告「没有答复」。显示 `×2` 会暗示两次请求都被受理，与事实相反。

合并范围从「整个编辑器列」收窄为「同一个堆叠」：提示条属于发起它的 pane（`docs/specs/overlay-visibility.md` O4），把 A pane 的提示合并进 B pane 的既有元素会让它画在错的 pane 里。带动作的常驻去重保持旧范围不动，避免本 change 扩大改动面。

计数的 DOM：提示条内文案 span 之后追加一个 `span`（暂拟类名 `.toast-count`），文本为 `×N`；提示条内子元素顺序固定为「✓ 前缀、文案、计数、动作钮、关闭钮」，计数位于动作钮与关闭钮之前（与 `add-eink-error-markers-dec11` 设计里「计数在关闭钮之前」一致）。它是纯文本，不依赖颜色，eink 下成立；它在提示条元素内，会继承对方 change 加在提示条上的语气样式。

## 5. 瞬态上限与收起次序

纯函数（零 DOM，单测直接驱动）：输入当前堆叠里每条提示条的 `{ id, kind, tone, remainingMs }`，其中 `kind` 取 `persistent | actioned | transient`；新一条瞬态要进入时，若现有瞬态数已达 3，返回要收起的 id。次序：

1. 在语气为 neutral 或 success 的瞬态里取 `remainingMs` 最小的；
2. 没有，则在其余语气的瞬态里取 `remainingMs` 最小的；
3. 同值时取先进入堆叠的。

`persistent` 与 `actioned` 不参与，也不计入 3 条。这个次序「先普通后其它语气」写成对 neutral / success 的判断，而不是对 error 的判断，这样本 change 不依赖 error 语气是否已经存在；对方 change 加入 error 后，它因不是 neutral / success 自然落入第二档。

收起后同一个堆叠里瞬态数不超过 3；最坏情形（现有 3 条全是 error、第 4 条也是 error）会让最早的 error 在 8 秒前收起，这是 proposal 请确认第 3 条的取舍。

## 6. 读屏语义

- 堆叠容器 `role="status"`、`aria-atomic="false"`：status 的默认 atomic 为 true，容器内容变化时会整体重念；ARIA22 页还提到部分环境不按这个默认处理，需要整体播报时要显式写 true（[Technique ARIA22](https://www.w3.org/WAI/WCAG21/Techniques/aria/ARIA22)）。本 change 需要相反的行为：容器里可能叠着几条常驻提示，新增一条时只播新增的，所以显式写 false。
- 容器要在 pane 装配时创建，不在第一条提示条出现的同一个同步步骤里创建：ARIA22 的检验步骤要求容器在消息出现之前就带 role。`showToast` 里若发现所属挂载元素下没有容器（例如挂载元素被重建），同步补建一个，作为兜底，兜底路径的首条提示可能不被播报，这一点接受。
- 容器除 role 与 aria-atomic 外不加其它 live 属性，也不给子提示条加 role：neutral / success 靠容器播报。error 若要 `role="alert"`，由对方 change 在 `showToast` 创建提示条元素处按 tone 直接设置；容器不阻止子元素自带 role。本 change 不新建「语气 → 播报档」映射函数（只有一档，建了没有消费者）。
- 未验证：真实读屏软件对「status 容器里新增含按钮的子元素」和「合并计数文本更新」的播报行为。计数文本更新是否重复播报留给实现期用 Chromium 的无障碍树断言结构，真机读屏验证另议。
- 关闭钮、Escape、焦点归还等既有交互不变（`src/main.ts:2071-2103`、`1993-2005`）。

## 7. 与 `add-eink-error-markers-dec11` 的衔接

见 proposal「与 eink 错误提示 change 的衔接」表。设计上的落点：时长映射（§3）、收起次序对 neutral / success 的判断（§5）、统一移除函数（§3）、role 映射的扩展点（§6）。本 change 不读取、不写入任何语气样式。

## 8. 文档同步

`docs/specs/overlay-visibility.md` 现有 O1 到 O6（O4 管「提示条画在发起它的 pane 内」）。新增 O8「同一 pane 内多条提示条互不遮盖」（O7 已被「内容更新不得移动持焦输入框」占用）：可证伪表述是任意两条在场提示条的几何矩形不相交、且都落在发起 pane 内；检查项里补一条对应的取样（多条提示 × 分栏）与反向验证（把容器改回各自绝对定位，断言必须判红）。

## 9. 测试面

- 纯逻辑单测：时长映射、合并键、收起次序（含「现有全是第三种语气」「同值取先进入」「带动作与常驻不参与」）。反向必红：把次序里 neutral / success 优先去掉，对应用例必须判红。
- 视觉场景（chromium，结构与几何，不新增像素基线）：
  - 三条不同常驻提示：矩形两两不相交；每条动作按钮中心点命中自身；间距 8；
  - 单条几何：瞬态、带动作、常驻各一，坐标与宽高与改前逐值相等（改前读数在实现前先落盘作为基准）；
  - 合并：同文案瞬态再触发两次，计数 `×3`，计时从最近一次重新计满（用假时钟）；
  - 上限：4 条互异瞬态只剩 3 条，被收起的是剩余时间最短的 neutral；
  - 常驻与带动作不被收起；
  - 分栏：提示条矩形落在发起 pane 内；
  - eink：相邻条空隙 ≥ 8px；
  - 容器 `role` 与 `aria-atomic` 在首条提示条出现前就在场；
  - 空容器不拦截点击：点正文位置命中编辑器而不是容器。
- 回扫：约 40 个引用 `.lumir-toast` 的场景里，凡断言「同一文案出现 N 条」的，要按合并规则改准；`persistence-health-nov23.spec.ts` 用 `.lumir-toast[data-sticky-text]` 选常驻提示，该属性保留。
- 真机验收场景：在合成 vault 里让文档处于未保存状态，从外部改写同一文件（出现「检测到外部修改」），再触发保存（出现「保存冲突」），断言两条的按钮都可点且互不遮盖；这条验收的判据形态按 `scripts/acceptance/README.md` 现有的几何断言能力定。

## 10. 风险

- 提示条改为容器内子项后，凡依赖「提示条是 pane 挂载元素的直接子节点」的代码或断言会失效：已 grep 的 `src` 里没有这类依赖（`querySelectorAll` 都是后代查询），测试侧靠回扫。
- `tests/unit/overlay-width-registry.test.ts` 用「绝对定位 + `--shadow-raise`」盘点浮层壳（:182-197）。提示条不再绝对定位，会从盘点集合里消失；容器绝对定位但无阴影，不会被盘点。需同步改「覆盖盘点出的全部浮层壳」那条的预期集合，并决定 `.lumir-toast` 条目在注册表里是保留（形态不变、只登记）还是改挂容器。
- 常驻提示条数无上限、高度无上限：proposal 请确认第 4 条。
- 合并范围从整个编辑器列收窄到同一堆叠，意味着无动作的常驻提示不再跨 pane 去重。这与「提示属于发起它的 pane」一致，但是行为变化，已写入 spec 的「每个 pane 各自一个堆叠」。
