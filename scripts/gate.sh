#!/usr/bin/env bash
# scripts/gate.sh — 本地统一门禁入口：CI 四路门禁（rust/visual/perf/docs-check）的本地对应。
# agent 自验用：worker 完成前至少跑 quick；碰 src/** 跑 visual；reviewer 合并前跑 all。
#
# 用法：
#   scripts/gate.sh          # quick：fmt + clippy + cargo test + skill-eval-mock + bindings 漂移 + gen/schemas 漂移
#                            #        + tsc（根/视觉/单测）+ 单测 + 视觉入口参数自测 + 反向必红脚本自测
#                            #        + perf 夹具测试 + acceptance 契约/自测
#                            #        + docs-check + openspec validate
#                            # skill-eval-mock = lumir skill 评测运行器的 mock 管线 / 隔离回归用例（`--features skill-eval`；
#                            #        真 provider 用例保持 #[ignore]，不联网、不读任何用户配置；真实评测本身不进 gate）
#   scripts/gate.sh visual   # quick + 视觉套件隔离断言 + 视觉回归（默认 LUMIR_VISUAL_PORT=4273 隔离端口）
#   scripts/gate.sh all      # visual + 性能合同（release 构建，首次分钟级；本地无滚动基线时
#                            # 相对回归比较自动跳过，只 enforce 绝对阈值）+ 100k 密集列表回调预算
#                            # （perf-dense-list：先等负载、单 worker 串行，判据在端点本身；
#                            #  端口 LUMIR_PERF_PORT，缺省 4373）
#
# visual 档的整档视觉回归走 scripts/visual/run.sh 的两条跑道：parallel 段（无像素断言、非时序
# 敏感的 spec 文件，按文件并行）跑完再跑 serial 段（像素断言与时序敏感文件，workers 1）。分道判据
# 在 tests/visual/playwright.config.ts，口径见 tests/visual/README.md「跑道」节。
#
# visual 档的整档结果沿用：构建输入指纹（排除名单外所有入库文件 + 运行环境）与某次全绿整档相同
# 时，visual-regression 记 PASS 并写明「沿用 <提交>」与原日志，不重跑——只改 docs/、openspec/、
# src-tauri/（视觉回归只构建前端）、顶层 AGENTS.md / README.md / REVIEW.md 的提交因此不再触发整档。工作区有未提交的构建输入时
# 不沿用。LUMIR_GATE_VISUAL_REUSE=0 强制重跑。判据见 scripts/visual/visual-fingerprint.mjs。
#
# visual 档的 IME settle 复核口径：visual-regression 失败集恰好只含 editing-oracle.spec.ts 的 IME 大文档 settle 用例
# 一条时，先等 1 分钟负载 < LOAD_AVG_THRESHOLD（最多 LOAD_WAIT_MAX_SECONDS），再单跑复核 3 次，
# 3 次都红才判红、任一次绿判绿；等负载超时**照样复核**（不再直接判红），每次复核前后的 1/5/15
# 分钟负载写进日志与 INFO 行。失败集含名单外用例则不复核。细节见下方常量处与 ime-settle-retry.mjs。
#
# 输出：每门禁一行 GATE PASS|FAIL|SKIP <名> <耗时>s；结尾 GATE RESULT: x/y PASS（SKIP s，沿用 r）。
# 沿用的项（行内标「（沿用）」）计入 PASS 的 x，同时在 r 里单列：它没有实跑，凭据是被沿用那次的日志副本。
# 任一 FAIL 退出码 1；每一行（PASS 与 FAIL）都印出该门禁的完整日志路径。
# PASS 也留日志（2026-09-26 Alex 裁决，原 backlog「PASS 也留日志」条）：只有一行 GATE PASS 时看不到用例数
# 与逐用例读数，复盘要用「34 张逐张比对通过」这类可 grep 的证据就得重跑一次。日志落在系统
# 临时目录（mktemp -t，`$TMPDIR` 下），按门禁名命名，不随本次运行删除；FAIL 额外回显末 30 行。
#
# bindings-drift 与「本地全绿才允许提交」的关系（M249）：改过 ts-rs 导出面的 change 会重导出
# src/bindings/**，重导出后先跑 quick 时那些改动还没进索引——未 staged 报红并提示先 `git add`；
# 已 `git add` 未 commit 只打 INFO、不判 FAIL。即「先 add/commit bindings，再跑 quick」是预期
# 行为，不再是一条假 FAIL。
#
# gen/schemas 漂移（M598）与 bindings 同族、成因不同：tauri-build 每次 cargo 构建都会按当前依赖的
# ACL 能力面（tauri core + 插件）重写 src-tauri/gen/schemas/*.json。依赖升级（tauri 2.12 /
# notification 插件）后不提交，每次构建都弄脏工作区，且 schema 与真实能力面脱节。判据与
# bindings-drift 同口径：构建重生成后工作区相对索引有差异（含未跟踪的新文件）→ FAIL 并提示
# 先 `git add`；已 staged 未 commit 只打 INFO。CI 的新检出上不存在 staged 未 commit 态，
# rust.yml 的同名步骤因此等价于「gen/schemas 没随依赖提交」。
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
# 沿用：计入 PASS，但在 GATE RESULT 里单列——汇总行必须看得出哪几项本次没有实跑。
reused=0

