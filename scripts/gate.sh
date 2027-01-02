#!/usr/bin/env bash
# scripts/gate.sh — 本地统一门禁入口（本地全绿是提交前置；视觉与性能以本地为准，远端 CI 是第二信号）。
#
# 用法：
#   scripts/gate.sh          # quick：Rust（fmt/clippy/test/bindings/schemas）+ 前端 tsc/单测 + 隔离断言
#                            #        + docs-check + openspec validate；工具自测按读入文件改动面触发（GATE_FORCE_ALL=1 全跑）
#   scripts/gate.sh visual   # quick + 整档视觉回归（端口 LUMIR_VISUAL_PORT，默认 4273；支持构建输入指纹沿用）
#   scripts/gate.sh all      # visual（且强制全跑工具自测）+ 性能合同（release 构建 + 四项测量 + 阈值 + 浏览器性能端点）
#
# 视觉回归跑道（parallel / serial）分道判据在 tests/visual/playwright.config.ts；
# 整档结果沿用判据在 scripts/visual/visual-fingerprint.mjs（LUMIR_GATE_VISUAL_REUSE=0 强制重跑）。
#
# 输出：每项一行 `GATE PASS|FAIL|SKIP <名> <耗时>s` 并附日志路径；结尾 `GATE RESULT: x/y PASS（SKIP s，沿用 r）`。
# 任一 FAIL 退出码 1。逐项结果同步追加到主仓 `.local/gate/history.jsonl`（写失败只打 INFO，不影响判定）。
#
# bindings-drift 与 gen/schemas 漂移判据（唯一全文居所）：
#   - 工作区相对索引有差异（未 staged 或未跟踪）→ FAIL，提示先 `git add` 再重跑；
#   - 已 staged、尚未 commit → 仅打 INFO，不判 FAIL。
set -uo pipefail
cd "$(dirname "$0")/.."

tier="${1:-quick}"
case "$tier" in quick | visual | all) ;; *)
  echo "用法：$0 [quick|visual|all]" >&2
  exit 2
  ;;
esac

for cmd in cargo pnpm node npx git; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "错误：未找到 $cmd，门禁无法运行（环境要求见 README.md）。" >&2
    exit 2
  fi
done

pass=0
fail=0
skip=0
# 沿用计入 PASS，但在 GATE RESULT 里单列。
reused=0

# 持久门禁记录路径：落在主仓根 .local/gate/history.jsonl（所有 worktree 共用）。
gate_common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || gate_common="$PWD/.git"
gate_main_root=$(dirname "$gate_common")
gate_history_file="${gate_main_root}/.local/gate/history.jsonl"
gate_head_commit=$(git rev-parse --short=8 HEAD 2>/dev/null || echo "unknown")

record_history() {
  local item="$1" result="$2" secs="$3" is_reused="${4:-false}"
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const [file, tier, item, result, secs, commit, reused] = process.argv.slice(1);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const row = {
      ts: new Date().toISOString(),
      tier,
      item,
      result,
      secs: Number(secs),
      commit,
      reused: reused === "true",
    };
    fs.appendFileSync(file, JSON.stringify(row) + "\n");
  ' "$gate_history_file" "$tier" "$item" "$result" "$secs" "$gate_head_commit" "$is_reused" 2>/dev/null \
    || echo "INFO gate history 写入失败（不影响判定）：$gate_history_file"
}

run_gate() {
  local name="$1"
  shift
  local start=$SECONDS
  local log
  log=$(mktemp -t "lumir-gate-${name}")
  if "$@" >"$log" 2>&1; then
    local elapsed=$((SECONDS - start))
    echo "GATE PASS ${name} ${elapsed}s — 完整日志：$log"
    record_history "$name" PASS "$elapsed" false
    pass=$((pass + 1))
  else
    local elapsed=$((SECONDS - start))
    echo "GATE FAIL ${name} ${elapsed}s — 完整日志：$log"
    record_history "$name" FAIL "$elapsed" false
    tail -n 30 "$log"
    fail=$((fail + 1))
    return 1
  fi
}

skip_gate() {
  echo "GATE SKIP $1（$2）"
  record_history "$1" SKIP 0 false
  skip=$((skip + 1))
}

# quick 档按读入文件改动面选择是否跑工具自测；all 档或 GATE_FORCE_ALL=1 一律全跑。
run_gate_if_changed() {
  local name="$1"
  shift
  if [ "$tier" = all ] || [ "${GATE_FORCE_ALL:-0}" = "1" ]; then
    run_gate "$name" "$@"
    return $?
  fi
  local sel_out sel_status=0
  sel_out=$(node scripts/gate-select.mjs should-run "$name" 2>/dev/null) || sel_status=$?
  if [ "$sel_status" -eq 1 ] && [[ "$sel_out" == "SKIP "* ]]; then
    skip_gate "$name" "${sel_out#SKIP }"
    return 0
  fi
  run_gate "$name" "$@"
}

