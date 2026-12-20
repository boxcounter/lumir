#!/usr/bin/env bash
# scripts/acceptance/check-bundle-feature.sh —— change fix-acceptance-bundle-main-binary-dec20 的 K1 / K2 产物级读数。
#
#   K1：不带 acceptance-bundle 的生产 release 构建（与 gate.sh all 的 cargo-build-release 同一条命令）产物里
#       检索不到隔离 token 字面量；
#   K2：cargo check --release --features acceptance-bundle 必须失败，且错误信息指向该开关。
#
# 分钟级重构建（release），不进 quick；源码级的同一防线在 build-bundle.test.mjs（进 quick）。
# 按 REVIEW.md「cargo 锁」条：先 mkdir /tmp/lumir-cargo-build.lock 持锁，跑完释放；持锁失败退出码 2。
# 输出逐行 CHECK PASS|FAIL <名>；任一 FAIL 退出码 1。
set -uo pipefail
cd "$(dirname "$0")/../.."

TOKEN="/tmp/lumir-acceptance-isolate"
MANIFEST=src-tauri/Cargo.toml
TARGET_DIR="${CARGO_TARGET_DIR:-src-tauri/target}"
LOCK=/tmp/lumir-cargo-build.lock

if ! mkdir "${LOCK}" 2>/dev/null; then
  echo "cargo 锁 ${LOCK} 被占用（owner: $(cat "${LOCK}/owner" 2>/dev/null || echo 未知)），稍后重跑" >&2
  exit 2
fi
echo "check-bundle-feature $$" >"${LOCK}/owner"
trap 'rm -rf "${LOCK}"' EXIT

fail=0

# K2 先跑（只 check，不产出二进制）。
k2_log=$(mktemp -t lumir-k2)
if cargo check --release --features acceptance-bundle --manifest-path "$MANIFEST" >"${k2_log}" 2>&1; then
  echo "CHECK FAIL K2 release+acceptance-bundle 居然编译通过（日志 ${k2_log}）"
  fail=1
elif grep -q 'error: feature `acceptance-bundle`' "${k2_log}"; then
  echo "CHECK PASS K2 release+acceptance-bundle 编译失败：$(grep -m1 'error: feature `acceptance-bundle`' "${k2_log}")"
else
  echo "CHECK FAIL K2 编译失败但不是本开关的 compile_error!（日志 ${k2_log}）"
  fail=1
fi

# K1：生产 release 构建（不带 feature）。
k1_log=$(mktemp -t lumir-k1)
if cargo build --release --features custom-protocol --manifest-path "$MANIFEST" >"${k1_log}" 2>&1; then
  bin="$TARGET_DIR/release/lumir"
  if [ ! -f "${bin}" ]; then
    echo "CHECK FAIL K1 找不到 release 产物 ${bin}"
    fail=1
  else
    # grep -c 对二进制按字节匹配：命中数 0 才算生产无此代码。
    hits=$(LC_ALL=C grep -c -a -F "${TOKEN}" "${bin}" || true)
    if [ "${hits}" = "0" ]; then
      echo "CHECK PASS K1 ${bin}（$(stat -f '%z bytes, mtime %Sm' "${bin}")）检索 \"${TOKEN}\" 命中 0"
    else
      echo "CHECK FAIL K1 ${bin} 含 \"${TOKEN}\"（命中 ${hits} 行）"
      fail=1
    fi
  fi
else
  echo "CHECK FAIL K1 release 构建失败（日志 ${k1_log}）"
  fail=1
fi

exit "$fail"
