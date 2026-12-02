# Design: 文本输入面的 IME 就地键准入

## 1. 问题形状

三种事件序都必须被挡住，而它们各自暴露的字段不同：

| 序 | 事件 | 可读信号 | 只判 `isComposing` 的结果 |
|---|---|---|---|
| ① Chromium 组合期确认 | `compositionstart` → `keydown Enter` | `isComposing=true`、`keyCode=229` | 能挡 |
| ② WebKit 组合期确认 | `compositionstart` → `keydown Enter` | `isComposing=false`、`keyCode=229` | **漏** |
| ③ WebKit end-first 确认 | `compositionstart` → `compositionend` → `keydown Enter` | `isComposing=false`、`keyCode=13` | **漏** |

序 ③ 是 WebKit 的已知事件序反转（WebKit bug 165004，见 modern-web-guidance 的
`ime-safe-enter-submit` 指南）：脚本侧先收到 `compositionend`，确认 keydown 随后到达时
`isComposing` 已被复位。只加 `keyCode === 229` 也挡不住序 ③（keyCode 已是 13），必须用
`compositionstart` / `compositionend` 自跟踪，在 `compositionend` 之后开一扇短确认窗，
把窗口内紧邻的无修饰 Enter 当作确认拍。

`src/harness-panel.ts` 的 `ImeKeyGate` 已经实现这套双序防线并服务 composer。本次把它变成
全仓共享的机制，而不是在每个输入面重写一遍。

## 2. 模块边界（`src/ime-keys.ts`）

```ts
export function isImeKeydown(event: { isComposing?: boolean; keyCode?: number }): boolean;

export const IME_CONFIRM_WINDOW_MS = 250;
export interface ImeKeyGate { composing: boolean; confirmUntil: number; endDisarmed: boolean; }
export function imeKeyGate(): ImeKeyGate;
export function imeGateCompositionStart(gate: ImeKeyGate): ImeKeyGate;
export function imeGateCompositionEnd(gate: ImeKeyGate, now: number): ImeKeyGate;
export function imeGateKeydown(gate: ImeKeyGate, key: string, now: number): { gate: ImeKeyGate; swallow: boolean };

export interface ImeKeyEventLike {
  key: string;
  isComposing: boolean;
  keyCode: number;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}
export interface ImeEnterAdmission {
  compositionStart(): void;
  compositionEnd(now?: number): void;
  /** true = 这一拍归输入法，调用方 MUST NOT preventDefault、MUST NOT 执行产品动作。 */
  blocks(event: ImeKeyEventLike, now?: number): boolean;
}
export function imeEnterAdmission(): ImeEnterAdmission;
export function bindImeLifecycle(
  target: Pick<EventTarget, "addEventListener">,
  admission: ImeEnterAdmission,
): void;
```

要点：

- **零 DOM**：模块只在类型层引用 `EventTarget` / `KeyboardEvent` 的字段形状，运行期不读
  `document` / `window`；`imeKeyGate` 系列与 `imeEnterAdmission` 都能在零 DOM 单测里直接驱动。
- **`ImeKeyGate` 原样搬移**：状态字段、`IME_CONFIRM_WINDOW_MS = 250`、四条跃迁逐字不变，
  composer 的语义与既有 8 条单测不重写。
- **确认窗只作用于无修饰 Enter**：IME 确认永远是无修饰 Enter；`⇧Enter` / `⌘Enter` / `⌃Enter`
  不是确认键，**原生 `imeEnterAdmission` 面** MUST NOT 被确认窗吞掉。`blocks` 对这类组合键按
  「非 Enter」处理（顺手关窗、放行），避免把「组合结束 250ms 内按 ⌘Enter」误吞。composer 的
  既有 `ImeKeyGate` 仍按 `event.key` 判定（窗内 `⇧Enter` 被吞是既有语义，本 change 不修改）。
- **原生面确认拍不 `preventDefault`**：原生 input 的 Enter 没有需要压住的默认动作，让路即
  交还平台；composer 仍保持既有吞键语义（`preventDefault` + 不发送 / 不换行），因为 CM 的
  Enter 默认动作会插换行。

### 2.1 `blocks` 的判定顺序

1. `gate.composing` 为真：任何键都归输入法；若是无修饰 Enter，置 `endDisarmed`（随后到达的
   `compositionend` 不再开窗，避免用户紧接着再按一次 Enter 被误吞）。
2. `isImeKeydown(event)` 为真（`isComposing` 或 `keyCode === 229`）：归输入法。
3. 其余键驱动 `imeGateKeydown`：窗口内无修饰 Enter 被吞；其它键放行并关窗。

## 3. 各面接入方式

| 面 | 动作 | 机制 |
|---|---|---|
| 文件树内联编辑 | Enter 提交 / Escape 取消 | `imeEnterAdmission` + `bindImeLifecycle(input)`；`blocks` 先于 `keyToken` |
| 文件内搜索 | Enter 下一个 / ⇧Enter 上一个 | 同上，绑在输入框上；Escape 仍归 `escapeRouter` |
| 设置 origin 输入框 | Enter 新增 | 同上 |
| Quick Open / TOC / vault / goto-line | Enter 确认 / 接纳 / 跳转 | 同上；组合期与确认拍不动作 |
| harness 审批理由 | `⌘Enter` 拒绝 | 只过 `isImeKeydown`；确认拍是无修饰 Enter，组合键不需要确认窗 |
| composer | Enter 发送 / ⇧Enter 换行 | 既有 `ImeKeyGate` 改从共享模块导入，语义不变 |
| keys / escape-router / 其余就地处理器 | 组合期让路 | 只换 `isImeKeydown`，行为等价 |