# EXIT: 2027-04-02 | 等根因：重复运行耗时过高；删除判据：实跑成本降至无需沿用后删。
visual_fp=""
visual_fingerprint_enabled() {
  [ "${LUMIR_GATE_VISUAL_REUSE:-1}" != "0" ] && [ "${LUMIR_VISUAL_STRUCTURAL:-0}" != "1" ]
}
visual_record_pass() {
  local log="$1" after
  [ -n "$visual_fp" ] || return 0
  after=$(node scripts/visual/visual-fingerprint.mjs compute 2>/dev/null) || after=""
  if [ "$after" = "$visual_fp" ]; then
    node scripts/visual/visual-fingerprint.mjs record "$visual_fp" "$log" >/dev/null 2>&1 || true
  else
    echo "INFO visual-regression 本次全绿未记入沿用记录：跑的过程中构建输入变了（跑前 ${visual_fp}，跑后 ${after:-不干净}）"
  fi
}

run_visual_regression() {
  local port="${LUMIR_VISUAL_PORT:-4273}"
  local start=$SECONDS
  local log status
  visual_fp=""
  if visual_fingerprint_enabled; then
    local fp_out fp_status=0 hit hit_commit hit_time hit_log
    fp_out=$(node scripts/visual/visual-fingerprint.mjs compute 2>/dev/null) || fp_status=$?
    if [ "$fp_status" -eq 0 ] && [[ "$fp_out" =~ ^[0-9a-f]{32}$ ]]; then
      visual_fp="$fp_out"
      if hit=$(node scripts/visual/visual-fingerprint.mjs lookup "$visual_fp" 2>/dev/null); then
        IFS=$'\t' read -r _ hit_commit hit_time hit_log <<<"$hit"
        echo "GATE PASS visual-regression 0s（沿用）— ${hit_commit}（${hit_time}）的整档 PASS 与本次构建输入指纹 ${visual_fp} 相同，未重跑；原日志副本：${hit_log}"
        record_history visual-regression PASS 0 true
        pass=$((pass + 1))
        reused=$((reused + 1))
        return 0
      fi
    elif [ "$fp_status" -eq 3 ]; then
      echo "INFO visual-regression 不沿用、本次结果也不记录：工作区有未提交的构建输入（${fp_out}）"
    else
      echo "INFO visual-regression 不沿用、本次结果也不记录：指纹计算失败（退出码 ${fp_status}；手动运行 node scripts/visual/visual-fingerprint.mjs compute 查看原因）"
    fi
  fi
  log=$(mktemp -t "lumir-gate-visual-regression")
  status=0
  # 预演和复用现有 dist 只允许单跑，不能给整档生成通过凭据。
  env LUMIR_VISUAL_PLAN_ONLY=0 LUMIR_VISUAL_SKIP_BUILD=0 LUMIR_VISUAL_PORT="$port" bash scripts/visual/run.sh >"$log" 2>&1 || status=$?
  local elapsed=$((SECONDS - start))
  if [ "$status" -eq 0 ]; then
    echo "GATE PASS visual-regression ${elapsed}s — 完整日志：$log"
    record_history visual-regression PASS "$elapsed" false
    pass=$((pass + 1))
    visual_record_pass "$log"
    return 0
  fi
  echo "GATE FAIL visual-regression ${elapsed}s — 完整日志：$log"
  record_history visual-regression FAIL "$elapsed" false
  tail -n 30 "$log"
  fail=$((fail + 1))
  return 1
}

# --- quick 层 ---

# 共享 Cargo target 可能留有其他工作树较新的同名产物；编译前刷新本包 build.rs 触发重编译。
if [ -n "${CARGO_TARGET_DIR:-${CARGO_BUILD_TARGET_DIR:-}}" ]; then
  if [ ! -f src-tauri/build.rs ] || [ -L src-tauri/build.rs ] || ! touch -c src-tauri/build.rs; then
    echo "错误：无法刷新 src-tauri/build.rs，拒绝将自定义 target 中的旧测试程序计为本轮结果" >&2
    exit 2
  fi
  echo "INFO 自定义 Cargo target：已刷新 src-tauri/build.rs，触发当前包重编译"
fi

run_gate cargo-fmt cargo fmt --check --manifest-path src-tauri/Cargo.toml
run_gate cargo-clippy cargo clippy --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
run_gate cargo-test cargo test --manifest-path src-tauri/Cargo.toml
run_gate_if_changed skill-eval-mock bash -c 'cargo clippy --all-targets --features skill-eval --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo test --features skill-eval --test skill_eval --manifest-path src-tauri/Cargo.toml'

