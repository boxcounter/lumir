# Proposal: 文本输入面的就地键统一做 IME 准入（Enter / Escape 模式修复）

- Change ID: `fix-input-face-ime-keys-dec02`
- 日期: 2026-12-02
- 角色: Alex Lee（缺陷报告 / 裁决），AI agent（诊断与起草）

> 评审记录
> 节点 1（提案评审）：**通过**（2026-12-02）。Alex 对第三项「IME 模式下 Enter / Escape 会提交、
> 导航或关闭」的模式问题无异议，并要求安排处理；批准范围：把输入面就地键的 IME 准入收口为一份
> 共享谓词 + 可复用的 Enter 双序准入，覆盖文件树内联编辑（重命名 / 新建）、文件内搜索、设置
> 网页访问 origin 输入框、harness 审批理由，并迁移存量重复双条件；不新增键位、不改筛选策略、
> 不改视觉。
> 诊断依据：`.local/probes/tree-ime-enter-dec02/evidence.json`（三种合成序列均提交
> `fs_rename_entry` 并退出编辑）与基线 `73e387d4` 的当前工作树复核。

## Why

文件树内联重命名的缺陷不是「少了一行判断」，而是**输入面就地键的 IME 准入没有单一来源**：

1. `src/tree.ts:1076-1087` 的 Enter / Escape 处理器没有任何组合期守卫。真实 WKWebView 的三种
   序列都会提交 `fs_rename_entry` 并退出编辑：
   - `compositionstart → Enter(isComposing=true, keyCode=229)`；
   - `compositionstart → Enter(isComposing=false, keyCode=229)`；
   - `compositionstart → compositionend → Enter(isComposing=false, keyCode=13)`（WebKit 先派
     `compositionend` 再派确认 keydown，`isComposing` 已复位）。
2. 同类形态在其它面各有各的写法：`src/search.ts:219-239` 完全没有守卫，Enter / ⇧Enter 直接
   `findNext` / `findPrevious`；`src/settings-panel.ts:3123-3127` 只有 `!event.isComposing`；
   `src/harness-panel.ts:9037-9043` 与 `:9607-9613` 同样只有 `isComposing`。
3. 已有正确实现的只有 TOC / vault / Quick Open / goto-line / 键位面板 / keys / escape-router /
   link-suggest 等处的**逐文件副本**（`isComposing || keyCode === 229`），以及只服务 composer 的
   `ImeKeyGate`（`src/harness-panel.ts:1703-1763`）。上一轮 `fix-selector-ime-aria-nov25`
   明确只修 TOC / Vault、不抽共享函数，模式于是继续在别的面漏网。
4. 只判 `isComposing || keyCode === 229` 仍然挡不住 WebKit 的**确认拍**：确认 keydown 可能
   `isComposing=false` 且 `keyCode=13`，必须用 `compositionstart` / `compositionend` 自跟踪出
   一扇短确认窗。这条机制今天只活在 composer 里，原生输入面无法复用。

`docs/specs/text-input-faces.md` 的 T4 目前只写 `⌘A` 的组合期让路，没有覆盖 Enter / Escape 这类
**会执行产品动作**的就地键；四份 living spec（`file-tree` / `in-file-search` / `settings` /
`harness`）也没有对应的行为条款。缺陷因此是合同缺口，不是四个孤立案例。

## What Changes

1. **合同扩展**（`docs/specs/text-input-faces.md`）：把 T4 从「组合期 ⌘A 归输入法」扩成
   「组合期与 IME 确认拍的就地键归输入法」，明确：组合期（`isComposing` / `keyCode === 229`）
   任何就地键 MUST NOT 执行产品动作；以 Enter 作为提交 / 接纳动作的输入面 MUST 用组合生命周期
   确认窗挡住 WebKit 的 end-first 确认拍；确认拍 MUST NOT `preventDefault`（原生输入面交还
   平台）。条款引用既有「输入面清单」与 `REGISTRY`，不另建第二份清单。
2. **共享模块**（新增 `src/ime-keys.ts`）：`isImeKeydown(event)` 谓词；从 `harness-panel.ts`
   原样抽离的 `ImeKeyGate` 状态机（`imeKeyGate` / `imeGateCompositionStart` /
   `imeGateCompositionEnd` / `imeGateKeydown` / `IME_CONFIRM_WINDOW_MS`）；给原生输入面复用的
   `imeEnterAdmission()`（`compositionStart` / `compositionEnd` / `blocks(event)`）与
   `bindImeLifecycle(target, admission)`。模块零 DOM 依赖，可直接在零 DOM 单测里驱动。
3. **四个缺陷面接共享准入**：
   - 文件树内联编辑（重命名 / 新建文件 / 新建子目录）：Enter 提交、Escape 取消都先过
     `blocks(event)`；组合期与确认拍不提交、不取消、不 `preventDefault`，编辑态与输入串保留。
   - 文件内搜索：Enter / ⇧Enter 导航先过 `blocks(event)`；Escape 仍归 `escapeRouter`。
   - 设置网页访问 origin 输入框：Enter 新增先过 `blocks(event)`。
   - harness 审批理由：`⌘Enter` 拒绝先过 `isImeKeydown`（IME 确认拍是无修饰 Enter，
     `⌘Enter` 不需要确认窗）。
