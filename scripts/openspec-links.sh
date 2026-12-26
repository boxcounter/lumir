#!/usr/bin/env bash
# scripts/openspec-links.sh — OpenSpec 制品内相对链接的可达性检查。
#
# 背景（docs/backlog.md「归档不重写相对链接、目录深度 +1 无门禁」条，git 历史）：
# `openspec archive` 把 change 目录移进 `archive/<日期>-<id>/`（深一层）却不重写制品内的相对
# 链接，而 `openspec validate` 不查链接可达性、docs-check.sh 此前只覆盖 docs/adr ⇒ 归档留下的
# 死链既无机器门禁、也无人核对（M150 修 17 处、M253 修 25 处、M331 修 27 处，都是事后扫尾）。
# 本脚本把这条判据补成机器门禁。
#
# 判据：遍历 openspec/**/*.md 的每一条 markdown 相对链接（图片 `![](…)` 同等对待），把目标拼到
# 制品所在目录，在磁盘上 exists() 校验；不可达的逐行打印（CI 上同时是 ::error:: 注解）并以 1 退出。
#
# delta spec 的解析基准（2026-12-11）：OpenSpec change 的 spec delta（openspec/changes/**/specs/<cap>/spec.md）
# 要求把 living spec（openspec/specs/<cap>/spec.md）的 requirement 整块复制（MODIFIED 是整块替换，对账前提
# 就是逐字照抄，见 docs/process/openspec-workflow.md「MODIFIED 是整块替换」与 scripts/openspec-archive-check.mjs）。
# delta 比 living spec 深两层目录，正文里照抄的相对链接（如 `../../../docs/…`）按 delta 自身位置解析会判红，
# 而改成 delta 深度后归档进 living spec 又判红。因此对 delta spec 的 requirement 正文（首个 `## ` 之后）
# 按「自身位置或归档后落点 openspec/specs/<cap>/ 任一可达」判绿：照抄的链接按落点判绿、写错的链接（两处都
# 不可达）仍判红；`## ` 之前的起草注记是 change 本地内容（如 `../../design.md`），仍只按 delta 自身位置解析。
#
# 三类目标不计入检查，各有来历（除此之外没有豁免名单、没有 allowlist）：
#   1. 带 scheme（http/https/mailto/…）的外链与 `#` 纯锚点——外部目标不在本仓；
#   2. **行内代码跨度与围栏代码块内**的链接——markdown 渲染器不把它们渲染成链接，它们是正文里
#      描述链接语法的示意例子（如 `attachment-display/spec.md` 里 Scenario 正文的
#      `![截图](./assets/shot.png)`）。M155 坐实过这类误报，处置口径是「示意例子写进行内代码」
#      （docs/backlog.md「示意例子写进行内代码」条，git 历史）；
#   3. **非路径形态**的裸占位词（无目录分隔符且末段无扩展名，如 `[title](link)`、`[配置](配置)`）
#      ——同为正文里的示意例子，backlog 同条把 `[配置](配置)` 直接点名为要排除的形态。
#
# 依赖：纯 bash + find/awk/sort，不引入新依赖（CI 的 docs-check.yml 直接 `bash` 调本脚本，
# ubuntu runner 无需额外安装）。
#
# 字节级处理（2026-12-26）：历史制品混有非 UTF-8 字节（如
# openspec/changes/archive/2026-12-19-number-vault-read-lines-dec19/proposal.md 第 53 行的
# GBK 全角分号字节 \xbc\x9b），macOS 默认 UTF-8 locale 下 awk 在 index/substr/length 等
# 多字节操作时会 towc 崩溃（「multibyte conversion failure」）；本判据只识别 `](`、反引号、
# `## ` 这类 ASCII 定界符，字节级处理不改变判据语义，故全程 LC_ALL=C。文件发现（find|sort）
# 与候选提取（awk）拆成两步、任一失败显式退出非零——此前写成
# `done < <(candidates $(find …))`，进程替换吞掉 awk 的退出码，awk 提取中途崩溃时 while
# 循环仍读完已输出的部分并报 PASS（真实现场：崩溃点之后的文件从未被校验，仍报「全部可达」）。
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C

