# Backlog — findings 与待裁决队列
唯一的积压载体。**一条 = 一个可关闭单元**：只留结论 gist + 证据指针 + 出口 / 下一动作；叙述与过程状态进 git 历史、`.tower/comms/`、`.local/`。场景清单见 [COVERAGE.md](../scripts/acceptance/COVERAGE.md)，长期口径与已裁暂缓见 [standing-decisions.md](specs/standing-decisions.md)，运行纪律见 [scripts/acceptance/README.md](../scripts/acceptance/README.md)。维护规则：`#decide` 只收价值取舍 / 产品语义（客观可核的由 tower 裁并记录）；**已裁项不留在 `#decide`**——裁决结论随实施条目走（工作项点名裁决与日期），长期口径迁 standing-decisions；`#fix` 客观可核；`#probe` 需实验；`#check` 证据不足；`#hygiene` 已定案的小收尾。**核销即删除、不留索引**（2026-10-12 Alex 裁决），**修复 PR 同批删除对应条目、reviewer 合并前核对**（2026-10-24）；含长期口径时迁 standing-decisions，不留在本文件。**只记改变未来动作的信息**（2026-10-16 Alex 裁决）；**体量红线 80 行**（Alex 2026-10-24，自 300 下调），不为压行数删活条目；引用用主题关键词锚，MUST NOT 用编号或行号；finding 落账率由批次收尾核对（`.tower/comms/findings/` 新增数 = 新增条目数）。出口由 `scripts/backlog-check.mjs` 机器判定（完成标记 / 缺出口 / 重复或死 finding 指针 / 记录在案无 canonical 居所 / 80 行硬上限，无 ratchet、无既有豁免；随 docs-check 跑）。
## 待 Alex 裁决（`#decide`，一行一题）
- **`harness.subagents` 整节 / 权限 / 阈值诊断是否进设置面板**（M865）：`in_settings_scope` 只放行 `harness.subagents.enabled`，整节形状 / 夹取、权限规则、`loop_max` / `warn_ctx_pct` 的 warning 只进 console；扩不扩「设置面范围」是产品语义，扩则同批补诊断文案（当前登记为 log-only 豁免）。
## 待修 findings（`#fix` / `#probe` / `#check` / `#hygiene`；★ = 首批已裁决项，无需 Alex 即可立项，按行序执行）
- `#check` **坐标类点击落在目标盒内却未生效**（2026-12-29，场景 883 首跑：⌘-点击窗口局部点 (1180,21) 落在「Harness 面板」toggle 盒内，自报屏幕点也在盒内，但面板没开；改 AXPress 节点点击后 PASS）→ 下一动作：按通道差异做一次探针（同一坐标上 AXPress 与 CGEvent 坐标点击对照，含窗口是否被遮挡 / 前台），归因后决定保留哪条判据；在此之前 883 用节点点击，位置判据由 `tests/visual/scenes/titlebar-identity.spec.ts` 守。
- ★ `#fix` **harness 默认 `wire_api` 切 `chat_completions`**（Alex 2026-10-25 裁）→ 下一动作：`src-tauri/src/config.rs` 的 provider 缺省 `wire_api` 改 `ChatCompletions`；实施项注明支持矩阵（v1 仅 kimi 实现 chat 档，DeepSeek 回落 `responses`，回落告警口径随默认值调整），同步 `openspec/specs/harness/spec.md` / `docs/specs/config-reference.md` 与 `session_open.wire_api` 用例。
- ★ `#fix` **超限轮 usage 读数**（Alex 2026-10-25 裁）→ 下一动作：错误路径拿得到 usage 时同样 `record_usage` 并 emit `usage`；补一条超限轮读数用例（`src-tauri/src/harness/turn.rs` 成功分支之外）。
- ★ `#probe` **摘录卡插入后的键盘注入**（Alex 2026-10-25 裁，见 `docs/specs/standing-decisions.md`）→ 下一动作：对序列化与对话记录场景（83/85）用 `channel: cgevent` 对照 AXPress 插卡后的素材注入；按探针结果判断，不预设产品缺陷。
- ★ `#probe` **vault 切换 perf 端点**（Alex 2026-10-25 裁：用相对回归，见 `docs/specs/standing-decisions.md`）→ 下一动作：按 M283 草案 §6.4（`openspec/changes/archive/2026-09-28-vault-switch-restore-perf/design.md`）加 `vault-switch` 端点（≈2500 项合成 vault + 40 标签会话，记总时长与三段 `phaseMs`），判据沿用 `docs/specs/perf-measurement.md`「相对回归门禁」的既有口径（当次 median vs 滚动基线 median + 逐指标容忍线），不设绝对阈值。
- ★ `#hygiene` **菜单、重命名与行号基线复核**（Alex 2026-10-25 裁）→ 下一动作：先查文件/目录菜单圆角、重命名文字、行号与文末标记的差异原因；正常容差通过但零容差两次检出 4 张差异，见 `.local/missions/cleanup-dec25/README.md`。确认应有表现并按基线审阅规则过目后再更新。新现场（2027-01-01）：master 全量零容差核对判 46 张过期（`.local/missions/jan01/modeline-slim/stale-master.log`），其中空白行标记与退出确认两组 9 张的 modeline 仍是 12-19 精简前的样子，一直靠容差没红；change `slim-modeline-path-jan01` 已随本批更新这 9 张（读数 `.local/reviews/jan01-modeline-slim/extra-9/README.md`），其余全量扫描未做。
- `#fix` **harness usage 六键无消费点**（M533，low）→ 下一动作：核对 `currentUsageReadings` 下游后裁掉六键（`cacheTurn` / `cacheNote` / `cacheWrite` / `cacheWriteSession` / `cachedTokens` / `cachedTokensSession`）与映射、`last*` 转存；Rust 载荷与 JSONL 留存不动。
- `#fix` **孪生探测助手收敛**（M546 后，low）→ 下一动作：抽共享模块（`probeErrorCode` / 批量存在探测 / 失败重试口径），`reading-position.ts` / `vault-switcher.ts` 改 import；finding `20261016-worker-readpos-improve-reading-position-vault-switcher`。
- `#fix` **登录 shell PATH 解析失败静默回退**（M466，low）→ 下一动作：回落时发一条 `log_event`（解析超时 / 标记缺失 / 旗标不支持分类）并扩 `src-tauri/src/logging.rs` 白名单，别只留「继承 PATH」的静默降级。
- `#check` **输入框段末换行的 WebKit 覆盖** → 下一动作：对照 `.local/probes/m462-probe/readings.md` 与 `tests/visual/scenes/m831-harness-composer-codemirror.spec.ts`，只补现行模型未覆盖的 WebKit 落点；不照搬旧块模型探针。
- `#fix` **living spec 与实现矛盾无机器防线**（M418，low）→ 下一动作：提议 `docs-check` 增加「现状断言」检查（先例：harness ctx ⓘ 已是 hover 浮层）。
- `#fix` **decision 回填次序启发式**（M413，low）→ 下一动作：恢复路径改用面板记录的 `decision`（或按 call_id 配对），删 `src-tauri/src/harness.rs` 的 `restored_panel_messages` 里「同工具第 N 次」消费 approval sidecar 的启发式。
- `#fix` **单测计时预算在高负载下偶发红**（Alex 2026-12-19 裁：暂不动）：`scripts/gate.sh quick` 的 unit-tests 里「大库与 1MB 文档：万文件过滤保持在 100ms 内、当前行触发保持在 16ms 内」与「1MB 文档语法树解析预算」两条，在多 worktree 并行、负载 11 以上时 2026-12-19 共红 4 次（如实测 145.9ms），重跑即绿 → 下一动作：先出方案供 Alex 选（负载感知放宽预算 / 移到 perf 档），因涉及性能合同怎么守，不直接改。
- `#fix` **审批档位 / 沙箱级别闭集合前后端两份手抄**（原 M414 权限档位表，low）→ 下一动作：单一来源（Rust 生成或前端共享类型）；现值 `src/harness-panel.ts` 的 `TIERS` / `SANDBOX_LEVELS` 与 Rust 校验各一份。
- `#fix` **极端矮窗会话浮层越界**（M397，low）→ 下一动作：收紧 `placeSessPop` 纵向夹取（≲392px 时高度也要夹，现在只夹 top）。
- `#fix` **m303 `toBeVisible()` 对祖先裁切无区分度**（M397，low）→ 下一动作：补 overflow 祖先裁切断言（`geom.painted` 已有通道）。
- `#fix` **md 行含 inline widget 时高度表差**（M281，medium）→ 下一动作：定测量通道；只在 gutter 在场时复现。
- `#fix` **路径拼接同形副本**（M258，low）→ 下一动作：`src/main.ts` 的内联「父路径 + 末段名」改用 `src/tree.ts` 的 `relativePathOf`。
- `#fix` **启动恢复让位判定 / `commit_vault_open -> bool`**（M171）→ 下一动作：补 `root.is_some()` 测试；删恒真返回值（`src-tauri/src/commands.rs` 的 `commit_vault_open` 恒 `true`）。
- `#fix` **pendingMove 单槽双写者**（M530，low）→ 下一动作：登记口改队列，或改名回响未消费时 drop 排队（`src/tree.ts`）。
- `#probe` **在途停止丢 reasoning 回放项是否触发 400**（M369，medium）→ 下一动作：下批排真 API 探针；在此之前 MUST NOT 当缺陷修。
- `#check` **会话留存路径两处真源**（M433）→ 下一动作：对照 `src-tauri/src/harness/session.rs` doc 与 `src/ipc.ts` 注释，收一份（两处现都写 `sessions/<vault 稳定 id>/<id>.jsonl`）。
- `#check` **gutter 1px 右缘**（M281）→ 下一动作：先确认原缺陷指 md 还是 code；`src/preview/theme.ts` 的 `border:none` 是 md 侧有意口径。
- `#hygiene` **预览标签退场后的陈旧注释** → 下一动作：修正 `src-tauri/src/vault_session.rs` 与 `src-tauri/src/vault_registry.rs` 中“预览标签不入盘”的旧表述，重导出对应绑定；同步 `scripts/acceptance/scenarios/19-vault-switch-guard.md` 的步骤名，保留明确的历史说明。
- `#check` **选区底色在三类内容下被遮挡** → 下一动作：复核 callout、frontmatter 和代码变量绑定底纹，先明确各自的选中态语义；不再重复排行内代码药丸与引用块采样重标。见 `docs/specs/design-tokens-v1.md` 与 finding `20260928-worker-selection-contrast-m291-bug-in-flow-code-callout-frontmatter`。
- `#check` **历史聚合逐项对账**（M240 表格全屏 / M101–M186 编辑器·键位·shell·系统 / M144 套件表达力与文档指针 / M164 多 vault）→ 下一动作：一个对账 mission，逐子项给三分类（现覆盖 / 失效 / 转独立条目），未分类项不得删；子项明细见 git 历史。编辑区子项已于 2026-12-14 对账一轮（`.local/reviews/fix-stale-editor-contracts-dec14/backlog-reconciliation.md`）：Alt+Shift token、`\$` 转义两项现已覆盖，移出本条；编辑区余项 mathSpanCrossed 窗口（并入总体盘点 6.3 a6）、围栏行尾 `$...$` 的 ⌃B、相邻 grid 表连排的 ⌃N/⌃P、隐藏管道符 `display:none`、cell 内容区间公式两处真源、构造函数参数属性（`tests/unit/tsconfig.json` 注释指向本条）。
- `#hygiene` **验收套件 README 的双反斜杠示例** → 下一动作：`scripts/acceptance/README.md` 的 `(?![\\s\\S])` 示例改单反斜杠（代码跨度内无需二次转义），并核对该段其它正则示例的转义层数。
- `#hygiene` **`run.mjs --help` 退出码** → 下一动作：加 `--help` 分支打印用法并 `exit 0`（现无该分支），本地跑一次确认退出码与用法文本。
- `#hygiene` **日志文本语言口径**（M282 遗留）→ 下一动作：按 M267 裁决「日志固定英文、存量中文不改写」把口径写进 `src-tauri/src/logging.rs` 模块头，并核对 M282 之后新增的日志文本无中文。
- `#hygiene` **tabs 菜单死选择器** → 下一动作：核对 `src/style.css` 中 `.tab-menu-item` 与 `src/tabs.ts` 实际类名；清理无消费者的规则，同步 `tests/visual/scenes/tab-menu.spec.ts` 的 CSSOM 断言。
- `#hygiene` **外链打开失败无可感知反馈** → 下一动作：`src/harness-panel.ts` 的 `openExternalUrl(href).catch(() => {})` 改为失败给 toast（文案走 deck）。
- `#hygiene` **composer 光标 reveal 无 chromium 断言** → 下一动作：补一条断言（`tests/visual/scenes/` composer 族：光标进入视口后被 reveal）。
- `#hygiene` **重启恢复门改动态分流** → 下一动作：`stopApp` 前读 `restoredTabCount>0`，按是否有恢复内容决定是否走恢复门。
- `#fix` **捕获锚在文档原点时运行期不写回**（M280 残余）→ 下一动作：`src/scroll-position-view.ts` 的 `anchor === 0` 提前返回也写回，补判据。
- `#fix` **切换文档时图片放大层未退出** → 下一动作：把 `src/lightbox.ts` 现有 `close("document")` 接入 `src/main.ts` 的 `closeDocumentOverlays`，同步过期注释并核对重复状态机。
- `#probe` **长 chain 注入（8–19 chord）可靠性** → 下一动作：跑一轮量落地率与「可点节点」判定边界，结论落 `scripts/acceptance/README.md`「已知边界」。
- `#fix` **会话浮层快速关→再开重复历史行**（M392）→ 下一动作：复现并定位重复行来源后修，补一条真机判据。
- `#fix` **表格全屏遮罩内点过链接后 Esc，打开命令有约 5ms 不认表格**（Alex 2026-12-12 裁「记 backlog」）：用户碰不到（人手间隔远超），测试已改条件等待（`tests/visual/scenes/m240-table-fullscreen-links.spec.ts` 6.8，读数见归档 `align-snapshot-link-activation-dec11` 的 readings 第七节：Esc 后 2ms 命令门为假、7ms 为真）→ 下一动作：查关闭后表格模型 / 视口恢复为何晚一帧（疑在 `focusPreservingReadingPosition` 之后）；触发再议：真机或用户报告出现「Esc 后立刻 ⌘J 打不开」。
- `#probe` **窗口拖拽在本机当前环境不生效**（2026-12-07，change `fix-dsh-driver-drag-fidelity-dec07` 诊断；四条候选假设与「DSH CUA helper 拦截」假设已证伪且读数落盘；**Safari 对照未落盘、产品侧未排除**——见 `openspec/changes/archive/2026-12-07-fix-dsh-driver-drag-fidelity-dec07/design.md`）→ 下一动作：在窗口拖拽可用的环境复跑场景 39 确认断言仍有效（KimiCU 2026-12-06 PASS）、补做 Safari 原生标题栏对照并落盘读数，并查本机环境差异（注入进程的辅助功能 / 输入监控授权、Stage Manager、HID 卡键）；证据 `.local/acceptance/2026-12-07-dsh-drag-probe/`。
- `#fix` **100k 密集列表用例贴着 30s 超时**（2027-01-01 批次）：`tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」在负载低于 4 时单跑要 28.5–29.1s，负载一高，整档就超时。本批红了 3 次，master 上也会红，读数见 `.local/missions/jan01/integrate/100k-reruns.log` 与 `.local/missions/jan01/quote-disabled/lists-100k-env.md` → 下一动作：先查耗时是花在 fixture 装载上，还是花在预算本身上。再出方案给 Alex 选：把 fixture 装载挪出计时区、放宽 test timeout、或移到 perf 档。性能口径涉及裁决，不自行放宽。
- `#fix` **link-suggest 单测间歇红**（2027-01-01 批次）：`tests/unit/link-suggest.test.ts`「触发：只认普通行内 [[」的 state 没先过 `completeTree`。高负载下 20ms 解析预算用完，被测函数会返回 null，和 `tests/unit/syntax-tree.ts` 文件头记的是同一个坑 → 下一动作：用例先 `completeTree` 再断言，并复核同文件其他用例。
## 承接残项（长期口径 + 未闭合尾巴）
- **会话入口三份提案已撤回**（2026-12-29）：`extend-session-activity-dec26` / `extend-session-vault-activity-dec26` / `extend-session-reuse-dec28` 移到 `openspec/changes/archive/` 下三个带 `2026-12-29-withdrawn-` 前缀的目录；承接：change `relay-session-cua-dec29`（原执行器经转接驱动借用会话授权）。下一动作：不要再按「逐场景白名单 + 会话入口」形态提案。
- **两份验收工具提案已撤回**（2026-12-31，Alex 采纳）：`repair-session-consent-dec28`（实现随会话入口删除，未回应不等于拒绝已由宿主本身成立）、`protect-driver-profile-dec26`（独立驱动无授权亦无需求，配置保护代码保留）移到 `openspec/changes/archive/` 下两个带 `2026-12-31-withdrawn-` 前缀的目录；承接：change `relay-session-cua-dec29`。下一动作：要恢复独立驱动先取得「另起进程自动放行应用控制」的授权。
- **describe-config 面板**：Alex 裁「中期另立项」；照 `describe-bindings` 做「每键生效值 / 出厂值 / 改法」，config 参考文档已由 M247 落地 `docs/specs/config-reference.md`。
- **`vault-open-ignore-set` 未完成项**（M327）：7.2 / 9.3①②⑤ 真机反向验证、10.4 visual 门禁、8.3 残余档复采；下一动作：并成一个小验收 mission。
- **UX 重做批（攒批）**：宽表横向溢出裁切是否预期、Emacs 档 3 与全产品键位、会话名钮可发现性；下一动作：随 UX 重做会话一起做。
- **dogfood 性能专项（攒批）**：`open-1mb-file` 端点仍是占位口径、vault 打开 / 切换仍同步；下一动作：专项立项时拍板。（内存一项已由 change `trim-resident-memory-jan01` 处理，见下条。）
- **常驻内存可省项候选**（合同值已由 ADR 0019 裁为 phys_footprint 合计 <150MB，与门禁同数；拆账见 `docs/specs/perf-measurement.md` §4「2026-12-31 拆账结论」）：代码大纲的 8 个 lezer 解析器懒加载（footprint 约 −6MB）、代码块着色 legacy-modes 懒加载（约 −3MB）。出口：本机读数逼近 150MB 或做内存专项时立项。
- **输入法组合结束后的分片耗时是否迁入性能测量**（Alex 2026-12-11 裁决暂缓）：`tests/visual/scenes/editing-oracle.spec.ts` 现要求本地解析分片扣除 dispatch 后最大耗时 <30ms，整链 dispatch 至多一次；旧整回调 60ms 不再适用。出口：负载复核后仍持续误报，或需在 CI 执行墙钟预算时再议。
- `#fix` **输入来源追踪的修饰键清单不含 CapsLock / Fn / AltGraph**（unify-selection-focus-style-dec16 评审 r2 P3-a，low）→ 下一动作：给 `src/input-source.ts` 的修饰键集合补 CapsLock / Fn / AltGraph（先确认各键的 `event.key` 形态并补单测）；现状是 macOS WKWebView 上单按它们会把 `data-input-source` 切成 keyboard，只让已持焦按钮显 1px 框。
- `#hygiene` **非交互持焦容器缺指针来源的独立视觉断言** → 下一动作：在 `tests/visual/scenes/selection-focus-style-dec16.spec.ts` 补指针来源下 `[tabindex]` 非交互容器无默认焦点框的断言；对照 `src/style.css` 的 `data-input-source="pointer"` 规则。
- `#hygiene` **指针接管基线首拍只建基线**（popup-nav-pointer-cursor-dec16 评审 r1 P3-1，low）→ 下一动作：不改（应用启动后从未有 mousemove 时第一拍只建基线，连续移动下一帧即接管，用户不可感知）；触发再议：有用户可见的首拍丢失报告。
- `#check` **真机 945 只覆盖大纲浮层，其余浮层无真机证据**（popup-nav-pointer-cursor-dec16 评审 r1 P3-2）：筛选框键入、vault 删除确认、harness 三菜单焦点即游标、长列表真滚动只在 Chromium 矩阵 / 单测里覆盖 → 下一动作：需要时补 vault 与 harness 菜单的真机步（design §8 已记「未做长列表真滚动夹具」）。
## 待真机验收（未收口；场景清单与 item 编号见 COVERAGE.md）
- `02-math-click`（item 2）→ 下一动作：真机判定「公式后 ⌃B 是否 1–2 次」（AX 不暴露光标 / 选区）。
- 左栏拖拽（场景 159）→ 下一动作：Alex 手拖复验根落点（M538）。
- **跨面粘回文本后的撤销观察** → 下一动作：单独核对 `145-harness-composer-kill-yank` 关联的 `mod+z` 观察是否仍适用于当前输入框；跨面粘回的通过记录不代替撤销判定。
## 归档跟踪队列
- **`add-external-change-marks-jan01`**：五要件齐；归档等有序链前两环 `slim-modeline-path-jan01` → `fix-titlebar-slot-align-jan01` 先归档（Alex 2027-01-01 裁决：那两份由其会话自己归档）。
