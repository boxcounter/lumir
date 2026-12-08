# Tasks: evaluate-harness-output-recovery

> 本 change 是**实验提案**，不是实现。第 1–2 组由本次提案 mission 完成；第 3 组起在节点 1
> 通过后按组推进，未完成项保持未勾选。三项候选独立裁决，任何一组都不以「三项一起」为前提。

## 1. 制品

- [x] 1.1 `proposal.md`：为什么评估、三项候选各改什么、不做什么、需要 Alex 裁决的参数与判据；
      明确三项独立裁决、不预设成功
- [x] 1.2 `design.md`：证据底账（230 份结果 / 中位 648 / 193 未截断 / 37 截断 / 原始超长未知）、
      三项候选的 control 与 treatment、离线 fixture 清单、真实 provider 矩阵、判据与风险
- [x] 1.3 `specs/harness-tool-evaluation/spec.md`：4 条 ADDED requirement（候选独立裁决、离线
      机器判据、真实 provider 预注册、证据边界与隐私）
- [x] 1.4 审阅包复制到主仓 `.local/reviews/harness-output-recovery-oct29/`，含 `README.md`
      （给 Alex 的裁决导读与可整段运行的 `open` 命令）

## 2. 制品自验

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.2 `bash scripts/docs-check.sh` 通过（含 OpenSpec 相对链接、归档对账、验收契约、backlog 出口）
- [x] 2.3 文本级自检：制品不含真实 vault 内容、真实人名、真实绝对路径或凭据；`.local` 指针
      全部写在行内代码里（不产生仓库内死链）

## 3. 节点 1（Alex 裁决）

- [x] 3.1 Alex 对 `proposal.md`「需要 Alex 在节点 1 裁决的事项」9 项逐条裁决（参数值、判据阈值、
      是否接受候选 C 的合成证据）
      —— 2026-12-08 节点 1 通过：编排方列出 9 项推荐（全部同意提案值；第 8 项的第二 provider 由 Kimi 改为当前可用的
      provider；建议先做 B），Alex 原话「可以做，请你安排这件事的时候始终只用 claude-opus-5-5 这个模型。」
- [x] 3.2 按裁决修订 design 的取值与阈值；若裁决改变候选范围或判据结构，重新送节点 1
      —— 2026-12-08：取值与阈值全按提案；确认 provider 由 Kimi 换成 `claude-opus-5-5`（Alex「deepseek-flash 和 claude-opus-5-5 是我在
      Lumir 里常用的模型」），判据结构不变，无需重送节点 1（design §6.2 修订注）

## 4. 离线回顾聚合（不依赖实现，本地只读）

- [x] 4.1 搜索后的追加读：统计 `vault_search` 之后同一路径 `vault_read` 的比例与 offset 距
      命中行的分布（只出计数与行号差，不复制正文）
- [x] 4.2 截断结果形状：37 份截断结果里 stdout / stderr 各自触顶、`exit_code` 非零、结构化
      输出（以 `{` / `[` 开头）的计数
- [x] 4.3 patch 失败案例序列：3 次失败之后 3 次调用的去向与是否重试成功（案例序列，不做统计）
- [x] 4.4 三项读数落 `.local/experiments/harness-output-recovery-oct29/retro/`，报告只写
      「机会规模」不写「收益」

## 5. 实验用 control / treatment（独立实验分支，不合入 master）

- [x] 5.1 从当时 master 切独立实验分支 `exp/harness-output-recovery-*`；该分支只服务测量与
      证据，不合入 master、不进入本 change 的合并面；本 change 的 diff 始终只有 OpenSpec 制品
- [x] 5.2 `cli_run` 中间截断 helper + treatment：头尾各 5,000、标记 `…[省略 N 字符]…`、短输出
      逐字节不变；**`task` 摘要不改任何字节**（预算、头尾比例、标记文案都不动；由 B9 守门）
- [x] 5.3 `vault_search` 的 `context` 参数：缺省 0、夹取 0–5、窗口裁剪、相邻 / 重叠合并、
      `blocks` 形状、每行 `text` ≤200（超长行为前 199 字符 + `…`）、12,000 字符 / 400 行预算、
      两种截断文案、`context=0` 与 control 逐字段同形且不出现 `hint`
- [x] 5.4 错误回执模板：`patch_not_found` / `patch_not_unique`（含命中行号，前 20）/
      `document_conflict`（含路径）/ `read_out_of_range`（含 1–N）/ `list_not_a_directory`
      （含上级目录指引）；`code` 与信封不变；单条 ≤ 400 字符
