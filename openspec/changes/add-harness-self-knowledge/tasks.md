# Tasks: add-harness-self-knowledge

## 1. 设置护栏与工具
- [x] 1.1 新建受保护表与白名单（design §1），单测无交集
- [x] 1.2 扩展 `settings::parse_patch` / `plan_and_apply` 覆盖首批白名单键，校验只走 `config::validate_value`
- [x] 1.3 `settings_read` / `settings_update` 定义、注册（仅交互路径）与执行，错误码按 design §2
- [x] 1.4 生效时机标注 + 与 config-reference 比对单测
- [x] 1.5 子运行 / cron 工具集不含两件新工具的单测

## 2. 批准卡
- [x] 2.1 `settings_change` 卡与双语文案；前端单测

## 3. 内置 lumir skill
- [x] 3.1 Skill 发现追加内置来源（最低优先级）+ 覆盖单测
- [ ] 3.2 生成器 `scripts/gen-lumir-skill.mjs` + 豁免清单 + `node --test`
- [ ] 3.3 生成并入库 `SKILL.md`
- [ ] 3.4 docs-check 第 10 条（漂移 + 覆盖）

## 4. 常驻 prompt
- [ ] 4.1 cron-reference 瘦身、identity 增护栏，context.rs 断言同步

## 5. 纪律
- [x] 5.1 AGENTS.md 增「AI 入口」条（文本经 Alex 过目后落地）

## 6. 验收
- [ ] 6.1 新增 3 条真机验收场景 + COVERAGE.md
- [ ] 6.2 `scripts/gate.sh quick` 全绿，附 GATE RESULT 原文
- [ ] 6.3 真机验收场景 PASS，证据落 `.local/acceptance/`
