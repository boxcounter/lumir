# Design: add-external-change-marks-jan01

## 1. 基准的生命周期

基准（baseline）是一份文本，挂在该标签的编辑器会话上，只在内存里。

| 事件 | 基准 |
|---|---|
| 外部改动触发自动重载，且还没有基准 | 取重载前的文档内容 |
| 外部改动触发自动重载，已有基准 | 不动 |
| 你点「看过了」 | 清除（当前内容就是新的对比起点） |
| 差异变为零（改动被改回去） | 清除 |
| 你尝试编辑 | 拒绝（有标记时只读，见 §2）；基准不动 |
| 你按 ⌘S | 文档不 dirty，无动作 |
| 外部改动到达时文档有未保存修改 | 不建立基准，走既有 sticky 提示（只读只在有标记时生效，之前的修改仍可能存在） |
| 应用自己的改写（改名对账改写引用） | 不算外部改动，MUST NOT 出现在差异里。**tasks 2.4 定：改写时清除标记**（带 `appRewrite` 的事务清基准；clean 会话改名后的磁盘重载走普通 `reloadSession`，同样清除）。不选「同改动应用到基准」：改写点按当前文档算，对基准不一定成立，映射错就造出一处假改动；清除只丢掉还没看的标记，不丢内容 |
| app 内改名 | 随会话迁移 |
| 关标签 / 切 vault / 退出 / 外部删除 | 丢弃（基准在会话 state 的 StateField 里，前三者随 state 丢弃；外部删除显式清除） |
| 打开别的文件 / 恢复备份 / 放弃我的修改 | 清除（只有外部改动的自动重载保留基准，其余装载一律清） |

接入点是 `src/save-controller.ts` 的外部变更分流：非 dirty 分支调用 `reloadDocument`（现第 1104 行）。
重载前 `session.state.doc` 就是旧内容，在 `editor.reloadSession` 之前取下。自身写盘的回声已在更早处被识别并丢弃
（现第 1084 行），不会建立基准。`vault_patch` 的写入走同一条 watch 通路，无需单独接入。

后台标签同样建立基准：`reloadDocument` 本就支持后台标签换代（M149）。

## 2. 有标记时只读（节点 1 P3）

- 有基准期间，该会话的编辑器不接受改文档的用户输入：键入、删除、粘贴、拖入文本、IME 上屏、文件内替换、图片粘贴。
  光标移动、选中、复制、文件内查找、跳转照常。
- 实现沿用 vault 外只读会话的先例：编辑器可编辑性 Compartment 拒收 DOM 输入，事务层再兜底一次，两层同判据
  （`src/editor.ts` 的可编辑性 Compartment；口径见 `openspec/specs/quick-open/spec.md` 第 481 行起）。
- 每段有标记期间，第一次尝试编辑时给一句提示「有改动标记时只读，点「看过了」后再改」；之后不重复提示。
- 「看过了」或差异变为零后立即恢复可编辑。
- 结果：有标记期间文档不会 dirty，所以 agent 再改时总走自动重载分支，标记稳定累加；不需要把用户编辑映射进基准。

## 3. 比较与性能

- 算法：`@codemirror/merge` 的 `presentableDiff`（按词边界对齐、丢掉过短的未改段），带 `scanLimit` 与 `timeout`，
  超限时它自己退回快速但粗的算法（同 index.d.ts 的 `DiffConfig`）。
