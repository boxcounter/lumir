# Design: classify-window-drag-env-invalid-dec07

本 change 落地 Alex 2026-12-07 的裁决：窗口拖拽类断言失败按「环境受限」记 INVALID。设计对象只有
**判定层**（`lib/**`）与**场景 / 文档**，不动产品代码、不动驱动。

## 1. 现状盘点（代码证据）

### 拖拽怎么跑（与驱动无关）

- 场景动词 `do: drag` 落在 `scripts/acceptance/lib/execute.mjs` 的 `case "drag"`（≈:5127）。
- 它不调用驱动的 8 个工具（`lib/cu.mjs` 的 `CuClient` 只有 `list_apps / get_app_state / press_key / click /
  type_text / set_value / scroll / perform_secondary_action`；`drivers/dsh/driver.mjs` 的 `TOOL_NAMES` 同面），
  而是走套件自己的 CGEvent 通道：`lib/drive.mjs:992` 的 `injectDrag` → `/usr/bin/swift cgevent-click.swift`
  mode 5（leftMouseDown → 插值 dragged → leftMouseUp）。
- 诊断坐实：不连任何 DSH 驱动（纯 launchApp + injectDrag）照样 Δ=(0,0)；停掉 DSH CUA helper 后仍 Δ=(0,0)。
  所以「不能拖拽」是本机当前环境对 **CGEvent 合成拖拽** 的整体失效，不是驱动能力缺失。

### `window.moved` 判据怎么判

- 断言 `window: { moved: true }` 在 `execute.mjs` 的 `expect.window` 块（≈:3321–3342）判：读 `windowBounds`，
  与动作前基线 `state.boundsBefore` 比，`Δ = |dx|>=8 || |dy|>=8`；不成立即 `fail`。
- `boundsBefore` 在步骤执行前由 `runScenario` 记（≈:3389–3391）：`(step.expect ?? []).some(e => e.window?.moved !== undefined)`。
- 唯一用 `moved: true` 的场景：`scripts/acceptance/scenarios/39-titlebar-identity.md`（拖拽点 `{x:120,y:21}` 落在标识块）。
  `moved: false` 零场景使用。

### PASS / FAIL / INVALID 怎么分

- `Evidence.finish()`（`lib/evidence.mjs:73-88`）：`statusOverride ?? (fails.length === 0 ? "PASS" : "FAIL")`。
- `InfraError`（`lib/util.mjs:24`）是「本场景运行无效」的信号：`check()` 抛它 → `runScenario` 外层 catch
  （`execute.mjs:3408-3416`）记 `[运行环境无效]` 并把 `statusOverride = "INVALID"` → `run.mjs` 的
  `recordInvalid`（≈:1031-1050）收尾，整轮退出码升到 2。
- 已有先例：`do: invalidate`（`execute.mjs:4940`）直接抛 `InfraError`；hover / resizeWindow 拿不到前台或读不到
  窗口矩形也抛 `InfraError`。本 change 复用同一条 `InfraError → INVALID` 通道，不新造状态。

## 2. 识别窗口拖拽类断言

判据：**`expect.window.moved === true`** 即「窗口拖拽类断言」（合成拖拽应使原生窗口位置移动）。它已经能被静态
识别（`checkScenario` 里 `window` 断言的键校验 ≈:1295-1310），无需给场景新加「是不是拖拽类」的布尔标——
`moved` 键本身就是这个类别。

与它区别开的三类，不做 INVALID 分类：
- `window.width / height`（resizeWindow，不是拖拽移动窗口）；
- `do: drag` 后断言 DOM / 选区（文件树 159、文本选区 121/53/423a、侧栏 220/38、浮层 725/866）——不落 `window.moved`；
- `moved: false`（断言窗口没动；环境不能拖拽时它假绿，另议）。

## 3. 判定环境不能做原生窗口拖拽（选项评估与选定）

三类选项，按代码证据逐个评估。

### 选项 A：静态标 + 驱动能力声明

- 做法：场景步骤打 `requires: native-window-drag`，驱动在适配层声明 `capabilities: { native_window_drag: false }`，
  打标断言失败且驱动声明无能力时记 INVALID。
