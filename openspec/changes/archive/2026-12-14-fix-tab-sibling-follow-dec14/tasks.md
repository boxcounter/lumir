# Tasks: fix-tab-sibling-follow-dec14

## 1. 合同

- [x] 1.1 keymap-commands「列表行缩进键与有序编号重排」MODIFIED：项首行加「同级联动」，新增一个场景

## 2. 实现

- [x] 2.1 `src/list-indent.ts`：TAB 时上一同级项本次实际右移，本项目标列取它移动后的 marker 列
- [x] 2.2 属性测试 `tests/unit/list-tab-sibling-follow-dec14.test.ts` + 反向必红

## 3. 验证

- [x] 3.1 `scripts/gate.sh quick`
- [x] 3.2 受影响视觉 spec（m239-list-tab-indent）
- [x] 3.3 真机回扫场景 43 / 888 / 890（Alex 批准 2026-12-14 18:49 时段，3/3 PASS）
- [x] 3.4 最终 tip 整档 `scripts/gate.sh visual`