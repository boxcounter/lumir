import { defineConfig, webkit } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

// 多 worktree 并行跑场景时 4173 会撞车（reuseExistingServer 会错用别的 worktree
// 的 dist），LUMIR_VISUAL_PORT 指定独立端口即可隔离；缺省保持 4173 不变。
const port = Number(process.env.LUMIR_VISUAL_PORT ?? 4173);

// 真机同款 UA（M280）：系统 WKWebView 的 UA **没有 `Version/x.y` token**（M274 的
// wkwebview-probe 真机实测）。这不是「像不像真机」的审美问题——CM6 的 `preventScrollSupported`
// 正是按 UA 里的 `Version/` 判定的（`@codemirror/view/dist/index.js:703`：Safari ≥ 26 时关掉
// preventScroll、改走它自己的同步回写栈）：
//   - Playwright WebKit 默认 UA 带 `Version/26.x` ⇒ 走**带回写兜底**的分支 ⇒ 聚焦揭示被抹平；
//   - 真机（无 token）⇒ 走原生 preventScroll 分支、没有任何回写兜底。
// 「关闭浮层交还焦点」这类缺陷在默认 UA 下**修前修后都绿**（M279 实测的假绿陷阱），因此这条
// 回归必须跑在真机同款 UA 的项目下才能判。
const REAL_WEBKIT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

// 本地装了 Playwright 的 webkit 构建才挂这个 project：CI（visual.yml）只 `playwright install
// chromium`，那里没有 webkit 也要照常跑完其余场景。缺构建时打一行日志明示本项目未执行，
// 不静默少跑——「没跑」与「跑了通过」必须在日志里分得开。
function webkitBuildPresent(): boolean {
  try {
    return existsSync(webkit.executablePath());
  } catch {
    return false;
  }
}

const webkitRealuaPresent = webkitBuildPresent();
if (!webkitRealuaPresent) {
  console.log(
    "[visual] 跳过 project webkit-realua：本机没有 Playwright webkit 构建" +
      "（`pnpm --dir tests/visual exec playwright install webkit` 后可见）。",
  );
}

// 容差集中在此处，全场景共享；单场景需要更严/更松时在断言上覆盖（见 README.md）。
// - threshold：单个像素通道色差的容忍度（0-1），吸收抗锯齿/字体渲染的机器间抖动
// - maxDiffPixelRatio：允许不同的像素占总像素的比例上限。0.001（2026-09-16 Alex 裁决收紧
//   自 0.005：1200×800 下 4800px 容差曾让「删左栏 UI」级变化静默假绿，批次二实证）；
//   残余渲染抖动由 threshold 吸收；删除 UI 元素后须核对相关基线是否随本次更新（用 git log
//   看最后一次提交，别用 mtime——worktree 检出会重置它；卫生检查见 README.md）
export const tolerance = {
  threshold: 0.2,
  maxDiffPixelRatio: 0.001,
};

// 像素断言开关（M173，2026-09-18 Alex 裁决）：置位后截图的像素对比整体不执行，只留一行日志与
// annotation；结构 / 计算属性断言（DOM 结构、getComputedStyle、可见性、文字）两个模式下都照跑。
// CI 置位（.github/workflows/visual.yml），本地默认全量跑像素（scripts/visual/run.sh）。
// 依据：CI runner 与本地渲染不等价，整页像素在两套环境下没有可比性（证据与口径见 README.md）。
// 消费者是 scenes/expect-screenshot.ts——所有像素断言必须走它，直接写 toHaveScreenshot 会绕开开关。
export const structuralOnly = process.env.LUMIR_VISUAL_STRUCTURAL === "1";

