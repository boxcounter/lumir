#!/usr/bin/env bash
# 一次性变异实验：把一处源码改坏，确认**变异真的进了被测产物**之后再跑判据，读它是否判红；无论结果如何都恢复源码并重新构建。
#
# 用法（在仓库根；--files 里的文件必须是干净的）：
#   scripts/visual/mutation-check.sh --label <名> --files "<f1> [f2…]" --apply '<在仓库根执行的变异命令>' \
#       [--spec scenes/<x>.spec.ts --grep <过滤> [--project chromium]] [--unit tests/unit/<x>.test.ts] [--no-build]
#   --no-build：变异只落在单测 / 登记表这类不进产物的文件上时用（跳过构建与主包哈希核对；此时变异是否生效由「变异命令改动了文件」保证）。
#
# 退出码（--unit 与 --spec 同口径；反向必红读的是本脚本的退出码，不是日志里的字面）：
#   0    runner 全绿：判据没抓到这次变异（mutation not caught）；
#   非零 任一 runner 判红：判据抓到了变异。脚本传出 runner 自己的非零退出码（--unit 的 node --test /
#        --spec 的 run.sh）；同时给 --unit 与 --spec 时任一非零即非零；
#   脚本自身的中止码：2 = 变异命令失败 / 变异没改文件 / 构建失败（读数无效，已恢复源码）；
#                    64 = 参数错误或 --files 里有不干净的文件，拒绝开始。
#   --unit 的状态经 PIPESTATUS[0] 取回：grep / head 只裁剪显示，不能吞掉 runner 的退出码。
#
# 为什么要有这个脚本（REVIEW.md「断言等价于子串，没有区分度」条的现场）：变异让 tsc 失败 → build 失败 → vite preview 照旧服务**旧 dist**，
# 判据跑在未变异的产物上得到「绿」，看上去像「变异没被抓到」或「判据恒绿」，其实是变异根本没进产物（add-activatable-registry-gate-dec11 第一次
# 做表格全屏变异实验时即此，读数作废重做）。所以这里 **构建失败即中止**（恢复源码、退出码 2），并打印变异前 / 变异后 / 恢复后的主包哈希：
# 变异后的哈希必须不同于变异前，恢复后必须回到变异前的哈希。
set -uo pipefail
cd "$(dirname "$0")/../.."

label="" files="" apply="" spec="" grep_pat="" project="" unit="" no_build=0
while [ $# -gt 0 ]; do
  case "$1" in
    --label) label="$2"; shift 2 ;;
    --files) files="$2"; shift 2 ;;
    --apply) apply="$2"; shift 2 ;;
    --spec) spec="$2"; shift 2 ;;
    --grep) grep_pat="$2"; shift 2 ;;
    --project) project="$2"; shift 2 ;;
    --unit) unit="$2"; shift 2 ;;
    --no-build) no_build=1; shift ;;
    *) echo "未知参数：$1" >&2; exit 64 ;;
  esac
done
[ -n "$label" ] && [ -n "$files" ] && [ -n "$apply" ] || { echo "用法：见脚本头部注释" >&2; exit 64; }

bundle_hash() { ls dist/assets 2>/dev/null | grep -E '^main-.*\.js$' | head -1; }
logdir="${MUTATION_LOG_DIR:-/tmp}"
build_log="$logdir/mutation-$label-build.log"
# shellcheck disable=SC2086
if [ -n "$(git status --porcelain -- $files)" ]; then echo "[$label] 变异目标文件不干净，拒绝开始：$files" >&2; exit 64; fi

restore() {
  # shellcheck disable=SC2086
  git checkout -- $files
  if [ "$no_build" -eq 0 ]; then pnpm build > "$logdir/mutation-$label-restore-build.log" 2>&1; rc=$?; else rc="跳过"; fi
  # shellcheck disable=SC2086
  echo "[$label] 恢复后：build exit ${rc}，主包 $(bundle_hash)；未恢复的文件数：$(git status --porcelain -- $files | wc -l | tr -d ' ')"
}
trap restore EXIT

before="$(bundle_hash)"
echo "[$label] 变异前主包：$before"
bash -c "$apply" || { echo "[$label] 变异命令失败，中止" >&2; exit 2; }
# shellcheck disable=SC2086
if [ -z "$(git status --porcelain -- $files)" ]; then echo "[$label] 变异命令没有改动任何文件，中止（判据读数会是对未变异源码的读数）" >&2; exit 2; fi
# shellcheck disable=SC2086
git diff --stat -- $files
if [ "$no_build" -eq 0 ] && ! pnpm build > "$build_log" 2>&1; then
  echo "[$label] 变异后构建失败，中止（此时跑判据读到的是旧产物，读数无效）。日志尾部：" >&2
  tail -n 8 "$build_log" >&2
  exit 2
fi
after="$(bundle_hash)"
echo "[$label] 变异后主包：$after"
if [ "$no_build" -eq 0 ] && [ "$after" = "$before" ]; then echo "[$label] 变异后主包哈希与变异前相同——变异没进产物，中止" >&2; exit 2; fi

status=0
if [ -n "$unit" ]; then
  echo "[$label] 单测："
  node --experimental-strip-types --import ./tests/unit/register.mjs --test "$unit" 2>&1 | grep -E "^ℹ (pass|fail)|^✖" | head -12
  # 反向必红靠退出码判定：单测失败时 node --test 的非零状态不能被 grep / head 的管道状态吞掉。
  unit_status=${PIPESTATUS[0]}
  if [ "$unit_status" -ne 0 ]; then status="$unit_status"; fi
fi
if [ -n "$spec" ]; then
  port="${LUMIR_VISUAL_PORT:-4285}"
  args=("$spec")
  [ -n "$grep_pat" ] && args+=(-g "$grep_pat")
  [ -n "$project" ] && args+=(--project "$project")
  echo "[$label] 视觉场景（红 = 判据抓到了变异）："
  LUMIR_VISUAL_SKIP_BUILD=1 LUMIR_VISUAL_PORT="$port" LUMIR_VISUAL_STRUCTURAL=1 bash scripts/visual/run.sh "${args[@]}" 2>&1 \
    | grep -E "✓|✘|passed|failed" | cut -c1-200 | head -40
  spec_status=${PIPESTATUS[0]}
  if [ "$spec_status" -ne 0 ]; then status="$spec_status"; fi
fi
exit $status
