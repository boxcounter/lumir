# 视觉回归门禁

动过 `src/**` 或 `tests/visual/scenes/**` 必须在本地跑 `scripts/gate.sh visual`。结构、计算属性、整页与元素像素都在本地判。CI 的 `visual.yml` 只跑前端单测、套件隔离断言和 tsc，不跑 Playwright 场景（[ADR 0014](../../docs/adr/0014-ci-slimming.md)、[CI 观察](../../docs/adr/0017-ci-observation.md)）。Chromium 不是 WKWebView；原生行为另做[真机验收](../../scripts/acceptance/README.md)。

## 运行

```bash
scripts/gate.sh visual
LUMIR_VISUAL_PORT=4273 scripts/visual/run.sh scenes/m734-settings-panel.spec.ts
LUMIR_VISUAL_STRUCTURAL=1 scripts/visual/run.sh  # 快速结构检查，不是完整门禁
```

单跑也用 `run.sh`：先构建再用 `vite preview` 服务 dist，拒绝端口冲突。裸跑前必须 `pnpm build`，且 Playwright 默认可能写入缺失的基线。失败看 `tests/visual/test-results/{parallel,serial}/` 的 actual、expected、diff。多工作树分配不同端口。

### 跑道

先按文件并行，再单 worker 串行测像素与墙钟。两段汇总判定，合计零用例退出 3。对照可设 `LUMIR_VISUAL_LANES=0`。分道、并发上限、负向等待对照见[跑道细则](REFERENCE.md#跑道细则)。整档结果沿用条件见 [gate.sh](../../scripts/gate.sh)。

## 浏览器启动口径与 Chromium 隔离

只用合成 fixture。首选 Playwright 默认 launcher。确需直接起 Chrome，必须同时传独立临时 `--user-data-dir`（用后删除）、`--use-mock-keychain`、`--password-store=basic`。禁止复用登录实例、真实 profile、Cookie、Keychain 或复制登录态。出现 Safe Storage 等凭据框一律 Deny / 取消，结束探针，修正参数再跑；无人值守直接结束探针。不得输密码、点 Always Allow 或等人授权。[启动示例与归因](REFERENCE.md#浏览器示例)。

## Guards：每个 spec 声明它守的合同

[引用格式与退役规则](REFERENCE.md#合同与退役)。合同更名或删除时同步更新引用，不能用无关条款代替。

## 新增场景

1. `node scripts/visual/guards-check.mjs --list` 查同合同用例，优先并入。新文件说明独立理由，前 60 行写 `// Guards: <引用>`。纯逻辑放单测，删用例前证明仍有覆盖或合同已退役。见[合同与退役](REFERENCE.md#合同与退役)。
2. 页面用 `pageTest`，只重跑页面通道死亡，不重跑产品失败。等明确状态；否定断言配正向对照。小元素可能低于整页容差，必须另断言存在性、文案或可见性。
3. 像素用 `scenes/expect-screenshot.ts` 的 `expectScreenshot`，不得直接 `toHaveScreenshot` 绕开结构开关；启动态在场截图用 `expectStartupScreenshot`。逐条做反向必红，再恢复判绿。重截遵循[更新基线](#更新基线)。拖选、字素、剪贴板、故障注入、异步与布局稳定性见[边界参考](REFERENCE.md)。

## 更新基线

**先核对再重截，按批告知 Alex**（[ADR 0020](../../docs/adr/0020-infra-health-principles.md)）：大的 UX 改动在实现前出高保真可交互原型由 Alex 裁决；实现后的视觉基线变化由 agent 逐张核对（确认非意外回归、不含真实 vault 内容）后直接更新，并在本批汇报时附前后截图目录的可用绝对路径（`.local/reviews/<批>/`），做一页「本批视觉变化」对照告知 Alex，不等待事前审批；若 Alex 驳回则直接回退修复。

1. 缺省 `scripts/visual/run.sh` 只比对，不写基线，禁止覆盖 `-u` / `--update-snapshots`。删改或移动 UI 后，用 `git log -1 -- <png>` 核对所有出现过该元素的整页基线是否随提交更新，不看 mtime。
2. 容差内通过不代表画面一致。拿不准用 `scripts/visual/run.sh --stale-check <spec>` 只读核对。阈值 0 仍会忽略部分抗锯齿差异。改容差或加删移场景前先本地删元素确认能判红。
3. 确认预期变化后用 `scripts/visual/run.sh --update <spec>` 更新；容差内的过期图用 `--update-all <spec>`。`--stale-check` 和 `--update-all` 只传真实 spec 文件，不传目录或通配符。开关后直接跟 spec，不插 `--`（可能误更新整库）。更新时关闭结构模式。检查 `git status --short -- tests/visual/baselines`，逐张复核后只提交预期变化。[快照参数与容差](REFERENCE.md#快照参数与容差)。

## 目录结构

- `tests/visual/`：`playwright.config.ts`、`playwright.perf.config.ts`；`scenes/` 场景与桩、`fixtures/` 合成材料、`baselines/` 入库截图、`perf/` 性能项、`isolation.test.mjs` 隔离检查。
- `scripts/visual/`：`run.sh` 运行，`browser-build.sh` 记录浏览器构建，`prepare-isolated.mjs` / `snapshot-isolated.mjs` 隔离，`merge-reports.mjs` 合并跑道，`stale-report.mjs` 只读核对，`visual-fingerprint.mjs` 计算指纹，`guards-check.mjs` 查合同，`mutation-check.sh` 反向验证；同名 `*.test.mjs` 为自测。