- 时机：只在外部重载后算一次（有标记时只读，文档不会因按键变化），不在按键路径里。
- 上限：文档或基准超过 512 KiB（UTF-8 字节）时不建立基准，照旧给「已自动重载」提示。
- 实测（tasks 1.2，2027-01-01，本机；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/perf/`）：
  - `Chunk.build`（20 处分散改动 + 删一行）：512 KiB 中位 29.8ms、最大 32ms；1 MB 中位 93ms、最大 179ms。
  - `scanLimit: 500` 会把 20 处分散改动并成 1 个覆盖全文的差异块（整篇标绿），因此**不设 scanLimit，只留 `timeout: 200`**。
  - 有标记时滚动 + 光标移动的帧间隔（chromium）：479 KiB fixture p50 8.3ms、p95 9.9ms、最大 31.7ms；**恰好 512 KiB**（UTF-8 524288 字节，22 处改动）p50 8.3ms、p95 10.2ms、最大 15.9ms，148 帧里超过 16.7ms 的 0 帧；「下一处」一次点击的同步耗时 p50 2.4ms、最大 3.3ms（跳转只换焦点、复用整块区域，评审 F8）。
  - **最坏值**：一次外部重载在主线程同步执行一次比较，`timeout: 200` 只是精细算法的超时阈值，超时后退回的快速算法本身也要时间：复审在 Node 下实测 25–43 万字节、每行都改的文档要 370–744ms（WebKit 下未测）；再加整块判定的有界补解析约 50ms（`ensureSyntaxTree(…, 50)`）。最坏按约 800ms 计。它只发生在外部重载那一刻，不在按键路径上；有标记期间只读，没有按键编辑。
  - 结论：上限维持 512 KiB。1 MB 的帧读数未取得（合成 1 MB 文档在 headless 下装载超时），超出上限不建基准，不影响结论。
- 内存：基准多占一份文本。512 KiB 上限下单标签最多多约 1 MB（UTF-16），不影响常驻内存合同的量级；实现期实测记录。

## 4. 标记怎么画

- 新加的行：`Decoration.line` 行底色；行内改动的字：`Decoration.mark` 加深一档。
- 「行内改动」与「整行新 / 整行删」的分界（评审 F5 / F5-r2）：按差异块两侧的**行配对**判。两侧文本的公共段（差异区间之外、两侧等长）逐字把旧行连到新行，空白不计分；得分最高的行对先配，不交叉、每行至多一次。配上对的行按行内改动加深；没有对应旧行的新行、没有对应新行的旧行都不加深。不用「改动外只剩标点就算整行」：只改括号或加粗里的词（`（草稿）→（定稿）`、`**甲**→**乙**`）剩下的也只有标点，却是行内改动。已知边界：整句重写且新旧两句没有公共字时配不上，按整行新 / 整行删显示、不加深；两句只共享句末标点或列表记号（`。`、`- `）时能配上对，整句都会加深。这是取舍：收紧计分会让 `（草稿）→（定稿）` 重新配不上。
- 删掉的行：`Decoration.widget`（block）插在原位，按原文显示（见 proposal P1），不进可编辑文本。
- 落在整块替换渲染里的改动（表格、图片、公式块、mermaid、frontmatter 盒）：以整块为单位标记（块左边线 + 底色），
  不要求块内逐字。删掉的是整块时，删除 widget 里按原文显示该块。
- 探针结论（tasks 1.1）：**不共存，只用 `Chunk.build`（内部即 `presentableDiff`）自出装饰**。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/probe/`（`before.png` / `after.png` / `result.json`）：
  - 表格：`unifiedMergeView` 的删除 widget 落在表格的 BlockWrapper 里，旧行 `| 甲 | 乙 |` 与被删的图片引用挤成表格 grid 的一列，整块渲染被拆散。
  - 它给改动行加的 `cm-changedLine` 伸进表格行与公式块后的空行，底色盖住渲染块的一部分。
  - frontmatter、公式块、mermaid 本身照常渲染；光标逐行下移能穿过，无报错。
- 实现：`src/change-marks.ts` 的 StateField 持有基准与差异块。删除行用块级 widget 插在对应行首；新加行用 `Decoration.line` 打类名、底色画在 CM 的底层 layer 上（给行盒直接上背景会盖住 drawSelection 画在负 z 层的选区）。表格 / 代码块 / HTML 块（`OPAQUE_BLOCK_NODES`）、多行公式块、frontmatter 按整块标记：整块底色，不插 widget、不逐字。
- 有标记时只读：三个 `Prec.highest` facet（editable / readOnly / aria-readonly）在基准在场时贡献值，事务层 `changeFilter` 用同一判据（`src/change-filter.ts` 的 `allowMarkedChange`）。基准清除后 facet 不再贡献，会话原本的可编辑性恢复，不需要重配 Compartment。

## 5. 改动条、跳转与命令

- 改动条在 pane 顶部，正文之上，随正文滚动时保持可见（实现为 CM 顶部 panel，在滚动区之外）。它不是提示条堆叠（`ui-design-system`
  「提示条的纵向堆叠」）里的一员，也不计入瞬态上限。
- 「上一处 / 下一处」：把光标和视口移到相邻一处改动，循环；被跳到的那处画一圈 2px `--accent` 焦点框（约 0.3s 过渡）。
- 命令 id：`document.change-prev`、`document.change-next`、`document.changes-seen`，作用域 `global`，
  进 `KEYLESS_COMMAND_IDS`（proposal P2）；无标记时三条都是空动作。
- 焦点：点按钮后焦点回到编辑器。改动条 `role="status"`，读屏念出「N 处改动」。

## 6. 标签上的空心圈

- 条件：该标签不是所在 pane 的前台，且在它上次成为前台之后有过新的外部改动重载。
- 切到该标签：圈消失。正文标记仍在，直到「看过了」。
- 干净的标签才会自动重载，所以圈与 dirty 点当前互斥；圈可与 pin 图标并存。
- 读屏名加「（有未看的改动）」；悬停提示同。

## 7. 视觉保真