run_gate() {
  local name="$1"
  shift
  local start=$SECONDS
  local log
  log=$(mktemp -t "lumir-gate-${name}")
  if "$@" >"$log" 2>&1; then
    echo "GATE PASS ${name} $((SECONDS - start))s — 完整日志：$log"
    pass=$((pass + 1))
  else
    echo "GATE FAIL ${name} $((SECONDS - start))s — 完整日志：$log"
    tail -n 30 "$log"
    fail=$((fail + 1))
    return 1
  fi
}

skip_gate() {
  echo "GATE SKIP $1（$2）"
  skip=$((skip + 1))
}

# --- IME settle 墙钟断言负载复核（本地 visual 层专用；CI 不跑这条断言，见 a690f42e） ---
# 常量依据：.local/probes/ime-oracle-dec11/report.md —— 空载（1 分钟 load 2.3–2.6）webkit
# forceParsing 分片 48–51ms，负载 5.5–6.5 时抬到 58–69ms 跨过 60ms 阈值；取 3.0 落在空载附近、
# 距 flaky 区（5.5+）有余量。采样间隔 15s（≤60s）；最长等 20 分钟覆盖「刚建完的 1 分钟 load
# 衰减」与「等并发 sibling 门禁退场」两种情形。等待超时**不**判 FAIL：照样执行 RETRY_COUNT 次
# 单跑复核、判据不变（3 次都红才红、任一次绿即绿；Alex 2026-12-12「好，你可以找机会重跑。」——
# 多 agent 并行时负载整夜 > 阈值，旧口径「等不到负载就判红」让复核一次都没起作用）。每次复核前后
# 的 1/5/15 分钟负载写进该次重跑日志（`<visual-regression 日志>.retry.<i>` 首尾行）与 GATE 输出的
# INFO 行，事后凭负载判断读数是否可信。名单仍只含 editing-oracle.spec.ts 里「正文 IME 大文档…」那一条（声明行按标题现算）；负载达标路径不变。
# 三个常量的唯一真源是 scripts/perf/load-wait.env（perf 档的 perf-dense-list 经 scripts/perf/dense-list.mjs
# 读同一文件）：这里只 source，不另写数值；scripts/perf/load-wait.test.mjs 断言两边同值。
# shellcheck source=perf/load-wait.env
. scripts/perf/load-wait.env || { echo "错误：读不到 scripts/perf/load-wait.env（负载等待常量）" >&2; exit 2; }

# 1 分钟 load avg：`sysctl -n vm.loadavg` 输出 `{ 1min 5min 15min }`，第 2 个字段即 1 分钟值。
load_1m() {
  sysctl -n vm.loadavg 2>/dev/null | awk '{print $2}'
}