`bindings-panel` 的捕获态会主动捕获所有键（包括 Enter）：那里只迁移谓词，不接确认窗；确认窗
会把「用户想绑定的 Enter」吞掉，破坏捕获语义。

## 4. 清单与静态对账

`tests/unit/text-input-faces.test.ts` 的 `REGISTRY` 增加 `ime` 列：

- `enter-admission`：该文件有会执行产品动作的 Enter / Escape 处理器，必须引用
  `imeEnterAdmission`（或至少 `isImeKeydown`，用于 `⌘Enter` 这类组合键动作）。
- `predicate`：只处理 Escape / Tab 或捕获键，必须引用 `isImeKeydown`。
- `none`：range 等非文本面，或文件本身不挂 keydown。

新增静态判据：

1. **已登记文件的本地 Enter/Escape 处理器必须接共享策略**：AST 找 `addEventListener("keydown", …)`
   的处理器体，若含 `"Enter"` / `"Escape"` 字面量而文件没有 `from "./ime-keys"` 导入，判红。
   「新增一个本地处理器、忘了接共享策略」因此不必靠人读。
2. **策略声明必须是真在用**：声明 `enter-admission` / `predicate` 的文件必须出现共享导入；
   声明 `none` 的文件 MUST NOT 出现 Enter/Escape 就地处理（否则漏报）。
3. **新增输入面**：既有「创建原生文本输入未登记即红」保持不变；登记项缺 `ime` 字段同样判红。

已知边界：扫描认 `addEventListener("keydown", …)` 与已登记文件；另造的监听注册方式（如
`onkeydown =`）不在静态面内，由行为矩阵兜底。边界写进测试文件头，不把判据读成穷尽。

## 5. 测试策略（先红后绿）

1. **单测**：谓词真值表；确认窗三条序 + 正向对照（普通 Enter 放行、原生准入的 ⇧Enter / ⌘Enter 不被吞、
   窗口外 Enter 放行）；`imeEnterAdmission.blocks` 的完整矩阵。先在旧实现上跑红（旧模块不存在，
   测试编译失败也算红，但更有区分度的是把 `blocks` 的旧等价实现临时写出来跑红——见任务 2.x）。
2. **浏览器矩阵**：真实 Chromium DOM。每条序列在 tree 重命名 / tree 新建 / search / settings
   origin 上断言：无 `fs_rename_entry` / 无创建调用 / 无搜索导航 / 无 `settings_apply` 新增
   origin；编辑态或面板态保留、输入串逐字保留；事件 `defaultPrevented === false`。正向对照：
   普通 Enter 必须提交 / 导航 / 添加，且 `defaultPrevented === true`；普通 Escape 必须取消 /
   关闭。
3. **回归**：`selector-aria-ime-nov25`（TOC / vault 组合期）、`m361-harness-ime-enter`（composer
   双序）、`text-input-select-all-nov26`（⌘A 输入面矩阵）与相关单测。
4. **反向必红**：每条新增断言先构造必须让它 FAIL 的输入（去掉 `blocks` 调用 / 把确认窗关掉 /
   把断言目标改成不该发生的动作），实测判红，再恢复判绿；两次读数进
   `.local/probes/input-ime-dec02/`。

## 6. 真机与验收驱动

验收套件已有 `scripts/acceptance/driver/ime-driver.mjs`：在真实 WKWebView 页面里派发
`isTrusted:false` 的 `CompositionEvent` / `InputEvent`，当前只服务 CM 列表行。本次扩展出
**原生输入框**通道：

- 新 case 在页面内按选择器找到目标 input，按三种序列派发 `compositionstart` / `keydown` /
  `compositionend`（`isComposing` 与 `keyCode` 显式覆盖），并在派发前后读 DOM 事实
  （编辑框是否仍在、值、面板是否仍在、搜索命中行、origin 列表条数）。
- 报告写 `<envHome>/lumir/acceptance/ime/native-*.jsonl`，场景断言读报告。
- **边界如实声明**：合成事件 `isTrusted:false`，不是原生 TSM / 候选窗 / marked text；
  PASS 只证明产品 JS 路径在真实 WKWebView 里按观测序列工作。原生终判仍归验收 156 / 262
  人工矩阵；报告里单列 `NATIVE_IME_UNREACHED`，不并入 PASS。

## 7. 风险与取舍

- **确认窗误吞**：窗口 250ms 沿用 composer 的既有取值与实测；只作用于原生准入的无修饰 Enter（composer gate 不变），且被真实
  输入键立即关窗。原生面不 `preventDefault`，即使误判也只是「这一次没动作」，不会丢字符。
- **composer 行为漂移**：状态机原样搬移 + 既有 8 条单测改导入路径后必须逐条仍绿；composer 的
  入口代码不改判定顺序。
- **静态判据误报**：只扫已登记文件，且要求 Enter/Escape 字面量出现在 keydown 处理器体内；
  正常注释里的词不触发（按 AST 字符串字面量判定）。边界写进测试文件头。
