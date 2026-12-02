# Tasks: fix-input-face-ime-keys-dec02

> `openspec/specs/**` 活跃期只读；规格变更只写本 change 的 delta。
>
> 实现批记录（2026-12-02）：全部任务已执行。真机场景 892 首轮因同机安装版 Lumir 实例挡跑
> （`assertNoForeignLumir`，pid 47521）登记环境 INVALID（非 `NATIVE_IME_NOT_RUN`）；随后在
> master 重跑 **PASS**，详见 `proposal.md` 节点 2。

## 1. 合同与共享模块

- [x] 1.1 `docs/specs/text-input-faces.md`：把 T4 扩展为「组合期与 IME 确认拍的就地键归输入法」，
      引用既有输入面清单 / `REGISTRY`，不另建第二份清单；补「原生面确认拍不 `preventDefault`、
      composer 保持吞键语义」与「确认窗只作用于无修饰 Enter」两条边界。
- [x] 1.2 新增 `src/ime-keys.ts`：`isImeKeydown`；从 `src/harness-panel.ts` **原样搬移**
      `ImeKeyGate` / `IME_CONFIRM_WINDOW_MS` / `imeKeyGate` / `imeGateCompositionStart` /
      `imeGateCompositionEnd` / `imeGateKeydown`；新增 `imeEnterAdmission` 与 `bindImeLifecycle`
      （零 DOM 依赖）。
- [x] 1.3 `src/harness-panel.ts` 删除本地副本、改从共享模块导入；composer 入口判定顺序不变。

## 2. 四个缺陷面接共享准入

- [x] 2.1 文件树内联编辑（`src/tree.ts` 的 `wireEdit`）：Enter 提交 / Escape 取消先过
      `imeEnterAdmission.blocks`；组合期与确认拍不提交、不取消、不 `preventDefault`。
- [x] 2.2 文件内搜索（`src/search.ts` 的 `onKeydown`）：Enter / ⇧Enter 先过 `blocks`；Escape
      仍归 `escapeRouter`。
- [x] 2.3 设置网页访问 origin 输入框（`src/settings-panel.ts`）：Enter 新增先过 `blocks`。
- [x] 2.4 harness 审批理由两处（`src/harness-panel.ts`）：`⌘Enter` / `⌃Enter` 先过
      `isImeKeydown`；无修饰 Enter 仍不做决定。

## 3. 迁移存量重复双条件

- [x] 3.1 `src/keys.ts` / `src/escape-router.ts` / `src/bindings-panel.ts` / `src/goto-line.ts` /
      `src/quick-open.ts` / `src/toc.ts` / `src/vault-switcher.ts` / `src/quit-dialog.ts` /
      `src/settings-panel.ts` 的 `event.isComposing || event.keyCode === 229` 改走
      `isImeKeydown`；Enter 作为接纳动作的 Quick Open / TOC / vault / goto-line 接
      `imeEnterAdmission`。
- [x] 3.2 `src/link-suggest.ts` 的 `accept` / `move` 双条件改走共享谓词；`src/editor.ts` /
      `src/main.ts` 的 wikilink 候选准入同样迁移。
- [x] 3.3 `rg` 复核：`src/` 下不再存在 `isComposing` 与 `keyCode === 229` 的手写 OR 副本
      （CM 自己的 `compositionStarted` / `InputEvent.isComposing` 过滤不在本条面内）。

## 4. 清单与静态对账

- [x] 4.1 `tests/unit/text-input-faces.test.ts` 的 `REGISTRY` 每面新增 `ime` 策略列
      （`enter-admission` / `ime-gate` / `predicate` / `none`），条目必须与源码实际接入一致。
- [x] 4.2 新增静态判据：**处理普通 Enter 的 `enter-admission` 处理器必须调用实际
      `admission.blocks()`**（只挂 `isImeKeydown` 即红——谓词挡不住 end-first 确认拍）；
      策略声明必须真在用；`none` 声明不得与本地 Enter/Escape 处理并存；新增输入面未登记照旧红。
- [x] 4.3 反向探针：临时给一个已登记面加未接共享策略的 Enter 处理器、临时新增一个未登记输入面，
      两条判据分别实测判红（读数见 `.local/probes/input-ime-dec02/reverse-red-static-*.log`）。

## 5. 测试（先红后绿）

- [x] 5.1 新增 `tests/unit/ime-keys.test.ts`：谓词真值表；确认窗三条序；普通 Enter / ⇧Enter /
      `⌘Enter` / 窗口外 Enter 正向对照；`imeEnterAdmission.blocks` 完整矩阵。
- [x] 5.2 `tests/unit/harness-ime-enter.test.ts` 改从 `src/ime-keys.ts` 导入，8 条既有状态机
      单测逐条仍绿。
- [x] 5.3 新增 `tests/visual/scenes/input-face-ime-enter-dec02.spec.ts`：tree 重命名 / tree 新建 /
      search / settings origin 四组，每组三种序列 + 普通 Enter 正向 + Escape；断言无提交 /
      无创建 / 无导航 / 无 `settings_apply`、编辑态与文本保留、`defaultPrevented` 符合让路口径。
      另补 Quick Open / TOC / vault / goto-line 的 end-first 不动作 + 普通 Enter 正向（共 15 条）。
