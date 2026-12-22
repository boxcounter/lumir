# Tasks: add-reviewer-selector-dec22

> 节点 1 待 Alex 裁决。

## 1. 后端

- [ ] 1.1 快照：审查目标状态（raw 覆盖、provider 选项、model 选项含 JSON 对象输出声明、解析结果：provider / model / 是否跟随当前 / 悬空回落原因 / 当前协议是否支持 JSON）
- [ ] 1.2 `SettingsPatch` 增审查目标字段（与 `NamingEdit` 同形）；provider 先应用、model 后应用；换 provider 清 model 覆盖；默认删键
- [ ] 1.3 revision 覆盖 `harness.review.provider` / `harness.review.model`
- [ ] 1.4 `ProviderReferences` 增审查引用；删除被审查目标显式指向的 provider 时要求替代目标，后端在锁内重算
- [ ] 1.5 `settings_guard` 入口文案改为面板优先；重写 `protected.json`
- [ ] 1.6 ts-rs 重导出 `src/bindings/**`
- [ ] 1.7 单测：往返、默认删键、悬空保留、换 provider 清覆盖、删除保护、`settings_update` 仍被拒

## 2. 前端与文案

- [ ] 2.1 自动化节新增「审查模型」区（两个命名目标之后、网页访问之前）
- [ ] 2.2 两个选择器与一行生效说明（含 JSON 声明、协议支持、AI 不能改）
- [ ] 2.3 文案：区标题、两个默认选项、说明行各分支
- [ ] 2.4 前端单测

## 3. 文档

- [ ] 3.1 `docs/specs/config-reference.md` 改面板入口优先；重新生成内置 `lumir` skill

## 4. 验收

- [ ] 4.1 `scripts/gate.sh quick` 与 `visual` 全绿；新区域基线经 Alex 过目后更新
- [ ] 4.2 真机：面板改审查目标后下一次审查用新目标；既有受保护键场景断言 AI 仍被拒、入口指向面板
- [ ] 4.3 AI 入口：豁免（审查目标选择是用户操作）
