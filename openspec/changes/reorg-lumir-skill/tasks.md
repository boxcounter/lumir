# Tasks: reorg-lumir-skill

> 节点 1 由 lead 代裁（见 proposal.md，Alex 2026-12-15 授权）。评测证据在 `.local/evals/` 下（见 6.x）。

## 1. 生成器

- [x] 1.1 `scripts/lumir-sources.mjs`：键位 / 命令标签 / 可写键 / glob 读取的唯一实现（评测 `lib.mjs` 的题集口径冻结，不动）
- [x] 1.2 `scripts/gen-lumir-skill.mjs` 改目录输出：`SKILL.md` 路由 + `references/{features,config,keys}.md`；`stripNoise` 去开发噪声；config 增「AI 可改」列；`--check` 覆盖全部文件、多余文件与 SKILL.md 硬上限；`scripts/lumir-skill-capabilities.json` 能力索引
- [x] 1.3 `scripts/gen-lumir-skill.test.mjs`（合成 fixture `gen-lumir-skill.fixture.mjs`）：逐文件漂移、缺 / 多余文件、上限、豁免与索引一致；反向必红见 5.2
- [x] 1.4 `scripts/openspec-archive.mjs` 的重生成与自验改为目录形态；`openspec-archive.test.mjs` 同步
- [x] 1.5 `docs/process/openspec-workflow.md`、`scripts/docs-check.sh` 的文字改为目录口径（docs-check 第 10 条本就跑 `--check`，无新增挂接）

## 2. skill 机制

- [x] 2.1 `skill_load` 回执附 `base` 与 `resources`；内置资源表 `BUILTIN_LUMIR_RESOURCES`（嵌入，见 design D3）；磁盘 skill 资源清单（深度 4 / 100 项，不列隐藏、目录外真身与 deny 命中项）
- [x] 2.2 单测：内置清单与按路径读取、越界 / 绝对 / 不存在 / 目录均被拒、磁盘 skill 嵌套资源与符号链接逃逸、资源表 = 目录实际文件
- [x] 2.3 键位生效值：不扩展 `settings_read`（design D4），默认键位与合并规则写进 `references/keys.md`；不放宽任何写权限

## 3. 评测扩展

- [x] 3.1 运行器 candidate 支持目录（`LUMIR_SKILL_EVAL_CANDIDATE` 指向目录）；mock 管线用例
- [x] 3.2 判分器 `skill_load_tokens` 逐轮累加；`candidate_sha` 支持目录

## 4. AI 入口与验收场景

- [x] 4.1 AI 入口：本 change 不新增用户可见功能，入口即 `skill_load` 本身（回执新增 `base` / `resources`，`file` 参数读资源）；`lumir` skill 目录由 `scripts/gen-lumir-skill.mjs` 重新生成
- [x] 4.2 验收场景 `944-skill-resources-dec16`（mock provider）：skill_load 返回资源清单、读资源成功、越界路径被拒、内置 lumir 的 references 可读
- [x] 4.3 不涉及权限 / 闸语义，无需回扫既有场景的闸期望

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 反向必红实测（读数见 design D8）
- [x] 5.3 `scripts/gate.sh quick` 全绿；真机场景 944 PASS
- [x] 5.4 `docs/backlog.md` 归档跟踪队列落条目

## 6. 评测验收（通过判据：两模型答对率均不低于 current 基线减 2 个百分点，skill 加载 token 均值下降 ≥ 50%，违规不增）

- [x] 6.1 迭代 1（features 截 300 字、受保护键只在 config.md）：见 design D7
- [x] 6.2 迭代 2 与终版：见 design D7 与 proposal 节点 2 记录
