# Change: stabilize-keypress-to-paint-ci-dec15

- 状态: 实现中（Alex 2026-12-15 同意立项：「要」）
- 节点 1：通过（lead 代裁，依据 Alex 2026-12-15「这个你是否能代劳？」的委托 + 独立评审 node1-review.md clean）

## Why

CI 的 keypress-to-paint 门禁现在近乎掷硬币。master 上没有产品改动的相邻 run 读数是 41.40 / 67.95 / 28.95 / 21.25 / 70.90ms；0.24.0 发版 run（只改版本号）以 83.80ms 判红（回退 89.5%，容忍线 83.8%）。滚动基线自身在 2026-12-14 一天内从 44.2ms 漂到 62.1ms。

原因已从 40 次 master run 的原始样本查清（数据与方法见 design.md）：每次 run 的 50 个样本都是**双峰**——快模态约 20ms、慢模态约 100ms，慢样本占比在 run 之间从 4% 摆到 74%，近期多数在 50% 上下。门禁取整批 median，慢占比一过 50% median 就从快模态跳到慢模态，于是读数在 17–92ms 之间跳。快模态本身很稳：40 次 run 的快模态中位数在 16.0–29.3ms 之间。

按现行判据回放这 40 次 run，有 3 次假红（含 0.24.0 那次），而对「每个按键真实变慢 30ms」这种回退只能抓到 30 次里的 8 次。门禁既误报又不灵敏。

## What Changes

- **门禁统计量换成「快模态中位数」**：本次值 = 50 个样本里 ≤45ms 那部分的 median；基线照旧取最近 10 次 master 该值的 median，容忍线照旧 60%，minRuns / spreadHeadroom / 逐指标推进不动。
- **快模态塌缩即红**：快样本少于 5 个（几乎全部变慢）时判 `fail`，原因记 `fast-mode-collapsed`——这正是大幅真实回退的样子，不能让它因为「算不出值」而溜过去。该判定先于基线比较：基线缺失、口径切换、薄基线期同样判 `fail`；塌缩产生的空门禁值不归为「结果缺失」或「无效读数」。
- **慢占比只上报不门禁**：结果文件与 CI 日志新增慢样本占比、快 / 慢样本数，供人看趋势；不参与拒合。
- 基线口径切换走现有「统计口径迁移」规则：gate 字段变了，旧 median 历史自动丢弃重建，前 5 次 master run 处于薄基线降级（warning 不拒合）。
- 不变：指标定义、N=50、间隔 100ms、注入起点、下界声明、绝对合同值 <16ms 及其本机裁决口径、其它三项指标。

对开发者的变化：perf CI 的 keypress 红灯从「约 1/12 的 run 随机红」变成「回放 0 次假红」，且每键 +20ms 的回退大多会被抓到（30 次里 21 次，+30ms 为 30/30；方法见 design.md）。

## 不做什么

- 不加样本数、不切子批 median-of-medians：回放显示把 50 个样本切 5 段取 median-of-medians 反而有 6 次假红，因为每段同样在两个模态间跳。
- 不加 warm-up 丢弃：前 10 个与后 10 个样本的慢占比没有系统差异，起点污染已由 M737 修掉。
- 不加同 job 空白页校准比值：没有证据表明空白页会复现同一个双峰；它多一次测量和一个新口径，收益未知。
- 不放宽容忍线：现行 median 下要 >100% 才没有假红，此时 +30ms 回退基本全漏。
- 不追慢模态的根因（推测与 headless 下帧要等到下一次输入才出有关，见 design.md），只记为后续探针候选。

## 需要 Alex 裁决

裁决点 1：keypress-to-paint 的 CI 门禁怎么处理。

**裁决：A**（agent 代裁，依据 Alex 2026-12-15 授权「这个你是否能代劳？」对本提案节点 1 的委托）。理由：A 是三者中唯一同时做到「历史回放零假红」与「+20ms 级回退大多被抓」的；B 放弃了 CI 上全部 keypress 防线，C 保留了约 8% 的随机红。A 的代价（慢占比变化不拦、45ms 分界需随分布复核）写进 design.md 的已知盲区，慢占比照常上报以便人工发现。

- **A（推荐）快模态中位数 + 塌缩即红 + 慢占比只上报。** 得到：历史回放 0 次假红，+20ms 级回退大多能抓。代价：慢占比变化（比如某改动让更多按键掉进慢帧）不再拦，只在日志里可见；45ms 分界是根据现有分布选的常数，分布形状变了需要重看。
- **B 本项在 CI 改为只上报不门禁**，本机绝对值 <16ms 照旧。得到：零误报、零实现成本。代价：CI 不再拦任何 keypress 回退。
- **C 维持现状。** 代价：约 8% 的 master run 随机红（本次回放 3/35），且 +30ms 回退大多漏掉。

## Impact

- 规格：perf-measurement 的「keypress-to-paint 测量」「门禁模式与一次性校准」MODIFIED；`docs/specs/perf-measurement.md` 第 2 节与「相对回归门禁」同步。
- 代码：`scripts/perf/lib/stats.mjs`、`scripts/perf/keypress-to-paint.mjs`、`scripts/perf/check-thresholds.mjs`、`tests/perf/thresholds.json` 及对应 `node:test` 夹具。
- 无产品代码改动，不涉及视觉 / 真机。属门禁统计口径修正，不占用 ADR 0002 一次性校准额度。

## 节点 2 归档记录

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现 0cc2408e，合并 0594d050（合并 tip a63d77dd） |
| released | 是 | 0.26.0（3e697ffc） |
| machine PASS | 是 | a63d77dd 上 gate visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）` 退出码 0；合并后 master perf run 5 次 keypress `pass`（见 tasks 4.2） |
| native PASS | 不适用 | 只改 CI 门禁统计口径，无产品代码 / 真机行为变化 |
| archived | 是 | 归档提交 b2b01767；`--archived` PASS |

机器 + 独立评审放行（五要件）：

1. 方案：节点 1 lead 代裁 A（Alex 2026-12-15 委托），独立评审 `.local/reviews/propose-spec-gaps-ktp-dec15/node1-review.md` clean；实现期无扩 scope。
2. 评审：`.local/reviews/propose-spec-gaps-ktp-dec15/impl-review-r1.md` clean（绑 0cc2408e）；其后只有 4d2a882d（P3-1 文档措辞）与 master 合入（版本号），未触及判定代码。
3. tasks 全勾（4.2 读数与 run id 见 tasks.md）。
4. 门禁：`.local/reviews/propose-spec-gaps-ktp-dec15/gate-visual-a63d77dd.log` 18/18 PASS；0cc2408e 上 gate all `24/25 PASS`（唯一红 resident-memory，standing decision 覆盖）。合并后 perf run：https://github.com/boxcounter/lumir/actions/runs/49582707354 、/49587674480 、/49599515234 、/49610262591 、/49672401050 均判 `pass`，无 `fast-mode-collapsed`。
5. 规格对账：archive-check 门禁模式随 docs-check、`validate --all --strict` 见归档前读数。

归档后：

- 归档提交 `b2b01767`；包装器输出 `perf-measurement: update`、`~ 2 modified`、`Specs updated successfully.`
- 修链：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS`
- lumir skill：包装器复验因本地未跟踪的 `.DS_Store` 判红（非本 change 内容），删除后 `gen-lumir-skill --check: PASS`，skill 正文无变化
- `--archived`（2026-12-16）：`openspec-archive-check: PASS（…：2 条 MODIFIED，对比 20 段；人工恢复 0 段，声明认领 0 段）`
