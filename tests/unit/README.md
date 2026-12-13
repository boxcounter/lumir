# tests/unit — 前端最小单测层

src/ 里**纯逻辑**的秒级回归。此前这类判定只由 228 个浏览器场景间接兜底：打错一个键位
token 或改错一条保存分支，红的是「某个场景超时」，归因成本极高（M153 立项理由）。

## 怎么跑

```bash
node tests/unit/run.mjs     # = pnpm test
```

`scripts/gate.sh quick` 里有成对的两条：`tsc-unit`（类型防线）与 `unit-tests`（行为）。

当前覆盖：

| 被测文件 | 覆盖内容 |
|---|---|
| `src/keys.ts` | token 归一化（别名 / 定序 / Shift 隐含符号）、`keyToken` 的事件口径（含 Alt 按物理键判定）、键位表的不变量（token 唯一、作用域与命令组一致、⌘1–9 与 `TAB_GOTO_IDS` 一一对应）、分发器（作用域 / `when` / 已消费让路 / IME / chord 超时 / 缺实现抛错）、`applyKeyOverrides` 的重绑与 warning |
| `src/save-controller.ts` | dirty 守卫三分支、保存成功 / 冲突 / 目标被外部删除、崩溃备份的触发与生命周期（含撤销回基线 / 切 vault 放弃的清备份）、自身写盘回声判据与其读失败降级、外部修改分流（clean / dirty / deleted）、另存为逃生口、世代号、诊断埋点 |
| `src/lightbox.ts` | 图片放大查看的遮罩状态机（M184）：打开的动作顺序（载入 → 显示 → 持焦）、`Esc` 的就地消费、三条用户关闭路径都交还焦点 / 焦点兜底不抢焦点、已关闭后的迟到关闭是空操作 |
| `src/bindings-panel.ts` | 键位面板分组的不变量（M240 顺手收 M239 的漏登记）：`COMMAND_IDS` 每条都有组（零兜底「其他」）/ 组里无幻影 id / 分组互斥且条目总数 = 命令总数——兜底组是「新命令忘归组」的静默出口，这三条把它变成 unit 层红灯 |
| `src/table-fullscreen.ts` + `src/preview/table.ts` | 表格放大全屏查看（M240，change table-fullscreen-view）：遮罩状态机（打开的动作顺序、`Esc` 就地消费、三条用户关闭路径都交还焦点 / 焦点兜底不抢焦点、已关闭后的迟到关闭是空操作、toggle 的开-关-开）、`fullscreenTableAt` 的命中判据（caret 在渲染为 grid 的表内 / 表外 / 降级表内 / 非矩形表内 / 空表集）、触发钮读屏名与 deck D124 的对账 |
| `src/cell-geometry.ts` | grid 表格 cell 归属与 ⌃E 落点口径（M185）：形态矩阵下的 `cellContentEdge`（cell 右边界位按前向归属 / 内容紧贴管道符 / 下一 cell 空 cell 或短行补空列 / 末 cell / 多空格对齐空白）、边界位上的两套归属（编辑命令按本 cell 的 `inside`+`next`，⌃E 按前向）、落点幂等、非 grid 表返回 null。⌃F 的落点（= 隐藏管道符左缘）由 chromium 实测提供，view 侧的「可停靠」回退不在本层 |
| `src/pane-layout.ts` | pane 容器账本与活跃 pane 状态机（M315，change pane-system-split-view；纯逻辑，句柄由替身注入、标签用真 `EditorState`）：pane 上限二与第三次 `split` 无操作、`close` 标签按序并入 + 被收起 pane 的前台成为目标前台、`moveTab` 归属唯一且**同一标签对象（含 `EditorState`）原样随行**、空 pane 合法在场不自动收起、活跃指针全部迁移路径、`openTab` 判重（命中他 pane 已开文件走移动、`create` 不被调用）与前台邻居口径、`disposeHandle` 恰好一次 |
| `src/quote-gesture.ts` | 摘录卡片的纯逻辑层（M344，change add-harness-quote-cards）：`quoteLinesOf` 行范围捕获（A-B / A-A / 越界 null）、`parseQuoteLines` 解析、失锚降级链 1–2 层 `resolveQuoteAnchor`（行号 + 前缀校验命中 / 漂移全文搜索命中 / 越界与失配 null，含空串反命中挡板）与 `quotePrefixMatched` 的双向共同长度语义（行尾追加 / 行截短命中、开头改才失配）、`quoteContextOf` 标题链（同级弹出、首个标题前为空串）——反向用例逐判据配一条 |
| `src/message-quote-gesture.ts` | 消息摘录的**消息身份**判定（change fix-message-quote-fragment-dec02）：`resolveMessageAnchor` 只在 role + at 唯一时返回 found；at 为 null → lost / at-missing（MUST NOT 退回全文搜索）、role + at 命中 0 条或多条 → lost / message-missing（不猜）；同秒毫秒差、role 不符、空 transcript 各配反向用例 |
| `src/message-quote-fragment.ts` | 消息摘录的**渲染文本投影 / 片段匹配 / 几何**（change fix-message-quote-fragment-dec02）：带 offset → TextNode 映射的投影（段落 / `<br>` / 行内拆分 / 列表 / 表格 / `pre` / 多 body，引用卡片子树跳过）、精确匹配优先与折叠空白兜底（多命中一律 ambiguous）、Range 端点映射、片段居中 / 超高顶部对齐留上下文 / 上下界钳制、消息级居中；每条判据配「必须判红」的反例（无空隙不跨块匹配、多命中不取首个） |
| `src/harness-panel.ts`（思考纯模型层） | 思考块四态与时长（M363，change add-harness-thinking-display-and-effort）：`accumulateThinkingBlock` 首分片开块 / 同块合并 / 乱序到达按块序号归位、`thinkingDurationSec` 四舍五入与负差 clamp（轮次结束定格 = 不再进分片即冻结）、`thinkingHeadText` 的 zh/en 两串模板（D388）、`thinkingStateOf` 的快照宽容提取（缺键 / 非法档 → null，supported 严格 true）、`effortLabel` 小写原词 → 首字母大写（zh/en 均英文原文的档位名） |
| `src/harness-panel.ts`（工具行摘要人话化 + 快照恢复判定） | M368 起，M406 重写：`humanizeToolArgs` / `humanizeToolArgsStrict` 的参数格展示层提取（按工具名取关键参数——cli_run 拼完整命令行、vault_* 取路径、vault_search 取查询词、skill_load 取技能名；截断 / 非 JSON / 未知工具一律回落不伪造）、`rejectedReasonOf` / `failureTextOf` 的恢复路径拒绝原因与失败尾注（数据源是输出 JSON 原文，summary 那份被 core 80 字截断不取）、`formatArgv` / `diffPathOf` / `approvalArgsText` 的批准载荷拼取，以及 `restoredAssistantText` 的空正文跳过（空串 / 纯空白 / 缺 text / 非字符串 → 不渲染）。后者的**形状在当前流水线上造不出来**（core 侧 M367 起不落空正文面板消息、套件 fixtures 里也没有纯工具轮），故它是「空正文记录被渲染成光秃 who 行」这条缺陷唯一的判据落点——验收场景 96 的覆盖边界里如实登记了这个盲区 |
| `src/harness-panel.ts`（M378 hint 文案；M627 字号） | hint 两行带值文案插值（D395 第一行 ctx、D401 第二行 cache，zh/en 双档，缺占位参数抛错）与面板缩放比口径（M627：`textScaleRatio` = 编辑器当前字号 ÷ 配置基线，1 = 基线；面板不自持档位、不认焦点，M378 的 `nextHarnessFontSize` 与焦点路由已废止） |
| `tests/unit/editing-oracle-model.ts` + `editing-oracle.test.ts`（M832） | **独立编辑参照模型**（不 import 生产代码、不重写 CommonMark）：确定性 PRNG + 正文模型（doc/selection/history/saved，顶层列表 Enter 两态（段落后的 marker 形文本按段落换行）、字素删除、撤销重做）+ composer 模型（M831 的 text/caret/cards，组合 start/update/delete/cancel/commit、卡片原子、草稿/发送）。Node 层用真 `EditorState` / 真 parser / 生产命令当适配器逐操作对拍（假时钟隔开 CM history 聚簇），失败输出 seed/step/op/before/expected/actual，`LUMIR_ORACLE_SEEDS` 复跑指定 seed；真 `EditorView` / 真键盘 / 真落盘在 `tests/visual/scenes/editing-oracle.spec.ts`。**范围**：只覆盖顶层列表与普通段落；嵌套、引用、代码块、setext 邻接等解析器边角由生成器守卫排除，不在模型里重造——随机序列在 1000 个 seed 上对拍无差异 |
| `src/harness-composer.ts` + `src/quote-card.ts` + `src/harness-draft.ts` | 精确 UTF-16 anchor 的 placed cards：文本与附件共享 history，完整 sync 快照保证删除与分组 undo/redo 可逆；非 history 文档变更被拒绝；块序投递 golden；草稿 v3 往返、v1/v2 一次性迁移与全版本 CRLF 坐标归一；重置与发送后的新编辑史隔离。旧块模型、DOM caret 映射、normalize、自管快照 undo 和块级高亮断言已退役，DOM/IME 行为归真实浏览器场景 |
| `src/ipc.ts`（`harness:event` 白名单不变量） | M595：`HarnessEvent` 联合的每个 type 都必须通过 `parseHarnessEvent` 的准入门——从源码取联合声明的 type 清单逐个喂 parser（漏接即 null → 红）、白名单 case 集合与联合逐项对账（多一个 / 少一个都红）、`parseHarnessEvent` 自身不得再另列 case 清单（防第三份真源）；反向输入删任一 case / 加幽灵 case 均实测判红。现场是 `title` 事件被静默丢弃（M576 引入、M590 未补），同族第二次 |
| `src/harness-panel.ts` + `src/save-controller.ts`（持久化健康，2026-11-23） | change add-persistence-health-status-nov23：面板侧 `persistenceViewOf` / `persistenceText` / `persistenceStickyDue` 的宽容解析（旧快照缺键 = ok / 无缺口 / `history_written=true`）、两维文案优先级（缺口优先、`ok`+gap 不呈现健康、未落盘提示的追加与消退）与首次 history sticky 的一次性；零 DOM 层用源码对账钉住事件分支 / 快照路径 / 新会话与恢复重置 / 切 vault 只藏行。保存侧 U1–U3 / U12：`failedPaths` 的累积与逐条清除、枚举失败子条件的独立保留、失败不产生成功语义、切 vault 后旧应答的世代归属 |
| `src/harness-panel.ts`（事件消费侧穷尽性闸门） | M603：`handleEvent` 的 switch case 集合与 `HarnessEvent` 联合逐项对账（漏 case / 幽灵 case 即红）、default 分支必须经共享的 `uncoveredEventType(event)` 收口（形参确认是 `never`）；`GATED_EVENT_TYPES` 的 `ReadonlySet<HarnessEvent["type"]>` 注解与词元对账（必为联合成员、闸门恒为内容事件五类）；反向输入逐条证明判据有区分度 |
| `src/harness-panel.ts`（块级全屏入口，M634） | change add-harness-block-fullscreen：两类块产出 `.lumir-hp-block-slot` + 悬停钮（读屏名取既有词条 D124 / D156，形态取共享类）、点击交出的内容（代码块的呈现计划 / 表格元素）与遮罩读屏名的**消息内序号**（只数同类块、跨消息重数）、未闭合围栏没有入口而闭合那一帧起有；共享映射 `planCodeBlockOfDocument` 的两种文档来源（面板的纯字符串 / 编辑器的 CM `Text`）对围栏 / 缩进 / 超 64 KiB 三类块逐项一致（防漂移）。内容换代关闭遮罩的调用点（同 vault 重复装载不关、切 vault / 重载会话关）在 `harness-restore-block-defaults.test.ts` |
| `src/harness-panel.ts` + 真面板渲染路径（流式分片边界，2026-11-26） | change fix-harness-stream-boundary-newline-nov26：`finalizedUpTo` 的边界恒落在 `[0, source.length]`——对语料做**全部切点**的上界属性断言（尾换行 / 连续空行 / CRLF / 闭合围栏 / 未闭合围栏 / 列表 / 空源），两阶段分片的「冻结前缀 + 尾块 = 当前源」字符守恒属性，以及旧实现「源长 + 1」越界形状的反向验证；另用真 `createHarnessPanel` 排干 rAF 驱动 `text_chunk → flushChunks → 冻结块 / 尾块`，断言前一片以换行结尾时下一片首字符在尾块里（假 DOM 替身补 `lastElementChild` 一个属性——缺失会让封段判据恒真） |
| `src/image-thumb-cache.ts` + `src/harness-panel.ts`（缩略图缓存，2026-11-23） | 缩略图 blob URL 的有界 LRU：字节预算 / 条目上限（null 失败条目同计）、get 刷新顺序、活跃项不淘汰（活跃总字节可超预算、超限单图不误删）、put 后 prune 并 revoke 恰好一次、clear 全量释放；浏览器桩计数覆盖同图重贴命中、tray 重渲不重复建 URL、并发同图读回复用首个 URL、卡片移除淘汰非活跃、切 vault 全量 revoke 与必要重读，以及切 vault 后在途旧读回按读回世代整条作废（不建 URL / 不写缓存 / 不 apply / 不 toast） |
| `src/harness-context.ts` | 上下文组装（M343 / M412：路径恒注入、无卡片时只注入视口行号、携带卡片跳过视口、选区不自动注入）与 M606 的 chip 路径折叠纯函数 `collapseMiddleDirs`（两层及以上目录折成 `…/文件名`、根目录文件与一层目录原样、空串 / 尾斜杠等边界不伪造读数——深 / 浅两侧互为正反观测） |
| `src/style.css` + `src/harness-panel.css` + `src/preview/theme.ts`（滚动条分档注册表，M663） | change scrollbar-tiers-oct24：静态扫三个文件里凡声明 `overflow(-x\|-y): auto\|scroll` 的选择器（剔除注释、展开选择器列表、认 `hidden auto` 两值 shorthand、theme.ts 走 TS 语法树取 CM theme 对象），与注册表双向对账——**未登记即红**（拦新增容器）、**登记了但源码里已不存在即红**（拦改名 / 删除后的僵尸条目）；再按档位核验声明（细条 / 隐藏档必须实际持有该档声明且全档共用**同一份**规则，豁免档 MUST NOT 持有任何 `scrollbar-width` / `::-webkit-scrollbar` 声明，细条 / 隐藏档 MUST NOT 声明 `scrollbar-gutter`）。反向输入逐条造红：未登记容器 / 僵尸条目 / 5px 配方漂移 / 同档两处真源 / 豁免档写了声明 / 注释里的 overflow / theme.ts 嵌套对象 |
| `src/overlay-placement.ts`（浮层宽度 / 落点纯几何，M702） | change overlay-width-contract-oct24：`resolveOverlayWidth` 的 `clamp(内容固有宽, 下限, min(em 上限, 宿主可用宽))`（短内容不拉伸、极窄宿主收敛到可用宽、组件下限覆盖档位下限）、`placeOverlay` 的两侧锚定边取位移最小者（换边优先于长距平移、位移相同回落到组件默认边）、落点恒在宿主 inset 内、幂等与非法读数不制造 NaN。网格 host 240/320/420/700 × natural 140/240/490 × fontSize 12/25.56 同时覆盖「抬高 / 恰好放下 / 必须收窄」三类样本 |
| `src/style.css` + `src/harness-panel.css`（浮层宽度分档注册表，M702） | change overlay-width-contract-oct24：浮层壳 = 同时声明 `position: absolute\|fixed` 与 `box-shadow: var(--shadow-raise)`；与注册表双向对账（未登记即红 / 僵尸条目即红），再按档位核验声明——L / P 档 MUST NOT 持有裸 px `width`、文字随 `--lumir-hp-scale` 缩放的条目 MUST 有 `em` 上限、豁免档（健康反例）的宽度形态漂移即红、同一属性两条声明视为两处真源。反向输入逐条造红：未登记浮层 / ctxpop 定值回潮 / 删 em 上限 / 僵尸条目 / 重复登记 / 豁免档被改成定值 / 注释里的声明 |
| `src/preview/**`（replace 装饰责任登记，2026-11-27） | change register-replace-widget-contracts-nov27：扫全部 `Decoration.replace(...)`（纯隐藏 / widget / 工厂 / 简写属性 / `block: true`），按 `(file, owner, widget, span, 同组序号)` 与注册表双向对账——未登记站点即红、僵尸条目 / 同组序号漂移即红；每条登记七项责任（span / 显露 / 指针与只读 / 原生编辑 / 几何 / IME / 测试指针），锚点与测试路径必须当下可解析。单一实现另判：所有条目原生编辑指向 `absorbNativeEdit`、`src/preview/**` 无 `beforeinput`、`Decoration.replace` 无别名 / 解构引用。反向输入逐条造红：空注册表 29 站点、临时未登记站点、临时僵尸条目、合成序号漂移、锚点失效、别名引用 |
| `src/preview/math-lex-cache.ts`（按 Text 的词法缓存，2026-12-06） | change fix-block-math-partial-tree-dec05 返修：真实 `Text` 计数探针——同一 Text 多次取词法只分析一次、编辑 / 内容相同但对象不同的新 Text 重新分析、有 `$$` 时缓存全文与 span 且返回同一事实对象；缓存键是不可变 Text，WeakMap 不保留旧文档 |
| `src/preview/code-context.ts`（部分快照三态，2026-12-06） | change fix-block-math-partial-tree-dec05：`codeContextAt` 区分 inside / outside / unknown；快照树长度 = 文档长度时末位仍可判、否则前沿之后 unknown（不拿 live context 冒充快照）；真实完整树的围栏 / 缩进 / HTML 块与普通段落、截断快照长度后的 unknown 各一组，未知优先于节点链 |
| `src/quick-open.ts`（结果区行的展示拆分，M702） | `splitPathRowText`：真实候选路径拆成 prefix / dirs / name / suffix——目录前缀先收缩、文件名后收缩（单行尾省略会先吃掉文件名，M698 实测裁 42.5%）；目录尾 `/` 保留在 suffix，拼接后与原文逐字相同；文本里没有路径时整段作前缀，不抛错、不猜位置 |
| `src/**/*.css`（token 引用链静态防线，2026-11-24） | change fix-skill-menu-opaque-background-nov24：扫全部 CSS 的 `var()` 引用，逐条要求落到「CSS 定义 / 运行时赋值白名单 / 有效回退链」；回退必须**求值**（主引用未定义时回退里的每个 `var()` 都要能解析），所以 `var(--bg-raise, var(--bg))` 判红、`var(--border-strong, var(--border))` 判绿、主引用有定义时死回退不误报；白名单 `--lumir-hp-scale` / `--toc-depth` / `--cm-lp-table-columns` 双向核对（必须有 TS 赋值点、必须被 CSS 引用）。区分度：bare 引用与未定义回退链判红；注释里的 `var()`（反向排除）、主引用已定义时的死回退、跨文件定义判绿 |
| `src/harness-activity.ts`（活动在场状态机 + 按 vault 的 store，M770 / 2026-11-23） | change add-harness-activity-presence + change extend-harness-activity-across-vaults-nov23：`reduceActivity` 的相位 / 未读纯模型（发送与自动回合入 running、三类终态按该 vault 的 transcript 是否在屏幕分档未读、`aborted` 不产生也不清未读、进入快照只按 `in_flight` 回填且受世代 / `stopping` 两道闸、相位逐条委托 `reduceSendPhase`、新旧轮交错 11 行矩阵）；`createVaultActivityStore` 的按 vault 隔离、`of` 未知键不分配、`displayed` / `reset_view` / `drop` 的作用面、`rollbackSend` 的版本门（同相位的真实输入也挡下回滚）、`finishIfStopping` 只收口 stopping、`subscribe` 只在跃迁时触发、**没有通用 `retain` / 不读注册表 `path`**（源码反向断言）。断言直接落在模型返回值上，零 DOM |
| `src/harness-panel.ts` 接线层（活动记录的源码结构对账，M770 / 2026-11-23） | change add-harness-activity-presence + change extend-harness-activity-across-vaults-nov23：零 DOM 跑不起 `createHarnessPanel` 的**装配层**，对 `src/harness-panel.ts` / `src/main.ts` / `src/harness-activity.ts` / `src/vault-switcher.ts` / `src/harness-panel.css` / `src/style.css` 做结构对账——`handleEvent` 的记账排在 vault 过滤与轮次闸门**之前**、`projectActivity` 按 vault 早退、store 的 `dispatch` 只有一个写点、发送 / 停止按发起 vault 收口且回滚排在视图世代守卫之前、`resetView` 的 `clearActivityFor` 五点矩阵、`applyStoredLayout` 两条分支都发 `paneSettled`、`vaultChanged("", null)` 空哨兵无残留、cron 两条路径显式 `{ targetVault, viewToken }`、`drop` 只由显式删除 / 重定位按实际根调用、无通用 `retain`、三态取值与样式条款（空闲态零像素、行标记 6×6 / 无动画）。**行为竞态**（deferred Promise：A 动作 → 切 B → resolve / reject）在 `tests/visual/scenes/harness-vault-activity.spec.ts` 真 DOM 里判；真机判据归 `scripts/acceptance` 场景 252 / 253 / 721 |

