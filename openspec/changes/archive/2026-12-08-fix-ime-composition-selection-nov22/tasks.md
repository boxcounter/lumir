# Tasks: fix-ime-composition-selection-nov22

> `openspec/specs/**` 活跃期只读；规格变更只写本 change 的 delta。

## 1. 合同与复现

- [x] 1.1 定义 IME 内部组合范围不等于作者选区的共享呈现不变量。
- [x] 1.2 在 0.14.0 最终基线上用 CDP 真引擎组合输入证明 selection layer 会绘制该范围；
      新增断言在修复前必须判红。
      —— 2026-12-08 补读数：scratch 副本只删 `src/editor.ts` 的 `.cm-ime-composition .cm-selectionLayer` 隐藏规则，
      `m345-quote-card.spec.ts` 的 4 条 IME 用例（段落 / 无序 / 有序 / 嵌套）全部判红于 `:145` 的 `toBeHidden()`；恢复后 4 passed
      （`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/ime-composition-redgreen-dec08/{README.md,red.log,green.log}`）。

## 2. 实现

- [x] 2.1 在共享编辑器层跟踪 compositionstart/end，组合期只隐藏作者选区呈现；
      不折叠内部选区、不改文档与列表装饰。
- [x] 2.2 保留 Quote to chat 的组合期消费者闸门。

## 3. 验证

- [x] 3.1 段落、无序 / 有序 / 嵌套列表矩阵通过：组合层不可见、取消与提交不弹摘录、
      文本与组合状态正确收束。
- [x] 3.2 正常选区、组合编辑、前端单测与类型检查通过；不更新像素基线。
- [x] 3.3 原生 WKWebView 正文 / 列表表现一致（原定由 Alex 在 0.14.0 隔离开发实例复验；改以 Alex 日常使用陈述作证，见下）。
      —— 以 Alex 的日常使用作证：2026-12-08 问「0.15.0 以后，你在列表行里打中文时，还见过那块灰色选区吗？」，
      Alex 原话「没有见过了。」（修复随 0.15.0 发布，2026-11-24 起约两周日常使用）。未另做专门的隔离实例复验；
      原生 TSM 路径在本会话没有自动化通道（合成组合事件 `isTrusted:false`，见场景 271 头注）。