# 1/5/15 分钟 load avg，形如 `5.9/4.2/3.1`（取不到输出 NA）。
load_triple() {
  local out
  out=$(sysctl -n vm.loadavg 2>/dev/null | awk 'NF >= 4 {printf "%s/%s/%s", $2, $3, $4}')
  [ -n "$out" ] && printf '%s' "$out" || printf 'NA'
}

# --- 整档结果沿用（scripts/visual/visual-fingerprint.mjs） ---
# 当前提交的构建输入指纹（排除名单外所有入库文件 + 运行环境）与某次全绿整档相同时，GATE 行照常
# 记 PASS，但写明「沿用」、被沿用的提交与原日志，不重跑；工作区不干净（排除名单外有未提交改动）
# 时既不沿用也不记录。只有全量比对（非 LUMIR_VISUAL_STRUCTURAL）的全绿才记录，且跑前跑后指纹
# 必须一致（跑的过程中工作区被改过就不记）。LUMIR_GATE_VISUAL_REUSE=0 强制重跑。
# 排除名单与判据见 visual-fingerprint.mjs 头部注释；反向必红自测在 visual-fingerprint.test.mjs。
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
  local log report status
  visual_fp=""
  if visual_fingerprint_enabled; then
    local fp_out fp_status=0 hit hit_commit hit_time hit_log
    fp_out=$(node scripts/visual/visual-fingerprint.mjs compute 2>/dev/null) || fp_status=$?
    if [ "$fp_status" -eq 0 ] && [[ "$fp_out" =~ ^[0-9a-f]{32}$ ]]; then
      visual_fp="$fp_out"
      if hit=$(node scripts/visual/visual-fingerprint.mjs lookup "$visual_fp" 2>/dev/null); then
        IFS=$'\t' read -r _ hit_commit hit_time hit_log <<<"$hit"
        echo "GATE PASS visual-regression 0s（沿用）— ${hit_commit}（${hit_time}）的整档 PASS（含经 IME settle 复核判 PASS 的）与本次构建输入指纹 ${visual_fp} 相同，未重跑；原日志副本：${hit_log}"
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
  report=$(mktemp -t "lumir-gate-visual-regression-report")
  status=0
  env LUMIR_VISUAL_PORT="$port" LUMIR_VISUAL_JSON_REPORT="$report" \
    bash scripts/visual/run.sh >"$log" 2>&1 || status=$?
  if [ "$status" -eq 0 ]; then
    echo "GATE PASS visual-regression $((SECONDS - start))s — 完整日志：$log"
    pass=$((pass + 1))
    rm -f "$report"
    visual_record_pass "$log"
    return 0
  fi
  # 失败：读 JSON 报告判定失败集是否恰好只含 IME settle 墙钟用例（名单一条、不做通配）。
  local decision first_reading
  decision=$(node scripts/visual/ime-settle-retry.mjs decide "$report" 2>/dev/null || true)
  first_reading=$(node scripts/visual/ime-settle-retry.mjs reading "$report" 2>/dev/null || true)
  if [ "$decision" != "RETRY" ]; then
    echo "GATE FAIL visual-regression $((SECONDS - start))s — 完整日志：$log"
    tail -n 30 "$log"
    fail=$((fail + 1))
    rm -f "$report"
    return 1
  fi
  # 负载等待：1 分钟 load < 阈值再重跑（采样间隔 ≤60s）；超时不判 FAIL，照样复核（见常量处注释）。
  local load1 loads="" waited=0 timed_out=0
  while true; do
    load1=$(load_1m)
    [ -n "$load1" ] || load1="NA"
    loads="${loads}${loads:+,}${load1}"
    if [[ "$load1" =~ ^[0-9]+([.][0-9]+)?$ ]] && \
       awk -v l="$load1" -v t="$LOAD_AVG_THRESHOLD" 'BEGIN{exit !(l < t)}'; then
      break
    fi
    if [ "$waited" -ge "$LOAD_WAIT_MAX_SECONDS" ]; then
      timed_out=1
      break
    fi
    sleep "$LOAD_SAMPLE_INTERVAL_SECONDS"
    waited=$((waited + LOAD_SAMPLE_INTERVAL_SECONDS))
  done
  # 等负载超时与否都复核（rerun-plan 只看失败集判定；名单外失败在上面已提前判 FAIL）。
  local plan
  plan=$(node scripts/visual/ime-settle-retry.mjs rerun-plan "$decision" "$timed_out" 2>/dev/null || true)
  if [ "$plan" != "RERUN" ]; then
    echo "GATE FAIL visual-regression $((SECONDS - start))s — 完整日志：$log"
    tail -n 30 "$log"
    fail=$((fail + 1))
    rm -f "$report"
    return 1
  fi
  # 单独重跑 RETRY_COUNT 次（跳过重建、复用首跑产物；每次读 settle 读数，并记录前后 1/5/15 分钟负载）。
  local filter retry_count i rr_report rr_status rr_reading rr_before rr_after reruns=""
  filter=$(node scripts/visual/ime-settle-retry.mjs filter 2>/dev/null || true)
  retry_count=$(node scripts/visual/ime-settle-retry.mjs retry-count 2>/dev/null || true)
  # node 取不到过滤器（声明行按标题现算，见 ime-settle-retry.mjs）时退回整个文件：宁可多跑，不写死会漂移的行号。
  [ -n "$filter" ] || filter="scenes/editing-oracle.spec.ts"
  [ -n "$retry_count" ] || retry_count=3
  for ((i = 0; i < retry_count; i++)); do
    rr_report=$(mktemp -t "lumir-gate-visual-retry-report")
    rr_status=0
    rr_before=$(load_triple)
    echo "[gate] 复核第 $((i + 1))/${retry_count} 次开始前 1/5/15 分钟负载：${rr_before}" >"$log.retry.$i"
    env LUMIR_VISUAL_PORT="$port" LUMIR_VISUAL_SKIP_BUILD=1 LUMIR_VISUAL_JSON_REPORT="$rr_report" \
      bash scripts/visual/run.sh "$filter" >>"$log.retry.$i" 2>&1 || rr_status=$?
    rr_after=$(load_triple)
    echo "[gate] 复核第 $((i + 1))/${retry_count} 次结束后 1/5/15 分钟负载：${rr_after}" >>"$log.retry.$i"
    rr_reading=$(node scripts/visual/ime-settle-retry.mjs reading "$rr_report" 2>/dev/null || true)
    if [ "$rr_status" -eq 0 ]; then
      reruns="${reruns}${reruns:+,}pass:${rr_reading}:${rr_before}:${rr_after}"
    else
      reruns="${reruns}${reruns:+,}fail:${rr_reading}:${rr_before}:${rr_after}"
    fi
    rm -f "$rr_report"
  done
  # 判定与 INFO 行交给 node（单一真源），gate.sh 只按第一行 PASS/FAIL 落 GATE 行。
  local verdict_out verdict_line
  verdict_out=$(node scripts/visual/ime-settle-retry.mjs verdict \
    --first "$first_reading" --loads "$loads" --reruns "$reruns" \
    --timed-out "$timed_out" --wait-max "$LOAD_WAIT_MAX_SECONDS" --threshold "$LOAD_AVG_THRESHOLD" \
    2>/dev/null || true)
  verdict_line=$(printf '%s\n' "$verdict_out" | head -n 1)
  if [ "$verdict_line" = "PASS" ]; then
    echo "GATE PASS visual-regression $((SECONDS - start))s — 完整日志：$log"
    pass=$((pass + 1))
    visual_record_pass "$log"
  else
    echo "GATE FAIL visual-regression $((SECONDS - start))s — 完整日志：$log"
    tail -n 30 "$log"
    fail=$((fail + 1))
  fi
  # 复核的 INFO 行（verdict 第二行起：超时说明 / 汇总 / 逐次负载）无论 PASS/FAIL 都打印，供复盘「首跑 / 重跑 / 负载」读数。
  printf '%s\n' "$verdict_out" | tail -n +2
  rm -f "$report"
  return 0
}

