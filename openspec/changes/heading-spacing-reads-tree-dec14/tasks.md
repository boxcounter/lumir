# Tasks: heading-spacing-reads-tree-dec14

## 1. 实现

- [x] 1.1 `block-geometry.ts` 标题 / 列表项 / 引用分类改读语法树，删 `ATX_RE` 与 `MARKER_RE`
- [x] 1.2 MODIFIED「块边界纵向几何的源码同步稳定性」：标题判定读语法树 + 新场景

## 2. 验证

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.2 属性测试：`tests/unit/single-predicate-equivalence.test.ts` 的 C2 断言；单例回归 `tests/unit/block-geometry.test.ts` 的 C2 用例
- [x] 2.3 反向必红：标题判定退回正则后两条测试判红，恢复后判绿
- [ ] 2.4 独立评审 clean / merge，绑定最终 tip
- [ ] 2.5 节点 2 记录按五态表填写（合并 w1 后最终 tip 的整档 visual 读数）
