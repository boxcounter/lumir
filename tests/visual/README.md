# 视觉回归门禁（tests/visual）

ADR 0001 第 5 条「极致美」的工程兜底（ADR 0004 M0 deliverable）。
门禁只守「不丑」——布局、配色、间距不回归即拒合；「美不美」的裁决权始终在 Alex 人肉，
门禁失败时若变化是有意的，更新基线即可通过（见「更新基线」）。

## 选型与 trade-off

**选中方案**：Playwright（chromium headless shell）截图 `vite build` 产物的 webview 内容，
与入库基线做像素对比。容差集中在 `playwright.config.ts` 的 `tolerance`，单场景可在断言上覆盖。

**为什么不是 Tauri 整窗截图**（本地实测后放弃）：

- 整窗截图（`screencapture` 或 tauri-driver WebDriver）依赖 CI runner 的 GUI session 与窗口查找，
  失败模式多、排障成本高；
- 截图包含 OS 渲染的标题栏与窗口装饰，runner 的 macOS 版本 / 缩放差异会引入与产品无关的噪音；
- 需要先完整 `cargo build`（首次 10 分钟级），门禁反馈慢；
- 门禁目标是布局 / 配色 / 间距，全部在 webview 内容内，整窗截图对这些目标没有增量。

**代价**：不覆盖原生窗口装饰（标题栏等）与 Tauri 壳层的视觉行为。
触发重评的信号：引入自定义 titlebar、窗口级透明度 / 圆角、或多窗口布局——届时补一个 macOS 整窗截图场景。

**其他已知口径**：chromium headless shell 强制 deviceScaleFactor=1，基线为 1200x800 CSS 像素
（viewport 与 `src-tauri/tauri.conf.json` 窗口尺寸一致）；残余抖动由容差吸收。
CSS 动画（CodeMirror 光标闪烁）在截图时冻结，保证逐帧确定性。

## 本地与 CI 的渲染口径：不是「一致」，是分工

**整页 / 元素像素对比只在本地跑。**（M173，2026-09-18 Alex 裁决）2026-12-15 起（[ADR 0014](../../docs/adr/0014-ci-slimming.md)，现由 [ADR 0017](../../docs/adr/0017-ci-observation.md) 承接）CI 的 `visual.yml` 连结构 / 计算属性断言也不再跑，不跑任何 Playwright 场景，结构与像素都归本地 `scripts/gate.sh visual`；下文凡写「CI 跑结构断言」处均为 ADR 0014 之前的历史口径，保留作像素分工的实证来历。

这条口径来自一次实证：CI runner 与本地**渲染不等价**，整页像素在两套环境下没有可比性。

- CI 比对的对象与入库基线**逐字节相同**（40 张 `*-expected.png` 的 sha256 40/40 全同），
  排除「拿错基线 / 基线被改坏」；
- 差异只落在字形栅格层：CJK 与拉丁混排行被撑宽约 2.5%、纯色区与字形身份零差异、
  同一 run 的首跑与重试像素数逐位相同（确定性差异，不是抖动）；
- 两侧浏览器构建**相同**：`@playwright/test` 1.62.1 → chromium **v1234**
  （Chrome for Testing 151.0.7922.34），CI 用 `--frozen-lockfile`、本地同样冻结安装，指向同一构建。
  M173 用这套工具链在本地跑全量：**254 条全绿**，而同一批基线在 CI 红 20 条。所以差异在 runner
  侧的系统字体 / 渲染链，不在浏览器版本——结论是不修基线，改口径。

落地：

- `package.json` 把 `@playwright/test` 钉成**精确版本**（`1.62.1`，不是 caret），浏览器构建随之钉死；
- `scripts/visual/browser-build.sh` 把 playwright 版本、它要的 chromium revision、本机缓存里
  **实际存在**的构建打进日志；本地 `scripts/visual/run.sh` 与 CI 调同一份脚本，两侧日志逐行可对照；
- （历史，ADR 0014 前）CI 曾置 `LUMIR_VISUAL_STRUCTURAL=1`：22 处像素断言不执行，只留 `[pixel-skip]` 日志与
  `pixel-skip` annotation（跳过留痕，不是静默通过），结构 / 计算属性断言照跑；
- （历史）`visual.yml` 的 runner 曾钉 `macos-26`——原 `macos-latest` 会静默换代，渲染环境随之漂移；ADR 0014 起 CI 不跑浏览器，runner 改为 `ubuntu-latest`；
- （历史，ADR 0014 前）同口径再收一条（M176）：`scenes/lists.spec.ts` 的「100k 密集项完整回调预算与最终标记」在 CI 上
  `test.skip(!!process.env.CI)`——CI runner 渲染不动 100k 密集列表，属环境能力问题（该测试首次进 CI 的
  run `34689964849` 即 20.4s 超时失败，此后在 CI 从未绿过），不是回归。本地不受影响：`scripts/gate.sh visual`
  的默认全量模式照跑它（本地约 21s），单跑这一条用 `scripts/visual/run.sh --grep 100k密集项`；
  本地结构模式也照跑（`LUMIR_VISUAL_STRUCTURAL` 只关像素断言）。**2027-01-01 起该用例已不在视觉档**：低负载下
  单跑就要 28.5–29.1s、贴着 30s 超时，Alex 裁决「挪到性能档」，判据不变，现为 `scripts/gate.sh all` 的
  `perf-dense-list`（端点 `tests/visual/perf/dense-list-callbacks.spec.ts`，口径见
  [perf-measurement 第 6 节](../../docs/specs/perf-measurement.md)）。

**代价**：CI 绿不代表像素层没回归（ADR 0014 起也不代表结构断言没回归）。动了视觉相关代码（`src/style.css`、`src/preview/**`、
场景本身）必须本地跑 `scripts/visual/run.sh` 或 `scripts/gate.sh visual`——
「删左栏 UI」一级的变化只有本地看得见。

**证据锚点**：CI 现场 run `35295440948`（`gh run view 35295440948 --log-failed`，20 条像素基线红）；
本机另有完整排查报告 `.tower/comms/inbox/20260918-worker-ci-diagnosis-*.md`
（`.tower/` 不入 git，这条指针仅本机可查）。

