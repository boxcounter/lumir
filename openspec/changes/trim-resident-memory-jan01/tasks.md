# Tasks: trim-resident-memory-jan01

> 证据落 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/resident-memory-dec31/`。

## 1. 机器断言

- [ ] 1.1 单测：KaTeX 未加载时 renderMath 返回 pending、pending 不入缓存、加载后渲染成功（tests/visual/scenes/math.spec.ts）
- [ ] 1.2 视觉场景：公式在懒加载就绪后渲染（既有 math 场景全绿）
- [ ] 1.3 结构断言：首启面 computed position 为 absolute，非首启为 fixed
- [ ] 1.4 新增断言反向必红

## 2. 实现

- [x] 2.1 `src/preview/math.ts` 懒加载 KaTeX；`livePreview.ts` 就绪桥
- [x] 2.2 `src/startup-surface.css` 首启面 absolute

## 3. 读数

- [ ] 3.1 本机 perf 内存读数修前 / 修后（探针与 gate all）

## 4. AI 入口

- [ ] 4.1 豁免：不新增工具 / 命令；渲染时机变化对模型不可见

## 5. 验证

- [ ] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`
- [ ] 5.2 `scripts/gate.sh all` 照抄 GATE RESULT 与退出码
- [ ] 5.3 真机：公式文档渲染、首启面观感