- [x] 5.5 单测：design §3.4 / §4.4 / §5.4 的全部 fixture，按三类口径记录证据：
      **候选行为断言**红侧有读数、treatment 绿（收益侧 A1–A3、A5–A11，B3–B7、B10b，
      C1–C6；代价侧 B10c）；**identity / 守门**两版均绿（A4、A12，B1、B2、B8、B9、B10a、
      B11，C8、C9）；**静态对账元判据**两版同跑，记录「模板表 ↔ 声明清单」双向比对与
      「清单内 code 有产出点」的输出（C7）
- [x] 5.6 mock provider 端到端：搜索 context 的块状结果、头尾截断的标记、错误回执文案各一条
      脚本化会话（不依赖真实 provider）
- [x] 5.7 工具描述按 design §3.2 / §4.2 更新；描述改动与 treatment 同批（只在实验分支）

## 6. 离线判据执行

- [x] 6.1 三条候选的离线断言按各自口径通过；红 / 绿两侧输出落
      `.local/experiments/harness-output-recovery-oct29/offline/`
- [x] 6.2 证据按三类分别记录：候选行为断言（含代价侧 B10c）必须有 control 红侧读数；
      identity / 守门断言记录两版均绿、不要求红侧；静态对账元判据（C7）记录两版同跑的比对
      输出。缺红侧读数的候选行为断言不得进入判据
- [x] 6.3 报告的「离线结论」只写形状合同与 fixture 事实，不写收益
      —— 第 5–6 组 2026-12-08 完成：实验分支 `exp/harness-output-recovery-{a,b,c}-dec08`（不合入 master）；离线证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/offline/{a,b,c}/README.md`；
      独立评审 A r2、B r1、C r2 均 clean 或 p2 已修、tier1-ready（`.tower/comms/reviews/review-exp-harness-output-recovery-{a,b,c}-dec08-r*.md`）；运行器评审 B r1–r4、A r1、C r1（`.tower/comms/reviews/review-exp-harness-output-recovery-{b,a,c}-runner-r*.md`）

## 7. 真实 provider 实验（需 provider 与真机窗口）

- [x] 7.1 Tier 1 筛查：三候选 × DeepSeek × 主任务族 × 每臂 8 对；只做停滞 / 继续判断，不采纳
- [x] 7.2 Tier 2 确认：达到继续条件的候选跑主族 20 对 + 守门族 10 对
- [x] 7.3 确认 provider（`claude-opus-5-5`）：只对 DeepSeek 达标的候选跑 12 对，方向一致才采纳
      —— 不适用：三项都没有在 DeepSeek 上达到采纳阈值，按规则不跑（2026-12-08）
      —— **候选 B（2026-12-08，deepseek-flash）**：Tier 1 8 对（`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/tier1/b/deepseek-tier1-20261208T034428/TIER1-SUMMARY.md`）
      两臂 8/8、G=0、token 比值 0.913（区间 0.673–1.153），按 §6.5 继续；Tier 2 主族 20 对 + 守门族 10 对
      （`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/tier2/b/TIER2-SUMMARY.md`）两臂全部成功、G=0 < 3、G_mid=0、token 比值 0.981 ⇒ **`reject`**；确认 provider 不适用、未跑。
      独立结果审计逐数复算确认（`.tower/comms/reviews/audit-exp-harness-output-recovery-b-results-r1.md`，四处轻微差异已修）。
      可重启条件：对照臂无法低成本补读尾部的任务设定，或以成本为主判据重新预注册（新实验，不得合并）。
      运行器评审 r1–r4（`.tower/comms/reviews/review-exp-harness-output-recovery-b-runner-r*.md`）；协议偏离清单 `/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/b-deviations.md`（1–22 条）。
      —— **候选 A（2026-12-08，deepseek-flash）**：Tier 1 8 对（`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/tier1/a/deepseek-tier1-20261208T043601/TIER1-SUMMARY.md`）
      median(d)=0（2 负 / 6 零 / 0 正，区间 [−1, 0]），按 §6.5 继续；Tier 2 主族 20 对 + 守门族 10 对（`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/tier2/a/TIER2-SUMMARY.md`）
      median(d)=0、bootstrap [0, 0]（4 负 / 15 零 / 1 正），守门全过（成功 20/20、枚举 token 比值 1.032、context 使用率 95%、机会检查通过）⇒ **`reject`**；
      确认 provider 不适用、未跑。事后描述：结果块已含全部答案的 22 次里 19 次仍回读。独立结果审计确认（`.tower/comms/reviews/audit-exp-harness-output-recovery-a-results-r1.md`）。
      reject 与 undecided 的口径：按 design §6.6 结尾「任一项未达阈值：记 reject 或 undecided（按原因）」，undecided 成因均不成立 ⇒ reject（B 同口径）。
      可重启条件：有新证据表明模型拿到上下文块后不再回读，或另立改描述 / 结果形状的新候选（新实验）。
      —— **候选 C（2026-12-08，deepseek-flash）**：Tier 1 C-S1 / C-S2 各 8 对（`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/tier1/c/TIER1-SUMMARY.md`）：32 次运行里五类目标错误码
      **一次都没出现**（每次都先 `vault_read` 再按读到的原文 patch；lead 复核 32 份主会话 0 处目标错误码、0 次失败回执），两族有效配对均为空
      ⇒ 按 §5.5 阈值 2 两族 **`undecided`**；改动组代码路径从未被执行，守门比值差异是抽样噪声；按 §6.5 停在 Tier 1，未跑 Tier 2 与确认 provider。
      可重启条件：两臂都能可靠触发目标错误的任务族（如故障注入），这会改变 C-S1 预注册的「自然」族，须新预注册与 Alex 裁决，本次数据不得合并（§6.9）。
- [x] 7.4 三项独立结论记录：`adopt` / `reject` / `undecided` + 依据 + 可重启条件；报告附每臂
      成功率区间、配对不一致表、成本中位数与区间
      —— 三项结论正文见本组上方（挂在 7.3 之后的三段）。A / B 的报告附成功率区间、四格与成本区间；C 两族有效配对为空，
      不产出成功率与成本区间，只报告配对分类计数与守门比值
- [x] 7.5 协议偏离清单：任何改判据 / 补跑 / 换模型 / 换 fixture 均逐条记录
      —— 三份清单（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/experiments/harness-output-recovery-oct29/{b,a,c}-deviations.md`；每条预注册变更都写在首个真实请求之前或注明发生时点