不在这一层：DOM 交互、CodeMirror view、渲染与布局（归 `tests/visual`）、真实 WKWebView
下的行为（归 `scripts/acceptance`）。真 `EditorView` 需要 DOM，硬造只会得到一层假实现，
所以编辑器用假 `EditorHandle`，但会话内容用真的 `EditorState` 承载。

## 选型：零新增依赖 + Node 自带的类型剥离

- **运行期直接跑 `src/*.ts` 源码**（Node 的类型剥离），不预编译、不落产物：
  没有「跑的是不是当前源码」的核对，也没有第二套模块解释口径。`hooks.mjs` 只补一件事——
  src 内部用的是 bundler 口径的无扩展名相对导入（`from "./ipc"`），Node 的 ESM 解析器要
  全扩展名；钩子按 `.ts` 再解析一次。**不改 src 任何文件。**
- **不加 vitest / tsx / ts-node**：为一个 26 条断言的层引入测试框架与转译链，换来的是更慢的
  启动和一份需要跟着升级的依赖。`node:test` + `node:assert` 足够。
- **不装 `@types/node`**：`node-env.d.ts` 手写补齐用到的那几个 API（同
  `tests/visual/node-env.d.ts` 的惯例）。它是本层唯一「声明可能与真实实现漂移」的地方，
  用到的面很小（`test` / `mock.timers` / `assert` 的几个方法）。将来这一层扩面时，应优先
  换成正装 `@types/node` 并删掉该文件。