# --- quick 层（对应 rust.yml + docs-check.yml + visual.yml 的 tsc 步 + perf.yml 的夹具测试 step） ---

# 显式 target 可能留有另一工作树的同名产物，且比本树源码更新。仅比较 mtime 拦不住。
# 按既有裁决在编译前刷新本包构建入口；不清共享目录，也不破坏默认目录的增量命中。
if [ -n "${CARGO_TARGET_DIR:-${CARGO_BUILD_TARGET_DIR:-}}" ]; then
  if [ ! -f src-tauri/build.rs ] || [ -L src-tauri/build.rs ] || ! touch -c src-tauri/build.rs; then
    echo "错误：无法刷新 src-tauri/build.rs，拒绝将自定义 target 中的旧测试程序计为本轮结果" >&2
    exit 2
  fi
  echo "INFO 自定义 Cargo target：已刷新 src-tauri/build.rs，触发当前包重编译"
fi

run_gate cargo-fmt cargo fmt --check --manifest-path src-tauri/Cargo.toml
run_gate cargo-clippy cargo clippy --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings
# cargo test 同时是 ADR 0003 §4 fixture 测试集与 ts-rs bindings 导出的载体
run_gate cargo-test cargo test --manifest-path src-tauri/Cargo.toml
# lumir skill 评测（change add-lumir-skill-eval）：运行器依赖默认关闭的 `skill-eval` feature，默认 cargo test
# 不编译它；其 mock 用例含隔离回归（评测 vault forbid 一切 cli_run、启动断言配置为一次性副本），不能离开门禁，
# 所以单列一项。clippy 一并带 feature 跑一遍（默认 clippy 看不到 feature 下的代码）。真 provider 用例 #[ignore]，
# 这里不会触发。
run_gate skill-eval-mock bash -c 'cargo clippy --all-targets --features skill-eval --manifest-path src-tauri/Cargo.toml -- -D warnings && cargo test --features skill-eval --test skill_eval --manifest-path src-tauri/Cargo.toml'
# bindings 漂移检查须在 cargo test（重导出）之后。判据按 staged / unstaged 分流（M249，采纳
# finding 20260927-worker-line-wrap 的 3+1 组合）：
#   - **未 staged / 未跟踪**（工作区相对索引有差异）→ FAIL 并提示先 `git add`。这是真漂移：
#     重导出的结果没进索引，提交上去就是「bindings 没随代码走」。
#   - **已 staged、未 commit**（索引相对 HEAD 有差异）→ 只打 INFO，不判 FAIL。「本地全绿才允许
#     提交」的纪律下，改过 ts-rs 导出面的 change 必然先经历这一态；旧判据（`--porcelain` 非空即红）
#     把它与真漂移合成同一条红信号，于是每个这类 change 都要吃一次假 FAIL（M247 实证：` M
#     src/bindings/EditorConfig.ts` 在 `git add` 后仍红，只有 commit 才绿）。
#   CI 的新检出上不存在「已 staged 未 commit」态（工作区 = 索引 = HEAD），故本分流不影响 CI 侧
#   「bindings 没随代码提交」这条判据的效力。
run_gate bindings-drift bash -c '
  status=$(git status --porcelain -- src/bindings/)
  if [ -z "$status" ]; then exit 0; fi
  # porcelain v1 每行前两位是 XY（X = 索引态、Y = 工作区态）：Y 为空格即「已 staged」，
  # 其余（含未跟踪的 ??）都是「未 staged」；`MM`（staged 之后又改）同样归未 staged。
  staged=$(printf "%s\n" "$status" | grep -E "^[^ ?] " || true)
  unstaged=$(printf "%s\n" "$status" | grep -vE "^[^ ?] " || true)
  if [ -n "$staged" ]; then
    printf "INFO bindings 重导出已 git add、尚未 commit（本条门禁不判 FAIL；提交后本条即绿）：\n%s\n" "$staged"
  fi
  if [ -n "$unstaged" ]; then
    printf "FAIL 以下 bindings 漂移尚未进索引（重导出的结果没 git add），先 git add 再重跑：\n%s\n" "$unstaged"
    exit 1
  fi
  exit 0
