# Tasks: add-external-change-marks-jan01

> 节点 1 通过后才开工。`openspec/specs/**` 活跃期只读，规格变更只写本 change 的 delta。

## 1. 探针

- [ ] 1.1 `@codemirror/merge` 的 `unifiedMergeView` 与现有实时预览装饰共存探针：表格、图片、公式块、mermaid、
      frontmatter 盒前后插删除 widget，看几何与光标；结论写进 design §4（用它，或只用 `presentableDiff` 自出装饰）。
- [ ] 1.2 重载后比较耗时与有标记时滚动 / 光标移动帧耗时：1MB 与 512 KiB fixture 各测一次，定上限初值（design §3）。

## 2. 基准

- [ ] 2.1 外部变更自动重载前取基准（前台与后台标签）；已有基准不动；超上限不建。
- [ ] 2.2 有标记时只读（design §2）：Compartment 拒收输入 + 事务层兜底；首次尝试编辑给提示；清除标记后恢复可编辑。
- [ ] 2.3 清除：看过了、差异为零、关标签、切 vault、外部删除；app 内改名随会话迁移。
- [ ] 2.4 dirty 时外部改动维持现状、不建立基准；应用自己的改写（改名对账）不出现在差异里，定做法写回 design §1。

## 3. 标记与改动条

- [ ] 3.1 正文装饰（md 与 code 模式）：新加行、删除 widget（按原文）、行内加深、整块替换区按整块标记。
- [ ] 3.2 eink 四条线索（design §7.3）。
- [ ] 3.3 新 token `--diff-ins-strong` / `--diff-del-strong` 三主题值，登记 `docs/specs/design-tokens-v1.md`。
- [ ] 3.4 改动条（design §7.1）：计数、说明、三个按钮；替代这一路的 D50 提示；modeline「N 处改动」。
- [ ] 3.5 命令 `document.change-prev` / `document.change-next` / `document.changes-seen`：进命令表与
      `KEYLESS_COMMAND_IDS`，键位面板列出；无标记时空动作。
- [ ] 3.6 标签空心圈、min-width（+13px）、读屏名与悬停提示。
- [ ] 3.7 文案进 `src/copy-data.ts` 与 `文案-Copy.md`（中英两列）。

## 4. 测试

- [ ] 4.1 单元测试：基准生命周期全表（design §1）；差异为零自动清除；有标记时每类输入（键入、删除、粘贴、拖入、
      IME、替换、图片粘贴）都被拒、文档逐字节不变、不 dirty；首次提示只出一次；清除后恢复可编辑。
- [ ] 4.2 单元测试：标记不改 `EditorState.doc`、不进撤销史、不让会话变 dirty；复制与文件内搜索不含删除 widget 文本。
- [ ] 4.3 视觉场景 `tests/visual/scenes/external-change-marks.spec.ts`：三主题的标记、改动条、标签圈、收缩下限；
      结构断言先行（计算样式 + 几何），像素基线按原型核对后处理。
- [ ] 4.4 perf：有标记时 keypress-to-paint <16ms 的读数记进证据。

## 5. 验收场景

- [ ] 5.1 新增真机验收场景（id 按套件规则分配）：外部进程改写打开中的 md 两次 → 正文标记为首尾差；
      下一处跳转；有标记时键入被拒并出提示；看过了后清除并恢复可编辑；再改一次只标新处；后台标签出圈、切过去消失；`vault_patch` 同样出标记。
      用 `node scripts/acceptance/run.mjs` 在测试版上执行，证据落 `.local/acceptance/...`。
- [ ] 5.2 `node scripts/acceptance/coverage.mjs` 与 `bash scripts/acceptance/check-suite.sh` 通过。

## 6. AI 入口

- [ ] 6.1 `scripts/lumir-skill-capabilities.json` 加 `external-change-marks` 行；`node scripts/gen-lumir-skill.mjs`
      重新生成并 `--check` 通过。模型不能代点「看过了」，只能回答它是什么。

## 7. 验证与归档前检查

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 7.2 `scripts/gate.sh all` 全绿（照抄 `GATE RESULT` 原文行与退出码）
- [ ] 7.3 新增 / 修改的断言逐条做**反向必红**实测（如关掉有标记时的只读、把删除 widget 放进文档、
      把 eink 的 `+` / `−` 去掉），实测判红，恢复后判绿；两次读数记进证据。
- [ ] 7.4 归档时给新 spec 补 `## Purpose`。
- [ ] 7.5 节点 2 记录按 `proposal.md` 的五态表填写。

## 人工步骤

- [ ] H1 真机验收只用已批的测试版，开工时跑预检确认它仍是「已批」；不是就在 Alex 在场时申请。程序：.local/acceptance/test-build/Lumir.app。时点：开工即申请。对应 5.1。起草时预检读数（2027-01-01）：`已批 0 · 仅某会话 0 · 未批 0 · 未知 1`，未知项是该路径当下还没有构建产物、读不到包标识；开工构建后重跑