4. **迁移存量重复双条件**：`src/keys.ts`、`src/escape-router.ts`、`src/bindings-panel.ts`、
   `src/goto-line.ts`、`src/quick-open.ts`、`src/toc.ts`、`src/vault-switcher.ts`、
   `src/quit-dialog.ts`、`src/settings-panel.ts`、`src/link-suggest.ts` 的
   `event.isComposing || event.keyCode === 229` 全部改走 `isImeKeydown`；Enter 作为接纳动作的
   浮层（Quick Open / TOC / vault / goto-line）同时接 `imeEnterAdmission`，与 tree / search /
   settings 同一套双序准入。**这四面的 end-first 确认拍因此从「执行动作」变为「不动作」，是本
   change 的显式行为变化，不只是等价迁移**；`keys` / `escape-router` / `bindings-panel` /
   `quit-dialog` / `link-suggest` 的谓词替换才是等价迁移。迁移后源码里 MUST NOT 再保留该双条件
   的本地副本。
5. **清单静态对账**：`tests/unit/text-input-faces.test.ts` 的 `REGISTRY` 每面新增 `ime` 策略列
   （`enter-admission` / `ime-gate` / `predicate` / `none`）；扫描已登记文件里的 keydown 监听与
   `"Enter"` / `"Escape"` 字面量——声明了 Enter/Escape 处理却未引用共享模块即判红；新增原生
   输入面未登记照旧判红。
6. **测试与验收场景**：单测覆盖谓词、确认窗、原生准入矩阵；浏览器矩阵覆盖 tree（重命名与新建）、
   search、settings origin 的三种序列 + 普通 Enter 正向 + Escape，断言无提交 / 无导航 / 无添加、
   编辑态与文本保留、`defaultPrevented` 符合原生让路口径；Quick Open / TOC / vault / goto-line
   另补 end-first 不动作 + 普通 Enter 正向；扩展验收套件的 IME 驱动到原生输入框并新增真机合成
   场景（合成事件，不冒充原生输入法）。

## Non-goals

- 不新增键位、不新增作用域、不改任何筛选 / 候选 / 保存策略，不改视觉与布局，不更新视觉基线。
- 不把非输入面的 Enter / Escape 处理器（标签栏、树菜单、只读遮罩、lightbox 等）纳入本 change。
- 不改变 composer 的既有吞键语义：确认拍仍 `preventDefault` 且不发送、不换行；原生输入面确认拍
  只让路、不 `preventDefault`。
- 不另建输入面清单：清单真源仍是 `tests/unit/text-input-faces.test.ts` 的 `REGISTRY`。
- 不把 Playwright / 验收套件的合成事件写成「原生输入法 PASS」；原生 TSM / 候选窗仍归人工矩阵
  （验收 156 / 262）。

## Impact

- 影响的 specs：`file-tree`、`in-file-search`、`settings`、`harness`、`quick-open`、
  `toc-outline`、`vault-workspace`、`keymap-commands`。
- 影响的代码：新增 `src/ime-keys.ts`；`src/tree.ts` / `src/search.ts` /
  `src/settings-panel.ts` / `src/harness-panel.ts` 接共享准入；`src/quick-open.ts` /
  `src/toc.ts` / `src/vault-switcher.ts` / `src/goto-line.ts` 从组合期谓词升级为确认窗；
  `src/keys.ts` / `src/escape-router.ts` / `src/bindings-panel.ts` / `src/quit-dialog.ts` /
  `src/link-suggest.ts` 迁移到共享谓词。行为变化落在四个缺陷面与四个 Enter 接纳浮层的
  end-first 确认拍；其余为等价迁移。
- 影响的测试：`tests/unit/ime-keys.test.ts`（新增）、`tests/unit/harness-ime-enter.test.ts`
  （改从共享模块导入）、`tests/unit/text-input-faces.test.ts`（策略列与静态对账）、
  `tests/visual/scenes/input-face-ime-enter-dec02.spec.ts`（新增）、验收驱动与场景。
