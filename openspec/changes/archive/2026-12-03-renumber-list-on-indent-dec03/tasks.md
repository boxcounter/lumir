# Tasks: renumber-list-on-indent-dec03

## 1. 合同与规格

- [x] 1.1 提案 / 设计落盘（本目录 `proposal.md` / `design.md`），节点 1 依据记录在 proposal。
- [x] 1.2 `specs/keymap-commands/spec.md` 增量：REMOVED 旧条「列表行缩进键（TAB / SHIFT+TAB）」，
      ADDED 承接条「列表行缩进键与有序编号重排（TAB / SHIFT+TAB）」（改写「不改写编号」段与相关
      scenario，新增编号重排的组成 / start / 影响面 / 事务 / 后代同步 scenario）；另以 MODIFIED
      更新「轨道 D」里的条名交叉引用。
- [x] 1.3 修正 `docs/specs/lists.md` L9 中「复合显示编号」的陈旧表述，改为 CommonMark 组内
      显示编号（N1 口径）。

## 2. 实现

- [x] 2.1 `src/list-indent.ts`：行模型空白编辑之后，按最终结构识别受影响 ordered 组并按
      design §1–§3 产出编号 changes；返回单个 `ChangeSet`。
- [x] 2.2 并入判定复用 M239 D2c 的「上一同级项最后一个子节点 + 同型 + 同列」逻辑；多行 /
      父项联动 / 反向选区按行集与最终结构统一处理。
- [x] 2.3 标记宽度变化的 L9 后代缩进同步：抽出共享列换算（CommonMark 4 列制表位），
      与 `src/list-marker-reindent.ts` 共用；delta 累加、空白行不写。
- [x] 2.4 `src/editor.ts` 的 runner 适配 `ChangeSet`（仍是 readOnly 提前返回 + 单次
      dispatch + `userEvent`；不重设选区）。
- [x] 2.5 未受影响组 / 非列表文本逐字节不动；不引入保存时重排或全篇格式化。

## 3. 测试（先红后绿）

- [x] 3.1 `tests/unit/list-indent.test.ts`：主例 `1. a … 8. h` 选 3–4 行 TAB → 子组
      `1. / 2.`、顶层 `1. / 2. / 3. / 4. / 5. / 6.`；单行缩进同形态。
- [x] 3.2 覆盖嵌套新组 / 并入既有组（start 1 与非 1）、顶层 start>1、重复 `1`、混合
      ul/ol、引用前缀、多行选区、反向选区、SHIFT+TAB（含旧组首项离开）、空项、未受影响组。
- [x] 3.3 覆盖一次 undo 还原缩进 + 编号 + 后代平移；选区按 change mapping 平移。
- [x] 3.4 覆盖标记宽度变化：unmoved 项 `9.`→`10.` 后代 +1、`10.`→`9.` 后代 −1；moved 父项
      + 选中子项的宽度变化；tab 缩进的列换算。
- [x] 3.5 `tests/visual/scenes/m239-list-tab-indent.spec.ts`：更新有序列表期望；新增主例
      按键链路（Tab）与一次 ⌘Z；断言 CM 源码逐字节。
- [x] 3.6 真机场景 43：更新有序列表期望（`2. dos` → `   1. dosq`）；新增顶层兄弟重排
      fixture / 步骤（`3. tres`、`4. cuatro` 前移）；跑 `node scripts/acceptance/run.mjs 43`。
      **PASS（57.9s，exit 0）**：新子列表首项为 `1.`，顶层兄弟前移为 `2. / 3.`。证据
      `.local/acceptance/2026-12-03-list-renumber-green/43-list-tab-indent/status.txt` 与
      `.local/probes/list-indent-renumber-dec03/acceptance-43-green.log`。此前外部实例阻塞与一次
      agent 60s 超时均属环境 INVALID，不计产品 FAIL；处置登记见 `acceptance-43.log`。
- [x] 3.7 新增 / 修改的断言逐条做**反向必红**：临时关闭编号重排（或改错目标值），确认
      主例 / 顶层前移 / 后代同步断言判红；恢复后判绿。两次读数落证据。
      **单元 / 视觉**：关闭重排 21 红、start 压成 1 红 7 条、关闭宽度同步 7 红、视觉关闭
      重排 3 红；恢复后单元 49/49、m239 19/19。读数见 `.local/probes/list-indent-renumber-dec03/
      reverse-red-{a,b,c,visual}.log`。**真机**：关闭重排后 8 条编号断言（含 teardown）判红，
      恢复后整场 PASS；证据根分别为 `.local/acceptance/2026-12-03-list-renumber-reverse-red-r2/`
      与 `.local/acceptance/2026-12-03-list-renumber-green/`。
- [x] 3.8 证据落 `.local/probes/list-indent-renumber-dec03/`（原型、解析探针、前后读数）
      与 `.local/acceptance/`（真机 43）。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 4.2 相关单测（`pnpm test` 中的 `list-indent` / `list-marker-width` /
      `list-marker-reindent` 相关文件）全绿。
- [x] 4.3 `tests/visual` 的 tsc 与 m239 场景通过（本地全量视觉留主会话）。
- [x] 4.4 反向必红读数与恢复后绿读数记入证据。
- [x] 4.5 节点 2 记录按 proposal 的五态表填写（implemented / released / machine PASS /
      native PASS / archived），失败项按四类归因；native PASS 记场景 43 的恢复后 PASS 与反向红态证据（见 3.6 / 3.7）。


## 5. Reviewer 返修（K3 verdict CHANGES_REQUESTED，2026-12-03）

- [x] 5.1 P1-1：对应旧组改为**最终组首项**在旧结构中的组（不是成员多数）；全部成员都是移动项
      的新建组 start 取首项原编号。生产反例 A（并入既有子组、移动项多于原成员）、B（整子组
      凸排回祖先组）、跨类型凸排各补单测。反向必红：退回旧「多数 + 旧组 start」口径 → A/B/跨类型
      3 条红（A `1/2/3/4`、B `7/8/9/10`、跨类型 `1. y`），恢复 55/55 绿。
- [x] 5.2 P1-2：宽度同步覆盖**所有**旧后代非空白行，取消 onlySelected；补「只缩进父项、未选中
      child 4→3」反例。反向必红：恢复 onlySelected → 5 条红（含 child 停在 4），恢复 55/55 绿。
- [x] 5.3 P1-3：引用层数按语法树 `Blockquote` 祖先进数确定，CodeText 里的 `>` 不当引用前缀；
      补围栏代码正文 `   > code` 反例（补偿后 `    > code`）与引用内围栏反例。反向必红：退回
      按文本数 `>` → 2 条红（`   >  code` / 引用内 `>    >  code`），恢复 55/55 绿。
- [x] 5.4 P2：改准 spec 中两条旧行为 scenario（父项 10→1、互逆 1→10），并把「未受影响组」
      fixture 用段落隔开（空行不结束列表）。
- [x] 5.5 P3：acceptance 43 的 m239 计数 15→19、「编号不动」→「编号重排」；proposal 计数用
      独立复跑；4.5 的完成态措辞改准（不再留完成后的补记承诺）。
- [x] 5.6 逐项跑生产反例（`p1-counterexamples.mjs` 5/5）、相关单测 55/55、全量前端单测
      2334/2334、tsc、m239 19/19、docs-check / validate 40/40 / archive-check；P1-1/2/3 新增
      断言各做反向必红（3 / 5 / 2 红），恢复后全绿。