### 指针选中（拖选）的口径：端点由文本几何给出，能力差异用通道探针留痕

拖选是**与 runner 渲染能力相关**的判据，与整页像素同一根源：CI runner 与本地字形栅格不等价
（见上节），而拖选能否延伸对命中点极其敏感——同一页面同一行，命中点差 1–8px 就能从「逐字延伸」
翻成「每次 mousemove 重新落锚点、永不延伸」（M720 实测，§2.3）。据此定三条口径：

1. **端点 MUST 由文本几何给出**，不得用元素边框盒 + 像素偏移常量。取法是首 / 末 cell 内
   **非空文本节点**的 `Range.getClientRects()`（宽 ≥ 4 的盒，滤掉折叠空白的零宽盒）取首 / 末个
   字形盒的中心点（`scenes/m642-overlay-select-all.spec.ts` 的 `textDragPoints`）。同类先例：
   `scenes/m687-semantic-selection.spec.ts` 用 `coordsAtPos` 取渲染态文字端点。边框盒 + 常量偏移
   把判据押在 runner 的度量上，度量一变就翻转——这是 m642 在 master 上持续红的成因，不是产品回归。
   依据与实测现场：M720 调查报告 `.local/reports/visual-drag-ci-oct24/README.md`（`.local/` 不入
   git，本机可查）。
2. **产品自有不变量 MUST 与拖选同一手势内断言**（通道无关、确定性）：拖选路径上的 `mousedown`
   在 window 冒泡段的 `defaultPrevented === false`（应用没拦）、`selectstart` 至少 1 次（引擎接住
   了手势、快照可选）、两个端点的 `elementFromPoint` 都属于 `.lumir-table-fs-snapshot`（端点没有
   落到遮罩外）、拖选之后遮罩仍在场。「产品被改坏」必有一条红：快照 `user-select: none` → selectstart 0；
   面板 capture 阶段 `preventDefault` → mousedown prevented；点穿遮罩 → 遮罩关闭。M720 的 CI 失败
   签名（选区不延伸）下这几条全部成立，所以它们能把「引擎不延伸」与「产品坏了」在报告里分开。
3. **通道探针放在产品拖选之后，且不可用时不 skip**：遮罩是整窗覆盖层，任何点在外面的手势都会让
   它失焦关闭，探针先跑就把产品现场点没了。产品拖选之后在 `.modeline-meta`（状态栏右段的行数读数，非可编辑
   文本）上做同型拖选：能建立选区 → 通道可用，照旧断言产品选区非空且跨 cell（最强判据）；得到
   空选区 → 不退化为 skip，先把「不可用」钉成可复核读数（对照面收到 mousedown、未被
   `defaultPrevented`、selectstart 已触发——三条不满足说明对照面本身不可选，那是判据坏了，照红），
   再打 `pointer-selection-channel: unavailable` annotation 与一行日志。CI 口径即「产品不变量 +
   通道探针留痕」，最强判据只在通道可用时执行；报告里的取值必须与该 run 的实际行为一致
   （有选区却标 unavailable 视为 bug）。**不得**用 skip、放宽断言或抬容差换绿。

真机（WKWebView）的拖选另有判据通道（M650 的 `.local/probes/` 探针；验收场景 227 明确把
「拖选看得见选中带」排除在套件通道之外），本目录的场景只覆盖引擎层。

### 页面 target 死亡（CDP `session closed`）的口径：通道问题不进产品判据

**症状**：某个断言上红，错误是
`Protocol error (Runtime.callFunctionOn): Internal server error, session closed.`，
`Received: undefined`，且用例总耗时只有 0.3–0.7s（不是 5s 断言窗口被耗尽）。含义是**浏览器把这个
页面 target 收掉了**，断言从来没有比出差异——它与「产品判据不成立」是两个不同的失败。

**排查结论**（M793，2026-10-28）：不是「外部应用被真的打开、把页面顶掉」。

- chromium 里没有 Tauri 后端，`link_open_path` / `open_external_url` 全由 `scenes/tauri-stub.ts`
  路由——只记账、直接 resolve，落不到宿主 `open`；
- `src/` 里没有 `window.open` / `location.href =` / `location.assign`，产品侧没有把页面导航或弹窗
  顶掉的能力；
- 现场里排在被红的那条断言**之前**的产品证据全部已成立（`openedPaths` 命中目标、
  `openedUrls` / `noteResolves` 读到空数组）——产品行为是对的，之后页面才消失。

**它是长期 flake，不是本文件独有的偶发**（统计取自 ADR 0014 前 CI 仍跑场景时的记录）：近 40 次远端 visual run 里 14 次出现同一签名，
逐个核对过的受害用例全部落在 `scenes/render-link.spec.ts` 的 `:195` 与 `:512`（同一用例内的
致命断言位置还会漂，例如 `:195` 有时死在 `.cm-lp-frontmatter` 的计数上）；这 14 次里有 9 次
该 run 仍然全绿——CI 的 `retries: 1` 把这一次救了回来。本机完整 gate visual 的日志里同样出现过
（`.local/probes/test-health-2026-10-26-gate-visual.log`、
`.local/probes/m687-semantic-release-snap/gate-visual-1.log`）。所以「本地全绿」不构成反证：
单跑该 spec 360 次（`--repeat-each=20`）与全量 879 条各一次都复现不出来，同一次全量跑里
浏览器 RSS 稳定在 200–560 MB（无单调增长）。**根因未坐实**（浏览器为何收掉 target），
这里处理的是它的**判据归属**，不是假装它不存在。

**口径**：通道死亡 = 传输层签名（`session closed` / `Target … has been closed` / `Target crashed` /
`browser has been disconnected`），与产品断言失败互斥（产品断言产不出这些文本）。据此：

1. 页面场景统一经 `guardPageChannel`（`scenes/tauri-stub.ts` 末节）跑，写法是
   `pageTest("<标题>", async (page) => { … })`。命中通道死亡时**换一个新页面把整个场景重跑**
   （缺省 3 次尝试），每次死亡打一行 `[visual] 页面通道死亡（第 N 次尝试）…` 并落
   `page-channel-death` annotation；重试成功落 `page-channel-retried`。报告里出现这两条
   annotation 时，读法是「通道死了几次」，不是「产品回归」。
