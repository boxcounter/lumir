# 视觉门禁边界参考

[运行、隔离与基线规则](README.md) · [性能测量](../../docs/specs/perf-measurement.md)

## 跑道细则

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

## 浏览器示例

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

临时探针也优先走这条：脚本里 `chromium.launch()`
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

遇授权框立即按[隔离规则](README.md#浏览器启动口径与-chromium-隔离)处理。

## 合同与退役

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

## 拖选与页面通道

1. **端点 MUST 由文本几何给出**，不得用元素边框盒 + 像素偏移常量。取法是首 / 末 cell 内
   **非空文本节点**的 `Range.getClientRects()`（宽 ≥ 4 的盒，滤掉折叠空白的零宽盒）取首 / 末个
   字形盒的中心点（`scenes/m642-overlay-select-all.spec.ts` 的 `textDragPoints`）。同类先例：
   `scenes/m687-semantic-selection.spec.ts` 用 `coordsAtPos` 取渲染态文字端点。边框盒 + 常量偏移
   把判据押在 runner 的度量上，度量一变就翻转——这是 m642 在 master 上持续红的成因，不是产品回归。
2. **产品自有不变量 MUST 与拖选同一手势内断言**（通道无关、确定性）：拖选路径上的 `mousedown`
   在 window 冒泡段的 `defaultPrevented === false`（应用没拦）、`selectstart` 至少 1 次（引擎接住
   了手势、快照可选）、两个端点的 `elementFromPoint` 都属于 `.lumir-table-fs-snapshot`（端点没有
   落到遮罩外）、拖选之后遮罩仍在场。「产品被改坏」必有一条红：快照 `user-select: none` → selectstart 0；
   面板 capture 阶段 `preventDefault` → mousedown prevented；点穿遮罩 → 遮罩关闭。引擎失败
   签名（选区不延伸）下这几条全部成立，所以它们能把「引擎不延伸」与「产品坏了」在报告里分开。
3. **通道探针放在产品拖选之后，且不可用时不 skip**：遮罩是整窗覆盖层，任何点在外面的手势都会让
   它失焦关闭，探针先跑就把产品现场点没了。产品拖选之后在 `.modeline-meta`（状态栏右段的行数读数，非可编辑
   文本）上做同型拖选：能建立选区 → 通道可用，照旧断言产品选区非空且跨 cell（最强判据）；得到
   空选区 → 不退化为 skip，先把「不可用」钉成可复核读数（对照面收到 mousedown、未被
   `defaultPrevented`、selectstart 已触发——三条不满足说明对照面本身不可选，那是判据坏了，照红），
   再打 `pointer-selection-channel: unavailable` annotation 与一行日志。报告口径即「产品不变量 +
   通道探针留痕」，最强判据只在通道可用时执行；报告里的取值必须与该 run 的实际行为一致
   （有选区却标 unavailable 视为 bug）。**不得**用 skip、放宽断言或抬容差换绿。

真机（WKWebView）的拖选另有判据通道（M650 的 `.local/probes/` 探针；验收场景 227 明确把
「拖选看得见选中带」排除在套件通道之外），本目录的场景只覆盖引擎层。

### 页面 target 死亡（CDP `session closed`）的口径：通道问题不进产品判据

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

## 快照参数与容差

先按[更新基线](README.md#更新基线)核对。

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

### 容差内刷新

`--update` 用的是 Playwright 的 `changed` 语义：只重写**按容差判定失败**的快照。变化落在
容差以内时（`playwright.config.ts` 的 `threshold` 0.2 / `maxDiffPixelRatio` 0.001），
`--update` 不会重写这些图片。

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

## 容差调整

全局改 `playwright.config.ts` 的 `tolerance`（`threshold` 为单像素通道色差容忍度，
`maxDiffPixelRatio` 为允许差异像素占比）；单场景在断言参数上覆盖，例如：

```ts
await expectScreenshot(page, "foo.png", { maxDiffPixelRatio: 0.01 });
```

动容差、或加会删 / 移 UI 的场景之前，先在本地把该元素删掉跑一次，确认门禁确实 FAIL——
容差是按「机器间抖动上限」设的，没核过「最小真实变化」的下限；0.001 在 1200×800 下约 960 像素，
足够吞掉整片小元素的新增或删除。小元素在场性见[新增场景](README.md#新增场景)；删除或移动后按主手册逐张核对基线。
