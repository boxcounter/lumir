# Tasks: fix-ordered-list-marker-width-dec02

## 1. 合同与提案

- [x] 1.1 起草 proposal / design；节点 1 由 Alex 2026-12-02 的独立修复安排构成批准。
- [x] 1.2 在 `docs/specs/lists.md` 新增 L9 合同条款（不变量表述 + 证伪方式）。
- [x] 1.3 写 `specs/editor-live-preview/spec.md` 的 MODIFIED delta（整条复制现行
      「Enter 换行与自动缩进」后新增有序列表自动重排口径与 Scenario）。

## 2. 测试先红

- [x] 2.1 新增 `tests/unit/list-marker-width.test.ts`：`9.`→`10.`、`99.`→`100.`、
      `999.`→`1000.`、多层后代、已有不同合法缩进、内容列未变兄弟项、未受影响列表组、
      引用 / 围栏代码块后代、空白行、一次 undo；断言解析树嵌套深度 + 完整源文档字节。
- [x] 2.2 跑该测试，确认在未实现修复时判红（记录读数与失败形态）。
- [x] 2.3 新增 chromium 场景 `tests/visual/scenes/list-enter-renumber.spec.ts`（真键位
      链路 + 真 History；判源码与一次 undo，不写像素基线）。
- [x] 2.4 新增验收场景 `scripts/acceptance/scenarios/893-list-marker-renumber-indent.md`
      与 fixture；更新 `COVERAGE.md`（生成物）。

## 3. 实现

- [x] 3.1 新增 `src/list-marker-reindent.ts`：识别编号替换 change、比较内容列、按受影响项
      映射后代行、生成以新文档为基线的 ChangeSet；复用 `markerTextAt`，不复制缩进规则。
- [x] 3.2 `src/enter-indent.ts` 的委派层改为「捕获上游事务 → 合成单个事务 dispatch」，
      保持一次 Enter = 一次撤销步；无调整时逐字节走原事务。
- [x] 3.3 只读、无上游接管、内容列未变、无后代等路径保持零副作用。

## 4. 验证

- [x] 4.1 `pnpm test`（全量单测）绿，新测试计数与失败前读数对照。
- [x] 4.2 `pnpm exec tsc --noEmit` 绿。
- [x] 4.3 反向必红：临时关闭后代同步，矩阵判红；恢复后判绿。读数落
      `.local/probes/list-marker-width-dec02/`。
- [x] 4.4 本地跑相关视觉场景（`list-enter-renumber.spec.ts` + `lists.spec.ts` +
      `m239-list-tab-indent.spec.ts`）；全量 `scripts/gate.sh visual` 留主会话。
- [x] 4.5 真机验收：尝试跑场景 893；被安装版 / 非在途实例挡住时按套件规则如实登记，
      不伪造 PASS。
- [x] 4.6 `node scripts/acceptance/run.mjs --check` / `coverage.mjs --check`（若动过套件）。

## 5. 收尾

- [x] 5.1 证据落主仓 `.local/probes/list-marker-width-dec02/`，不落 worktree。
- [x] 5.2 commit 到本分支；不 merge / push / 归档。
- [x] 5.3 在 proposal 的节点 2 块写 implemented / machine / native / archived 状态与指针。
- [x] 5.4 独立 reviewer clean/merge 与 tower 归档：K3 clean/merge 绑 `e9f85882`（P1/P2/P3=0），
      合并 `57389399`；本批归档并跑 `--archived`，读数见 proposal 节点 2

## 6. 评审返修（K3 r1，2026-12-02）

- [x] 6.1 P1：缩进平移改成 CommonMark 制表位语义——正向插在既有缩进之后，负向先删 tab 后的
      空格、不足时按目标列重写；补 tab 正向 / 负向（末尾有 / 无空格）的解析深度测试。
- [x] 6.2 P2：`markerTextAt` 支持每层 `>` 前 0–3 个空格（4 个空格不识别），本模块按引用深度
      逐行定位缩进区间；补 1–3 个空格与逐行不同前缀的深度测试，并核对渲染消费者共用同一份判定。
- [x] 6.3 更新 L9 / design 的 tab 与引用前缀口径；反向必红与全量单测 / tsc / docs-check /
      validate / archive-check 复跑。
- [x] 6.4 K3 返修后的视觉 / 真机门禁：完整视觉 `GATE RESULT: 15/15 PASS（SKIP 0）`
      （`.local/missions/list-marker-width-dec02/gate-visual-after-k3.log`）；native 893 复跑
      1/1 PASS（`.local/probes/list-marker-width-dec02/acceptance-893-after-k3.log`，17.4s）。
      验收目录原件随 mission worktree 清理，主仓副本 `native-893/status.txt` = PASS（17 断言）。