2. **产品断言失败 / 场景自身 throw 一律不重跑**，原错误原样上报（`scenes/render-link.spec.ts`
   末尾有三条确定性回归钉住这两条分支）。重跑不削弱判据：每次尝试都跑完整场景与全部产品
   断言，产品真坏了必然照样红。
3. 报告定位：`pageTest` 注册的用例共用注册行位置（Playwright 按声明栈取 `file:line`），
   在列表 / HTML 报告里按 **标题** 定位，不要再按 `render-link.spec.ts:<行号>` 引用这些用例。
4. 别的 spec 出现同一签名时照此采用（把 `test(` 换成 `pageTest(`），不要靠 skip、放宽断言或
   抬容差换绿；若 `page-channel-death` 密度上升，按通道问题排查（同一次 run 里连续命中说明
   机器侧状态没恢复，那一次不算产品 FAIL，也不该用 rerun 掩盖）。

### Unicode / 选区 / 剪贴板对抗场景（M843，字素删除由 M860 收敛）

文件：`scenes/text-clipboard-adversarial.spec.ts`（真浏览器）、`../unit/text-unicode-adversarial.test.ts`
（Node 合同层）。两层共用同一套期望来源：`../unit/editing-oracle-model.ts`（独立模型，不 import
生产期望），生产面只当适配器。

判据面（合同）：

- **字素删除**：正文 ⌃H / ⌃D 与**两编辑面的无修饰物理 Backspace**（M860，change
  `unify-grapheme-backspace-nov19`）对 10 类簇一次删完整字素簇（普通 ASCII、ZWJ 家庭、国旗、
  肤色、职业 ZWJ、组合重音、变体选择符、代理对、阿拉伯文附标、希伯来文附标），caret 落删除
  起点、一次 undo 复原；md 与 code 两种正文模式同判。修饰键变体（⌥⌫ 词删除 / ⌘⌫ 行删除）以
  不同 `inputType` 到达，保持既有路径；IME 组合期、只读会话与非空选区不接管。forward Delete
  不在接管面内（两引擎原生已按字素簇）。
- **选区替换**：粘贴替换 `[from,to)` 恰好一次、caret 落在 `from+insert.length`；反向选区、
  跨行选区、跨 live preview replace 装饰（列表 marker / wikilink / 行内公式 / 粗体）与折叠
  caret 同权；替换结果必须等于源码区间替换，渲染字形不得进入源码。
- **剪贴板优先级**：正文 image 文件项 > `text/plain`（其次 `text/uri-list`；不解析 HTML）；composer
  image 文件项 > `text/plain`（其余一律 `preventDefault`，不消费）；非图片文件项不抢文本；
  drop 正文支持文本与文本文件、图片文件被 CM 的二进制过滤挡掉，composer drop 只取 `text/plain`。
  **无可插入文本的粘贴**（HTML-only / `text/markdown`-only / 只有文件项 / 空 `text/plain`）是**严格空操作**：
  doc / 选区 / 撤销栈 / dirty 全不变，折叠 caret 与正 / 反向非空选区同权；code 模式同一判据，
  只读会话不被拦截（M859，change `fix-html-only-paste-selection-nov19`）。
- **Markdown / HTML**：Markdown 源码放在 `text/plain` 里，正文与 composer 都按**纯文本逐字节
  消费**（替换选区 / 落在拖放点，不解析 Markdown）；`text/markdown` 显式 MIME（无 text/plain）
  在正文 caret、composer、两面的 drop 都是安全 no-op，正文非空选区同样是严格空操作（M859 把
  M843 的 expected failure 转正）。`text/html`-only 的 drop 在合成事件下双面 no-op、plain 优先；
  合成 DragEvent 只覆盖产品 JS 处理器，浏览器原生 drag-drop 默认动作不在本通道；`text/html`-only
  的 paste 与 `text/markdown`-only 同判（严格空操作）。
- **组合中粘贴**：组合文本恰好提交一次、粘贴恰好追加一次，二者各自是一个撤销步；composer 不触发发送。
- **历史粒度**：`input.paste` 不参与 CM 的聚簇（只 `input.type` / `delete` 参与），每次粘贴天然
  一个撤销步；固定 seed 随机序列每拍用 620ms 屏障隔离历史事件，并带操作直方图（每类操作数 > 0、
  真实改文档的 paste/undo > 0，禁止空转）。**快速无屏障段**单独存在：A. 非相邻编辑的真实
  键入 / Backspace / Delete / undo / redo 固定序列，逐步精确到 doc + caret（变更不相邻 ⇒ 历史
  不聚簇，与两拍间隔无关）；B. 相邻快速键入 + 删除后，undo/redo 只能落在独立模型枚举的可达
  状态集，并精确断言撤到底 / 重做到顶。两段都没有 `waitForTimeout(≥500ms)`；`expect.poll` 只等
  DOM observer 微任务落地。

**合成剪贴板纪律**：一律 `new DataTransfer()` + `new ClipboardEvent("paste", { clipboardData })` /
`new DragEvent("drop", …)`，不读不写系统剪贴板；图片字节是 69 字节合成 1×1 PNG 魔数。正文图片
落盘的 `fs_write_attachment` 用 `addInitScript` 包 `__TAURI_INTERNALS__.invoke`（必须排在
`stubTauri` 之后），composer 走 `harness_write_image` 既有桩。

**物理 Backspace 的期望来源（M860）**：两层不再按引擎 / 码点分档，一律断言「首拍 = 整簇、
caret 落删除起点、一次 undo 复原」。浏览器原生粒度曾是引擎行为（2026-11-19 实测：chromium
对组合标记与 RTL 附标逐码点、webkit 对 RTL 附标逐码点），M860 的双引擎 `beforeinput` 闸门
（`src/editor.ts` 的 `absorbGraphemeBackspace` / `src/harness-composer.ts` 的
`absorbComposerGraphemeBackspace`，步长核同为 `quote-card.clusterBackward`）把两面收敛到
⌃H / ⌃D 的同一份口径，因此引擎升级不再让这两张表变红。