### Node 下限的取舍（本层唯一的硬约束）

类型剥离需要 **Node ≥ 22.6**（22.18 起默认开启，22.6–22.17 需 `--experimental-strip-types`，
`run.mjs` 自动带上）。而仓库 `README.md` 声明的开发环境下限是 `^20.19.0 或 >=22.12.0`：

- `>=22.12.0` 这一支没问题（flag 在，Vite 也支持）。
- `^20.19.0` 这一支**跑不了本层**：20.x 没有类型剥离，`run.mjs` 会直接红并给出升级提示
  （**不静默跳过**——留下一个「跑了但其实没跑」的绿，正是这一层要修的病）。
  该分支已 EOL（2026-04-30），且 Vite 8 自身要求 `^20.19 || >=22.12`。

即：本层把 Node 下限抬到 22.6，README 那行未同步（README 不在 M153 的改动面，已作为
finding 上报）。替代方案是 tsc 预编译成 CJS 再打补丁替换模块边界——多一份产物目录、多一层
「产物是否最新」的核对，为的只是兼容一个已 EOL 的运行时，故未采纳。

## 目录

| 文件 | 职责 |
|---|---|
| `run.mjs` | 入口：探测类型剥离可用性 → 显式列出 `*.test.ts` → 起 `node --test` |
| `register.mjs` | 用 `node --import` 挂上解析钩子 |
| `hooks.mjs` | 解析钩子：无扩展名的相对导入按 `.ts` 再解析一次 |
| `harness.ts` | 测试替身：假 Tauri 后端（`window.__TAURI_INTERNALS__`）、假 toast 挂载点、假 `EditorHandle` |
| `syntax-tree.ts` | 「拿到覆盖整篇的语法树快照」的共享 helper（`completeTree`）——读语法树的用例一律先过它 |
| `*.test.ts` | 用例 |
| `node-env.d.ts` | 用到的 Node API 的环境声明 |
| `tsconfig.json` | `tsc --noEmit` 的类型防线（`gate.sh` 的 `tsc-unit`） |

