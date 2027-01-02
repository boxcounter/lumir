#!/usr/bin/env bash
# scripts/docs-check.sh — 制品门禁的唯一实现，供本地 scripts/gate.sh quick 与 CI docs-check.yml 共用。
#
# 校验项（12 条）：
#   1. docs/adr/ 文件结构、合法状态与非空 deferred 注解、日期/角色/必备章节（口径见 docs/process/adr-lifecycle.md）
#   2. docs/adr/README.md 索引与 ADR 文件双向一致
#   3. OpenSpec 目录结构与活跃 change 必填制品（openspec/config.yaml、specs/、changes/archive/、proposal.md、tasks.md，非 skip_specs 需 specs/）
#   4. openspec/**/*.md 相对链接可达性（scripts/openspec-links.sh）及链接与归档修链包装器自测
#   5. OpenSpec 归档对账（MODIFIED 不静默丢段）与归档队列（scripts/openspec-archive-check.mjs）
#   6. 验收场景静态契约与 COVERAGE.md 一致性（经 scripts/acceptance/check-suite.sh）
#   7. docs/backlog.md 出口门禁与自测（scripts/backlog-check.mjs）
#   8. 验收套件自测（本地 gate 单列执行，独立运行默认包含）
#   9. 视觉 spec Guards 声明与自测（scripts/visual/guards-check.mjs）
#  10. 内置 lumir Skill 正文漂移、capability 覆盖与生成器自测（scripts/gen-lumir-skill.mjs）
#  11. lumir skill 评测题集漂移与确定性自测（scripts/skill-eval/）
#  12. 活跃 change 人工步骤段与自测（scripts/human-steps-check.mjs）
# 失败时逐条输出问题（含 ::error:: 注解）并以 1 退出。
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0
shopt -s nullglob

# --- 1. ADR 文件结构 ---