已知产品边界：无。M843 登记的两条 finding（composer ⌃H 只退 CM 簇后缀、原生 Backspace 按码点退）
已由 M860 修好，表项随实现收敛为统一整簇；HTML-only / `text/markdown`-only + 非空选区的删除缺口
已由 M859（change `fix-html-only-paste-selection-nov19`）修好，转为第十二节的**严格空操作**合同
（四类剪贴板 × 折叠 / 正向 / 反向选区，含 code 与只读路径），原来的 `test.fail` 已删除。

**IME**：组合中粘贴用 CDP `Input.imeSetComposition`（真引擎事件序），场景在 WebKit 项目内
`test.skip`；WebKit 的原生 IME 事件序归 `scripts/acceptance` 真机场景，不用合成事件冒充。

单跑（先 `pnpm build`，端口与主会话隔离）：

```bash
LUMIR_VISUAL_PORT=4388 pnpm --dir tests/visual exec playwright test \
  scenes/text-clipboard-adversarial.spec.ts --project=chromium
LUMIR_VISUAL_PORT=4388 pnpm --dir tests/visual exec playwright test \
  scenes/text-clipboard-adversarial.spec.ts --project=webkit-realua
```

## 目录结构

```
tests/visual/
  playwright.config.ts         # 容差、viewport、webServer（vite preview）、像素开关集中配置
  scenes/                      # 每个 .spec.ts 是一组场景
  scenes/expect-screenshot.ts  # 像素断言的唯一入口（LUMIR_VISUAL_STRUCTURAL=1 时跳过）
  baselines/                   # 入库的基线截图（Playwright snapshot 目录）
  isolation.test.mjs           # 套件隔离断言（2 用例 / 7 条：run 目录隔离、证据脱敏与 fail-closed、symlink 拒绝；纯 node:test，CI 与 gate.sh visual 层都会跑）
  package.json                 # 自包含子项目：独立于根 workspace（--ignore-workspace）
scripts/visual/run.sh          # 本地一键：构建 → 装依赖 → 对比（--update / --update-all / --stale-check）
scripts/visual/run.test.mjs    # run.sh 参数处理与 stale-report 自测（node --test，gate.sh quick 挂载）
scripts/visual/stale-report.mjs # --stale-check 的 JSON 报告整理器（列出命中的入库基线）
scripts/visual/browser-build.sh # 浏览器构建自证（本地与 CI 共用同一份）
```

## 运行

```bash
scripts/visual/run.sh            # 本地全量（含整页像素）；CI 不跑 Playwright 场景（ADR 0014）
# 或分步：
pnpm build
pnpm --dir tests/visual install --ignore-workspace --frozen-lockfile
pnpm --dir tests/visual exec playwright install chromium   # 首次
bash scripts/visual/browser-build.sh                       # 本次用的哪套浏览器，进日志
pnpm --dir tests/visual test
```

