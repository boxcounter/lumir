# Tasks: tab-shift-preserves-columns-dec14

## 1. 合同

- [x] 1.1 keymap-commands「列表行缩进键与有序编号重排」MODIFIED：列位移定义与不变量，最小写回增一类，新增 3 个场景
- [x] 1.2 ADR 0013 第 4 条让步次序新增一档，列本 change 为首个实例

## 2. 实现

- [x] 2.1 `src/list-indent.ts`：`preserveColumns` 补写 marker 后含 tab 且宽度会变的空白段
- [x] 2.2 两份属性测试撤掉待裁决 / 定义域外排除 + 反向必红
- [x] 2.3 常规写法 2000 例差分逐字节相同

## 3. 验证

- [x] 3.1 `scripts/gate.sh quick`
- [x] 3.2 受影响视觉 spec（m239-list-tab-indent）
- [x] 3.3 真机回扫场景 43 / 888 / 890（2026-12-14，tip 87bdb9cf，3/3 PASS）
- [x] 3.4 最终 tip 整档 `scripts/gate.sh visual`