- 证据反驳：拖拽通道是 `lib/drive.mjs` 的 CGEvent，**不在驱动的 8 工具里**（`drivers/dsh/driver.mjs` 的 `TOOL_NAMES`）；
  「能力」是本机环境对 CGEvent 的失效，不是驱动缺工具。把能力声明放进驱动层，等于把一个**环境事实**误记成
  **驱动事实**。
- 弱点（本 change 不选）：静态声明与本机当前环境无关（KimiCU 下同代码 PASS，DSH 驱动若声明「无能力」就是错的），
  且**一旦打上「无能力」就永久掩盖产品回归**——A 的 INVALID 不做事实验证，产品侧若真出「标识块阻断拖拽」的回归，
  会被这个静态标吞掉。

### 选项 B：运行内控制拖拽（选定）

- 做法：`window.moved: true` 判红后，在同一 Lumir 窗口标题栏的**已知可拖点**补一次控制拖拽（同 CGEvent 通道），
  读前后矩形：控制点没动 → 环境不能拖 → INVALID；控制点动了、目标点没动 → 目标点被阻断 → FAIL。
- 证据支持：控制拖拽与目标拖拽同一条通道，因此「环境能不能让 CGEvent 拖拽移动原生窗口」这一事实在**当次运行、
  当刻环境**上被直接测量，不需要任何 harness 或驱动的静态声明——满足硬规则「harness 无关」（`lib/**` 零 harness 名词）。
- 弱点（如实声明）：控制点与目标点同窗，无法区分「环境不能拖拽」与「产品回归把**整个 Lumir 标题栏拖拽区**都弄坏」——
  后者会被误记 INVALID。这个盲区很窄（它要求整条标题栏 drag region 全坏，而非标识块单点被阻断），且可用
  KimiCU 复跑 + 视觉不变量交叉兜底。

### 选项 C：非 Lumir 原生窗口做环境控制

- 做法：拖一个外部 app（Finder / Safari / 专用探针窗）的标题栏当控制。外部窗没动 → 环境；外部窗动了、Lumir 没动 → 产品。
- 优势：闭合 B 的残余盲区（整条 Lumir 标题栏拖拽区坏掉也能被区分）。
- 弱点（本 change 不选）：需要引入并管理一个外部 app——额外活动件、辅助功能 / 输入监控权限、焦点抢占、退出清理，
  且这些活动件恰恰运行在「本机拖拽环境已经异常」的现场里，多一处不确定就多一处 INVALID 误源。对只有一个受害场景
  （39）的现状，成本不成比例。

**选定 B**。理由：证据表明拖拽通道是 CGEvent（非驱动），环境判定必须是对当次环境的事实测量而非静态声明；
B 以最小活动件做到这一点，且保留「标识块阻断」这一产品回归的检测能力。C 留作 B 的盲区真正命中时的升级项。

## 4. 选定方案的细节

### 4.1 控制点声明（场景侧）

```yaml
expect:
  - label: 窗口位置随拖拽移动（Δ ≥ 8pt，动作前后 window_bounds 对比）
    window:
      moved: true
      control: { x: 600, y: 21, dx: 80, dy: 0 }   # 标题栏空区（非标识块、非阻断元素）
```

- `control` 只对 `moved: true` 有意义；静态校验强制 `moved: true` 必带 `control`（缺失报 problem），
  `moved: false` 带 `control` 报 problem。`control` 形状 = `{ x, y, dx, dy }` 四个数值（窗口局部坐标 + 拖拽向量）。
- 候选控制点 `(600,21)`：标题栏高度 42pt 内的空区，避开 traffic 灯（x<78）、标识块（≈x78–150）、
  harness toggle（右端 button，阻断元素）。**确切的 x 取值由实现期 + 反向必红 + lead 复跑钉死**；
  判据是「该点在 `data-tauri-drag-region` 内、不在任何 clickable / `drag-region="false"` 元素上」，
  与 `tests/visual/scenes/titlebar-identity.spec.ts` 的「盒内采样点都是拖拽区」不变量同一口径（把同判据用于控制点）。

### 4.2 控制拖拽执行（`execute.mjs` 的 `expect.window.moved` 分支）