# 漂移检查须在 cargo test 之后执行；用 --porcelain 覆盖未跟踪新文件。
run_gate bindings-drift bash -c '
  status=$(git status --porcelain -- src/bindings/)
  if [ -z "$status" ]; then exit 0; fi
  staged=$(printf "%s\n" "$status" | grep -E "^[^ ?] " || true)
  unstaged=$(printf "%s\n" "$status" | grep -vE "^[^ ?] " || true)
  if [ -n "$staged" ]; then
    printf "INFO bindings 重导出已 git add、尚未 commit（不判 FAIL）：\n%s\n" "$staged"
  fi
  if [ -n "$unstaged" ]; then
    printf "FAIL 以下 bindings 漂移尚未进索引，先 git add 再重跑：\n%s\n" "$unstaged"
    exit 1
  fi
  exit 0
'
run_gate schemas-drift bash -c '
  status=$(git status --porcelain -- src-tauri/gen/schemas/)
  if [ -z "$status" ]; then exit 0; fi
  staged=$(printf "%s\n" "$status" | grep -E "^[^ ?] " || true)
  unstaged=$(printf "%s\n" "$status" | grep -vE "^[^ ?] " || true)
  if [ -n "$staged" ]; then
    printf "INFO gen/schemas 重生成已 git add、尚未 commit（不判 FAIL）：\n%s\n" "$staged"
  fi
  if [ -n "$unstaged" ]; then
    printf "FAIL 以下 gen/schemas 漂移尚未进索引，先 git add 再重跑：\n%s\n" "$unstaged"
    exit 1
  fi
  exit 0
'

run_gate tsc-root pnpm exec tsc --noEmit
if [ -d tests/visual/node_modules ]; then
  run_gate tsc-visual bash -c 'cd tests/visual && ../../node_modules/.bin/tsc --noEmit'
else
  skip_gate tsc-visual "tests/visual 依赖未装：pnpm --dir tests/visual install --ignore-workspace"
fi
run_gate tsc-unit pnpm exec tsc -p tests/unit/tsconfig.json
run_gate unit-tests node tests/unit/run.mjs
run_gate isolation-runs pnpm --dir tests/visual run test:isolation
run_gate_if_changed gate-select-tests node --test scripts/gate-select.test.mjs
run_gate_if_changed visual-cli-tests node --test scripts/visual/run.test.mjs
run_gate_if_changed mutation-check-tests node --test scripts/visual/mutation-check.test.mjs
run_gate_if_changed visual-fingerprint-tests node --test scripts/visual/visual-fingerprint.test.mjs
run_gate_if_changed perf-fixture-tests node --test scripts/perf/memory.test.mjs scripts/perf/check-thresholds.test.mjs scripts/perf/update-baseline.test.mjs scripts/perf/keypress-startup.test.mjs scripts/perf/isolation.test.mjs scripts/perf/load-wait.test.mjs

run_gate_if_changed acceptance-self-test bash scripts/acceptance/check-suite.sh --tests-only
if [ -f HANDOFF.md ]; then node scripts/doc-budget-check.mjs --handoff; fi
run_gate docs-check bash scripts/docs-check.sh --contracts-only
run_gate openspec-validate npx --yes @fission-ai/openspec@1.12.0 validate --all --strict

# --- visual 层 ---

if [ "$tier" = visual ] || [ "$tier" = all ]; then
  run_visual_regression
fi

# --- perf 层 ---

if [ "$tier" = all ]; then
  build_perf_release() {
    local bin
    bin=$(cargo build --release --features custom-protocol --manifest-path src-tauri/Cargo.toml \
      --message-format=json-render-diagnostics | node scripts/perf/release-path.mjs) || return 1
    [ -n "$bin" ] || { echo "未取得本次测量程序路径，拒绝跳过测量后报成功" >&2; return 1; }
    perf_binary=$bin
    printf "本次测量程序：%s\n" "$perf_binary"
  }

  perf_binary=
  dist_ok=0
  if run_gate vite-build pnpm build; then
    dist_ok=1
    run_gate cargo-build-release build_perf_release
  else
    skip_gate cargo-build-release "前端构建失败"
  fi
  if [ -n "$perf_binary" ]; then
    export PERF_LOCAL_RUN_ID="$$-$(date +%s)-$RANDOM"
    run_gate perf-cold-start node scripts/perf/cold-start.mjs --binary "$perf_binary"
    run_gate perf-keypress-to-paint node scripts/perf/keypress-to-paint.mjs
    run_gate perf-open-file node scripts/perf/open-file.mjs
    run_gate perf-memory node scripts/perf/memory.mjs --binary "$perf_binary"
    run_gate perf-thresholds node scripts/perf/check-thresholds.mjs --local
    unset PERF_LOCAL_RUN_ID
  else
    for step in perf-cold-start perf-keypress-to-paint perf-open-file perf-memory perf-thresholds; do
      skip_gate "$step" "本次构建未成功或产物不明"
    done
  fi
  if [ "$dist_ok" -eq 1 ]; then
    run_gate perf-dense-list node scripts/perf/dense-list.mjs
  else
    skip_gate perf-dense-list "前端构建失败"
  fi
fi

echo "GATE RESULT: ${pass}/$((pass + fail)) PASS（SKIP ${skip}，沿用 ${reused}）"
[ "$fail" -eq 0 ]