- 关联约束：渲染 / 交互缺陷合同先行（`docs/process/rendering-defect-contract-first.md`）；
  输入面合同 `docs/specs/text-input-faces.md`；不改写源文件铁律与真实 vault 只读不受影响。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `e95a6a41df6654529a5d50be271e598fffbb10fd`（K3 评审绑定 tip `b28528a4fefc6cba098df51d1a0f5b428a6d91cc`；实现提交 `5d9f345b`、返修 `0b3225dd`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 完整 gate（visual 档）`GATE RESULT: 14/15 PASS（SKIP 0）`，唯一 FAIL 为既有 `link-suggest` 计时单测超预算（41.49ms / 36.53ms vs 25ms），quick 复跑 `GATE RESULT: 13/13 PASS（SKIP 0）`（`.local/missions/input-ime-dec02/gate-visual.log` / `gate-quick-retry.log`）；`pnpm test`：`ℹ tests 2248 / pass 2248 / fail 0`（`.local/probes/input-ime-dec02/unit-full-r2.log`）；新视觉场景 `15 passed`；回归 `164 passed`；根 / visual `tsc --noEmit` exit 0；`bash scripts/docs-check.sh` PASS；`openspec-archive-check.mjs` 门禁模式 PASS；`validate --all --strict` 42 passed / 0 failed；`acceptance/run.mjs --check` 316 场景 PASS |
| native PASS | 是 | 场景 892 在 master 重跑 **PASS**（真实 WKWebView 合成序列；`.local/acceptance/2026-12-02/892-input-face-ime-enter-dec02/status.txt`，运行日志 `.local/missions/input-ime-dec02/acceptance-892-master.log`）；`steps.md` 41 条逐项 PASS，加顶部状态共 42 个 PASS 标记，0 FAIL。这是**合成 IME 序列**，不证明原生 TSM / 候选窗；`NATIVE_IME_UNREACHED` 边界仍在，MUST NOT 读成原生输入法 PASS |
| archived | 是 | 归档提交 `2bb2f59a08897df767cac0655c66ea24d1e04964`；`--archived` PASS（7 条 MODIFIED / 150 段 / 人工恢复 0 / 声明认领 0） |

**评审返修（K3 changes requested，2026-12-02）**：

- **P2-1**：静态判据改为「处理普通 Enter 的 `enter-admission` 处理器必须调用实际
  `admission.blocks()`」；补 Quick Open / TOC / vault / goto-line 的 end-first 不动作 + 普通
  Enter 正向；退化谓词探针在静态判据与 Quick Open 行为用例上双双判红后恢复判绿。
- **P2-2**：补 `quick-open` / `toc-outline` / `vault-workspace` / `keymap-commands` 四份
  MODIFIED delta，并修正本 proposal 的 Impact 与「等价迁移」表述——四个 Enter 接纳浮层的
  end-first 行为是显式变化。
- **P3**：`docs/specs/text-input-faces.md` 把 `⇧/⌘/⌃/⌥Enter` 不被确认窗吞的保证限定到原生
  `imeEnterAdmission` 面；composer 保留既有 `ImeKeyGate` 语义（窗内 `⇧Enter` 被吞不变）。

**五要件（归档前）**：

1. **方案已批准**：节点 1（2026-12-02）Alex 对第三项 IME 模式问题无异议并要求安排；实现期无静默
   扩 scope——行为变化只落在 proposal「What Changes」列出的四个缺陷面与 Quick Open / TOC /
   vault / goto-line 的 end-first 确认窗升级；其余重复双条件的替换为等价迁移。
2. **独立 reviewer**：K3 verdict **clean / merge**，P1/P2/P3=0，绑定 `b28528a4`（`.local/reviews/input-ime-dec02/k3-verdict.md`）。
3. **tasks**：30/30 全部勾选；6.3 真机 892 最终 PASS，无放弃项。
4. **门禁与真机证据**：machine PASS 与 native PASS 见上表，两者不互相替代；证据指针写记录时已 `ls`。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；
   `validate --all --strict` 42 passed / 0 failed；`docs/backlog.md` 归档跟踪队列有且仅有一条本
   change 条目（`bash scripts/docs-check.sh` PASS，78/80 行）。

**失败与 finding 归类**：r1 真机跑批的「右键目标在可视区外」归 **测试 oracle 缺陷**（场景选了
排序靠后的 `plain.md`），修正为 `aaa-` 前缀的靠前文件后 PASS；不计产品 FAIL。r1 之前安装版实例
挡跑归环境 INVALID。完整 gate 的 `link-suggest` 计时断言超预算在 quick 复跑未复现，归测试 oracle
缺陷（计时断言受并行负载影响），不计产品 FAIL。本轮无产品缺陷、无需求 / 视觉迭代。

**归档后记录**：

- **归档提交**：`2bb2f59a08897df767cac0655c66ea24d1e04964`。
- **包装器输出**：`Task status: ✓ Complete`；8 个 capability 更新（`file-tree: +1 added / ~1 modified`、`harness: +1 added`，其余 6 个各 `~1 modified`）；`Totals: + 2, ~ 7, - 0, → 0`；归档为 `2026-12-02-fix-input-face-ime-keys-dec02`。另有非阻塞 warning：`Why section should not exceed 1000 characters`。
- **修链**：`归档后修链 0 处（扫过 11 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 724 条相对链接，全部可达）`。
- **`--archived`**：`PASS（openspec/changes/archive/2026-12-02-fix-input-face-ime-keys-dec02：7 条 MODIFIED，对比 150 段；人工恢复 0 段，声明认领 0 段）`。
