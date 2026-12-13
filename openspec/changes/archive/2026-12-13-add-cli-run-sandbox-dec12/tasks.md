# Tasks: add-cli-run-sandbox-dec12

## 0. 探针（前置，design §4）

- [x] 0.1 P1–P7 逐条实测，读数落 `.local/probes/cli-run-sandbox-dec12/`；据结论定稿规则写法（design §2）
- [x] 0.2 P5 任一委托通道拦不住且无可行规则时停下，报编排方转 Alex（proposal 裁决点 2）

## 1. 沙箱后端

- [x] 1.1 沙箱端口与 macOS Seatbelt 适配；其他平台适配返回 `cli_sandbox_unavailable`；`cfg(test)` 直通适配并断言 release 构建不可达（`src-tauri/src/harness/sandbox.rs`；不可达断言 = 单测 `passthrough_adapter_is_cfg_test_only` + 非测试 `cargo build --lib` 产物不含该符号，读数见证据目录 `non-test-passthrough-symbols.txt`）
- [x] 1.2 规则生成：当前 vault deny、其他已登记 vault 根、被授权 vault 的 deny、策略目录只读、委托通道拦截；路径一律经 `-D` 传入（实现按显式 `SandboxSpec` 生成，由 `sandbox_spec::build` 按策略文件、注册表、grants 与 Lumir 配置目录装配三类 deny 来源）
- [x] 1.2a deny 路径各级祖先目录（一直到 `/`，lead 裁定 2026-12-13，含其他 vault 根与被授权 vault 的 deny）的改名 / 删除拒绝；逃逸用例：`mv` 与 `rm -r` 祖先目录（来自第 1 环评审 r1 P1-1）（操作名实测为 `file-write-unlink`，见 design §2.1；逃逸用例 `deny_path_ancestors_cannot_be_renamed_or_deleted` / `glob_deny_matches_are_hidden_and_their_ancestors_are_protected`，反向必红 N1 / N2）
- [x] 1.2b 评审 review-b-r1 的 P1：祖先目录作为源的 `clonefile` 拒绝（`file-clone` literal，按路径收窄实测有效）、Lumir 配置目录整体拒读写并带祖先链保护、所有已登记 vault 的 `.lumir/` 拒绝写入；P2-2 已知限制（git 历史等既有副本）写入 design 与新增 deny 批准卡脚注（D1250）；逃逸用例与反向必红见证据目录 `mutation-summary-review-r1.json`
- [x] 1.2c 评审 delta1：NFC / NFD 统一折叠（`unicode-normalization`）、其他已登记 vault 整个根拒绝写入（含只读授权者）、`prepare` 生产接线的配置目录用例；逃逸用例与反向必红见证据目录 `mutation-summary-delta1.json`
- [x] 1.3 `tools.rs:1553` spawn 点改经 `sandbox-exec`；cwd / env / PATH 注入 / 进程组 / 超时不变（既有单测全绿）
- [x] 1.4 规则生成或启动失败时返回 `cli_sandbox_unavailable`，不执行命令
- [x] 1.5a 策略文件 `sandbox` 字段（`permissive` / `off`）；`off` 时不经沙箱 spawn；常驻提示与工具卡「无沙箱」标记（copy-data 中英文）；`permissions_update` 拒绝 `off`（文案 D1247 / D1248 / D1249；`permissions_update` 拒绝任何 `sandbox` 入参、不出卡）
- [x] 1.5 仓库根新增 `NOTICE`，保留 Codex 基础策略的署名与 Apache-2.0 声明（转由第 3 环落地：本环规则未派生 Codex 文件，第 3 环的严格级别派生时已新增 NOTICE）
  > 本环**暂缓**：宽松规则是自写的 `allow default` + deny，没有派生 Codex 的 `seatbelt_base_policy.sbpl`，无署名义务（`sandbox.rs` 模块头同写）；严格级别（第 3 环）派生该文件时随之新增 NOTICE。

## 2. 授权

- [x] 2.1 策略文件 `grants` 字段（本环只接受 `read`）与校验
- [x] 2.2 授权指向已登记 vault 时读取其 deny；其策略文件非法时该 vault 整体不可读并告警（授权位于 vault 内部、当前 vault 嵌在被拒 vault 内的处理见 design §2.1）
- [x] 2.3 `permissions_update` 新增 `add_grant` / `remove_grant` 与批准卡要素（design §5）（D1240–D1246）

## 3. 验收场景

- [x] 3.1 逃逸用例进 `cargo test`（macOS），P1–P5 每条拦截一条必败用例（`src-tauri/src/harness/sandbox_escape_tests.rs`，14 条；反向必红读数见证据目录 `mutation-readings.md`）
- [x] 3.2 新增真机场景：两个合成 vault 的互不可见、授权后可读、被授权 vault 的 deny 仍拦（场景 933，真机 PASS；另含 sandbox off 提示 / 无沙箱标记与改回后提示消失）
- [x] 3.3 回扫既有验收场景里用 `cli_run` 访问 vault 外路径或其他 vault 的期望，逐条改准（回扫结论：既有 fixture 的 `cli_run` 只触碰 vault 内相对路径与 `/tmp` 下的合成路径，没有访问其他 vault 或 `.lumir/`，期望无需改动；11 条执行 `cli_run` 的场景在真实沙箱下重跑 10 条 PASS，727 的 stopping 冻结帧在沙箱关闭时同样失败，与沙箱无关，见证据目录）

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 macOS 本机 `scripts/gate.sh quick` 全绿（逃逸用例只在 macOS 运行）
- [x] 4.3 新增断言逐条做反向必红实测（例：从规则里去掉一条 deny，对应逃逸用例必须转红），红绿两次读数记进证据
- [x] 4.4 节点 2 记录按 `proposal.md` 五态表填写
