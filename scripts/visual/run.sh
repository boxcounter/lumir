#!/usr/bin/env bash
# 本地一键跑视觉回归：构建 → 装依赖 → 截图对比。
# 用法：scripts/visual/run.sh [--update | --update-all | --stale-check] [Playwright 过滤器/参数]
#       （更新基线规则与「何时用哪个模式」见 tests/visual/README.md）
#
# 例：
#   scripts/visual/run.sh                                # 全量跑（含整页像素）
#   scripts/visual/run.sh scenes/lists.spec.ts           # 只跑一个 spec
#   scripts/visual/run.sh --update                       # 全量更新基线（changed 语义：只重写比对失败的）
#   scripts/visual/run.sh --update scenes/lists.spec.ts  # 只更新该 spec 的基线
#   scripts/visual/run.sh --update-all scenes/m734-settings-panel.spec.ts  # 该 spec 全量重写（含容差内过期基线）
#   scripts/visual/run.sh --stale-check scenes/m734-settings-panel.spec.ts # 只读零容差检查，列出过期基线
#
# `--update` / `--update-all` / `--stale-check` 后直接跟 Playwright 参数，**不要**插 `--` 分隔：
# `--update -- <filter>` 会让过滤器失效、整库 595 条一起跑 update（M310 实测）。也不要靠
# `pnpm run update-baselines` 递位置过滤器：Playwright ≥1.62 的 `--update-snapshots` 带可选 mode，
# 紧跟的位置参数会被当成 mode 解析而报 invalid（M310 实测）。故本脚本绕过 package.json 脚本、
# 把 mode 显式钉死。
#
# `--update-all` 与 `--stale-check` 是「--update 刷不到容差内过期基线」的补口（评审 r1 的缺口）：
#   - `--update` 用 changed 语义，只重写按容差判定失败的快照；变化被容差吞掉时它 0 变化。
#   - `--update-all` 用 all 语义，MUST 带至少一个位置过滤器（全库 all 会重写渲染抖动噪声）；
#     结束后打印基线目录的 `git status --short`，供人工核对只变了预期的 PNG。它只是把
#     「Alex 过目后刷新」变成一条带防线的标准路径，**不改变基线更新的人肉裁决点**。
#   - `--stale-check` 按阈值 0 只读比对，不改任何基线，非零退出即表示存在过期（或真回归）基线。
#
# 整页像素对比归**本地**：CI（visual.yml）置 LUMIR_VISUAL_STRUCTURAL=1，只跑结构 / 计算属性断言。
# 所以动了视觉相关代码后必须跑一次本脚本，「CI 绿」不再代表像素层没回归（依据见 tests/visual/README.md）。
set -euo pipefail
cd "$(dirname "$0")/../.."

mode="compare"
flag=""
case "${1:-}" in
  --update)
    mode="update-changed"
    flag="--update"
    shift
    ;;
  --update-all)
    mode="update-all"
    flag="--update-all"
    shift
    ;;
  --stale-check)
    mode="stale-check"
    flag="--stale-check"
    shift
    ;;
esac

# `--update-all` / `--stale-check` 必须有位置过滤器：整库 all 会重写本就有渲染抖动的基线，
# 整库零容差检查会把所有机器抖动都报成过期。`--project=...` 这类开关不算过滤器。
has_filter=0
for arg in "$@"; do
  if [[ "$arg" != -* ]]; then
    has_filter=1
    break
  fi
done
if [[ "$mode" == "update-all" || "$mode" == "stale-check" ]]; then
  if [[ "$has_filter" -eq 0 ]]; then
    echo "错误：$flag 必须带至少一个 spec 过滤器（位置参数，如 scenes/lists.spec.ts），拒绝对整库执行。" >&2
    echo "例：scripts/visual/run.sh $flag scenes/m734-settings-panel.spec.ts" >&2
    exit 1
  fi
fi

# 结构模式下像素断言整个不执行：--update / --update-all 会「成功」却什么都不刷新，
# --stale-check 会「成功」却什么都没比对——静默空跑，与「基线已更新 / 无过期」的误判只差一步。
structural="${LUMIR_VISUAL_STRUCTURAL:-0}"
if [[ "$structural" == "1" && "$mode" != "compare" ]]; then
  echo "错误：LUMIR_VISUAL_STRUCTURAL=1 时像素断言不执行，$flag 不会刷新 / 比对任何基线。" >&2
  echo "请先 unset LUMIR_VISUAL_STRUCTURAL 再执行。" >&2
  exit 1
fi

