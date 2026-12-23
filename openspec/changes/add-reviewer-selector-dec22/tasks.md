# Tasks: add-reviewer-selector-dec22

> 节点 1 已通过（Alex 2026-12-22「批准。」：方案 A、全局一个 reviewer、由人改且 AI 继续被拒、删除保护要做、单独立新提案、形态为自动化节内的独立区域）。

## 1. 后端

- [x] 1.1 快照：审查目标状态（raw 覆盖、provider 选项、model 选项含 JSON 对象输出声明、解析结果：provider / model / 是否跟随当前 / 悬空回落原因 / 当前协议是否支持 JSON）
- [x] 1.2 `SettingsPatch` 增审查目标字段（与 `NamingEdit` 同形）；provider 先应用、model 后应用；换 provider 清 model 覆盖；默认删键
- [x] 1.3 revision 覆盖 `harness.review.provider` / `harness.review.model`
- [x] 1.4 `ProviderReferences` 增审查引用；删除被审查目标显式指向的 provider 时要求替代目标，后端在锁内重算
- [x] 1.5 `settings_guard` 入口文案改为面板优先；重写 `protected.json`
- [x] 1.6 ts-rs 重导出 `src/bindings/**`
- [x] 1.7 单测：往返、默认删键、悬空保留、换 provider 清覆盖、删除保护、`settings_update` 仍被拒

## 2. 前端与文案

- [x] 2.1 自动化节新增「审查模型」区（两个命名目标之后、网页访问之前）
- [x] 2.2 两个选择器与一行生效说明（含 JSON 声明、协议支持、AI 不能改）
- [x] 2.3 文案：区标题、两个默认选项、说明行各分支
- [x] 2.4 前端单测

## 3. 文档

- [x] 3.1 `docs/specs/config-reference.md` 改面板入口优先；重新生成内置 `lumir` skill

## 4. 验收

- [ ] 4.1 `scripts/gate.sh quick` 与 `visual` 全绿；新区域基线经 Alex 过目后更新
- [x] 4.2 真机读路径（场景 `1328-reviewer-selector-dec22`，后台跑道）：审查模型区读数、悬空目标保留并标注、说明行不误报失败、关闭面板不改写配置、下一次审查按回落执行
- [ ] 4.5 真机写路径（场景 `1327-reviewer-target-stub-dec22`）：面板把目标 provider 改成合成桩并保存 → `config.json` 落下 `harness.review.provider` → 下一次审查用该目标（review 记录 `provider=stub` / `model=claude-synthetic`）。model 覆盖的写入 / 删键 / 换 provider 清除由前端单测与 `settings.rs` 单测覆盖；`tests/visual` 的「改审查目标并保存」用例只断言前端发出的 patch 形状（IPC 被桩替换），不验落盘
- [x] 4.3 AI 入口：豁免（审查目标选择是用户操作）
- [ ] 4.6 `942` 前台场景（受保护键拒绝并说明）本批未跑：需 `--pause-installed` 暂停安装版（按既有裁决不恢复），待 Alex 决定；入口文案由 `settings_guard` 单测逐字钉住