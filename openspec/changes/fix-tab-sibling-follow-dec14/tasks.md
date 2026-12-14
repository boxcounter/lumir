# Tasks: fix-tab-sibling-follow-dec14

## 1. 合同

- [x] 1.1 keymap-commands「列表行缩进键与有序编号重排」MODIFIED：项首行加「同级联动」，新增一个场景
- [ ] 1.2 缺陷 (1)（marker 后 tab 的展开宽度随行首插入改变）裁决：见 proposal「⚠ 裁决点 1」；裁决前不实现

## 2. 实现

- [x] 2.1 `src/list-indent.ts`：TAB 时上一同级项本次实际右移，本项目标列取它移动后的 marker 列
- [x] 2.2 属性测试 `tests/unit/list-tab-sibling-follow-dec14.test.ts` + 反向必红

## 3. 验证

- [ ] 3.1 `scripts/gate.sh quick`
- [ ] 3.2 受影响视觉 spec（m239-list-tab-indent）
- [ ] 3.3 真机回扫场景 43 / 888 / 890（由 lead 申请时段）
- [ ] 3.4 最终 tip 整档 `scripts/gate.sh visual`