目标判红时（`moved === false` 且期望 true）：
1. 取当前 `bounds`（已有）；`controlFrom = bounds + control.x/y`，`controlTo = controlFrom + control.dx/dy`。
2. `injectDrag(controlFrom, controlTo)`（与目标拖拽同一条 `injectDrag`），`sleep`（与 drag case 的 settle 同拍）。
3. 再读一次 `windowBounds`，算 `controlDelta = max(|dx|, |dy|)`。
4. 调纯函数判据 `classifyWindowDragFailure({ targetDelta, controlDelta, threshold: 8 })`：
   - `controlDelta >= 8` → `"FAIL"`（目标点被阻断，产品回归）；
   - `controlDelta < 8` → `"INVALID"`（环境不能做原生窗口拖拽）。
5. `"FAIL"` 走 `fail(label, 详情含目标Δ与控制Δ)`；`"INVALID"` 抛 `InfraError`（详情含理由 + 控制读数，见 4.3）。

前台守卫：控制拖拽沿用 drag case 的前台前提（`tryForeground`）；拿不到前台按环境项抛 `InfraError`（与 hover 同口径，
`execute.mjs:5222-5233`），不落入「控制点没动 → INVALID」这条误判。

### 4.3 证据格式（INVALID 必带读数）

`InfraError.message` 与 `steps.md` 的 `[运行环境无效]` 记录 MUST 包含，任一缺即算反向必红失败：

```
窗口拖拽类断言判红，控制拖拽同未移动 → 环境不能做原生窗口拖拽（INVALID）。
目标点 (120,21) Δ=(0,0)；控制点 (600,21) Δ=(0,0)；拖拽向量 (+80,+0)；
控制拖拽自报 mode=5 target=… cursor_before=… cursor_after=… frontmost=lumir。
复跑于拖拽可用的环境以取得产品判决。
```

### 4.4 纯函数判据（可单测）

判据本体抽成纯函数（与 `drivers/dsh/landing.mjs` 的「判据本体抽纯函数 + `toString()` 嵌入同源码」同族，
REVIEW.md「断言等价于子串」条）：

```js
export function classifyWindowDragFailure({ targetDelta, controlDelta, threshold = 8 }) {
  // 只在目标判红（targetDelta < threshold）时调用；控制点是否移动决定环境还是产品。
  return controlDelta >= threshold ? "FAIL" : "INVALID";
}
```

程序（`check()` 分支）与单测都直接跑这份纯函数，不各自抄一份判定。

## 5. 反向必红（逐条，先红后绿）

单测落在 `scripts/acceptance/lib/execute.test.mjs`（`runScenario` 已导出、可注入假 `cu`；或按 landing.mjs 先例抽
独立纯函数模块，`check()` 分支只做编排）。三条：

1. **FAIL 分支**：假 `cu` 让目标拖拽不动（Δ=(0,0)）、控制拖拽动（Δ=(80,0)）→ 整场 `status` 必须 `FAIL`（不是 INVALID）。
   反向必红：若实现退化成「恒 INVALID」，此条判红。
2. **INVALID 分支**：假 `cu` 让目标与控制都 Δ=(0,0) → 整场 `status` 必须 `INVALID`（不是 FAIL）。
   反向必红：若实现保持「恒 FAIL」（现状），此条判红。
3. **证据必带读数**：INVALID 的 message / 记录缺「控制点」「控制 Δ」「自报」任一字段 → 断言判红。
   反向必红：去掉任一段读数即红，恢复即绿。

另加一条**控制点与目标点互斥**的静态校验反向必红：`control` 与目标 `target` 同点（如都写 (120,21)）→ `checkScenario`
报 problem（否则控制退化成「再拖一次同一个点」，判不出任何东西）。

## 6. 边界与风险

- **控制拖拽的副作用**：FAIL 分支里控制拖拽真的移动了窗口。场景 39 把拖拽步骤放在末步
  （2026-12-07 真机复跑后重排：INVALID 会中止场景，放末步才不吞掉前面三条主题步骤的断言），其后没有步骤，故无影响；若将来某场景在 `moved` 断言后还断言位置，需在场景里声明（设计文档提醒）。
- **抖动**：本机现况是确定性 4/4 Δ=(0,0)，不为此加控制拖拽的有界重试；若将来出现「控制拖拽偶发不动」，
  再按套件既有「有界重试」（4×400ms 族）补档，不预设。
- **`moved: false` 假绿**（环境不能拖时窗口本就不动）明确不在本 change，登记在 Non-goals，防实现期扩 scope。
