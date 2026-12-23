#!/usr/bin/env bash
# scripts/acceptance/check-tap-probe-feature.sh —— 模拟 tap 探针（change add-acceptance-tap-probe-dec23）的产物级读数。
#
#   K1：不带 acceptance-tap-probe 的构建产物里检索不到探针的字面量（触发文件名 / 回执文件名 / 线程名）；
#   K2：release + acceptance-tap-probe 必须编译失败，且错误信息指向该开关（生产安装版带不上它）；
#   K3：debug + acceptance-tap-probe 编译通过，且产物里**有**这些字面量（验收构建确实带上了探针）。
#
# 分钟级重构建，不进 quick；源码级的同一防线在 build-bundle.test.mjs（进 quick）。
# 按 REVIEW.md「cargo 锁」条：先 mkdir /tmp/lumir-cargo-build.lock 持锁，跑完释放；持锁失败退出码 2。
# 输出逐行 CHECK PASS|FAIL <名>；任一 FAIL 退出码 1。
set -uo pipefail
cd "$(dirname "$0")/../.."

MANIFEST=src-tauri/Cargo.toml
TARGET_DIR="${CARGO_TARGET_DIR:-src-tauri/target}"
LOCK=/tmp/lumir-cargo-build.lock
# 探针专有的字面量（生产构建里一个都不该有）。
MARKERS=(acceptance-tap-probe.json acceptance-tap-probe.receipt.json lumir-acceptance-tap-probe)

if ! mkdir "${LOCK}" 2>/dev/null; then
  echo "cargo 锁 ${LOCK} 被占用（owner: $(cat "${LOCK}/owner" 2>/dev/null || echo 未知)），稍后重跑" >&2
  exit 2
fi
echo "check-tap-probe-feature $$" >"${LOCK}/owner"
trap 'rm -rf "${LOCK}"' EXIT

fail=0

count_hits() {
  local bin="$1" marker="$2"
  LC_ALL=C grep -c -a -F "${marker}" "${bin}" 2>/dev/null || true
}

# K2 先跑（只 check，不产出二进制）。
k2_log=$(mktemp -t lumir-tap-k2)
if cargo check --release --features acceptance-tap-probe --manifest-path "$MANIFEST" >"${k2_log}" 2>&1; then
  echo "CHECK FAIL K2 release+acceptance-tap-probe 居然编译通过（日志 ${k2_log}）"
  fail=1
elif grep -q 'error: feature `acceptance-tap-probe`' "${k2_log}"; then
  echo "CHECK PASS K2 release+acceptance-tap-probe 编译失败：$(grep -m1 'error: feature `acceptance-tap-probe`' "${k2_log}")"
else
  echo "CHECK FAIL K2 编译失败但不是本开关的 compile_error!（日志 ${k2_log}）"
  fail=1
fi

# K1：不带 feature 的构建（与生产同一条命令：custom-protocol）。
k1_log=$(mktemp -t lumir-tap-k1)
if cargo build --features custom-protocol --manifest-path "$MANIFEST" >"${k1_log}" 2>&1; then
  bin="${TARGET_DIR}/debug/lumir"
  if [ ! -f "${bin}" ]; then
    echo "CHECK FAIL K1 找不到产物 ${bin}"
    fail=1
  else
    for marker in "${MARKERS[@]}"; do
      hits=$(count_hits "${bin}" "${marker}")
      if [ "${hits}" = "0" ]; then
        echo "CHECK PASS K1 ${bin} 检索 \"${marker}\" 命中 0"
      else
        echo "CHECK FAIL K1 ${bin} 含 \"${marker}\"（命中 ${hits} 行）"
        fail=1
      fi
    done
  fi
else
  echo "CHECK FAIL K1 构建失败（日志 ${k1_log}）"
  fail=1
fi

# K3：带 feature 的验收构建（debug）——探针确实编得进去。
k3_log=$(mktemp -t lumir-tap-k3)
if cargo build --features acceptance-tap-probe --manifest-path "$MANIFEST" >"${k3_log}" 2>&1; then
  bin="${TARGET_DIR}/debug/lumir"
  if [ ! -f "${bin}" ]; then
    echo "CHECK FAIL K3 找不到产物 ${bin}"
    fail=1
  else
    for marker in "${MARKERS[@]}"; do
      hits=$(count_hits "${bin}" "${marker}")
      if [ "${hits}" != "0" ]; then
        echo "CHECK PASS K3 ${bin} 含 \"${marker}\"（命中 ${hits} 行）"
      else
        echo "CHECK FAIL K3 ${bin} 不含 \"${marker}\"：验收构建没带上探针"
        fail=1
      fi
    done
  fi
else
  echo "CHECK FAIL K3 带 feature 的构建失败（日志 ${k3_log}）"
  fail=1
fi

exit "$fail"
