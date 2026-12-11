# Tasks: add-activatable-registry-gate-dec11

## 0. 前置

- [ ] 0.1 确认第 1、2 环已实现并合并（普查需要所有登记面合规）。

## 1. 注册表层

- [ ] 1.1 `tests/unit/activatable-registry.test.ts`：`REGISTRY`、受控词表、内容类名前缀表；静态扫描三份样式文件；双向对账、测试指针存在性、词表校验。
- [ ] 1.2 文件末尾逐条反向输入：未登记的手形选择器、僵尸选择器、不存在的测试指针、词表外取值，各自判红。

## 2. 普查层

- [ ] 2.1 合成 fixture `tests/visual/fixtures/activatable-census/`（每个面一份，全部合成内容，信息卫生 grep 一遍）。
- [ ] 2.2 `tests/visual/scenes/activatable-census.spec.ts`：逐面进入、遍历手形元素、按声明点击并核对桩记录；空声明面断言零手形元素。
- [ ] 2.3 反向必红：临时去掉表格全屏的委托监听、给代码块全屏内容加一个 `cursor: pointer` 元素、删掉一条登记，三种输入各自判红；恢复后判绿。读数进证据。

## 3. 门禁接线

- [ ] 3.1 确认新单测被 `tests/unit/run.mjs` 收录（`scripts/gate.sh quick` 的 `unit-tests`）、新场景在 `LUMIR_VISUAL_STRUCTURAL=1` 下执行（CI `visual.yml`）。

## 4. 验证

- [ ] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 4.2 `scripts/gate.sh visual` 全绿（照抄 `GATE RESULT` 原文行与退出码）
- [ ] 4.3 节点 2 记录按 `proposal.md` 五态表填写。