替身边界取在**平台边界**（Tauri invoke、toast 挂载点）而不是业务模块边界：`src/ipc.ts`、
`src/diagnostics.ts`、`src/save-controller.ts` 都是仓里那一份真代码，只有「机器」那一侧是假的
（与 `tests/visual/scenes/tauri-stub.ts` 同一口径）。未注册的 command 一律以 fixture 错误
reject，避免「测试没实现的命令」变成静默怪现象。

## 纪律

- 新增纯逻辑先在这里补断言：这一层的价值是「秒级、可复现、坏了一看就懂」，不是覆盖率数字。
- **读语法树的用例先过 `completeTree`（`syntax-tree.ts`）**：`syntaxTree(state)` 读的是 state
  构造时定格的 **field 快照**，而初始解析只有 20ms 墙钟预算；机器有负载（多 worktree 并发）时
  快照残缺，`ensureSyntaxTree(...) !== null` 这条守卫守的是另一棵树（context），既造成假红，
  又让「MUST NOT 命中」类负向断言因节点缺失而假绿。坑的完整说明与确定性读数见该文件头。
- 三个 `.mjs`（runner 与钩子）不参与 `tsc`（`checkJs` 关）：它们的正确性由「每次门禁都真的
  跑它」承担，不靠声明文件。
- 类型剥离只认**可擦除语法**：`enum`、构造函数参数属性之类会在运行期直接抛
  `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`。本层没开 `tsc` 的 `erasableSyntaxOnly`——`src/preview/*`
  里已有参数属性，开了会让这一层因为别处的写法而红；踩到时按报错改写法即可。
