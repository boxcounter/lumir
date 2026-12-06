# Tasks: external-vault-tab-navigation-dec06

## 1. 归属解析（纯逻辑）

- [x] 1.1 `src/vault-switcher.ts` 增加 `vaultRelativePath`：绝对路径 → vault 相对路径，按整段根边界，处理尾斜杠与根 `/`
- [x] 1.2 增加 `vaultForPath`：已注册 vault 最长根匹配（嵌套根取子 vault），无归属返回 undefined
- [x] 1.3 增加 `vaultRevealPlan`：当前 vault 只定位 / 另一已注册 vault 先切换 / 无归属，供装配层单一分支使用
- [x] 1.4 `fs_read_external` 返回后端 canonicalize 后的真实路径（`src-tauri/src/fs_io.rs` / `commands.rs` / `ExternalTextSnapshot.ts`），复用既有读取通道的归一结果
- [x] 1.5 装配层按会话记 canonical 路径（WeakMap）：归属解析用它，`session.path` 仍保留用户输入；`/tmp` ↔ `/private/tmp` 别名重复打开去重到既有标签

## 2. 标签菜单与悬停

- [x] 2.1 `src/tabs.ts`：vault 外只读标签首项改为 `Switch to Its Vault and Reveal…`（D1116），内部标签仍 D322
- [x] 2.2 `tabs.ts`：外部标签 `title` 保留完整路径并追加 D1115 只读原因；`aria-label`（D579）不变
- [x] 2.3 `TabsDeps` 增加 `switchToVaultAndReveal` 注入；动作派发只转发会话，不激活被右键标签

## 3. 装配层切换与定位

- [x] 3.1 `src/main.ts` 注入 `switchToVaultAndReveal`：读取 `vault_list` → `vaultRevealPlan` → 无归属只提示
- [x] 3.2 切换经既有 `guardVaultSwitch` 与 `switchToVault`；定位只在切换成功后调用，使用目标 vault 相对路径
- [x] 3.3 已在当前 vault 时不重载，只调用既有 `tree.revealPath`

## 4. 文案

- [x] 4.1 `src/copy-data.ts` 与 `文案-Copy.md` 追加 D1115（悬停原因）/ D1116（菜单项，上屏列锁定 en）/ D1117（无注册归属提示），末位更新为 D1117
- [x] 4.2 D1116 纳入 `tests/unit/copy.test.ts` 的上屏列锁定断言

## 5. 测试

- [x] 5.1 单测：`vaultRelativePath` / `vaultForPath` / `vaultRevealPlan` 覆盖嵌套根、尾斜杠、根 `/`、无归属
- [x] 5.2 单测：`tabMenuItems` 两态首项、外部菜单 DOM 派发、内部 D322 不变、tooltip 原因与 D579 不变、右键不激活
- [x] 5.3 Chromium：外部菜单首项 / 右键不改上下文 / 切换后目标行可见且旧标签作废 / 无归属只提示 / dirty 取消不切换
- [x] 5.4 真机场景 898：dirty 守卫、取消、切换后树头部与目标行、外部标签作废；`--check` 与 COVERAGE 生成通过
- [x] 5.5 别名回归：Rust `read_external_text` 断言返回 canonical 真实路径；Chromium 用 `externalCanonicalPaths` 造 `/tmp` → `/private/tmp`，断言归属解析成功且会话路径 / tooltip 仍是用户输入
- [x] 5.6 canonical 映射缺失回归：从真实空工作区打开外部文件，缺 canonical 时不把无路径占位会话当目标，仍正常创建外部标签；原始 `/tmp` 输入故意命中诱饵注册根，菜单不切换、不定位、只给无归属提示。恢复 raw-path fallback 或无条件 `sessionForPath(canonicalPath)` 均实测 FAIL，修复后 PASS（`red-raw-fallback.log` / `green-raw-fallback-restored.log` / `p2b-red-unconditional-sessionforpath.log` / `p2b-green-restored.log`）

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `pnpm test` 全绿
- [x] 6.3 `pnpm build`（含 `tsc --noEmit`）通过
- [x] 6.4 `bash scripts/docs-check.sh` 通过
- [x] 6.5 相关 Chromium 场景 `tests/visual/scenes/tab-menu.spec.ts` / `quick-open.spec.ts` 全绿（不跑完整 visual）
- [x] 6.6 `node scripts/acceptance/run.mjs --check 898` 与 `node scripts/acceptance/coverage.mjs` 通过
- [x] 6.7 新增 / 修改的断言逐条做**反向必红**实测：改坏匹配方向、去掉 tooltip 原因、把外部首项换回 D322、绕过 dirty 门、把 canonical 路径改回用户输入路径，实测判红；恢复输入后判绿，读数落 `.local/missions/external-vault-tab-navigation-dec06/`
- [x] 6.8 主会话真机 898 随最终整栈 8/8 PASS；证据落主仓 `.local/acceptance/2026-12-06-ux-navigation-final-r2/`
- [x] 6.9 完整 `scripts/gate.sh visual`：`GATE RESULT: 15/15 PASS（SKIP 0）`、exit 0；证据 `.local/missions/unify-document-navigation-dec06/gate-visual-final.log`
- [x] 6.10 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；最终评审 / 归档在 mission 收尾时由 tower 复核