'
# gen/schemas 漂移检查同样须在 cargo test（构建脚本重生成）之后。判定与 bindings-drift 一致，
# 但用 `git status --porcelain` 而非 `git diff --exit-code`：后者看不见未跟踪的新 schema 文件。
run_gate schemas-drift bash -c '
  status=$(git status --porcelain -- src-tauri/gen/schemas/)
  if [ -z "$status" ]; then exit 0; fi
  # porcelain v1：Y 为空格即已 staged，其余（含未跟踪的 ??）归未 staged。
  staged=$(printf "%s\n" "$status" | grep -E "^[^ ?] " || true)
  unstaged=$(printf "%s\n" "$status" | grep -vE "^[^ ?] " || true)
  if [ -n "$staged" ]; then
    printf "INFO gen/schemas 重生成已 git add、尚未 commit（本条门禁不判 FAIL；提交后本条即绿）：\n%s\n" "$staged"
  fi
  if [ -n "$unstaged" ]; then
    printf "FAIL 以下 gen/schemas 漂移尚未进索引（cargo 构建重生成的结果没 git add），先 git add 再重跑：\n%s\n" "$unstaged"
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
# 前端最小单测层（src 的纯逻辑，零新增依赖；环境要求与取舍见 tests/unit/README.md）。
# tsc-unit 与 unit-tests 成对：前者守类型，后者守行为（tests/unit 不在根 tsconfig 的
# include 里，根 tsc 覆盖不到它）。
run_gate tsc-unit pnpm exec tsc -p tests/unit/tsconfig.json
run_gate unit-tests node tests/unit/run.mjs
# 视觉入口脚本的参数处理自测：--update-all / --stale-check 的「必须带 spec 过滤器」与结构模式
# 拒绝，是「带防线刷新基线」的前提（容差内过期基线只有 all 语义刷得到）。纯 bash 参数层，
# 不构建、不起浏览器、不动基线；入口与 CI visual.yml 的同名步骤一致（node --test 同一文件）。
run_gate visual-cli-tests node --test scripts/visual/run.test.mjs
# 变异实验脚本（反向必红工具）的 --unit 退出码自测：变异让合成单测失败时必须非零退出
# （runner 状态不能被 grep/head 管道吞掉）；变异后单测仍全绿时 exit 0（「变异没抓到」）；
# 两种跑法都核对源码恢复。临时 git 仓库里用合成小单测 + --no-build，不构建、不起浏览器、不动本仓源码。
run_gate mutation-check-tests node --test scripts/visual/mutation-check.test.mjs
# 视觉门禁的 IME settle 负载复核决策层自测：失败集判定（名单一条、不做通配）、等负载超时后
# 仍重跑（rerun-plan）、settle 读数（红跑 Received / 绿跑附件）与 verdict（RETRY_COUNT 次全红才
# FAIL、任一次绿即 PASS、INFO 带逐次 1/5/15 分钟负载）。纯 node:test，不构建、不起浏览器。
run_gate visual-retry-tests node --test scripts/visual/ime-settle-retry.test.mjs
# 整档结果沿用的指纹自测（反向必红：改任一构建输入 / 运行环境 / 工作区不干净都不得沿用；
# 只改排除名单内的文档才沿用）。临时 git 仓库里跑，不碰本仓记录。
run_gate visual-fingerprint-tests node --test scripts/visual/visual-fingerprint.test.mjs
# perf 脚本的机器夹具层，一条 gate 跑六个文件：
#   - memory.test.mjs：常驻内存归因污染判定（resident-memory 门禁读数可信度的前提）；
#   - check-thresholds.test.mjs：阈值比较的读数有效性（零 / 缺失读数必须 fail 而不是 0 < 阈值假绿）；
#   - update-baseline.test.mjs：无效读数任何 enforce 档都不进滚动基线；
#   - keypress-startup.test.mjs：keypress-to-paint 的注入起点门禁时序（readyState complete 但产品
#     未挂载时不得开始采样）；
#   - isolation.test.mjs：memory/cold-start 默认启动的黑盒 HOME/XDG/vault 隔离，含旧实现反例；
#   - load-wait.test.mjs：本文件与 scripts/perf/dense-list.mjs 的负载等待常量同取 scripts/perf/load-wait.env
#     （直接列在命令行上，不挂在别的测试里导入：删掉 import 会让它静默不跑）。
#   （check-thresholds.test.mjs 另导入 keypress-fast-mode.test.mjs，沿用既有写法，本次不动。）
#   同一条命令在 .github/workflows/perf.yml 的夹具 step 里逐字重复，改这里须同改那里。
# 这些坏掉都只能在读数上伪装成产品回归，因此都不该等下一次 perf run 才暴露。
# node:test 零依赖，放 quick；任一文件失败即整条 gate 红。
run_gate perf-fixture-tests node --test scripts/perf/memory.test.mjs scripts/perf/check-thresholds.test.mjs scripts/perf/update-baseline.test.mjs scripts/perf/keypress-startup.test.mjs scripts/perf/isolation.test.mjs scripts/perf/load-wait.test.mjs
# 制品检查本身包含验收套件。只从此处进入，子项日志路径与失败原因保留在 docs-check 输出里。
run_gate docs-check bash scripts/docs-check.sh
run_gate openspec-validate npx --yes @fission-ai/openspec@1.12.0 validate --all --strict

