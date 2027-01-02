#!/usr/bin/env bash
# scripts/acceptance/check-suite.sh — 验收套件静态契约与自测的统一门禁入口。
# 本地 gate.sh quick 与 docs-check.sh（CI）共用；全部检查不起 app、不占端口、不碰验收 vault。
set -euo pipefail
cd "$(dirname "$0")/../.."

mode=${1:-full}
case "$mode" in
  full|--contracts-only)
    bash scripts/acceptance/check-syntax.sh
    node scripts/acceptance/run.mjs --check
    if [ "$mode" = --contracts-only ]; then exit 0; fi ;;
  --tests-only|--safety-only) ;;
  *) echo "未知模式：$mode" >&2; exit 2 ;;
esac

# 未核实可降频的测试默认属于保护组。
tests=(
  scripts/acceptance/lib/app.test.mjs
  scripts/acceptance/lib/delivery.test.mjs
  scripts/acceptance/lib/lanes.test.mjs
  scripts/acceptance/lib/capability-probe.test.mjs
  scripts/acceptance/lib/cu.test.mjs
  scripts/acceptance/lib/independent-runs.test.mjs
  scripts/acceptance/lib/desktop-check.test.mjs
  scripts/acceptance/lib/preflight-order.test.mjs
  scripts/acceptance/drivers/dsh/dsh.test.mjs
  scripts/acceptance/drivers/dsh/relay-guard.test.mjs
  scripts/acceptance/drivers/dsh/relay-host.test.mjs
  scripts/acceptance/drivers/dsh/relay-bin.test.mjs
  scripts/acceptance/drivers/dsh/relay-proxy.test.mjs
  scripts/acceptance/drivers/dsh/consent.test.mjs
  scripts/acceptance/preflight-human-steps.test.mjs
  scripts/acceptance/stage-test-build.test.mjs
  scripts/acceptance/lib/display.test.mjs
  scripts/acceptance/lib/drive.test.mjs
  scripts/acceptance/lib/env-chmod.test.mjs
  scripts/acceptance/lib/execute.test.mjs
  scripts/acceptance/lib/installed-app.test.mjs
  scripts/acceptance/lib/native-menu.test.mjs
  scripts/acceptance/lib/ime-driver.test.mjs
  scripts/acceptance/lib/layout-probe.test.mjs
  scripts/acceptance/lib/scroll-probe.test.mjs
  scripts/acceptance/lib/scroll-probe-server.test.mjs
  scripts/acceptance/lib/cron-script-edit.test.mjs
  scripts/acceptance/build-bundle.test.mjs
  scripts/acceptance/coverage.test.mjs
)
if [ "$mode" != --safety-only ]; then
  tests+=(
    scripts/acceptance/lib/batches.test.mjs
    scripts/acceptance/drivers/dsh/keys-coverage.test.mjs
    scripts/acceptance/lib/evidence.test.mjs
    scripts/acceptance/stubs/anthropic-stub.test.mjs
    scripts/acceptance/stubs/web-stub.test.mjs
    scripts/acceptance/stubs/loopback-stub.test.mjs
  )
fi
node --test "${tests[@]}"