# 一趟 awk 抽出候选链接（剥掉不渲染为链接的上下文 + 三类跳过），输出 `文件<TAB>行号<TAB>目标<TAB>落点标志`。
# 落点标志 = 1 表示该链接在 delta spec 的 requirement 正文里（首个 `## ` 之后），按自身位置或归档后落点任一可达判绿；
# 其余（非 delta spec、或 delta spec 的首个 `## ` 之前的起草注记）为 0，只按文件自身目录解析。
# 放在 awk 里而不是逐行起 grep/sed：352 份制品约 3 万行，逐行起进程会让本脚本耗时一分钟以上。
candidates() {
  awk '
    FNR == 1 {
      in_fence = 0
      seen_section = 0
      is_delta = (FILENAME ~ /^openspec\/changes\// && FILENAME ~ /\/specs\//)
    }
    { line = $0 }
    /^[ \t]*(```|~~~)/ { in_fence = !in_fence; next }
    in_fence { next }
    /^## / { seen_section = 1 }
    {
      # 抹去行内代码跨度（`` `…` ``），使其中内容不再被当作链接
      out = ""; s = line
      while ((p = index(s, "`")) > 0) {
        rest = substr(s, p + 1)
        q = index(rest, "`")
        if (q == 0) break
        out = out substr(s, 1, p - 1) " "
        s = substr(rest, q + 1)
      }
      s = out s
      # 抽 `](目标)`，目标截到第一个 `)` / 空格 / 制表符
      while ((p = index(s, "](")) > 0) {
        rest = substr(s, p + 2)
        n = length(rest); cut = n + 1
        for (i = 1; i <= n; i++) {
          c = substr(rest, i, 1)
          if (c == ")" || c == " " || c == "\t") { cut = i; break }
        }
        target = substr(rest, 1, cut - 1)
        s = substr(rest, cut)
        if (target != "") print FILENAME "\t" FNR "\t" target "\t" (is_delta && seen_section)
      }
    }
  ' "$@"
}

fail=0
checked=0
broken=0

tmp=$(mktemp "${TMPDIR:-/tmp}/openspec-links.XXXXXX")
trap 'rm -f "$tmp"' EXIT

# 文件发现：find 失败（如 openspec 目录缺失）或 sort 失败都要退出非零，
# 不能退化成「没有文件 → 无候选 → 判 PASS」。
md_files="$(find openspec -type f -name '*.md' | LC_ALL=C sort)" || {
  echo "openspec-links: FAIL（文件发现失败：find/sort 异常退出）" >&2
  exit 1
}

# 按行取排序后的路径，不做 shell 分词或通配符展开。
files=()
while IFS= read -r file; do
  [ -n "$file" ] || continue
  files+=("$file")
done <<< "$md_files"
if [ "${#files[@]}" -eq 0 ]; then
  echo "openspec-links: FAIL（没有找到待检查的 Markdown 文件）" >&2
  exit 1
fi

# 候选提取失败不能带着部分输出继续。
if ! candidates "${files[@]}" > "$tmp" </dev/null; then
  echo "openspec-links: FAIL（链接提取失败：awk 异常退出）" >&2
  exit 1
fi

while IFS=$'\t' read -r f n t landing; do
  [ -n "$t" ] || continue
  # 角括号包裹的目标（`[x](<https://…>)`）：先剥括号再判 scheme
  case "$t" in
    '<'*'>') t=${t#<}; t=${t%>} ;;
  esac
  # 带 scheme 的外部目标 / 非白名单协议（javascript: / file: / 应用协议）一律跳过
  if [[ "$t" =~ ^[A-Za-z][A-Za-z0-9+.-]*: ]]; then continue; fi
  case "$t" in '#'*) continue ;; esac
  clean=${t%%#*}
  [ -n "$clean" ] || continue
  # 非路径形态的裸占位词（无 `/` 且末段无扩展名）→ 正文示意例子，跳过
  case "$clean" in
    */*) ;;
    *)
      case "${clean##*/}" in
        *.*) ;;
        *) continue ;;
      esac
      ;;
  esac
  checked=$((checked + 1))
  # delta spec 的 requirement 正文按「自身位置或归档后落点 openspec/specs/<cap>/ 任一可达」判绿
  reachable=0
  [ -e "$(dirname "$f")/$clean" ] && reachable=1
  if [ "$reachable" = "0" ] && [ "$landing" = "1" ]; then
    rest="${f#*/specs/}"
    cap="${rest%%/*}"
    [ -e "openspec/specs/$cap/$clean" ] && reachable=1
  fi
  if [ "$reachable" = "0" ]; then
    echo "::error file=${f},line=${n}::相对链接目标不存在：${t}"
    broken=$((broken + 1))
    fail=1
  fi
done < "$tmp"

if [ "$fail" -ne 0 ]; then
  echo "openspec-links: FAIL（${broken} 条不可达 / 共校验 ${checked} 条相对链接）"
  exit 1
fi

echo "openspec-links: PASS（校验 ${checked} 条相对链接，全部可达）"