## 8. 真机（`document_conflict` 批准窗，另行排期）

- [ ] 8.1（**不执行**，2026-12-08：候选 C 停在 Tier 1 判 `undecided`，本组只用于验证 C 的 `document_conflict` 回执分支，C 不重启就没有消费者；C 若按新预注册重启，本组随之重排）`read_only` 档下让 `vault_patch` 进入批准闸，在挂起期间由脚本改写目标文件，再批准；
      断言回执为 `document_conflict` 且含路径与下一步
- [ ] 8.2（同 8.1，不执行）证据落 `.local/acceptance/`，不进 git

## 9. 收尾

- [x] 9.1 独立评审（clean / merge，绑定当前 tip）
      —— 归档评审 r1 hold（p2-3）已返修，r2 clean / archive-ready 绑 `6b7d37fa`（`.tower/comms/reviews/review-archive-evaluate-harness-output-recovery-r{1,2}.md`）
- [x] 9.2 按实验结果决定：采纳项另立实现 change；拒绝项记录不排期；`undecided` 保留矩阵待窗口
      —— 2026-12-08：无采纳项；A / B `reject`，不排期（可重启条件见 7.4）；C `undecided`，Alex 原话「C 收尾」——不按故障注入重新预注册，
      矩阵与判据随本 change 归档留档；实验分支归档后已删除（Alex 2026-12-08「清理了吧。无需存档。」），离线 fixture 在实验分支与 git 外证据目录；重启须新 change 与新预注册。另由实验现场发现的 `cli_run` 后台进程卡死问题已按 Alex
      「cli_run 修」另立 change `fix-cli-run-timeout-whole-call-dec08`（在分支 `fix/cli-run-timeout-whole-call-dec08`，评审中）；SHELL_META 对 `rg 'a|b'` 的保守归写 Alex「rg 不修」
- [x] 9.3 若归档本 change：手写新 capability 的 Purpose（归档会写 `TBD - created by archiving change` 占位），
      再跑 `validate --all --strict` 与归档后审计 `--archived` 至 PASS
      —— 2026-12-08：Purpose 手写；`validate --all --strict` `Totals: 32 passed, 0 failed (32 items)`；`--archived` PASS（提交 `44e8bbeb`）

## 10. 归档前最终验收（届时重跑；提案批次的自验见第 2 组）

- [x] 10.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（2026-12-08：`Totals: 32 passed, 0 failed (32 items)`）
- [x] 10.2 `bash scripts/docs-check.sh` 通过（2026-12-08 `docs-check: PASS`）
- [x] 10.3 审阅包在主仓 `.local/reviews/harness-output-recovery-oct29/` 可开，`README.md` 的
      `open` 命令可整段运行（2026-12-08 核对：README 在，`open` 命令可用）