// 跑道（lane）：本地 scripts/visual/run.sh 把整库拆成两段先后执行，缩短整档墙钟时间。
// - parallel：其余 spec 文件，按文件并行（同一文件内的用例仍按声明顺序串行，fullyParallel 不开）。
//   worker 数取 LUMIR_VISUAL_WORKERS，缺省为核数的一半。
// - serial：判据读像素或墙钟的 spec 文件，workers 1，在 parallel 段**跑完之后**单独执行——机器此时
//   只剩一个浏览器，像素与墙钟判据所处的环境与改动前的整库串行相同（「截图场景串行执行，避免并发
//   渲染引入抖动」的原约束照旧成立）。收录规则（只读源码，新增文件自动归类，不靠人维护名单）：
//     1. spec 正文里有 `.screenshot(` 或 `toHaveScreenshot(`（自己解码截图像素的也算）；
//     2. spec import 了 scenes 下正文含上述调用的辅助模块（expect-screenshot.ts、
//        harness-action-targets-nov27.fixture.ts 等）；
//     3. SERIAL_TIMING_SPECS：判据本身是墙钟 / 负载读数的文件。
// - 未置 LUMIR_VISUAL_LANE（CI 的 visual.yml、手工 pnpm test）：整库 workers 1，与改动前逐项相同。
// 时序敏感名单的收录口径见 tests/visual/README.md「跑道」节：只收「判据本身是墙钟 / 负载读数」
// 的文件；「等时间而不是等状态」的用例应改成等状态，不靠挪进 serial 段掩盖。
const SERIAL_TIMING_SPECS = [
  // settleSliceMaxMs < 60ms 墙钟断言（scripts/visual/ime-settle-retry.mjs 的复核对象）：负载 ~6 时
  // 3/5 红（.local/probes/ime-oracle-dec11/report.md），并行段的负载会直接把它推红。
  "editing-oracle.spec.ts",
  // 「刷新后 p95 < 60ms」读数断言（本地才执行，CI 跳过；见该文件 :301 起的注释）。
  "lists.spec.ts",
  // 双击翻转的 `elapsed < 500` 墙钟断言。
  "m115-table-flip-dblclick.spec.ts",
];
const scenesDir = fileURLToPath(new URL("./scenes/", import.meta.url));
const SCREENSHOT_CALL = /\.screenshot\(|toHaveScreenshot\(/;
const sceneFiles = readdirSync(scenesDir).filter((name) => name.endsWith(".ts"));
const sceneText = new Map(sceneFiles.map((name) => [name, readFileSync(scenesDir + name, "utf8")]));
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const importRe = (name: string) =>
  new RegExp(`from\\s+["']\\./${escapeRe(name.replace(/\.ts$/, ""))}(?:\\.ts)?["']`);
// 辅助模块按 import 链递归收集：直接含截图调用的模块，加上 import 了这些模块的非 spec 模块，直到不动点。
const helperNames = new Set(
  sceneFiles.filter((name) => !name.endsWith(".spec.ts") && SCREENSHOT_CALL.test(sceneText.get(name) ?? "")),
);
for (let grew = true; grew; ) {
  grew = false;
  for (const name of sceneFiles) {
    if (name.endsWith(".spec.ts") || helperNames.has(name)) continue;
    const text = sceneText.get(name) ?? "";
    if ([...helperNames].some((h) => importRe(h).test(text))) {
      helperNames.add(name);
      grew = true;
    }
  }
}
const screenshotHelpers = [...helperNames].map(importRe);
export const serialLaneSpecs: string[] = sceneFiles
  .filter((name) => name.endsWith(".spec.ts"))
  .filter((name) => {
    const text = sceneText.get(name) ?? "";
    return (
      SERIAL_TIMING_SPECS.includes(name) ||
      SCREENSHOT_CALL.test(text) ||
      screenshotHelpers.some((re) => re.test(text))
    );
  })
  .sort();
const lane = process.env.LUMIR_VISUAL_LANE;
if (lane !== undefined && lane !== "parallel" && lane !== "serial") {
  throw new Error(`LUMIR_VISUAL_LANE 只接受 parallel / serial，收到 ${lane}`);
}
const serialSpecRe = serialLaneSpecs.map((name) => new RegExp(`(^|/)scenes/${escapeRe(name)}$`));
// testIgnore 写在顶层：projects 没有覆写 testIgnore，webkit-realua 的 testMatch 与它取交集。
const laneIgnore: RegExp[] =
  lane === "parallel"
    ? serialSpecRe
    : lane === "serial"
      ? [new RegExp(`(^|/)scenes/(?!(${serialLaneSpecs.map(escapeRe).join("|")})$)[^/]+\\.spec\\.ts$`)]
      : [];
const parallelWorkers = Number(
  process.env.LUMIR_VISUAL_WORKERS ?? Math.max(1, Math.floor(availableParallelism() / 2)),
);

export default defineConfig({
  testDir: "./scenes",
  snapshotDir: "./baselines",
  outputDir: "./test-results",
  // 截图场景串行执行，避免并发渲染引入抖动；parallel 段只含无像素断言、非时序敏感的文件（见上方跑道说明）
  workers: lane === "parallel" ? parallelWorkers : 1,
  fullyParallel: false,
  testIgnore: laneIgnore,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "./playwright-report" }]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // 与 src-tauri/tauri.conf.json 的窗口尺寸一致。
    // 注：chromium headless shell 强制 deviceScaleFactor=1，截图为 1200x800 CSS 像素（见 README.md）。
    viewport: { width: 1200, height: 800 },
  },
  expect: {
    toHaveScreenshot: {
      threshold: tolerance.threshold,
      maxDiffPixelRatio: tolerance.maxDiffPixelRatio,
      // 冻结 CSS 动画（CodeMirror 光标闪烁），保证逐帧确定性
      animations: "disabled",
    },
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    // 真机同款 UA 的 WebKit 分支（M280）：只跑阅读位置那条回归——它判的是「浮层关闭交还焦点
    // 不得改变滚动位置」，而这条判据**只有这一支**有区分度（chromium 结构性看不见、默认 UA 的
    // WebKit 被 CM 的回写兜底抹平）。其余场景不必在 WebKit 里重跑一遍。
    // M361 2.3 起 IME 组合期 Enter 场景（m361-harness-ime-enter）同列：WKWebView 的
    // 组合/确认事件序在真 WebKit 引擎里跑一遍（chromium 事件序与 WebKit 不同，单跑 chromium
    // 证不了 WebKit 序分支）。
    // M668 起 vault 移除后的浮层存续同行：缺陷来自引擎的焦点修复（持焦节点被移除 / 被禁用时
    // 派发 focusout），真机 WKWebView 是缺陷现场，本条必须在真 WebKit 里也判一次。
    // fix-logical-line-selection-nov30 起逻辑行扩选同行：判据含软折行屏数、drawSelection 的
    // band 几何与列表 TAB 的落盘结果，三者都随字体度量 / 引擎取整变化，两支各判一次。
    // M834 起 composer 竖直移动的列位同行：判据是「行内字符列」而不是像素 x，而列位漂移正是
    // 字体度量驱动的（CM 的 goal column 走 coordsAtPos / posAtCoords），真机 WKWebView 是缺陷
    // 现场——chromium 与 WebKit 的取整可以不同，必须两支各判一次。该文件里只有 CDP 那一条是
    // Chromium 专属通道，场景内自行 skip，其余六条两支都跑。
    // fix-composer-midline-card-caret-dec02 起行中卡片锚点的原生 caret 归属同行：判据是
    // document.getSelection() 的节点 / offset / 矩形（不是模型 head），而缺陷在 Chromium 与
    // WebKit 上均复现——单跑 chromium 证不了真机 WKWebView 分支。
    // M842 起编辑 / 渲染布局稳定性（markdown-editing-stability）同行：判据是光标进出前后的
    // **几何差**，而 WebKit 在渲染态表格 cell 端点的键入 / 删除走 DOM 回写、chromium 不走——
    // 同一批断言只有两支各跑一次才分得出「引擎缺陷」与「产品回归」——M842 登记的表格 cell
    // 端点缺陷已由 M855 修复（4 条转正），选区删除 / 替换缺陷已由 M854 修复；该文件当前没有
    // expected failure 标记，两支同判用于分辨引擎差异（原生 target range / 事件序不同）。
    // M843 起 Unicode / 选区 / 剪贴板对抗场景同行：字素删除与选区替换走的是**引擎原生**
    // 编辑路径（原生 Backspace 的簇粒度在 Chromium 与 WebKit 上实测不同——Chromium 对组合
    // 标记 / RTL 附标只退一个码元，WebKit 退整簇），clipboard 事件序也归引擎；只在 chromium
    // 判会把「本机 engine 的边界」当成产品合同。其余粘贴优先级两支同判，IME 组合中粘贴是
    // CDP-only，场景内自行 skip。
    // M844 起持久化对抗场景同行：保存 / 草稿链路的判据全是**时序**（延迟写、乱序返回、
    // 切换与应答的交错），而两引擎的微任务 / IPC 时序不同；chromium 绿不代表 WebKit 的
    // 事件序下同样成立，因此整份 persistence-adversarial 在两个引擎各跑一遍。
    // M851 起首屏空态 / 空 vault 新建入口同行：首启面是 0.13.0 对外体验的关键面——移除
    // SAMPLE 后无伪文档、新建入口可见、无扩展名默认 .md 三条在两引擎各判一次，避免只靠
    // chromium 的 DOM 行为覆盖真机（WKWebView）。
    // M852 起首次安装的错误文案同行：判据是「en 错误行不含中文 / 不含内部 URL」，而网络失败
    // 那条来自 WKWebView 真机现场（真机 WKWebView 是缺陷现场，Chromium 只是近似）。
    // M858 补的流式事件字面量码（内部错误 / 空响应）同在此场景：它们只在事件流里出现，
    // 与 M852 的网络失败同一条上屏路径（appendError），两支各判一次。
    // fix-skill-visible-selection-nov25 起 Skill 候选可见性矩阵同行：缺陷现场是 WKWebView
    // （真机截图里选中行落在候选盒的裁切区外），判据是「选中 option 完整落在真实可见带内」——
    // 揭示只写 `scrollTop`，而两引擎的滚动钳制 / 子像素取整不同，chromium 绿不能替代真实 UA 的
    // WebKit 分支。该 project 只覆写 `browserName` 与 `userAgent`，**不覆写 `deviceScaleFactor`**，
    // 实际 DPR 1（没有 2× 缩放覆写，证据里别再写高分辨率分支）。
    // fix-path-link-tab-and-fullscreen-focus-dec10 起 m634（harness 块全屏）同行：关闭后焦点回触发钮
    // 依赖 CSS visibility 过渡与 focus() 的时序，缺陷现场是真机 WKWebView（场景 223），两引擎各判一次。
    // change propose-table-selection-shape-dec09 起选区形状的绘制合同同行：缺陷现场在 WebKit 上更早出现
    // （原生 ⇧→ 一步跳两位，design.md §1），cell 盒与选区带的几何随引擎取整变化，两支各判一次。表格里的键盘扩选与
    // 矩形上的键盘命令（table-selection-keys-dec10）同行：⇧ 方向键在 WebKit 上的原生扩选与分发器 preventDefault 的
    // 交互只有真 WebKit 引擎能判（探针 1.2）。空 cell 的编辑位置（table-empty-cell-caret-dec10）同行：判据是原生 DOM 选区
    // 的落点与绘制光标的几何，真机 WKWebView 是缺陷现场（光标整行高、IME marked text 进相邻 cell），两支各判一次。
    // change align-snapshot-link-activation-dec11 起表格全屏快照里的链接 / 图片可激活（m240-table-fullscreen-links）同行：
    // 判据是焦点去向（放大层被动关闭后遮罩是否持焦、窗口失活时遮罩是否保持打开、WebKit 拖选后的首次点击），
    // 缺陷只在真机 WKWebView 的焦点 / 选区行为下暴露，chromium 看不见（评审 r1 的 P2-1 / P3-1 现场）。
    // change add-activatable-registry-gate-dec11 起可激活元素普查（activatable-census）同行：判据含点击后的焦点 / 选区
    // 去向（快照遮罩、链接菜单、放大层）与按下—抬起的合成 click，缺陷现场是真机 WKWebView（REVIEW.md「浮层 / 菜单关闭后
    // 交还焦点」条：只跑 chromium 等于没测），两个引擎各判一次。
    // change fix-link-menu-identity-and-registry-gaps-dec12 起链接菜单切换的同一性（link-menu-identity-dec12）同行：判据含点击后的焦点 / 选区去向，
    // 且缺陷涉及两个 pane 的真实焦点切换，REVIEW.md「浮层 / 菜单关闭后交还焦点」条要求 WebKit 引擎判一次。
    // change show-list-leading-whitespace-dec12 起列表行首空白的列映射（list-leading-whitespace-dec12）同行：判据是空白字符
    // 的显示宽度，空格自然宽在 canvas 与 DOM 之间的差（0.2px / 列）与 tab 字距只在 WebKit 上出现，两个引擎各判一次。
    // change fix-linked-image-arrow-wrap-dec13 起套链接图片的尾标位置（linked-image-arrow-dec13）同行：判据是尾标与图片的行框几何，
    // 取整随引擎不同，真机 WKWebView 是缺陷现场（Alex 2026-12-12 截图），两个引擎各判一次。
    // change show-quote-leading-whitespace-dec13 起引用 / callout 容器链的行首空白（quote-leading-whitespace-dec13）同行：WebKit 把
    // 文本 run 的负偏移截成 −1px（列带间隙不在布局单位上时出现），只有 WebKit 引擎判得出。
    // change unify-selection-focus-style-dec16 起游标行 / 输入来源焦点框（selection-focus-style-dec16）同行：缺陷现场是
    // WKWebView 把程序化交还焦点判成 :focus-visible（鼠标关闭会话浮层后残留蓝框），两个引擎各判一次。
    // fix-eink-focus-shift-dec16 起 eink 状态强调改非布局描边（eink-focus-shift-dec16）同行：缺陷现场是 WebKit DPR2
    // 把 1.6px border-width 取整到 1.5px、focus-within 使 composer 盒高 +1px；该文件用 deviceScaleFactor:2。
    ...(webkitRealuaPresent
      ? [
          {
            name: "webkit-realua",
<<<<<<< HEAD
            testMatch: /m280-overlay-esc-scroll\.spec\.ts|m361-harness-ime-enter\.spec\.ts|skill-visible-selection-nov25\.spec\.ts|m642-overlay-select-all\.spec\.ts|m668-vault-remove-focus\.spec\.ts|m815-composer-selection-highlight\.spec\.ts|editing-oracle\.spec\.ts|m831-harness-composer-codemirror\.spec\.ts|logical-line-selection-nov30\.spec\.ts|markdown-editing-stability\.spec\.ts|text-clipboard-adversarial\.spec\.ts|persistence-adversarial\.spec\.ts|harness-async-adversarial\.spec\.ts|first-run-empty-state\.spec\.ts|first-run-error-copy\.spec\.ts|quit-dialog-escape-nov27\.spec\.ts|composer-midline-caret-dec02\.spec\.ts|quote-list-geometry\.spec\.ts|harness-image-click-view-keyboard-dec08\.spec\.ts|m634-harness-block-fullscreen\.spec\.ts|table-selection-shape-dec10\.spec\.ts|table-selection-keys-dec10\.spec\.ts|table-empty-cell-caret-dec10\.spec\.ts|ime-undo-grouping-dec11\.spec\.ts|url-paste-title\.spec\.ts|link-menu-viewport-dec11\.spec\.ts|harness-table-fullscreen-wrap-dec11\.spec\.ts|table-fullscreen-wrap-dec11\.spec\.ts|m240-table-fullscreen-links\.spec\.ts|popup-nav-matrix\.spec\.ts|activatable-census\.spec\.ts|fix-activatable-deviations-dec12\.spec\.ts|editor-image-click-dec12\.spec\.ts|image-reveal-dec12\.spec\.ts|link-menu-identity-dec12\.spec\.ts|list-leading-whitespace-dec12\.spec\.ts|linked-image-arrow-dec13\.spec\.ts|composition-prefix-guard\.spec\.ts|quote-leading-whitespace-dec13\.spec\.ts|quote-prefix-reveal-dec14\.spec\.ts|selection-focus-style-dec16\.spec\.ts|eink-focus-shift-dec16\.spec\.ts/,            use: { browserName: "webkit" as const, userAgent: REAL_WEBKIT_UA },
=======
            testMatch: /m280-overlay-esc-scroll\.spec\.ts|m361-harness-ime-enter\.spec\.ts|skill-visible-selection-nov25\.spec\.ts|m642-overlay-select-all\.spec\.ts|m668-vault-remove-focus\.spec\.ts|m815-composer-selection-highlight\.spec\.ts|editing-oracle\.spec\.ts|m831-harness-composer-codemirror\.spec\.ts|logical-line-selection-nov30\.spec\.ts|markdown-editing-stability\.spec\.ts|text-clipboard-adversarial\.spec\.ts|persistence-adversarial\.spec\.ts|harness-async-adversarial\.spec\.ts|first-run-empty-state\.spec\.ts|first-run-error-copy\.spec\.ts|quit-dialog-escape-nov27\.spec\.ts|composer-midline-caret-dec02\.spec\.ts|quote-list-geometry\.spec\.ts|harness-image-click-view-keyboard-dec08\.spec\.ts|m634-harness-block-fullscreen\.spec\.ts|table-selection-shape-dec10\.spec\.ts|table-selection-keys-dec10\.spec\.ts|table-empty-cell-caret-dec10\.spec\.ts|ime-undo-grouping-dec11\.spec\.ts|url-paste-title\.spec\.ts|link-menu-viewport-dec11\.spec\.ts|harness-table-fullscreen-wrap-dec11\.spec\.ts|table-fullscreen-wrap-dec11\.spec\.ts|m240-table-fullscreen-links\.spec\.ts|popup-nav-matrix\.spec\.ts|activatable-census\.spec\.ts|fix-activatable-deviations-dec12\.spec\.ts|editor-image-click-dec12\.spec\.ts|image-reveal-dec12\.spec\.ts|link-menu-identity-dec12\.spec\.ts|list-leading-whitespace-dec12\.spec\.ts|linked-image-arrow-dec13\.spec\.ts|composition-prefix-guard\.spec\.ts|quote-leading-whitespace-dec13\.spec\.ts|quote-prefix-reveal-dec14\.spec\.ts|selection-focus-style-dec16\.spec\.ts|harness-message-action-row-dec16\.spec\.ts/,            use: { browserName: "webkit" as const, userAgent: REAL_WEBKIT_UA },
>>>>>>> 1adfca0b (feat(harness): 消息操作行移到消息底部（move-harness-message-actions-dec16）)
          },
        ]
      : []),
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${port} --strictPort`,
    cwd: "../..",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI && !process.env.LUMIR_VISUAL_FRESH_SERVER,
    timeout: 60_000,
  },
});