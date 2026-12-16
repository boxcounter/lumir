// 只读样式探针（change unify-selection-focus-style-dec16）：页面侧采集器 + runner 侧判定，同一份源码。
//
// collectStyleProbe 在真实 WKWebView 页面里跑（style-probe-driver.mjs 调用）；judgeStyleProbe 是纯函数，
// runner 的 do=styleProbe 用它判场景期望，单测（style-probe.test.mjs）直接跑同一条判据（REVIEW.md
//「断言等价于子串」条：判据要跑在真实数据形态上）。读数只含计算样式与少量结构类名，不含文档正文。

/** 只回传这些结构类名（会话名钮 / 会话行 / 模型 / 权限项），其余类名不外泄。 */
const KNOWN_CLASSES = ["lumir-hp-session", "lumir-hp-sesspop-history", "lumir-hp-selpop-item", "lumir-hp-permpop-item"];

export function collectStyleProbe(doc) {
  const root = doc.documentElement;
  const el = doc.activeElement;
  const win = doc.defaultView;
  const out = { inputSource: root.getAttribute("data-input-source"), focused: null };
  if (!el || el === doc.body) return out;
  const cs = win.getComputedStyle(el);
  // 期望值探针：token 现场解析（挂 body、读完即移除）。
  const probe = doc.createElement("div");
  probe.style.cssText = `position:fixed;left:-9999px;top:0;width:2px;height:2px;background:var(--sel);color:${cs.color};box-shadow:inset 0 0 0 1px currentColor`;
  doc.body.append(probe);
  const p = win.getComputedStyle(probe);
  const sel = p.backgroundColor;
  const ring = p.boxShadow;
  probe.remove();
  out.focused = {
    tag: el.tagName.toLowerCase(),
    classes: KNOWN_CLASSES.filter((name) => el.classList.contains(name)),
    outlineStyle: cs.outlineStyle,
    outlineWidth: cs.outlineWidth,
    outlineColor: cs.outlineColor,
    outlineOffset: cs.outlineOffset,
    color: cs.color,
    backgroundColor: cs.backgroundColor,
    boxShadow: cs.boxShadow,
    sel,
    ring,
  };
  return out;
}

/**
 * 判场景期望；返回失败原因数组（空 = 通过）。
 * spec: { inputSource?: "keyboard"|"pointer", focusedClass?: string,
 *         outline?: "none" | "thin-currentColor", cursorRow?: true }
 */
export function judgeStyleProbe(sample, spec) {
  const fails = [];
  if (spec.inputSource !== undefined && sample.inputSource !== spec.inputSource) {
    fails.push(`data-input-source 期望 ${spec.inputSource}，实际 ${sample.inputSource}`);
  }
  const f = sample.focused;
  // outline: none 在无焦点元素时自然成立（没有元素能画框）；其余判据必须有焦点输入。
  const needsFocus = spec.focusedClass !== undefined || spec.outline === "thin-currentColor" || spec.cursorRow !== undefined;
  if (needsFocus && !f) {
    fails.push("焦点不在任何元素上（activeElement 为 body / null），判据无输入");
    return fails;
  }
  if (!f) return fails;
  if (spec.focusedClass !== undefined && !f.classes.includes(spec.focusedClass)) {
    fails.push(`焦点期望在 .${spec.focusedClass}，实际 ${f.tag}[${f.classes.join(" ")}]`);
  }
  if (spec.outline === "none" && f && f.outlineStyle !== "none") {
    fails.push(`焦点框期望 none，实际 ${f.outlineStyle} ${f.outlineWidth} ${f.outlineColor}`);
  }
  if (spec.outline === "thin-currentColor") {
    const ok = f.outlineStyle === "solid" && f.outlineWidth === "1px" && f.outlineColor === f.color && f.outlineOffset === "1px";
    if (!ok) fails.push(`焦点框期望 1px solid currentColor / offset 1px，实际 ${f.outlineStyle} ${f.outlineWidth} ${f.outlineColor}（color ${f.color}）offset ${f.outlineOffset}`);
  }
  if (spec.cursorRow === true) {
    if (f.backgroundColor !== f.sel) fails.push(`游标行底色期望 --sel=${f.sel}，实际 ${f.backgroundColor}`);
    if (f.boxShadow !== f.ring) fails.push(`游标行内描边期望 ${f.ring}，实际 ${f.boxShadow}`);
    if (f.outlineStyle !== "none") fails.push(`游标行不得叠加焦点框，实际 ${f.outlineStyle} ${f.outlineWidth}`);
  }
  return fails;
}