**手动单跑 spec（`pnpm --dir tests/visual test`）前必须先 `pnpm build`**：webServer 是 `vite preview`，
服务的是 dist 构建产物而不是 src 编译结果——改了 `src/` 不重建则改动不生效，反向验证会假绿。
`pnpm --dir tests/visual run update-baselines` 同样绕过构建防线。更新用 `scripts/visual/run.sh`，权限和顺序见[新增场景](#新增场景)。

**手动路径不受「缺省不写基线」的防线覆盖**：`pnpm --dir tests/visual test`（以及任何裸
`playwright test`）不经 `scripts/visual/run.sh`，不会钉 `--update-snapshots=none`——缺基线时
Playwright 默认 `missing` 会把实际截图写成新基线文件，随后一次 `git add -A` 就可能把未经裁决的
基线带进提交。要跑比对请用 `scripts/visual/run.sh`（口径见「更新基线」节）。

失败时 diff 制品在 `tests/visual/test-results/`（actual / expected / diff 三张图；`run.sh` 按跑道分
`test-results/parallel/` 与 `test-results/serial/` 两个子目录），只在本地生成，CI 不再跑场景、不上传。

只要结构断言、跳过像素（本地快速模式，也是 ADR 0014 前 CI 的口径）用同一开关：

```bash
LUMIR_VISUAL_STRUCTURAL=1 LUMIR_VISUAL_PORT=4273 scripts/visual/run.sh
```

### 跑道：parallel 段 + serial 段

`scripts/visual/run.sh`（以及调用它的 `scripts/gate.sh visual`）把整库拆成两段**先后**执行：

- **parallel 段**：不读像素和墙钟的场景默认按文件并行。仅[表格选区绘制属性组](scenes/table-selection-shape-dec10.spec.ts)
  在此段按独立样本并行；其他组和手动单跑仍按文件内声明顺序。共用 `LUMIR_VISUAL_WORKERS` 上限，缺省为核数的一半。
- **serial 段**：判据读像素或墙钟的 spec 文件，workers 1，在 parallel 段跑完后单独执行。机器上此时只有
  这一个浏览器，像素判据与墙钟判据所处的环境与改动前的整库串行相同。收录规则（`playwright.config.ts`
  跑道注释处为准）：spec 正文有 `.screenshot(` 或 `toHaveScreenshot(`（自己解码截图像素的也算）；
  或 import 了正文含这两种调用的 scenes 辅助模块（`expect-screenshot.ts` 等）；或列在
  `SERIAL_TIMING_SPECS`。

两段都跑完才合并退出码：parallel 段红不会跳过 serial 段。两段的 JSON 报告由
`scripts/visual/merge-reports.mjs` 合成一份，`gate.sh` 的 IME settle 复核照旧只读一份报告。
`LUMIR_VISUAL_LANES=0` 回到整库单次串行（做对照读数时用）；CI 的 `visual.yml` 自 ADR 0014 起不跑
Playwright 场景，跑道只在本地生效。

分道判据只读源码：新增截图 / 像素断言的文件自动进 serial 段，不需要登记。两段合计零用例（过滤器
写错、文件改名）退出码 3：单段允许零用例，合并报告时再核对总数。`SERIAL_TIMING_SPECS` 只收
**判据本身是墙钟或负载读数**的文件（例：`editing-oracle.spec.ts` 的 settle < 60ms 断言）。用例在
parallel 段里因为「等固定时长」「读两次相同即稳定」而偶发红，应改成等明确的状态，不靠挪进
serial 段掩盖。

并行负载对判据的另一个影响方向是**变弱**而不是变红：「`waitForTimeout(n)` 之后断言某事没有发生」
这类用例，在慢机器上 n 毫秒内本来就可能什么都没来得及发生，于是缺陷在也照样绿。新写这类断言时
要配一条正向对照（同一等待窗口内，触发条件成立时该事确实发生），或改成等一个明确的「已处理完」
状态再断言。

多 worktree 并行跑场景时默认端口 4173 会撞车（`reuseExistingServer` 可能错用别的
worktree 的 dist）：用 `LUMIR_VISUAL_PORT=<端口>` 指定独立端口隔离，例如
`LUMIR_VISUAL_PORT=4273 pnpm --dir tests/visual test`。

## 浏览器启动口径与 Chromium 隔离

视觉门禁与临时探针只用合成 fixture，**不需要真实浏览器的登录态、Cookie 或 Keychain**。
启动方式按优先级分两档（本节即 Chromium 隔离口径本体；安全底线摘要见 `AGENTS.md`）。

### 首选：Playwright 默认 launcher

`scripts/visual/run.sh` / `pnpm --dir tests/visual test` 走 Playwright 自带的 chromium 启动器，
隔离已经内置：

- 没有显式 `userDataDir` 时，每次 launch 在 `os.tmpdir()` 下 `mkdtemp` 一次性 profile
  （`playwright_<browser>dev_profile-*`），不读用户浏览器的 profile / Cookie；
- 默认参数表带 `--use-mock-keychain` 与 `--password-store=basic`，不向系统钥匙串取密钥。

证据（本仓安装的 playwright-core 1.62.1，可复跑）：
`rg -n 'use-mock-keychain|password-store' tests/visual/node_modules/.pnpm/playwright-core@1.62.1/node_modules/playwright-core/lib/`
命中 `chromiumSwitches` 默认参数表；临时 profile 的创建点在同包 `coreBundle.js` 的
`playwright_${name}dev_profile-` 处。

临时探针也优先走这条：脚本里 `chromium.launch()`（示例 `scripts/visual/table-probe72/matrix.mjs`）
即继承上述默认参数。**没有明确理由不要自己拼 Chrome 命令行。**

### 直接启动 Chrome：三项隔离硬要求

只有 Playwright 起不来的场景（需要特定 Chrome 二进制、独立 CDP 注入等）才直接起进程。此时：

| 要求 | 作用 |
|---|---|
| 独立临时 `--user-data-dir`（`mkdtemp`，用后删除） | 不碰真实 profile / Cookie / 扩展 / 登录态 |
| `--use-mock-keychain` | macOS 上让 Chromium 用 mock keychain 代替登录钥匙串；上游 `os_crypt_switches.h` 的注释即写明这是测试用途、「prevents blocking dialogs from causing timeouts」 |
| `--password-store=basic` | 密码库走 basic 实现（Linux/freedesktop 路径），不从系统密钥服务取密钥；对齐 Playwright 默认参数 |

最低形态：

```bash
CHROME="${CHROME_PATH:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE=$(mktemp -d /tmp/lumir-probe.XXXXXX)
"$CHROME" --headless=new --no-first-run --disable-extensions \
  --user-data-dir="$PROFILE" --use-mock-keychain --password-store=basic \
  about:blank
# 退出后删掉 $PROFILE
```

`$CHROME_PATH` 可换成 Playwright 缓存里的 `Google Chrome for Testing` 或其他构建。
禁止指向用户默认 profile（如 `~/Library/Application Support/Google/Chrome`）、
复用已登录的浏览器实例、把真实站点登录态复制进测试 profile。

macOS 上真正拦住 Safe Storage 弹窗的是 `--use-mock-keychain`（Apple-only switch）；
`--password-store=basic` 在这条路径上不生效。两项都带是为了与 Playwright 默认一致、
同一行命令跨平台可用——不是「两项各自都必不可少」。

### 授权框归因与处置

**症状**：启动瞬间弹出 macOS 凭据框，标题形如 `Chromium Safe Storage` / `Chrome Safe Storage`。

**归因**：Chromium 要给 profile 里的 Cookie / 密码库派生加密密钥，于是向登录钥匙串读取同名的
通用密码（上游 `keychain_password_mac.mm` 的默认 service name：品牌版 `Chrome Safe Storage`，
非品牌版 `Chromium Safe Storage`）。这是**启动参数缺隔离项**的信号，不是产品的安全闸，
也不是「必须先授权才能跑测试」的环境前提。M699 现场即：直接启动的 `Google Chrome for Testing`
（临时 profile）缺 `--use-mock-keychain --password-store=basic`；Playwright 标准进程不弹。

**处置**（顺序固定）：

1. **Deny / 取消**授权框。测试只用合成数据，不需要真实 Keychain；拒绝授权不是跳过产品安全校验——
   真实凭据本就不该进测试进程，授予才是越界。
2. 结束该探针进程，补齐上面三项后重启。
3. **不得**输入登录密码，**不得**点「始终允许」。弹窗出现即判定启动配置错误，不是可继续的提示。
4. 无人值守时直接 kill 进程、修参数重跑，不要等人工授权。

## Guards：每个 spec 声明它守的合同

`scenes/` 下每个 `*.spec.ts` 在文件前 60 行内（惯例：紧跟 import 块）写一行或多行
`// Guards: <引用>`，声明这个文件的断言守的是哪条合同。引用形态与解析规则：

| 写法 | 必须能解析到 |
|---|---|
| `openspec:<capability>/<Requirement 标题>` | `openspec/specs/<cap>/spec.md`（或进行中 change 的 delta spec）里标题全等的 `### Requirement:` |
| `docs/specs/<文件>.md#<标题或编号>` | 该文件里的一个 Markdown 标题（全等，或以该编号开头，如 `#L1`） |
| `review:<条目标题>` | `REVIEW.md` 里的 `**N. <条目标题>**` |
| `adr:<四位编号>` | `docs/adr/<编号>-*.md` |
| `unmapped:<原因>` | 不解析；原因必填。用于「行为在测、合同没写」或「只守已退役行为」 |

检查实现是 `scripts/visual/guards-check.mjs`，挂在 `scripts/docs-check.sh`（因此 `scripts/gate.sh quick`
与 CI 的 `docs-check.yml` 都跑它）：缺声明或引用解析不到即判红。合同在 openspec / docs 侧被改名或删除时，
引用它的 spec 当场变红——必须在同一个 change 里改引用或按下一节退役该 spec。
`node scripts/visual/guards-check.mjs --list` 打印每个 spec 的引用，是「某条需求由哪些文件守」的反查入口
（`grep` 需求标题即可）。

挑引用的口径：写断言**实际判定的**行为所属的需求，不写产生这个文件的 mission；优先 living spec，
其次 `docs/specs` 专项条款与 ADR；`review:` 只用于主要用来守某条踩坑条目的文件。找不到就如实写
`unmapped:`，不要硬凑一个只沾边的需求。引用宁少勿滥：只列断言真正判定的条款；一个文件需要列出
六条以上时，通常说明它跨了太多合同，按「退役与合并」第 3 条考虑拆分。

## 退役与合并

套件只增不减是这里规模问题的根因（`.local/reviews/visual-suite-audit-dec14/report.md`：历史上新增
223 个 spec、只删过 3 个）。以下规则给存量一个出口：

1. **合同没了，用例跟着处理。** Guards 引用解析不到时（需求被删 / 改名），在同一个 change 里二选一：
   改成新的引用，或删除只守旧合同的用例。由 `guards-check` 机器强制。
2. **`unmapped` 不长期挂着。** 每个 `unmapped` 文件在下一次审视时二选一：行为仍是产品行为 → 把合同
   写进 living spec（走 OpenSpec change），之后改成 `openspec:` 引用；行为已退役或只是早期冒烟 → 删除。
3. **新增先找家。** 新用例先用 `--list` 找守同一需求的现有文件，能并入就并入；新建文件时在文件头写一句
   为什么不并入（例如需要独立 fixture、独立 project 或独立跑道）。
4. **不需要浏览器的判据下放。** 纯逻辑（分类矩阵、边界规则、列位计算）的用例改到 `tests/unit`，
   浏览器层只留需要真实引擎的部分（键入、IME、滚动、布局几何、焦点）。
5. **删除的举证。** 删除一个用例前写明：它守的合同在哪里仍有判据（另一个 spec / 单测 / 验收场景），
   或该合同已退役的出处。没有举证不删。

**审视节奏：** 每次发布版本前跑一次 `guards-check --list`，按上面第 2、4 条出处置清单，随发布批次处理。

## 新增场景

1. 在 `scenes/` 加一个 `.spec.ts`（或往现有 spec 加断言），文件头写 `// Guards:`（见上节）；新建文件前
   按「退役与合并」第 3 条先找守同一需求的现有文件；
2. 像素断言一律写成 `expectScreenshot(page, "foo.png")`（入口函数在
   `scenes/expect-screenshot.ts`）——**不要直接调 `expect(...).toHaveScreenshot(...)`**：
   直接调用会绕过本地结构模式的像素开关；CI 不跑 Playwright 场景。唯一的例外是
   `expectStartupScreenshot`（启动态在场时截图，只有 `m645-startup-surface` 用它）；
3. **先核对再重截，按批告知 Alex**（[ADR 0020](../../docs/adr/0020-infra-health-principles.md)）：大的 UX 改动在实现前出高保真可交互原型由 Alex 裁决；实现后的视觉基线变化由 agent 逐张核对（确认非意外回归、不含真实 vault 内容）后直接更新，并在本批汇报时附前后截图目录路径（`.local/reviews/<批>/`）按批告知 Alex，不再事前卡停等待审批；若 Alex 驳回则直接回退修复。
4. 符合条件后跑 `scripts/visual/run.sh --update scenes/<该 spec>`（自带构建与端口防线），逐张确认只有预期变化再提交。报告附前后证据；不为无变化的文件制造重截。
5. 新增低于整页容差预算（1200×800 × 0.001 ≈ 960 像素）的 UI 元素时，「在场」守卫必须落在结构断言
   （存在性 / 文案 / 可见性），不能只看整页像素。空 pane 引导水印只有 835 像素，低于这笔预算（历史提交 `fa5751ab`）。

### 故障注入场景的口径（M844）

持久化链路（保存 / 草稿）的判据是**时序**，靠人想象交错顺序写不出可复核的回归。需要造延迟、
失败、乱序时按下面的口径扩展，不要改 `scenes/tauri-stub.ts` 的公共桩：

1. **包装层叠在桩外**：`stubTauri(page, fixture)` → 领域桩（如草稿按 vault 存盘）→
   `installFaults(page)`。三者都是 `addInitScript`，按注册顺序执行；最后注册的包装在最外层。
   `persistence-adversarial.spec.ts` 是完整样例。
2. **先正观测到达，再断言不变量**：`hold` 之后必须 `expect.poll(held === n)`（或断言
   `arrivals` / `calls`）确认故障真的命中，否则「结果看起来对」可能是注入点根本没被走到
   （REVIEW.md「读不到当成空」条的同族）。缺到达一律判红，不得空过。
3. **两种 hold 语义分开用**：缺省 = **执行前**挡住（写还在磁盘上飞，放行后 body 才看到
   世界）；`{ after: true }` = body 先执行、**结果延迟交付**（读已发生 / 写已落地，只是应答
   在路上）。前者造「写与外部改写竞争」，后者造「迟到的结果」。
4. **失败信封按真 Rust 形状给**：`code + message`，文案表要插值时必须带 `params`（与
   `tauri-stub.ts` 的 `failures` 通道同口径），否则场景钉住的是真机上不会上屏的文本。
5. **已知产品缺陷不在场景里放宽**：视觉层只写应当成立的不变量；缺陷的可复现现场钉在 Node 层
   （`tests/unit/*.test.ts`，带 finding 指针）。修复落地后把该用例转成**普通强制 test**，不保留
   「真实执行但不拦门禁」的 `todo`——持久化的两条（保存迟到应答、草稿跨 vault）即按此转正，见
   `tests/unit/persistence-adversarial.test.ts` 的「保存 I4」「草稿 I4」两条。转正时断言只许
   原样保留或收紧，MUST NOT 为变绿改弱；并用 mutant 反证确认它真的拦门禁：临时整体回退对应的
   生产修复（`git show <修复提交>^:<文件> > <文件>`），该 test 必须判红，随后恢复。

该文件整份进 `webkit-realua` 的 `testMatch`（见 `playwright.config.ts`）：两引擎的微任务 /
IPC 时序不同，chromium 绿不代表 WebKit 事件序下同样成立。

### 行为场景：异步生命周期（`harness-async-adversarial.spec.ts`）

有些回归不是布局 / 配色，而是**事件时序**：终态之后迟到的分片、停止后 provider 的旧响应、别的
vault 的事件、未知 run 的终态、父轮次终态与子任务终态的交错。这类场景**零像素基线**（不产出
`*-expected.png`），只断言 DOM 结构与属性，跑在 chromium 与 `webkit-realua` 两个 project 里
（已列入 `playwright.config.ts` 的 `testMatch`）：父相位 / 轮次闸门与子任务行的归约都走
webview 的真实事件路径，两个引擎的微任务与 IPC 时序不同，chromium 绿不足以代表 WebKit 序。

- 事件注入走桩自己的通道：`plugin:event|listen` 时记下 handler id，用
  `__TAURI_INTERNALS__.runCallback` 派发 `harness:event`（场景文件内自带，不动 `tauri-stub.ts`）；
- 每条「不得出现」的断言 MUST 配一条同文本的「必须出现」对照（下一轮发送 / 正确 vault /
  正确的 run），否则删掉产品防线后断言照样绿（REVIEW.md「断言等价于子串」条）；
- 面板打开时标题栏 toggle 是隐藏的（`toggleButton.hidden`），收起面板走全局快捷键 ⌘⇧A，
  不要再按「toggle 可反复点击」写场景；
- 单条前台 `task` 行不进控制区（`taskAreaRuns`：≥2 在跑 / 后台 / 待批才可见），任务区场景要用
  `background: true`（终态用 `failed` / `partial` / `stopped` 才保留到用户确认）；
- macOS 系统通知的点击（`spawn_notification_click_waiter`）只在真机可达，本层只覆盖应用内未读
  徽标（toggle 的 `data-activity`），系统通知归真机验收套件。

### 启动是两段式的：`goto` 回来时主模块未必已装载（M645）

change `app-splash-screen` 把入口换成启动层（`src/boot.ts`）：先读配置、画启动面，**之后**才
`await import("./main")`。两条旧的就绪代理由此失效，写场景时按下面的口径办：

- **`page.goto("/")` 只表示入口模块开始执行**，不表示壳 / 编辑器 / 文件树已建出。紧接
  `page.goto` 的裸 `page.evaluate` 里 `document.querySelector(...)` 可能拿到 `null`。要操作
  DOM 先等一个界面信号（如 `.cm-content` / `.ft-vault` / `.ft-row` 可见），不要靠时间。
- **`config_get` 调用计数不再等于「配置已施加」**：那次读取由启动层在装载主模块**之前**发起。
  等配置落地用 `configApplied(page)`（等 `<html lang>` 出现——`applyLanguage` 是配置
  装配块的最后一步；index.html 不写 lang，slim-chrome-tips-modeline-dec19 删去了旧的
  `.modeline-language` 就绪信号）；旧的 `configGets` helper 已删除，MUST NOT 再按调用计数当就绪门。
- **启动面（`#startup`）会在就绪门之前撤下**，所以既有场景不需要为它加等待；`expectScreenshot`
  内部有一道「撤下」门（5s 上界）兜底，但它防不住「信号没接上」（安全阀 10s 会把面撤掉），
  判别性判据在 `startup-restore.spec.ts`——见 `expect-screenshot.ts` 的注释。

### 编辑 / 渲染的布局稳定性（`markdown-editing-stability.spec.ts`，M842）

判据是 active↔inactive 的**几何差**，不是「DOM 在不在」：把光标停在本行与停在别处两种状态下，
逐行读 `.cm-line` 盒高、首段文本的字形 rect 基线、列表 marker 右缘 / 正文左缘、表格 cell 矩形，
按 0.5px 容差（`TOL`）对拍。四条口径：

- 不显露源码的行：行盒 / 基线 / 横向几何 / 后续行 top 全部逐像素不动；
- 源码显露（标题 `#`、强调定界符、链接目标、行内公式）只允许**本行**重排——其余
  各行的 top 位移必须恰好等于本行的高度变化之和，离开后精确复原；
- 光标移动 / 选区变化 / 焦点切换本身 MUST NOT 改文档字节、MUST NOT 落盘、MUST NOT 新增
  history 步——编辑之后无论做多少轮光标 / 选区 / 焦点循环，**一次** undo 仍回到编辑前那一态
  （doc 与选区都回）；
- 编辑序列（列表 / 表格 / 行内构造的键入、删除、撤销、⌘S）写进文档的必须是**源码字节**的
  编辑结果——渲染字形（列表 marker `–` / `◦`、`[x]`、表格 cell 文本、KaTeX 字形）MUST NOT
  被回写，一次 undo 复原到逐字节相同的旧文。

本 spec 不产截图基线（纯结构 / 几何断言）。已知产品缺陷用 `test.fail` 登记（整组用
`test.describe` + `test.fail(true, …)`，单条引擎相关的用 `test.fail(browserName === …)`）：
断言写的是**正确合同**，当前必红；修好后 Playwright 报 "expected to fail, but passed" 并变红，
强制在修复 PR 里移除标记（skip 会让修复无声无息）。finding 指针写在对应注释里。

## 更新基线

先按[新增场景](#新增场景)第 3 步区分是否需要 Alex 事前过目，再用 `scripts/visual/run.sh --update` 重截。
容差内的变化先只读核对，不因普通比对通过就认定基线已更新。
`LUMIR_VISUAL_STRUCTURAL=1` 时本脚本会拒绝 `--update`：那种模式下像素断言整个不执行，
`--update` 会「成功」却什么都不刷新——静默空跑比报错更难发现。

缺省比对（compare）模式（`scripts/visual/run.sh` 不带 `--update*`）显式钉 `--update-snapshots=none`：
缺失基线只判失败、不写文件。Playwright 默认 `missing` 会把缺失基线的实际截图写成新基线（同时判该
条失败），随后一次 `git add -A` 就可能把未经核对的基线带进提交——绕过本节的更新条件。缺省只判
失败，不落新文件；刷新基线仍走 `--update` / `--update-all`（见下）。缺省模式同样**不接受**
`--update-snapshots` / `-u` 覆盖：后置开关会盖掉前置的 `=none`（实测
`--update-snapshots=none --update-snapshots=all` 在缺基线时写出新基线并报通过），显式传了即报错退出。
这条防线只覆盖经 `scripts/visual/run.sh` 的调用；手动路径（「运行」节的 `pnpm --dir tests/visual test`
与裸 `playwright test`）不受覆盖，缺基线时仍会写新基线。

### 容差内的过期基线：`--update-all <spec...>`（按「基线更新分两种」核对后的动作）

`--update` 用的是 Playwright 的 `changed` 语义：只重写**按容差判定失败**的快照。变化落在
容差以内时（`playwright.config.ts` 的 `threshold` 0.2 / `maxDiffPixelRatio` 0.001），
`--update` 会「0 变化」——门禁依旧绿，但入库基线已经是旧画面。本仓踩过这个形态：9 张设置
面板基线在容差内通过，靠评审用阈值 0 复渲染才发现（现场见
`.local/reviews/rename-generic-preset-label-dec09/`，git 外）。

需要刷新这类基线时用：

```bash
scripts/visual/run.sh --update-all scenes/m734-settings-panel.spec.ts
```

- 内部钉死 Playwright 的 `--update-snapshots=all`，连容差内的差异也重写；
- **每个位置过滤器都必须是 `tests/visual` 下真实存在的 `*.spec.ts` 文件**（如
  `scenes/…`、`tests/visual/scenes/…`，可带 `:行号`），否则拒绝执行。目录 / `scenes` / `.` /
  `scenes/*.spec.ts` 都会被 Playwright 当正则匹配出整库；`--project=chromium`、`--project chromium`、
  `-g foo` 这类开关及其值也不算过滤器（按 Playwright 的 CLI 解析规则跳过，`--project` 还是变参）。
  整库 `all` 会把本就有渲染抖动的基线（如 `harness-typography-nov23.spec.ts` 的 10 张）
  一起改写成噪声；
- 保留 `--update` 的三道防线：端口占用拒绝、更新前 `pnpm build`、
  `LUMIR_VISUAL_STRUCTURAL=1` 时拒绝；
- 结束后打印 `git status --short -- tests/visual/baselines`，逐张核对只有预期的那几张 PNG 变化。
- Playwright 的 all 语义按截图**字节**比较：像素相同但 PNG 编码不同的基线也可能出现在清单里
  （写回的仍是当前渲染）。清单是给人核对的，不是「变了 = 视觉回归」的自动判据。

`--update-all` 只是给「核对后刷新」一条带防线的标准路径；由谁核对按[新增场景](#新增场景)第 3 步判断。不要因为命令能跑就机械执行。

### 只读零容差检查：`--stale-check <spec...>`

```bash
scripts/visual/run.sh --stale-check scenes/m734-settings-panel.spec.ts
```

按阈值 0 把当前渲染与入库基线比较，列出「容差内通过但已过期」的基线，**不写任何基线**：
跑时钉 `--update-snapshots=none`（Playwright 默认 `missing` 会把缺失基线写进
`tests/visual/baselines`，这里明确关掉），并拒绝 `-u` / `--update-snapshots` 覆盖；
actual / diff 制品落临时目录，退出时清理。退出码 1 表示有像素差、基线缺失或真回归。
同样要求每个位置过滤器都是真实 spec 文件：整库零容差会把所有机器抖动都报成过期。

**盲区**：阈值 0 不等于严格逐像素——Playwright 调 pixelmatch 时不传 `includeAA`，其默认
`false` 会把判为抗锯齿的像素差忽略掉。文字 / 色块类变化能抓到，纯抗锯齿级别的差异仍可能
被吞；所以它是「比默认容差严得多」的只读盘点，不是数学意义上的逐像素相等。

### 删除 / 移动 UI 元素后的核对（卫生步骤，强制）

`maxDiffPixelRatio` 是**比例**容差：1200×800 下 0.001 仍允许约 960 像素不同
（`playwright.config.ts` 的 `tolerance`）。删掉或移动一块 UI 时，它占的像素可能正好落在
容差之内——整页基线继续以「无差异」通过，门禁静默假绿。这不是假设：0.005 时代「删左栏 UI」
（提交 `c9a3c20`）就这样溜过两张整页基线，直到另一次超容差失配（提交 `736b3f7`）才暴露。

删除或移动 UI 元素后，必须逐张核对该元素出现过的**所有**整页基线是否随本次更新：

```bash
rg -n '<该元素的文案或选择器>' tests/visual/scenes     # 哪些场景引用它
git log -1 --format='%h %cs' -- tests/visual/baselines/<spec>-snapshots/<name>.png
```

最后一条给出入库基线的最后一次提交（hash + 提交日期）。**不要用 `ls -l` 看 mtime**：worktree
检出会把所有文件的 mtime 重置为检出时刻，时间戳判据形同虚设（评审 r1 实测 m734 的 11 张全是
检出时间）。这张基线的最后一次提交没随本次前进就是漏网——它不会失败，只会继续拿旧画面比对。
「断言容差过了」不等于核对完成；容差内的变化用 `--stale-check <spec...>` 逐张复核。规则本体见
本节是视觉门禁卫生的唯一口径本体。

## 容差调整

全局改 `playwright.config.ts` 的 `tolerance`（`threshold` 为单像素通道色差容忍度，
`maxDiffPixelRatio` 为允许差异像素占比）；单场景在断言参数上覆盖，例如：

```ts
await expectScreenshot(page, "foo.png", { maxDiffPixelRatio: 0.01 });
```

动容差、或加会删 / 移 UI 的场景之前，先在本地把该元素删掉跑一次，确认门禁确实 FAIL——
容差是按「机器间抖动上限」设的，没核过「最小真实变化」的下限；0.001 在 1200×800 下约 960 像素，
足够吞掉整片小元素的新增或删除。小元素在场性见[新增场景](#新增场景)；删除或移动后按上节逐张核对基线。
