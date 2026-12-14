# Tasks: fix-list-tab-offset-dec14

## 1. 合同

- [x] 1.1 keymap-commands「列表行缩进键与有序编号重排」MODIFIED：内容列 = CommonMark 内容列、不变量、两个场景

## 2. 实现

- [x] 2.1 `src/list-indent.ts` TAB 目标列取 `commonMarkItemContentColumn`，marker 列按制表位展开
- [x] 2.2 属性测试 + 反向必红（修订前 186/396 红，修订后 0）
- [x] 2.3 评审 r1 返修：凸排按列删到目标列、续行跟随 marker 位移；属性测试补 tab 行首与续行维度

## 3. 验证

- [x] 3.1 `scripts/gate.sh quick`
- [x] 3.2 受影响视觉 spec（m239-list-tab-indent）
- [x] 3.3 真机回扫场景 43 / 888 / 890
- [x] 3.4 最终 tip 整档 `scripts/gate.sh visual`