# --- visual 层（对应 visual.yml） ---

if [ "$tier" = visual ] || [ "$tier" = all ]; then
  # 视觉套件自身的隔离设计断言（tests/visual/isolation.test.mjs）：纯 node:test，不碰浏览器，
  # 但它守的是视觉套件的运行期证据隔离，故归这一层（M153 之前它无人运行）。入口是
  # tests/visual/package.json 的脚本，CI 调同一入口。
  run_gate isolation-runs pnpm --dir tests/visual run test:isolation
  run_visual_regression
fi

# --- perf 层（对应 perf.yml） ---

if [ "$tier" = all ]; then
  # pipefail：即便已输出程序路径，Cargo 非零或产物不明都不能启动测量器。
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
    run_gate perf-cold-start node scripts/perf/cold-start.mjs --binary "$perf_binary"
    run_gate perf-keypress-to-paint node scripts/perf/keypress-to-paint.mjs
    run_gate perf-open-file node scripts/perf/open-file.mjs
    run_gate perf-memory node scripts/perf/memory.mjs --binary "$perf_binary"
    run_gate perf-thresholds node scripts/perf/check-thresholds.mjs
  else
    for step in perf-cold-start perf-keypress-to-paint perf-open-file perf-memory perf-thresholds; do
      skip_gate "$step" "本次构建未成功或产物不明"
    done
  fi
  # 100k 密集有序列表后台回调预算（docs/specs/perf-measurement.md §6；2027-01-01 自视觉档迁入）。
  # 只依赖本次 dist/，不依赖 release 二进制；排在其余测量之后串行跑，脚本内先等 1 分钟负载
  # < 3.0（最长 20 分钟，等不到照样跑并记负载）。判据（p95 < 60ms + 末端编号 + 文档逐字）在端点
  # 本身，不进 thresholds.json / check-thresholds（CI 的 perf.yml 不跑浏览器端点）。
  if [ "$dist_ok" -eq 1 ]; then
    run_gate perf-dense-list node scripts/perf/dense-list.mjs
  else
    skip_gate perf-dense-list "前端构建失败"
  fi
fi

echo "GATE RESULT: ${pass}/$((pass + fail)) PASS（SKIP ${skip}，沿用 ${reused}）"
[ "$fail" -eq 0 ]
