#!/usr/bin/env bash
# 一次性变异实验：把一处源码改坏，确认**变异真的进了被测产物**之后再跑判据，读它是否判红；无论结果如何都恢复源码并重新构建。
#
# 用法（在仓库根；--files 里的文件必须是干净的）：
#   scripts/visual/mutation-check.sh --label <名> --files "<f1> [f2…]" --apply '<在仓库根执行的变异命令>' \
#       [--spec scenes/<x>.spec.ts --grep <过滤> [--project chromium]] [--unit <单测路径或 glob>] [--no-build]
#   --no-build：变异只落在单测 / 登记表这类不进产物的文件上时用（跳过构建与主包哈希核对；此时变异是否生效由「变异命令改动了文件」保证）。
#   --unit 接受一个路径或 glob（如 tests/unit/<x>.test.ts 或 'tests/unit/*.test.ts'）；匹配不到任何文件或
#   日志 `ℹ tests N` 的 N = 0（跑 0 条测试）读作 3（读数无效），不得读作 0「没抓到」。
#
# 退出码（--unit 与 --spec 同口径；反向必红读的是本脚本的退出码，不是日志里的字面）：
#   0   变异没抓到：runner 退出码 0，且日志里没有真实测试失败行（mutation not caught）；
#   1   抓到变异：runner 日志里有真实测试失败行（node:test `ℹ fail N` N≥1；Playwright `N failed` N≥1）。
#        同时给 --unit 与 --spec 时：任一 runner 为 3 即 3，否则任一为 1 即 1，否则 0；
#   3   runner 出错，读数无效：runner 退出码非零，但日志里没有真实测试失败行（单测文件不存在 /
#       import 加载失败 / Playwright「No tests found」/ run.sh 启动或端口失败等）；--unit 的
#       `ℹ fail N` 若 N 全部是测试文件加载失败（N 等于 `'test failed'` 条目数）也归这一类，
#       混合文件里只要还有任一真实断言失败仍判 1。`--unit` 日志缺失 `ℹ tests N` 或 N < 1（0 条测试 /
#       路径或 glob 匹配不到任何文件）同样读 3。runner 自己的 2 / 64 不直接透传，不会与脚本自身
#       的中止码相撞；
#   脚本自身的中止码：2 = 变异命令失败 / 变异没改文件 / 构建失败（读数无效，已恢复源码）；
#                    64 = 参数错误或 --files 里有不干净的文件，拒绝开始。
#   runner 原始输出先落 $logdir/mutation-<label>-{unit,spec}.log（退出码用 $? 直接取），展示时才
#   grep|head 读日志：不能把 runner 接进 head 管道——匹配行超过上限时 head 提前退出，runner 会吃
#   SIGPIPE 得 141，把绿的 run.sh 误读成「抓到」（评审 r1 P1）。
#   注意：任何加载期抛错（含变异引起的顶层 throw）读作 3（无效；构建期可抓的错误由 tsc / 构建层抓）
#   ——加载失败不会跑到任何断言，没有可判「抓到」的真实测试失败行。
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

# runner 日志 / 退出码 → 读数分类：1=抓到（日志有真实测试失败行）；3=runner 出错（非零但没有真实
# 失败行）；0=没抓到（退出码 0 且没有失败行）。--unit 还要求日志 `ℹ tests N` 的 N≥1：匹配不到任何
# 文件 / 0 条测试（`ℹ tests 0` 且 node exit 0）读 3（读数无效），不读 0（评审 r3 P3）。真实失败只看
# 日志里的汇总行；测试文件加载失败在 node:test 的 spec reporter 里也会记进 `ℹ fail N`，失败明细是
# 通用的 'test failed' 行（真实断言 / 抛错有 AssertionError 或具体错误栈）。只有 N 全部是加载失败
# （N 等于 'test failed' 条目数）才判 runner 出错；混合文件（一个加载失败 + 若干真实断言失败）时
# N > 加载失败数，仍判 1（评审 r2 P2）。
classify_unit_result() { # $1=runner 退出码 $2=runner 日志
  local fail_n load_n tests_n
  tests_n="$(grep -E '^ℹ tests [0-9]+([[:space:]]|$)' "$2" | tail -n 1 | awk '{print $3}' || true)"
  tests_n="${tests_n:-0}"
  if [ "$tests_n" -lt 1 ]; then
    echo 3
    return
  fi
  fail_n="$(grep -E '^ℹ fail [0-9]+([[:space:]]|$)' "$2" | tail -n 1 | awk '{print $3}' || true)"
  fail_n="${fail_n:-0}"
  load_n="$(grep -cE "^[[:space:]]*'test failed'[[:space:]]*$" "$2" || true)"
  load_n="${load_n:-0}"
  if [ "$fail_n" -gt 0 ]; then
    if [ "$fail_n" -gt "$load_n" ]; then
      echo 1
    else
      echo 3
    fi
  elif [ "$1" -ne 0 ]; then
    echo 3
  else
    echo 0
  fi
}

# Playwright 的失败 summary 行是「行首仅空白 + 数字 + ' failed' 且行尾无其他文本」（实测 list
# reporter 形如 `  2 failed`）；测试输出里以 `2 failed …` 开头的普通行不算 summary（评审 r2 P3）。
classify_spec_result() { # $1=runner 退出码 $2=runner 日志
  if grep -Eq '^[[:space:]]*[1-9][0-9]* failed[[:space:]]*$' "$2"; then
    echo 1
  elif [ "$1" -ne 0 ]; then
    echo 3
  else
    echo 0
  fi
}

# 合并读数：3（runner 出错，读数无效）优先于 1（抓到）优先于 0（没抓到）。
apply_result() {
  if [ "$1" -eq 3 ]; then status=3
  elif [ "$1" -eq 1 ] && [ "$status" -ne 3 ]; then status=1
  fi
}

status=0
if [ -n "$unit" ]; then
  unit_log="$logdir/mutation-$label-unit.log"
  echo "[$label] 单测："
  node --experimental-strip-types --import ./tests/unit/register.mjs --test "$unit" > "$unit_log" 2>&1
  unit_rc=$?
  grep -E "^ℹ (pass|fail)|^✖" "$unit_log" | head -12
  unit_outcome="$(classify_unit_result "$unit_rc" "$unit_log")"
  if [ "$unit_outcome" -eq 3 ]; then
    echo "[$label] 单测 runner 出错（退出码 ${unit_rc}，日志未显示真实测试失败；读数无效）：$unit_log" >&2
  fi
  apply_result "$unit_outcome"
fi
if [ -n "$spec" ]; then
  port="${LUMIR_VISUAL_PORT:-4285}"
  args=("$spec")
  [ -n "$grep_pat" ] && args+=(-g "$grep_pat")
  [ -n "$project" ] && args+=(--project "$project")
  spec_log="$logdir/mutation-$label-spec.log"
  echo "[$label] 视觉场景（红 = 判据抓到了变异）："
  LUMIR_VISUAL_SKIP_BUILD=1 LUMIR_VISUAL_PORT="$port" LUMIR_VISUAL_STRUCTURAL=1 bash scripts/visual/run.sh "${args[@]}" > "$spec_log" 2>&1
  spec_rc=$?
  grep -E "✓|✘|passed|failed" "$spec_log" | cut -c1-200 | head -40
  spec_outcome="$(classify_spec_result "$spec_rc" "$spec_log")"
  if [ "$spec_outcome" -eq 3 ]; then
    echo "[$label] 视觉 runner 出错（退出码 ${spec_rc}，日志未显示真实测试失败；读数无效）：$spec_log" >&2
  fi
  apply_result "$spec_outcome"
fi
exit $status
