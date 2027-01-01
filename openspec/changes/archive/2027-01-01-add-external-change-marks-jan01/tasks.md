# Tasks: add-external-change-marks-jan01

> 节点 1 通过后才开工。`openspec/specs/**` 活跃期只读，规格变更只写本 change 的 delta。

## 1. 探针

- [x] 1.1 `@codemirror/merge` 的 `unifiedMergeView` 与现有实时预览装饰共存探针：表格、图片、公式块、mermaid、
      frontmatter 盒前后插删除 widget，看几何与光标；结论写进 design §4（用它，或只用 `presentableDiff` 自出装饰）。
      结论：不共存（删除 widget 拆散表格 grid），只用 `Chunk.build` 自出装饰；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/probe/`。
- [x] 1.2 重载后比较耗时与有标记时滚动 / 光标移动帧耗时：1MB 与 512 KiB fixture 各测一次，定上限初值（design §3）。
      读数：差异 512 KiB 中位 29.8ms / 1MB 93ms；有标记帧（恰好 512 KiB）p50 8.3ms、p95 10.2ms、最大 15.9ms；上限维持 512 KiB。1MB 帧读数未取得（headless 装载超时）。最坏值（约 200ms 比较超时 + 约 50ms 补解析）写进 design §3。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/perf/`。

## 2. 基准

- [x] 2.1 外部变更自动重载前取基准（前台与后台标签）；已有基准不动；超上限不建。
- [x] 2.2 有标记时只读（design §2）：Compartment 拒收输入 + 事务层兜底；首次尝试编辑给提示；清除标记后恢复可编辑。
- [x] 2.3 清除：看过了、差异为零、关标签、切 vault、外部删除；app 内改名随会话迁移。
- [x] 2.4 dirty 时外部改动维持现状、不建立基准；应用自己的改写（改名对账）不出现在差异里，定做法写回 design §1。
      定：改写时清除标记（已写回 design §1）。

## 3. 标记与改动条

- [x] 3.1 正文装饰（md 与 code 模式）：新加行、删除 widget（按原文）、行内加深、整块替换区按整块标记。
- [x] 3.2 eink 四条线索（design §7.3）。
- [x] 3.3 新 token `--diff-ins-strong` / `--diff-del-strong` 三主题值，登记 `docs/specs/design-tokens-v1.md`。
- [x] 3.4 改动条（design §7.1）：计数、说明、三个按钮；替代这一路的 D50 提示；modeline「N 处改动」。
- [x] 3.5 命令 `document.change-prev` / `document.change-next` / `document.changes-seen`：进命令表与
      `KEYLESS_COMMAND_IDS`，键位面板列出；无标记时空动作。
- [x] 3.6 标签空心圈、min-width（+13px）、读屏名与悬停提示。
- [x] 3.7 文案进 `src/copy-data.ts` 与 `文案-Copy.md`（中英两列）。

## 4. 测试

- [x] 4.1 单元测试：基准生命周期全表（design §1）；差异为零自动清除；有标记时每类输入（键入、删除、粘贴、拖入、
      IME、替换、图片粘贴）都被拒、文档逐字节不变、不 dirty；首次提示只出一次；清除后恢复可编辑。
- [x] 4.2 单元测试：标记不改 `EditorState.doc`、不进撤销史、不让会话变 dirty；复制与文件内搜索不含删除 widget 文本。
- [x] 4.3 视觉场景 `tests/visual/scenes/external-change-marks.spec.ts`：三主题的标记、改动条、标签圈、收缩下限；
      结构断言先行（计算样式 + 几何），像素基线按原型核对后处理。