files=(docs/adr/[0-9][0-9][0-9][0-9]-*.md)
if [ ${#files[@]} -eq 0 ]; then
  echo "::error::docs/adr/ 下没有任何 ADR 文件"
  exit 1
fi

for f in "${files[@]}"; do
  base=$(basename "$f")
  num=${base:0:4}

  if ! head -1 "$f" | grep -qE "^# ADR ${num}: .+"; then
    echo "::error file=${f}::首行须为 '# ADR ${num}: <标题>'"
    fail=1
  fi

  status=$(grep -m1 -E '^- 状态: ' "$f" | sed 's/^- 状态: //' || true)
  if ! echo "$status" | grep -qE '^(proposed|accepted|deprecated|deferred|superseded by ADR-[0-9]{4})(（[^）]*）)?$'; then
    echo "::error file=${f}::状态字段非法：'${status}'（合法值：proposed / accepted / deprecated / deferred / superseded by ADR-NNNN，可附 （…） 注解）"
    fail=1
  fi

  if echo "$status" | grep -qE '^deferred(（|$)' && ! echo "$status" | grep -qE '^deferred（[^）]+）$'; then
    echo "::error file=${f}::状态 'deferred' 必须附全角括号注解（裸 deferred 非法）"
    fail=1
  fi

  if ! grep -qE '^- 日期: [0-9]{4}-[0-9]{2}-[0-9]{2}$' "$f"; then
    echo "::error file=${f}::缺少合法的 '- 日期: YYYY-MM-DD' 字段"
    fail=1
  fi

  if ! grep -qE '^- 角色: ' "$f"; then
    echo "::error file=${f}::缺少 '- 角色: ' 字段"
    fail=1
  fi

  for section in '## Context' '## Decision' '## Consequences' '## Revisit 条件'; do
    if ! grep -qF "$section" "$f"; then
      echo "::error file=${f}::缺少章节 '${section}'"
      fail=1
    fi
  done
done

# --- 2. ADR README 索引双向一致 ---

for f in docs/adr/[0-9][0-9][0-9][0-9]-*.md; do
  base=$(basename "$f")
  if ! grep -qF "($base)" docs/adr/README.md; then
    echo "::error::docs/adr/README.md 索引缺少条目：$base"
    fail=1
  fi
done

for ref in $(grep -oE '\(([0-9]{4}-[a-z0-9-]+\.md)\)' docs/adr/README.md | tr -d '()'); do
  if [ ! -f "docs/adr/$ref" ]; then
    echo "::error::docs/adr/README.md 索引指向不存在的文件：$ref"
    fail=1
  fi
done

# --- 3. OpenSpec 目录结构与活跃 change 制品完整 ---

[ -f openspec/config.yaml ] || { echo "::error::缺少 openspec/config.yaml"; fail=1; }
[ -d openspec/specs ] || { echo "::error::缺少 openspec/specs/"; fail=1; }
[ -d openspec/changes/archive ] || { echo "::error::缺少 openspec/changes/archive/"; fail=1; }
for d in openspec/changes/*/; do
  name=$(basename "$d")
  [ "$name" = "archive" ] && continue
  for artifact in proposal.md tasks.md; do
    if [ ! -f "$d$artifact" ]; then
      echo "::error::change '$name' 缺少必填制品 $artifact（清单见 docs/process/openspec-workflow.md）"
      fail=1
    fi
  done
  if [ -f "${d}.openspec.yaml" ] && grep -Eq '^[[:space:]]*skip_specs:[[:space:]]*true' "${d}.openspec.yaml"; then
    continue
  fi
  if [ ! -d "${d}specs" ]; then
    echo "::error::change '$name' 缺少 specs/ 增量目录"
    fail=1
  fi
done

# --- 4. OpenSpec 相对链接可达性与自测 ---

if ! bash scripts/openspec-links.sh; then
  fail=1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "::error::未找到 node，无法运行制品门禁的 node 检查"
  fail=1
else
  if ! node --test scripts/openspec-links.test.mjs; then
    echo "::error::相对链接判据自测失败（node --test scripts/openspec-links.test.mjs）"
    fail=1
  fi
  if ! node --test scripts/openspec-archive.test.mjs; then
    echo "::error::归档修链包装器自测失败（node --test scripts/openspec-archive.test.mjs）"
    fail=1
  fi

  node scripts/doc-budget-check.mjs || fail=1
  node --test scripts/doc-budget-check.test.mjs scripts/infra-health.test.mjs || fail=1

  # --- 5. OpenSpec 归档对账与归档队列 ---
  if ! node scripts/openspec-archive-check.mjs; then
    fail=1
  fi

  # --- 7. backlog 出口门禁与自测 ---
  if ! node scripts/backlog-check.mjs; then
    fail=1
  fi
  if ! node --test scripts/backlog-check.test.mjs; then
    echo "::error::backlog 出口门禁自测失败（node --test scripts/backlog-check.test.mjs）"
    fail=1
  fi

  # --- 6 & 8. 验收场景契约、覆盖表与套件自测 ---
  if [ "${1:-}" = --contracts-only ]; then
    bash scripts/acceptance/check-suite.sh --contracts-only || fail=1
  else
    suite_log=$(mktemp "${TMPDIR:-/tmp}/lumir-acceptance-suite.XXXXXX")
    if bash scripts/acceptance/check-suite.sh 2>&1 | tee "$suite_log"; then
      echo "acceptance-suite: PASS — 完整日志：$suite_log"
    else
      echo "::error::acceptance-suite: FAIL（scripts/acceptance/check-suite.sh）— 完整日志：$suite_log"
      fail=1
    fi
  fi

  # --- 9. 视觉 spec Guards 声明与自测 ---
  if ! node scripts/visual/guards-check.mjs; then
    echo "::error::视觉 spec 的 Guards 声明缺失或解析不到（实现 scripts/visual/guards-check.mjs）"
    fail=1
  fi
  if ! node --test scripts/visual/guards-check.test.mjs; then
    echo "::error::Guards 判据自测失败（node --test scripts/visual/guards-check.test.mjs）"
    fail=1
  fi

  # --- 10. 内置 lumir Skill 正文漂移与 capability 覆盖 ---
  if ! node scripts/gen-lumir-skill.mjs --check; then
    echo "::error::lumir Skill 正文漂移或 capability 未覆盖（重新生成：node scripts/gen-lumir-skill.mjs）"
    fail=1
  fi
  if ! node --test scripts/gen-lumir-skill.test.mjs; then
    echo "::error::lumir Skill 生成器自测失败（node --test scripts/gen-lumir-skill.test.mjs）"
    fail=1
  fi

  # --- 11. lumir skill 评测题集与确定性自测 ---
  if ! node scripts/skill-eval/gen-questions.mjs --check; then
    echo "::error::lumir skill 评测题集漂移或覆盖不足（重新生成：node scripts/skill-eval/gen-questions.mjs）"
    fail=1
  fi
  # 显式列文件：Node 22 把目录参数当模块入口解析，不能传目录。
  if ! node --test scripts/skill-eval/*.test.mjs; then
    echo "::error::lumir skill 评测自测失败（node --test scripts/skill-eval/*.test.mjs）"
    fail=1
  fi

  # --- 12. 人工步骤段与自测 ---
  if ! node scripts/human-steps-check.mjs; then
    echo "::error::人工步骤段缺失或格式不对（实现 scripts/human-steps-check.mjs）"
    fail=1
  fi
  if ! node --test scripts/human-steps-check.test.mjs; then
    echo "::error::人工步骤判据自测失败（node --test scripts/human-steps-check.test.mjs）"
    fail=1
  fi
fi

if [ "$fail" -ne 0 ]; then
  echo "docs-check: FAIL"
  exit 1
fi

echo "docs-check: PASS（ADR ${#files[@]} 份 + README 索引 + OpenSpec 目录结构与相对链接 + 归档对账与队列 + backlog 出口 + 验收契约 + 视觉 Guards + lumir Skill 正文与评测题集/自测 + 人工步骤段）"