原型：`design/prototypes/external-change-diff-jan01.html`（方案 A；控制面板可切方案、时间线、主题）。
Alex 2027-01-01 选定方案 A，并要求改进 eink；第二版 eink 经 Alex 认可。截图（git 外）：
`/Users/boxcounter/Code/Boxcounter/lumir/.local/design/external-change-diff-jan01/a-s1-v2.png`、
`a-s1-dark-v2.png`、`a-s1-eink-v2.png`。验收按观感一致，并排截图对照，不追求逐像素。

### 7.1 改动条

- 高 38px；左内边距 16、右 12；底色 `--accent-tint`，下边框 1px `--border`；eink 下底白、下边框 1.4px 黑。
- 左：「N 处改动」用 `--fw-semibold`、`--text`；后接「 · 对比的是你上次看到的那一版」用 `--text-2`；字号 `--fs-ui-s`。
- 右：三个按钮，高 24、左右内边距 9、圆角 `--r5`、字号 `--fs-meta`、间距 6。
  「上一处」「下一处」：底 `--content-bg`、边框 `--border`、hover `--sel`；「看过了」：`--accent-fill` 底、`--accent-fill-text` 字。

### 7.2 正文标记（浅色 / 深色）

- 标记行左右各外扩 8px，圆角 `--r4`，不改行高、不改折行。
- 新加的行：底色 `--ok-tint`；行内改动的字：新 token `--diff-ins-strong`（浅色 `#c9e4d2`、深色 `rgba(124,192,147,0.26)`），圆角 2px。
- 删掉的行：底色 `--danger-tint`，字色 `--text-2`，删除线颜色取 `--danger` 的 70%；行内改动的字：新 token
  `--diff-del-strong`（浅色 `#f0cdc9`、深色 `rgba(224,138,128,0.24)`）。
- 两档新 token 的数值从原型的 `color-mix` 折算成定值（`src/style.css` 现在不用 `color-mix`），登记进
  `docs/specs/design-tokens-v1.md`。
- 跳转焦点：2px `--accent` 外框，外偏移 3px，圆角 `--r5`。

### 7.3 正文标记（eink）

四条线索，任一条单独看都能分出新旧：

| 线索 | 新加的 | 删掉的 |
|---|---|---|
| 行首符号（文本左侧 22px） | `+`，粗，黑 | `−`，常规，`#6e6e6e` |
| 左边线 | 4px 实线，黑 | 2px 虚线（4 实 3 空），`#6e6e6e` |
| 字色 | 黑 | `#6e6e6e`，整行 1px 删除线 |
| 行内改动的字 | 加粗 + 2.5px 黑下划线（偏移 4px） | 2.5px 黑删除线 |

- eink 下无底色、无圆角；左边线用 inset 阴影或背景画出，MUST NOT 推动文字位置。

### 7.4 标签与 modeline

- 空心圈：8×8，1.5px `--accent` 描边，透明填充，排在文件名之前（pin 图标之后）；eink 下为黑描边。
  线宽由原型的 1.6px 改为 1.5px：`docs/specs/design-tokens-v1.md` 的 eink 规则⑧ 把 1.4 / 1.6px 这类亚像素线宽留给 eink 强调档，非 eink 主题不得声明（restyle-eink 场景机器判定）；1.5px 在 2x 屏上恰是 3 个设备像素，观感与 1.6px 无差。描边用 inset 阴影画，不占布局。
- 与 dirty 实心点（6×6 `--pending`）形状不同，不靠颜色区分。
- modeline 右段：「N 处改动」，字色 `--accent`，排在模式名之前。

## 8. 受影响的实现面

- `src/save-controller.ts`：重载前取基准、后台标签圈状态。
- `src/editor.ts`：有标记时的只读（Compartment + 事务层兜底）与首次编辑提示。
- 编辑器装饰：新模块（暂定 `src/change-marks.ts`），md 与 code 模式共用；不改 `src/preview/**` 既有渲染语义。
- 标签条 `src/tabs.ts` + `src/style.css`：圈节点与 min-width。
- 命令表 `src/keys.ts`、文案表 `src/copy-data.ts` 与 `文案-Copy.md`、键位面板。
- 依赖：`package.json` 加 `@codemirror/merge`。

## 9. 备选方案

| 方案 | 结论 | 理由 |
|---|---|---|
| B 单独对比视图 | 否决（Alex 选 A） | 要离开正文，不是「接着读」 |
| C 只标位置 | 否决（Alex 选 A） | 看不到删了什么 |
| 用 git 比 | 否决 | 有的 vault 没有 git；且比的是「上次提交」不是「你看到的」 |
| 基准存盘 | 否决 | Lumir 关着时的改动不在范围内 |