- [x] 4.4 perf：有标记时 keypress-to-paint <16ms 的读数记进证据。
      未勾：有标记时只读，键入被拒，不存在「有标记时的 keypress-to-paint」；已记有标记时滚动 / 光标帧间隔 p95 9.9ms。
      合同口径的 keypress-to-paint（`gate.sh all` 内的 `perf-keypress-to-paint`，2027-01-01 20:4x，tip d48e98f4）：median 11.00ms、p95 18.80ms、max 31.30ms（n=50，合同 <16ms 按 median 判，PASS）。该测法是无 Tauri 的 headless Chrome 下界读数（脚本头部声明），不经过有标记的会话。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/perf/keypress-to-paint-gate-all.json`。

## 5. 验收场景

- [x] 5.1 新增真机验收场景（id 按套件规则分配）：外部进程改写打开中的 md 两次 → 正文标记为首尾差；
      下一处跳转；有标记时键入被拒并出提示；看过了后清除并恢复可编辑；再改一次只标新处；后台标签出圈、切过去消失；`vault_patch` 同样出标记。
      用 `node scripts/acceptance/run.mjs` 在测试版上执行，证据落 `.local/acceptance/...`。
      场景已写：`scripts/acceptance/scenarios/1349-external-change-marks.md`（`--check` PASS）。
      真机执行（2027-01-01 22:4x，测试版 `com.lumir.app.acceptance` 从 master `8d01e289` 构建，会话转接驱动）：`PASS 30.4s`，`结论：1/1 PASS`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-external-change-marks/1349-external-change-marks/status.txt`。
      首跑到第 5 轮之间的失败全部归「测试 oracle 缺陷」，修在 merge `46fdff4c`：负向键入需 `typeInNode` + `allowNoLanding` + `channel: cgevent` + `retries: 1`（瞬态提示 3.5s 内读）；后台标签须先装载（未装载标签按 spec 不建基准）；mock 的 `vault_patch` old_string 指向已被外部改掉的旧尾行（命中 0 次被拒）。首轮另有 1 次「运行环境无效」（读窗口超时）。
      回归（同一测试版）：07-recovery-paths、07c-external-reload（含后台跑道）、112-paste-image-to-vault、119s-toast-stack-two-sticky、14-tabs、19-vault-switch-guard、47d-dirty-tab-linkage、50-tab-context-menu 全部 PASS，status.txt 在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-external-change-marks/` 下。07c 按本 change 的新合同改判（改动条替代「已自动重载」提示，旧内容在「看过了」之后判），归「测试 oracle 缺陷」。
- [x] 5.2 `node scripts/acceptance/coverage.mjs` 与 `bash scripts/acceptance/check-suite.sh` 通过。
      读数：coverage 438 个场景 / 367 个 item；check-suite 667 pass / 0 fail。

## 6. AI 入口

- [x] 6.1 `scripts/lumir-skill-capabilities.json` 加 `external-change-marks` 行；`node scripts/gen-lumir-skill.mjs`
      重新生成并 `--check` 通过。模型不能代点「看过了」，只能回答它是什么。
      归档时补齐：能力索引行已加进 `scripts/lumir-skill-capabilities.json`，`gen-lumir-skill --check: PASS`。
      此前：三条命令已随键位表进 `lumir` skill 的 `references/keys.md`（重新生成，`--check` PASS）。能力索引行加不进去——生成器只认 `openspec/specs/**` 里已有的 capability，`external-change-marks` 归档前不存在，加了即报「指向不存在的 capability」。归档后再补：「打开中的文件被外部程序或 vault_patch 改动后，正文标出与用户上次看到那一版的差异；有标记时只读，用户点「看过了」才清除（模型不能代点）。触发：自动；命令 document.change-prev / change-next / changes-seen」。

## 7. 验证与归档前检查

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 7.2 `scripts/gate.sh all` 全绿（照抄 `GATE RESULT` 原文行与退出码）
      读数（tip d48e98f4，rebase 到 master b1b74972 之后）：`GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）`，退出码 0。
- [x] 7.3 新增 / 修改的断言逐条做**反向必红**实测（如关掉有标记时的只读、把删除 widget 放进文档、
      把 eink 的 `+` / `−` 去掉），实测判红，恢复后判绿；两次读数记进证据。
      读数见 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/mutation/`（单测层 A/C/D 与视觉层三条，各自变异红、恢复绿，详见下方「反向必红读数」）。
- [x] 7.4 归档时给新 spec 补 `## Purpose`（归档期执行；本 change 排在 slim-modeline-path-jan01 → fix-titlebar-slot-align-jan01 之后，见 proposal Impact）。
- [x] 7.5 节点 2 记录按 `proposal.md` 的五态表填写。

## 人工步骤

- [x] H1 真机验收只用已批的测试版，开工时跑预检确认它仍是「已批」；不是就在 Alex 在场时申请。程序：.local/acceptance/test-build/Lumir.app。时点：开工即申请。对应 5.1。起草时预检读数（2027-01-01）：`已批 0 · 仅某会话 0 · 未批 0 · 未知 1`，未知项是该路径当下还没有构建产物、读不到包标识；开工构建后重跑。执行时读数（2027-01-01 21:46，stage 后）：`PREFLIGHT RESULT 已批 1 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`（验收测试版「总是允许」，按包标识）。

## 反向必红读数（7.3）

日志目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/mutation/`。单测层手工变异（不进产物，恢复后逐字节比对）；视觉层走 `scripts/visual/mutation-check.sh`（构建失败即中止，变异前后主包哈希不同）。

| 变异 | 判据 | 变异后 | 恢复后 |
|---|---|---|---|
| 关掉事务层只读兜底（`allowMarkedChange` 恒放行） | `change-marks.test.ts`「有标记时只读」 | 49 pass / 1 fail | 50 / 0 |
| 去掉「有标记时不弹 D50」 | `save-controller.test.ts`「改动条替代 D50」 | 49 / 1 | 50 / 0 |
| 整块区域判定失效（表格按行插删除 widget） | `change-marks.test.ts`「表格按整块标记」 | 49 / 1 | 50 / 0 |
| eink 行首 `+` 去掉 | 视觉场景 eink 用例 | 1 failed（主包 TFs3HhOf → DTqC0FvA） | 恢复构建 B8iVBpxY，场景全绿 |
| 标签空心圈不渲染 | 视觉场景 light 用例 | 1 failed（B8iVBpxY → 48PxIEKI） | 恢复 B8iVBpxY |
| 删除行文字漏进文档（重载时把基准拼进文档） | 视觉场景「复制与搜索」 | 1 failed（B8iVBpxY → CtVktEMX） | 恢复 B8iVBpxY |

第一次「删除行进文档」变异写错（只给删除行加了 contenteditable，不改文档），场景照绿——变异本身无效，读数作废后按上表重做。

## 8. 评审 r1 返修（报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-external-change-marks-jan01/review.md`）

- [x] 8.1 F1：rebase 到 origin/master `b1b74972`，解 4 处冲突（文案-Copy.md 沿革两行并存、COVERAGE.md 重新生成、m133 键位计数按合并后实测 47、save-recovery 保留 master 的 `expectActiveDirty`）；新场景改用 `expectCurrentDoc`（tests/visual/scenes/current-doc.ts），不再读 `.modeline-path`。
- [x] 8.2 F2：ui-design-system「应用骨架布局」delta 以 fix-titlebar-slot-align-jan01 的同名块（它已叠了 slim-modeline-path-jan01）为基线整条重写，只加「N 处改动」一句与一条场景；proposal Impact 写明链序 slim-modeline-path-jan01 → fix-titlebar-slot-align-jan01 → 本 change。两份在途 proposal 都没写链序，序由 delta 基线判定：titlebar 的块已含 slim 的正文。archive-check PASS。
- [x] 8.3 F3：有标记时图片粘贴在落盘前拒收（paste 处理器判 `hasChangeBaseline` + `pasteImage` 写盘前判 `view.state.readOnly`）；只读提示由 contentDOM 的 paste 探针给（同一句、每段一次）。视觉场景「图片粘贴不落盘」断言 `fs_write_attachment` 0 次、看过了后 1 次。
- [x] 8.4 F4：恢复备份先 `clearChangeMarks` 再写入；写入没落地就不改 CAS 基准、不报「已恢复」，改报 D1548。单测两条（recovery-ownership.test.ts 末尾）。
- [x] 8.5 F5：整行判定改为纯函数 `wholeLineChange`——改动之外只剩标点 / 空白 / 列表记号 / 有序编号就算整行、不加深；属性单测（逐字留一个 ⇒ 行内）+ 接线单测；三主题基线重截，并排图在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/visual/side-by-side-*.png`。
- [x] 8.6 F6：spec 与 design §7.4 的圈描边改为 1.5px，理由（eink 规则⑧）写进两处。
- [x] 8.7 F8：跳转只换焦点时复用已算好的整块区域（`ChangeMarksValue.regions`），不重走语法树与公式扫描；恰好 512 KiB 下「下一处」一次点击同步 p50 2.4ms、最大 3.3ms。
- [x] 8.8 F9：视觉场景补 DOM 层的拖入（文档不变）与文件内替换钮禁用态两条；图片粘贴见 8.3。
- [x] 8.9 F7（能做的部分）：design §3 写明最坏值；恰好 512 KiB（UTF-8 524288 字节）帧读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/perf/frames-512KiB-exact.json`。`gate.sh all` 与合同口径 keypress-to-paint 读数见 7.2 / 4.4 的更新。

### 返修的反向必红读数

| 变异 | 判据 | 变异后 | 恢复后 |
|---|---|---|---|
| 恢复备份不清标记、不核写入（F4） | recovery-ownership.test.ts 两条 | 28 pass / 2 fail | 30 / 0 |
| 整行判定退回「区间盖到行尾」旧规则（F5） | change-marks.test.ts 两条 | 7 / 2 | 9 / 0 |
| 去掉图片粘贴的两道只读门（F3） | 视觉场景「图片粘贴不落盘」 | 1 failed：`fs_write_attachment` 调了 1 次（主包 Ci8s-OFB → BV8EIUsS） | 恢复 Ci8s-OFB，全绿 |

第一次 F3 变异作废：替换模式误中第 1697 行另一处 `view.state.readOnly`，`pasteImage` 里那道门没动，场景照绿；再上一次变异编译失败，`mutation-check.sh` 中止（退出码 2）。两次都不计，按上表重做。

## 9. 评审 r2 返修（报告 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-external-change-marks-jan01/review-2.md`）

- [x] 9.1 F5-r2：整行判定从「改动外只剩标点」改为按差异块两侧的行配对（`pairChangedLines`，design §4 写明判据与边界）。单测钉住 `（草稿）→（定稿）`、`- (draft)→- (final)`、`**甲**→**乙**`、`[旧](x)→[新](x)`、`42→43` 两侧都加深；纯新加行 / 整行删的旧行不加深；纯函数属性（两行换两行各配各、无公共字配不上、只有空白公共不计分）。
- [x] 9.2 P3-1：EditorState 级用例——真实 `allowMarkedChange` 在有基准时拒收带 `backupRestore` 的恢复事务，派 `clearChangeBaseline` 之后同一事务放行。
- [x] 9.3 三主题基线按 `--update-all` 重截（本 change 自己的 3 张）：与上一轮逐字节相同（场景 fixture 里的改写行两种判据结论一致，纯新加行仍不加深），git 无变化；并排图重出，哈希与上一轮相同。

### r2 反向必红读数（日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/external-change-marks-jan01/mutation/r2-*.log`）

| 变异 | 判据 | 变异后 | 恢复后 |
|---|---|---|---|
| 忽略配对，模块内所有行都加深 | 「没有对应旧行的新行不加深」 | 10 pass / 1 fail | 11 / 0 |
| 退回上一轮规则（改动外只剩标点就算整行） | 「只改括号 / 强调 / 链接文字 / 数字里的词」 | 10 / 1 | 11 / 0 |
| `allowMarkedChange` 放行 `backupRestore` | 「恢复事务：有基准时被拒收」 | 10 / 1 | 11 / 0 |
