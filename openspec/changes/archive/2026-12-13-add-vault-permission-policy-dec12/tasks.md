# Tasks: add-vault-permission-policy-dec12

## 0. 前置

- [x] 0.1 节点 1 通过后修订 ADR 0007 Decision 7 为「9 + 1 + 3 + 1」（新增第四类「策略工具」，首件 `permissions_update`），抄录 Alex 裁决原话，更新修订行与 Revisit 第三分支的消费记录

## 1. 策略文件

- [x] 1.1 新模块 `policy`：读取并校验 `<vault>/.lumir/permissions.json`（design §2.2 全部非法形态 fail-closed；未知键非法）
- [x] 1.2 `policy::Policy::matches` 与汇聚函数 `path_denied` / `rel_denied` / `entry_denied`：通配 / 子树 / 大小写不敏感 / 符号链接按解析目标（design §2.3），单测覆盖每一类
- [x] 1.3 策略文件非法时阻止新回合发送，面板错误行给出文件路径与第一处错误；修好后下一次发送恢复

## 2. deny 接入点（design §3 表格逐行）

- [x] 2.1 agent 读类闸 `fs_io::resolve_in_vault_for_agent`（`resolve_in_vault` 本身不判 deny，用户 GUI 操作不受影响）：命中返回 `fs_not_found`，文案与真不存在一致；解析之前先判词法 / 折平路径（穿过 deny 文件或链接的形态同样同形）
- [x] 2.2 agent 写类目标 / 目的地闸 `fs_io::gate_new_for_agent`：命中返回 `policy_denied_path`，且在补建父目录等副作用之前判定；`vault_move` 源 / `vault_delete` 目标是目录且子树含 deny 条目时返回 `policy_denied_path`（`gate_subtree_for_agent`）
- [x] 2.3 `vault_list` / `vault_search`：过滤 `scan_workspace` 结果
- [x] 2.4 AGENTS 三层中 vault 内两层；装配清单对命中项记 `exists:false`
- [x] 2.5 skill 索引过滤；`skill_load` 补 canonicalize + 根内判定 + deny 判定（含符号链接逃逸用例）
- [x] 2.6 子代理定义清单过滤与执行期重读前判定
- [x] 2.7 图片语义命名：来源文件命中 deny 时返回 `skipped`，不发请求
- [x] 2.8 编辑器上下文：当前文件命中 deny 时整段不注入，chip 文案「当前文件受权限策略保护，未注入」（copy-data 新增中英文条目）

## 3. 策略文件自保护

- [x] 3.1 四件 vault 写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以策略文件（含 `.lumir` 目录、符号链接别名）为目标或目的地时返回 `policy_file_protected`

## 4. `permissions_update`

- [x] 4.1 工具定义与入参校验（design §5.1）
- [x] 4.2 判定：任何档都进人的批准闸，allow 规则与会话缓存不放行，deny 规则仍优先
- [x] 4.3 批准卡：标题、逐条变更与匹配数、零匹配提示、`reason`；无次级动作（copy-data 新增条目）
- [x] 4.4 采纳后原子写入，写前复读，冲突回送 `policy_changed_concurrently`
- [x] 4.5 只在交互发送路径注册；cron 交接与子运行的工具定义里不出现（单测断言三条路径）

## 5. 验收场景

- [x] 5.1 新增真机场景：deny 目录后读取被拦、无内容泄露
- [x] 5.2 新增真机场景：对话请求新增 deny → 批准卡要素齐全 → 采纳后文件改变 → 下一次读取被拦
- [x] 5.3 回扫既有验收场景里对 `vault_list` / `vault_search` 结果与批准闸的期望，逐条改准（本环只新增一层，预计无过期期望，回扫结论写进证据）

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `scripts/gate.sh quick` 全绿；动到批准卡与 chip 文案，另跑 `scripts/gate.sh visual`
- [x] 6.3 新增 / 修改的断言逐条做反向必红实测，红绿两次读数记进证据
- [x] 6.4 节点 2 记录按 `proposal.md` 五态表填写