# 仅供 scripts/visual/run.test.mjs 的参数处理自测：只打印将执行的命令，不构建、不起服务、不动基线。
if [[ "${LUMIR_VISUAL_PLAN_ONLY:-0}" == "1" ]]; then
  case "$mode" in
    compare) printf '[plan] pnpm --dir tests/visual test %s\n' "$*" ;;
    update-changed) printf '[plan] pnpm --dir tests/visual exec playwright test --update-snapshots=changed %s\n' "$*" ;;
    update-all) printf '[plan] pnpm --dir tests/visual exec playwright test --update-snapshots=all %s\n' "$*" ;;
    stale-check) printf '[plan] LUMIR_VISUAL_EXACT=1 pnpm --dir tests/visual exec playwright test --reporter=list,json --output <tmp> %s\n' "$*" ;;
  esac
  exit 0
fi

# 端口归属检查：tests/visual/playwright.config.ts 本地开了 reuseExistingServer，
# $port 被占时会静默复用来历不明的服务（旧构建 / 别的 worktree 的 vite preview），
# 截图对的是错误产物——静默假绿。占用即拒绝，必须先清场再跑。
port="${LUMIR_VISUAL_PORT:-4173}"
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "错误：端口 $port 已被占用，占用进程如下：" >&2
  lsof -nP -iTCP:"$port" -sTCP:LISTEN >&2
  echo "视觉回归必须跑在本脚本刚构建的产物上，拒绝复用未知来源的 $port 服务（防静默假绿）。" >&2
  echo "请先结束占用进程（kill <PID>）再重试。" >&2
  exit 1
fi

pnpm build
pnpm --dir tests/visual install --ignore-workspace --frozen-lockfile
pnpm --dir tests/visual exec playwright install chromium
# 浏览器构建自证（M173）：与 CI 同一份脚本，两侧日志可逐行对照
bash scripts/visual/browser-build.sh

if [[ "$structural" == "1" ]]; then
  echo "[visual] 模式：仅结构 / 计算属性断言（LUMIR_VISUAL_STRUCTURAL=1，像素断言只记日志不对比）"
else
  echo "[visual] 模式：全量（含整页 / 元素像素对比）"
fi
case "$mode" in
  update-changed) echo "[visual] 基线刷新语义：changed（只重写按容差判定失败的快照）" ;;
  update-all) echo "[visual] 基线刷新语义：all（含容差内过期基线；仅限所给过滤器）" ;;
  stale-check) echo "[visual] 零容差只读比对：不写基线、不写报告，只列出与当前渲染有像素差的入库基线" ;;
esac

export LUMIR_VISUAL_FRESH_SERVER=1
case "$mode" in
  compare)
    pnpm --dir tests/visual test "$@"
    ;;
  update-changed)
    pnpm --dir tests/visual exec playwright test --update-snapshots=changed "$@"
    ;;
  update-all)
    status=0
    pnpm --dir tests/visual exec playwright test --update-snapshots=all "$@" || status=$?
    # 更新后立刻亮出基线目录的变更面：all 语义会把容差内的过期基线也重写，
    # 操作者必须逐张核对只有预期的那几张 PNG 动了（人肉裁决点不变）。
    echo "[visual] 更新后基线目录变更（git status --short -- tests/visual/baselines）："
    baseline_changes="$(git status --short -- tests/visual/baselines 2>/dev/null || true)"
    if [[ -z "$baseline_changes" ]]; then
      echo "  （无变化）"
    else
      printf '%s\n' "$baseline_changes"
    fi
    exit "$status"
    ;;
  stale-check)
    report_file="$(mktemp -t lumir-visual-stale-report)"
    output_dir="$(mktemp -d -t lumir-visual-stale-output)"
    cleanup() { rm -rf "$output_dir" "$report_file"; }
    trap cleanup EXIT
    status=0
    # --output 把 actual / expected / diff 制品隔离到临时目录；报告由 stale-report.mjs 读 JSON
    # 报告里的 expected 附件，把命中的入库基线路径列出来。全部在退出时清理，工作区不落任何产物。
    LUMIR_VISUAL_EXACT=1 PLAYWRIGHT_JSON_OUTPUT_FILE="$report_file" \
      pnpm --dir tests/visual exec playwright test --reporter=list,json --output "$output_dir" "$@" || status=$?
    if [[ "$status" -ne 0 ]]; then
      node scripts/visual/stale-report.mjs "$report_file" || true
    else
      echo "[visual] 零容差比对通过：入库基线与当前渲染逐像素一致（未命中任何过期基线）。"
    fi
    exit "$status"
    ;;
esac