- [x] 5.4 回归：`selector-aria-ime-nov25`、`m361-harness-ime-enter`（chromium + webkit-realua）、
      `text-input-select-all-nov26`、`m734-settings-panel`、`quick-open*`、`tree-menu`、
      `default-note-name-nov24`、`quit-dialog-escape-nov27`、`m627-composer-select-all`、
      `m831-harness-composer-codemirror` 全绿。
- [x] 5.5 每条新增断言做**反向必红**实测：旧实现整场红、确认窗关掉 / 处理器未接策略 / 声明与实现
      不符 / 未登记输入面 / 手写副本 / 正向动作被移除逐条判红，恢复后判绿；两次读数落
      `.local/probes/input-ime-dec02/reverse-{red,green}-*.log`。另做「退化谓词」探针：保留
      `imeEnterAdmission()` 与 `bindImeLifecycle`、只把 `ime.blocks` 换成 `isImeKeydown`，静态判据
      与 Quick Open end-first 行为用例同时判红（`reverse-red-static-degraded-predicate.log` /
      `reverse-red-browser-degraded-predicate.log`）。

## 6. 验收场景（真机合成通道）

- [x] 6.1 扩展 `scripts/acceptance/driver/ime-driver.mjs`：新增 `native-input` case，按选择器派发
      `compositionstart` / `keydown`（显式覆盖 `isComposing` / `keyCode`）/ `compositionend`
      三种序列 + 普通 Enter / Escape，读 DOM 事实（编辑态是否在、值、焦点、搜索计数、设置状态行）。
- [x] 6.2 新增验收场景 892（tree 重命名 / 新建、search 三类序列 + 普通 Enter 正向 + Escape），
      断言读驱动 JSONL；正文如实声明「合成事件、非原生 IME，原生 TSM 仍归 156 / 262 人工矩阵」。
- [x] 6.3 真机执行该场景：**PASS**（`status.txt` = PASS，42 条断言 / 0 FAIL，场景 20.2s；
      `.local/acceptance/2026-12-02/892-input-face-ime-enter-dec02/`）。r1 的
      「右键目标在可视区外」归测试 oracle 缺陷，改用 `aaa-` 前缀的靠前文件后通过。这是真实
      WKWebView 里的**合成 IME 序列**，不证明原生 TSM / 候选窗；`NATIVE_IME_UNREACHED` 边界仍在，
      MUST NOT 读成原生输入法 PASS。

## 7. 门禁与归档记录

- [x] 7.1 `pnpm test` 全绿（2248/2248）；根 `tsc --noEmit`、`tests/visual` 的 `tsc --noEmit` 全绿；
      目标 visual 场景 11/11 + 回归 29/29 + 135/135 全绿。不跑全量 visual（由主会话统一跑）。
- [x] 7.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（40/40）；
      `node scripts/openspec-archive-check.mjs` 门禁模式 PASS（11 份 delta / 9 条 MODIFIED /
      133 段 / 无静默丢段）；`bash scripts/docs-check.sh` PASS；`node scripts/acceptance/run.mjs --check`
      316 场景 PASS。
- [x] 7.3 变更提交到 mission 分支（不 merge、不归档、不 push）。
- [x] 7.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS /
      native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。

## 8. 评审返修（K3 changes requested，2026-12-02）

- [x] 8.1 **P2-1**：`containsImeGuard` 拆为 `containsAdmissionBlocks`；`enter-admission` 处理器的
      Enter/Escape 必须调用实际 `admission.blocks()`，`isImeKeydown` 只允许 Escape-only /
      组合键动作。补 Quick Open / TOC / vault / goto-line 的 end-first 不动作 + 普通 Enter 正向；
      退化谓词反向探针双红（静态 + 行为）。
- [x] 8.2 **P2-2**：补 `quick-open` / `toc-outline` / `vault-workspace` / `keymap-commands`
      四份 MODIFIED delta（整块复制 living requirement，写明 end-first 不动作、确认窗外普通
      Enter 保持原行为）；修正 proposal Impact 与「等价迁移」表述。
- [x] 8.3 **P3**：`docs/specs/text-input-faces.md` 把「⇧/⌘/⌃/⌥Enter 不被确认窗吞」限定到原生
      `imeEnterAdmission` 面；明确 CM composer 沿用既有 `ImeKeyGate`（按 `event.key` 判定，
      窗内 `⇧Enter` 被吞是既有语义），不为迎合文档改变 composer。
- [x] 8.4 返修后复跑：`pnpm test` 2248/2248；新视觉 15/15；回归 164/164；根 / visual tsc exit 0；
      docs-check PASS；validate 40/40；archive-check PASS（17 份 delta / 14 条 MODIFIED / 259 段）。
- [x] 8.5 真机 892 复跑 PASS（42 断言 / 0 FAIL，场景 20.2s）；r1 的右键目标可见性归测试 oracle
      缺陷，按 47b 的「靠前文件」惯例改用 `aaa-ime.md`，未用坐标硬绕。合成序列边界如实保留。
