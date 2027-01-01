// 文案表数据（M282，change ui-language-i18n）：**运行时唯一取值入口**。
//
// 键 = 文案 deck（`文案-Copy.md`）的 D 编号；一格多串的格取 `D<编号>.<格内序>`（1 基）。
// 取值与插值见 src/copy.ts；本文件只放数据，MUST NOT 出现任何逻辑。
//
// 与 deck 的关系（单一真源纪律，REVIEW.md 「同一语义两处真源」条）：deck 是规范文本与人评审面，本表是运行
// 时取值面，两边由 `tests/unit/copy.test.ts` 的全量漂移门禁钉住——改一处必红。
//
// 三条形态约定（design §4.5）：
//   - **普通条目**：两列各是本语言的措辞，按当前界面语言选列；
//   - **上屏列锁定**（`lock`）：两列都保留（一列上屏、一列是沿革备查措辞），无论界面语言
//     都取锁定列——M257 裁定的三条标签菜单项（D149–D151）即此；deck 的「设计意图」列里
//     以 `【上屏列锁定 en】` 标记，漂移门禁核对两处一致；
//   - **两列同形**：两列写同一串（D77 / D80 / D114 这类不分语言的标记），取哪列都一样。
//
// 占位名一律 ASCII 标识符（`{path}` / `{count}` / `{name}`）——两列的占位名 MUST 同名，
// 否则 en 列漏一个参数就是静默的空格（`t()` 缺参即抛错，漂移门禁另断言两列同名）。
// deck 的中文列里保留的 `{路径}` 一类中文占位名是**给读者看的规范写法**，与本表比对时按
// 占位位置归一（tests/unit/copy.test.ts 的 `normalizeSlots`）。

/** 单条文案：`zh` / `en` 两列，外加两个可选属性。 */
export interface CopyEntry {
  /** 中文列（对应 deck 的第 4 列）。 */
  zh: string;
  /** 英文列（对应 deck 的第 5 列）。 */
  en: string;
  /** en 的**单数档**（`Intl.PluralRules` 判为 `one` 时取它）；缺省表示两档同形。
   *  只在经 `tPlural()` 取值的条目上有意义，中文没有复数区分因此不设 zhOne。 */
  enOne?: string;
  /** 上屏列锁定：无论当前界面语言都取该列（见文件头第三条形态约定）。 */
  lock?: "zh" | "en";
}

const COPY_TABLE = {
  // -------------------------------------------------------------------------
  // 既有 deck 条目（D1–D158）。多串格的展开与格内顺序见 §格内序。
  // -------------------------------------------------------------------------
  D1: { zh: "未打开 vault", en: "No vault open" },
  D4: { zh: "切换", en: "Switch" },
  D5: {
    zh: "打开一个目录作为 vault，开始浏览全部文件。",
    en: "Open a folder as a vault to start browsing all its files.",
  },
  D6: { zh: "打开 vault", en: "Open vault" },
  D7: { zh: "〔后端透传原因〕", en: "[Backend-provided reason]" },
  D19: { zh: "{reason}", en: "{reason}" },
  D20: { zh: "标题未找到：{heading}", en: "Heading not found: {heading}" },
  D21: { zh: "未创建的链接：{raw}", en: "Link not created yet: {raw}" },
  D22: { zh: "已创建：{path}", en: "Created: {path}" },
  D23: { zh: "显示面板", en: "Show panel" },
  D24: { zh: "面板（后续波次）", en: "Panel (later waves)" },
  D25: { zh: "暂不支持预览：{path}", en: "Preview not supported yet: {path}" },
  D40: { zh: "发现 {count} 个可映射的 vault 路径", en: "Found {count} remappable vault paths" },
  D31: { zh: "附件未找到：{ref}", en: "Attachment not found: {ref}" },
  D32: { zh: "附件读取未接线", en: "Attachment pipeline not wired" },
  D33: { zh: "内容嵌入不支持", en: "Note embed not supported" },
  D34: { zh: "歧义", en: "Ambiguous" },
  D35: { zh: "块引用不支持：{raw}", en: "Block reference not supported: {raw}" },
  D36: { zh: "frontmatter 解析失败：{reason}", en: "Frontmatter parse failed: {reason}" },
  D37: { zh: "（空 frontmatter）", en: "(empty frontmatter)" },
  D38: {
    zh: "frontmatter 不是键值结构，按原文显示",
    en: "Frontmatter is not a key-value map; showing raw text",
  },
  D39: { zh: "创建并打开", en: "Create & open" },
  D41: {
    zh: "保存冲突：文件在磁盘上已被外部修改，内存中的修改未丢失",
    en: "Save conflict: the file was modified on disk; your changes are still in memory",
  },
  D42: { zh: "重新载入（放弃我的修改）", en: "Reload (discard my changes)" },
  D43: { zh: "强制覆盖保存", en: "Force save (overwrite)" },
  D44: {
    zh: "将覆盖磁盘上较新的内容，此操作不可撤销。确认强制覆盖保存？",
    en: "This will overwrite newer content on disk and cannot be undone. Force save anyway?",
  },
  D45: { zh: "已强制覆盖保存", en: "Force saved" },
  D46: { zh: "已重新载入磁盘内容", en: "Reloaded from disk" },
  D47: {
    zh: "保存失败：文件已被外部删除或移动，内存中的修改未丢失",
    en: "Save failed: the file was deleted or moved elsewhere; your changes are still in memory",
  },
  D48: { zh: "另存为新文件", en: "Save as new file" },
  D49: { zh: "已另存为：{path}", en: "Saved as: {path}" },
  D50: { zh: "检测到外部修改，已自动重载", en: "External changes detected; reloaded" },
  D51: { zh: "检测到外部修改：{path}", en: "External changes detected: {path}" },
  D52: { zh: "重载（放弃我的修改）", en: "Reload (discard my changes)" },
  D53: { zh: "保留我的版本", en: "Keep my version" },
  D54: {
    zh: "当前文件已被外部删除：{path}；编辑器中的内容未丢失",
    en: "The open file was deleted externally: {path}; the content is still in the editor",
  },
  D57: { zh: "发现未保存的崩溃备份：{path}", en: "Unsaved crash backup found: {path}" },
  D58: { zh: "恢复内容", en: "Restore content" },
  D59: { zh: "丢弃备份", en: "Discard backup" },
  D60: { zh: "已恢复未保存内容，请保存（Cmd+S）", en: "Unsaved content restored; press Cmd+S to save" },
  D61: { zh: "已丢弃崩溃备份", en: "Crash backup discarded" },
  D62: { zh: "崩溃备份已不存在", en: "The crash backup no longer exists" },
  D63: { zh: "键位速查（生效中）", en: "Keyboard shortcuts (active)" },
  // D64：一格 12 串（分组标题，格内序即 BINDING_GROUPS 的顺序 + 末尾兜底组）。
  "D64.1": { zh: "移动与选择", en: "Movement & selection" },
  "D64.2": { zh: "扩选", en: "Extend selection" },
  "D64.3": { zh: "删除", en: "Deletion" },
  "D64.4": { zh: "kill-yank", en: "kill-yank" },
  "D64.5": { zh: "翻屏", en: "Scrolling" },
  "D64.6": { zh: "撤销", en: "Undo" },
  "D64.7": { zh: "列表缩进", en: "List indent" },
  "D64.8": { zh: "块", en: "Blocks" },
  "D64.9": { zh: "widget", en: "Widget" },
  "D64.10": { zh: "标签", en: "Tabs" },
  "D64.11": { zh: "全局", en: "Global" },
  "D64.12": { zh: "其他", en: "Other" },
  D65: { zh: "未绑定", en: "Unbound" },
  "D66.1": {
    zh: "默认不占键位（有意如此）——可在 [keys] 里绑定",
    en: "Not bound by default — bind one in [keys]",
  },
  "D66.2": {
    zh: "已被配置解绑——可在 [keys] 里重新绑定",
    en: "Unbound in config — rebind it in [keys]",
  },
  D67: { zh: "Esc / ⌃G 或点击遮罩关闭", en: "Close with Esc / ⌃G or by clicking outside" },
  D68: { zh: "查找", en: "Find" },
  "D69.1": { zh: "上一个", en: "Previous" },
  "D69.2": { zh: "下一个", en: "Next" },
  D70: { zh: "区分大小写", en: "Match case" },
  D71: { zh: "关闭", en: "Close" },
  "D72.1": { zh: "{current}/{total}", en: "{current}/{total}" },
  "D72.2": { zh: "{total}+", en: "{total}+" },
  D73: {
    zh: "表格阅读降级：第 {line} 行单元格数与表头不符（应为 {columns} 列）——保留原始 Markdown",
    en: "Table reading degraded: row {line} has a different cell count than the header ({columns} columns) — showing raw Markdown",
  },
  D74: {
    zh: "表格阅读降级：表格约 {kib} KiB，超过 64 KiB 阅读上限——保留原始 Markdown",
    en: "Table reading degraded: the table is about {kib} KiB, over the 64 KiB reading limit — showing raw Markdown",
  },
  D75: {
    zh: "表格阅读降级：无法识别表格结构——保留原始 Markdown",
    en: "Table reading degraded: the table structure could not be recognized — showing raw Markdown",
  },
  D76: { zh: "分隔线", en: "Separator" },
  D77: { zh: "↗︎", en: "↗︎" },
  D78: {
    zh: "打不开这类链接：{raw}——只支持 http、https、mailto",
    en: "Can't open this link: {raw} — only http, https and mailto are supported",
  },
  D79: { zh: "打开链接失败：{reason}", en: "Couldn't open the link: {reason}" },
  D80: { zh: "→", en: "→" },
  D81: { zh: "链接目标不存在：{raw}", en: "Link target not found: {raw}" },
  D82: { zh: "暂不支持锚点跳转", en: "Anchor jump is not supported yet" },
  // D83：`link_path_rejected` 的两个构造点各带一个**不同的成因**（「它不在 vault 内」/
  // 「路径含非 UTF-8 字符」），而成因本身是语言相关的文本——按 D6(a) 的「一条覆盖式句子」
  // 处置时**只保留稳定的对象参数**，成因由上屏句与 `message`（日志）分担（细节措辞有损失，
  // 是这条裁决的明账）。
  D83: {
    zh: "打不开这个目标：{target}",
    en: "Can't open this target: {target}",
  },
  D84: {
    zh: "这份文档还没有标题，大纲为空",
    en: "This document has no headings yet, so the outline is empty",
  },
  D85: { zh: "大纲", en: "Outline" },
  D86: {
    zh: "↑↓ ⌃N⌃P 选择 · Enter 跳转 · Esc ⌃G 关闭",
    en: "↑↓ or ⌃N/⌃P to move · Enter to jump · Esc or ⌃G to close",
  },
  D87: { zh: "点击展开大纲", en: "Click to open the outline" },
  D88: { zh: "打开的文档", en: "Open documents" },
  D89: { zh: "关闭 {name}", en: "Close {name}" },
  D90: { zh: "{name}（未保存）", en: "{name} (unsaved)" },
  D91: { zh: "{path}", en: "{path}" },
  D92: {
    zh: "「{path}」有未保存修改，关闭后修改将丢失",
    en: '"{path}" has unsaved changes; closing will discard them',
  },
  "D93.1": { zh: "保存并关闭", en: "Save and close" },
  "D93.2": { zh: "放弃修改并关闭", en: "Discard changes and close" },
  "D93.3": { zh: "取消", en: "Cancel" },
  D94: { zh: "「{path}」{message}", en: '"{path}" {message}' },
  D95: { zh: "正在恢复上次打开的 vault……", en: "Restoring the last vault…" },
  D96: {
    zh: "vault：{name}（点击查看全部 vault）",
    en: "Vaults: {name} (click to see all vaults)",
  },
  D97: { zh: "vault", en: "Vaults" },
  D98: { zh: "当前", en: "Current" },
  "D99.1": {
    zh: "{n} 个标签 · {when}",
    en: "{n} tabs · {when}",
    enOne: "{n} tab · {when}",
  },
  "D99.2": { zh: "现在打开", en: "open now" },
  "D99.3": { zh: "{n} 个标签", en: "{n} tabs", enOne: "{n} tab" },
  "D100.1": { zh: "刚刚", en: "just now" },
  D101: { zh: "还没有打开过文件", en: "No files opened yet" },
  D102: {
    zh: "路径不可用：目录被移动，或所在卷未挂载",
    en: "Path unavailable: the folder was moved, or its volume is not mounted",
  },
  D103: { zh: "重新定位…", en: "Relocate…" },
  "D104.1": { zh: "新增 vault…", en: "Add vault…" },
  "D104.2": { zh: "选择一个目录作为新 vault", en: "Choose a folder as a new vault" },
  D105: {
    zh: "这个目录已经是「{name}」的路径，不能用来重新定位",
    en: 'That folder is already the path of "{name}"',
  },
  D106: {
    zh: "这个目录没法用来重新定位「{name}」；请选择该 vault 现在所在的目录",
    en: 'That folder cannot be used to relocate "{name}"; pick the folder where that vault is now',
  },
  D108: {
    zh: "{n} 个文件已不在这个 vault 里，已跳过",
    en: "{n} files are no longer in this vault and were skipped",
    enOne: "{n} file is no longer in this vault and was skipped",
  },
  D109: {
    zh: "「{vault}」里有 {n} 个标签有未保存修改，切换会丢弃这些修改",
    en: '"{vault}" has {n} tabs with unsaved changes; switching will discard them',
    enOne: '"{vault}" has {n} tab with unsaved changes; switching will discard them',
  },
  "D110.1": { zh: "保存并切换", en: "Save and switch" },
  "D110.2": { zh: "放弃修改并切换", en: "Discard changes and switch" },
  "D110.3": { zh: "取消", en: "Cancel" },
  D111: { zh: "加载中… {ref}", en: "Loading… {ref}" },
  D112: { zh: "图片读取失败：{ref}（{reason}）", en: "Image read failed: {ref} ({reason})" },
  D113: { zh: "图片无法显示：{ref}", en: "Image can't be displayed: {ref}" },
  D114: { zh: "END", en: "END" },
  D115: {
    zh: "这份文件没有可提取的符号，大纲为空",
    en: "No extractable symbols in this file; the outline is empty",
  },
  D116: { zh: "这份文件类型暂不支持大纲", en: "This file type does not support the outline yet" },
  D117: { zh: "没有匹配的条目", en: "No matching items" },
  D118: { zh: "输入以筛选", en: "Type to filter" },
  D119: { zh: "筛选", en: "Filter" },
  D121: {
    zh: "内容宽度没能存进配置：{reason}（本次调整仍生效，重启后恢复）",
    en: "Couldn't save the content width: {reason} (the new width applies now, but reverts after restart)",
  },
  D122: { zh: "主题：{theme}（点击切换）", en: "Theme: {theme} (click to switch)" },
  D123: {
    zh: "主题已切换，但写入配置失败，重启后将回到配置文件里的主题（{reason}）",
    en: "Theme switched, but saving the config failed; after a restart it falls back to the theme in the config file ({reason})",
  },
  D124: { zh: "放大查看表格", en: "View table fullscreen" },
  D125: { zh: "条目操作", en: "Item actions" },
  D126: { zh: "重命名…", en: "Rename…" },
  D127: { zh: "复制完整路径", en: "Copy full path" },
  D128: { zh: "在 Finder 中显示", en: "Show in Finder" },
  D129: { zh: "新建文件…", en: "New file…" },
  D130: { zh: "新建子目录…", en: "New folder…" },
  D131: { zh: "移到废纸篓…", en: "Move to Trash…" },
  D132: { zh: "移到废纸篓？", en: "Move to Trash?" },
  D133: { zh: "{name} 会移到系统废纸篓。", en: "{name} will be moved to the system Trash." },
  D134: {
    zh: "{name} 会连同其中全部内容一起移到系统废纸篓。",
    en: "{name} and everything inside it will be moved to the system Trash.",
  },
  D135: { zh: "移到废纸篓", en: "Move to Trash" },
  D136: { zh: "取消", en: "Cancel" },
  D137: { zh: "已复制完整路径", en: "Copied full path" },
  D138: { zh: "复制路径失败：{reason}", en: "Couldn't copy the path: {reason}" },
  D139: { zh: "未命名", en: "Untitled" },
  D140: { zh: "重命名 {name}", en: "Rename {name}" },
  D141: { zh: "新建文件的名称", en: "New file name" },
  D142: { zh: "新建子目录的名称", en: "New folder name" },
  D143: { zh: "名称不能为空", en: "Name can't be empty" },
  D144: { zh: "名称不能包含斜杠：{name}", en: "Name can't contain a slash: {name}" },
  D145: { zh: "{name} 不是有效的名称", en: "{name} isn't a valid name" },
  D146: {
    zh: "{name} 在忽略集内，建成后不会出现在文件树里",
    en: "{name} is in the ignore set and won't show up in the file tree",
  },
  D147: {
    zh: "已存在同名条目：{target}",
    en: "An entry with that name already exists: {target}",
  },
  D148: { zh: "标签操作", en: "Tab actions" },
  // D149–D151：上屏列锁定（M257 裁决）——无论界面语言都取 English 列。
  D149: { zh: "关闭", en: "Close", lock: "en" },
  D150: { zh: "关闭其他标签", en: "Close Other Tabs", lock: "en" },
  D151: { zh: "关闭右侧标签", en: "Close Tabs to the Right", lock: "en" },
  D152: { zh: "跳转到行", en: "Go to line" },
  D153: { zh: "复制{block}", en: "Copy {block}" },
  D154: { zh: "已复制{block}", en: "Copied {block}" },
  D155: { zh: "复制失败：{reason}", en: "Couldn't copy: {reason}" },
  D156: { zh: "放大查看代码块", en: "View code block fullscreen" },
  D157: { zh: "行号", en: "Line number" },
  D158: { zh: "共 {total} 行", en: "{total} lines total", enOne: "{total} line total" },
  // -------------------------------------------------------------------------
  // 后端错误信封的文案（D159–D202，change ui-language-i18n 的 D6 裁决）
  //
  // 归属：**前端按 `code` 渲染**，参数由 Rust 的 `CommandError.params` 提供，Rust 的 `message`
  // 退回「日志 + 未知 code 兜底」（design §7.2）。同一个 code 有多个 message 模板时（如
  // `fs_read_failed` 三种），本表给一条**覆盖式**句子——细节措辞有损失，这是 D6(a) 的明账；
  // 因此模板只使用该 code 的**全部**构造点都提供的占位名（否则 `t()` 会因缺参抛错）。
  // 三个 code 复用既有 deck 条目：`open_url_rejected`→D78、`open_url_failed`→D79、
  // `link_path_rejected`→D83、`document_conflict`→D41、`fs_not_found`（保存语境）→D47。
  // -------------------------------------------------------------------------
  D159: { zh: "尚未打开 vault，请先选择目录", en: "No vault is open; pick a folder first" },
  D160: { zh: "读取 vault 列表失败：{reason}", en: "Couldn't read the vault list: {reason}" },
  D161: {
    zh: "无法确定配置目录：XDG_CONFIG_HOME 与 HOME 环境变量均未设置",
    en: "Couldn't determine the config folder: neither XDG_CONFIG_HOME nor HOME is set",
  },
  D162: { zh: "无法写入配置文件", en: "Couldn't write the config file" },
  D164: { zh: "无法读取 vault 注册表", en: "Couldn't read the vault registry" },
  D165: { zh: "无法写入 vault 注册表", en: "Couldn't write the vault registry" },
  D166: { zh: "无法规范化 vault 路径", en: "Couldn't normalize the vault path" },
  D167: { zh: "标识符格式不正确", en: "Malformed identifier" },
  D168: { zh: "诊断事件被拒：{reason}", en: "Diagnostic event rejected: {reason}" },
  D169: {
    zh: "无法解析 vault 根 {root}：{reason}",
    en: "Couldn't resolve the vault root {root}: {reason}",
  },
  D170: { zh: "vault 路径不是目录：{root}", en: "The vault path is not a folder: {root}" },
  D171: { zh: "无法读取目录 {rel}：{reason}", en: "Couldn't read the folder {rel}: {reason}" },
  D172: { zh: "路径无效", en: "Invalid path" },
  D173: { zh: "路径无法使用：{rel}", en: "This path can't be used: {rel}" },
  D174: { zh: "文件不存在：{rel}", en: "File not found: {rel}" },
  D175: { zh: "无法读取 {rel}：{reason}", en: "Couldn't read {rel}: {reason}" },
  D176: { zh: "名称不合法", en: "Invalid name" },
  D177: {
    zh: "已存在同名条目：{path}",
    en: "An entry with that name already exists: {path}",
  },
  D178: { zh: "{rel} 不是文件（可能是目录）", en: "{rel} is not a file (it may be a folder)" },
  D179: {
    zh: "文件 {rel} 不是合法 UTF-8 编码（可能是 GBK 等其他编码），暂不支持读取",
    en: "File {rel} is not valid UTF-8 (it may be GBK or another encoding); reading it is not supported yet",
  },
  D180: {
    zh: "文件 {rel} 大小约 {mb}MB，超过 {limit}MB 上限，已拒绝读取",
    en: "File {rel} is about {mb}MB, over the {limit}MB limit; reading it was refused",
  },
  D181: {
    zh: "不支持保存该文件类型（图片 / 二进制文件）",
    en: "Saving this file type isn't supported (image / binary files)",
  },
  D182: {
    zh: "移到废纸篓失败：{rel}——未删除任何内容",
    en: "Couldn't move {rel} to the Trash — nothing was deleted",
  },
  D183: {
    zh: "改名失败：{rel} → {newName}（{reason}）",
    en: "Couldn't rename {rel} to {newName} ({reason})",
  },
  D184: { zh: "无法新建 {path}：{reason}", en: "Couldn't create {path}: {reason}" },
  D185: { zh: "无法启动文件监听", en: "Couldn't start the file watcher" },
  D186: { zh: "无法在 Finder 中显示：{rel}", en: "Couldn't show {rel} in Finder" },
  D187: {
    zh: "保存失败：无法写入文档，内存中的修改未丢失",
    en: "Save failed: couldn't write to the file; your changes are still in memory",
  },
  D188: {
    zh: "保存结果未知：写入可能未生效，请核对文件内容，内存中的修改未丢失",
    en: "Save outcome unknown: the write may not have taken effect; check the file; your changes are still in memory",
  },
  D189: { zh: "打开文件失败：{reason}", en: "Couldn't open the file: {reason}" },
  D190: { zh: "链接路径不合法", en: "Invalid link path" },
  D191: {
    zh: "块引用语法不支持，无法创建目标",
    en: "Block-reference syntax isn't supported; that target can't be created",
  },
  D192: { zh: "目标已存在（索引可能已过期）", en: "The target already exists (the index may be stale)" },
  D193: { zh: "这不是一条可创建的链接", en: "This isn't a link that can be created" },
  D194: { zh: "无法创建目标文件", en: "Couldn't create the target file" },
  D195: { zh: "目标路径不合法", en: "Invalid target path" },
  D196: { zh: "无法创建文件", en: "Couldn't create the file" },
  D197: { zh: "目标已存在：{rel}", en: "The target already exists: {rel}" },
  D198: { zh: "无法写入崩溃备份", en: "Couldn't write the crash backup" },
  D199: {
    zh: "无法读取崩溃备份 {path}：{reason}",
    en: "Couldn't read the crash backup {path}: {reason}",
  },
  D200: {
    zh: "无法删除崩溃备份 {path}：{reason}",
    en: "Couldn't delete the crash backup {path}: {reason}",
  },
  D201: { zh: "无法枚举恢复目录：{reason}", en: "Couldn't list the recovery folder: {reason}" },
  D202: { zh: "崩溃备份路径非法：{rel}", en: "Invalid crash-backup path: {rel}" },
  // D323–D325：局部 patch 写入口的三条新 code（change add-harness-probe，M301；同 D6 的渲染
  // 口径，故并入本节）。**D324 / D325 的 `{index}` 从 1 起、`{count}` 是命中次数**；
  // D323 的模板只可用 `{rel}`——`patch_invalid` 的两处构造点里有一处不带 `{index}`，
  // 模板出现未提供的占位名会让 `t()` 缺参抛错（同门禁反向判据，见 tests/unit/copy.test.ts）。
  D323: { zh: "补丁请求无效：{rel}", en: "Invalid patch request: {rel}" },
  D324: {
    zh: "补丁未命中：{rel} 第 {index} 处编辑的 old_string 未找到（命中 {count} 次）",
    en: "Patch miss in {rel}: old_string of edit #{index} not found ({count} matches)",
  },
  D325: {
    zh: "补丁不唯一：{rel} 第 {index} 处编辑的 old_string 命中 {count} 次（要求恰好 1 次）",
    en: "Ambiguous patch in {rel}: old_string of edit #{index} matches {count} times (exactly 1 required)",
  },

  // -------------------------------------------------------------------------
  // Harness 对话运行时错误码（D349–D364，change add-harness-probe，M302）
  // -------------------------------------------------------------------------
  // 渲染口径同 D6：前端按 code 渲染、参数来自 Rust 的 `.param()`，Rust `message` 退回兜底。
  // 多构造点的 code（approval_not_found / harness_busy / harness_no_session /
  // harness_context_invalid）给**覆盖式无占位**句子——构造点提供的占位名集合不同，
  // 模板出现未提供的占位名会让 `t()` 缺参抛错（同 D323 的教训）。
  D349: {
    zh: "无法创建会话留存目录 {dir}：{reason}",
    en: "Could not create the session log directory {dir}: {reason}",
  },
  D350: {
    zh: "对话 mock provider 未配置 fixture 路径",
    en: "The mock provider has no fixture path configured",
  },
  D351: {
    zh: "mock fixture 不可读（{path}）：{reason}",
    en: "Mock fixture is unreadable ({path}): {reason}",
  },
  D352: {
    zh: "mock fixture（{path}）不是合法 JSON：{reason}",
    en: "Mock fixture ({path}) is not valid JSON: {reason}",
  },
  D353: {
    zh: "当前 provider 的 api_key 未配置",
    en: "The active provider's api_key is not configured",
  },
  D354: {
    zh: "LLM 客户端初始化失败：{reason}",
    en: "Failed to initialize the LLM client: {reason}",
  },
  // D355 改形（M852）：去掉 `{reason}` 占位。后端 `harness_network_failed` 的 params.reason
  // 是 reqwest 的 Display（`error sending request for url (http://127.0.0.1:9/v1/chat/completions)`），
  // 插进模板即把内部 URL 与原始技术串送上屏——两个都不能给用户看（URL 是内部端点，技术串
  // 不可行动）。诊断面仍有它：`llm_error` 记录与 console 都走后端 message，不随文案表变。
  // 模板因此不带占位：全部构造点给不出可上屏的 reason。
  D355: {
    zh: "LLM 请求发送失败：请检查网络连接，并在设置面板核对 provider 的接入配置",
    en: "Failed to send the LLM request: check the network connection and the provider's settings",
  },
  D356: {
    zh: "没有待处理的批准请求",
    en: "No pending approval request",
  },
  D357: {
    zh: "批准请求已失效，请重试本轮提问",
    en: "The approval request has expired; please send again",
  },
  D358: {
    zh: "对话上下文块形状非法",
    en: "The conversation context block is malformed",
  },
  D359: {
    zh: "压缩摘要生成失败（{code}）：{reason}",
    en: "Failed to generate a compaction summary ({code}): {reason}",
  },
  D360: {
    zh: "压缩摘要为空，无法开新会话",
    en: "The compaction summary is empty; cannot start a new session",
  },
  D361: {
    zh: "对话正在处理中，请稍后再试",
    en: "A conversation turn is in progress; please try again shortly",
  },
  D362: {
    zh: "当前 vault 还没有对话会话",
    en: "This vault has no conversation session yet",
  },
  D363: {
    zh: "无法启动对话线程：{reason}",
    en: "Could not start the conversation thread: {reason}",
  },
  D364: {
    zh: "无法序列化会话快照：{reason}",
    en: "Could not serialize the session snapshot: {reason}",
  },

  // -------------------------------------------------------------------------
  // 前端可见文案（D203–D245）
  // -------------------------------------------------------------------------
  D203: { zh: "表格", en: "table" },
  D204: { zh: "代码块", en: "code block" },
  D205: { zh: "正在打开：{path}", en: "Opening: {path}" },
  D206: { zh: "当前有未保存修改", en: "There are unsaved changes" },
  D208: {
    zh: "{lines} 行",
    en: "{lines} lines",
    enOne: "{lines} line",
  },
  D209: { zh: "切换文件", en: "switch files" },
  D210: { zh: "空单元格", en: "Empty cell" },
  D211: { zh: "Markdown 表格 {index}", en: "Markdown table {index}" },
  D212: { zh: "Markdown 代码块 {index}", en: "Markdown code block {index}" },
  D213: { zh: "块引用不支持", en: "Block reference not supported" },
  D214: { zh: "附件未找到", en: "Attachment not found" },
  D215: { zh: "同名候选：\n{candidates}", en: "Same-name candidates:\n{candidates}" },
  D216: {
    zh: "{raw}（未创建，点击创建）",
    en: "{raw} (not created yet; click to create)",
  },
  D217: { zh: "公式解析失败：{reason}", en: "Formula parse failed: {reason}" },
  D218: { zh: "Mermaid 图表渲染中…", en: "Rendering the Mermaid diagram…" },
  D219: {
    zh: "渲染器加载超时（{seconds}s）",
    en: "The renderer took too long to load ({seconds}s)",
  },
  D220: { zh: "渲染超时（{seconds}s）", en: "Rendering timed out ({seconds}s)" },
  D221: { zh: "超时", en: "Timed out" },
  D222: {
    zh: "图表渲染器加载失败：{reason}（可尝试刷新页面重试）",
    en: "Couldn't load the diagram renderer: {reason} (try reloading the page)",
  },
  D223: { zh: "图表解析失败：{reason}", en: "Diagram parse failed: {reason}" },
  D224: { zh: "{message}：{ref}", en: "{message}: {ref}" },
  D225: { zh: "{lines} 行", en: "{lines} lines", enOne: "{lines} line" },
  D226: { zh: "修改于 {date}", en: "Edited {date}" },
  D227: { zh: "已完成", en: "Done" },
  D228: { zh: "未完成", en: "Not done" },
  D229: { zh: "保存失败：{reason}", en: "Save failed: {reason}" },
  D230: {
    zh: "当前文档不支持保存，无法{action}；请按 Cmd+Z 撤销修改",
    en: "This document can't be saved, so it can't {action}; press Cmd+Z to undo your changes",
  },
  D231: {
    zh: "当前文档有未保存修改，无法{action}；请先保存（Cmd+S）",
    en: "This document has unsaved changes, so it can't {action}; save first (Cmd+S)",
  },
  D234: {
    zh: "当前文件尚未可保存（未登记磁盘版本）；修改仍在编辑器内（按 Cmd+Z 可撤销）",
    en: "This file can't be saved yet (its on-disk version isn't known); your changes are still in the editor (Cmd+Z undoes them)",
  },
  D235: { zh: "已保存", en: "Saved" },
  D236: { zh: "已保存当前快照，仍有未保存修改", en: "Snapshot saved; there are still unsaved changes" },
  D237: {
    zh: "将覆盖磁盘上较新的内容，此操作不可撤销。确认强制覆盖保存「{path}」？",
    en: 'This will overwrite newer content on disk and cannot be undone. Force save "{path}"?',
  },
  D238: { zh: "覆盖保存", en: "Overwrite" },
  D239: {
    zh: "已强制覆盖保存当前快照，仍有未保存修改",
    en: "Force-saved the snapshot; there are still unsaved changes",
  },
  D240: {
    zh: "另存为新文件失败：同名文件已存在，请手动导出",
    en: "Couldn't save as a new file: one with that name already exists — export it manually",
  },
  D241: {
    zh: "{name}当前文件已被外部删除；编辑器中的内容未丢失",
    en: "{name} was deleted externally; the content is still in the editor",
  },
  D242: { zh: "检测到外部修改：{name}", en: "External changes detected: {name}" },
  D243: {
    zh: "「{name}」尚未注册为 vault；发现可能已移动的 vault：{candidate}",
    en: '"{name}" isn\'t registered as a vault; a vault that may have moved was found: {candidate}',
  },
  D244: { zh: "作为新 vault 打开", en: "Open as a new vault" },
  D245: { zh: "确认映射到此路径", en: "Confirm mapping to this path" },

  // -------------------------------------------------------------------------
  // callout 类型标签（D246–D258）
  //
  // 13 个类型标签是**界面文案**（渲染时生成、不写入文档），因此在语言面内。`en` 列取
  // Obsidian 的规范类型名（小写）——它同时是 `preview/callout.ts` 里双段标签的第二段，
  // 因此 `zh` 界面下两段都渲染（`笔记 note`，与迁移前逐字相同），`en` 界面下只渲染第一段
  // （规范名本身就是英文，再跟一段是重复）。
  // -------------------------------------------------------------------------
  D246: { zh: "笔记", en: "note" },
  D247: { zh: "摘要", en: "abstract" },
  D248: { zh: "信息", en: "info" },
  D249: { zh: "待办", en: "todo" },
  D250: { zh: "提示", en: "tip" },
  D251: { zh: "成功", en: "success" },
  D252: { zh: "疑问", en: "question" },
  D253: { zh: "警告", en: "warning" },
  D254: { zh: "失败", en: "failure" },
  D255: { zh: "危险", en: "danger" },
  D256: { zh: "缺陷", en: "bug" },
  D257: { zh: "示例", en: "example" },
  D258: { zh: "引用", en: "quote" },

  // -------------------------------------------------------------------------
  // 键位面板的逐条来由（D259–D316，change ui-language-i18n 的 D8 裁决：纳入语言面）
  //
  // 这 58 条原本是 `src/keys.ts` 键位表的 `doc` 文本（deck 旧口径「表即文档，不是本 deck 的
  // 条目」已按本裁决改准）。术语原形一律保留——`M149` / `Emacs` / `C-a` / `⌘⇧L` 这类编号、
  // 术语与键符照抄，只译句子（设计意图列写明这条约定）。D259 是模板：⌘1–⌘9 九条绑定共用它，
  // 序号经 `docParams` 传入（`{n}`）。
  // -------------------------------------------------------------------------
  D259: { zh: "⌘{n} 直达第 {n} 个标签（M149，Alex 明确要求「坐上 ⌘1–9 直达」）；取 global——焦点在文件树 / 搜索框 / 大纲浮层里时同样要能直达。超出标签数时无操作。冲突已核（零冲突）：⌘ 数字不在 tauri 默认菜单的 accelerator 集合里（见文件头 M149 段），表内亦无 ⌘ 数字绑定", en: "⌘{n} jumps straight to tab {n} (M149, Alex asked for it in so many words: \"⌘1–9 goes straight there\"); scope is global so it works with focus in the file tree, the search box or the outline popover. No-op past the last tab. Conflicts checked (none): ⌘ plus a digit is not in the default tauri menu accelerator set (see the M149 section in the file header) and the table has no ⌘ digit binding" },
  D260: { zh: "全平台接管：原生 contenteditable 路径越出视口时整屏跳变（M103）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Takes over on every platform: the native contenteditable path jumps a whole screen when it leaves the viewport (M103); M447: one binding serves both text faces (editor + composer)" },
  D261: { zh: "同上（M103）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Same as above (M103); M447: one binding serves both text faces (editor + composer)" },
  D262: { zh: "macOS 文本系统 Emacs 惯例 ⌃N；原生路径跨原子块落点错误（M110 同族）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs convention ⌃N in the macOS text system; the native path lands wrongly across atomic blocks (M110 family); M447: one binding serves both text faces (editor + composer)" },
  D263: { zh: "macOS 文本系统 Emacs 惯例 ⌃P；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs convention ⌃P in the macOS text system; M447: one binding serves both text faces (editor + composer)" },
  D264: { zh: "原生 caret 进不了 replace 公式 widget，边界回弹（M110/M111）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "The native caret can't get into a replace-mode formula widget and bounces at the edge (M110/M111); M447: one binding serves both text faces (editor + composer)" },
  D265: { zh: "同上（M110/M111）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Same as above (M110/M111); M447: one binding serves both text faces (editor + composer)" },
  D266: { zh: "行尾；落点藏进隐藏 replace 时回退到最后可停靠位（M118）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "End of line; when the landing point hides inside a replace decoration it falls back to the last stoppable position (M118); M447: one binding serves both text faces (editor + composer)" },
  D267: { zh: "D2 裁决：⌃A = 行首（Emacs C-a），与 ⌃E 对称；全选改由 ⌘A 承担；M447：编辑器与 composer 两处文本面共用同一绑定", en: "D2 ruling: ⌃A = start of line (Emacs C-a), symmetric with ⌃E; select-all moves to ⌘A; M447: one binding serves both text faces (editor + composer)" },
  D268: { zh: "D1/D2：⌘A 全选，落面是当前聚焦的任意可编辑文本宿主——编辑器与 composer（M627 文本面），以及浮层筛选框 / 内联重命名 / 搜索 / 设置里的原生输入框（change fix-text-input-select-all-nov26：装配层一处 selectAllAt 按事件目标分派，菜单的全选项走同一个分派）。Edit 菜单的 Select All 让出加速键（见 lib.rs）", en: "D1/D2: ⌘A selects all on the focused editable text host — the editor and the composer (M627 text face), plus native inputs in overlays, inline rename, search and settings (change fix-text-input-select-all-nov26: one selectAllAt in the assembly layer dispatches by event target; the menu's Select All uses the same dispatch). The Edit menu's Select All gives up its accelerator (see lib.rs)" },
  D269: { zh: "mac 惯例撤销；原生 Edit 菜单的 Undo 项已让出该键（lib.rs）", en: "The mac convention for undo; the native Edit menu's Undo item has given the key up (lib.rs)" },
  D270: { zh: "mac 惯例重做；原生 Edit 菜单的 Redo 项已让出该键（lib.rs）", en: "The mac convention for redo; the native Edit menu's Redo item has given the key up (lib.rs)" },
  D271: { zh: "Emacs 规范绑定 C-/", en: "The canonical Emacs binding C-/" },
  D272: { zh: "Emacs 别名 C-_（mac 物理为 ⌃⇧-，token 口径见上）", en: "Emacs alias C-_ (physically ⌃⇧- on a mac keyboard; token rules above)" },
  D273: { zh: "Emacs 系重做别名 ⌃⌥_（mac 键盘物理为 ⌃⌥⇧-；Alt 层把 - 换成 —，故按物理键 Minus 判定，见上）", en: "Emacs-family redo alias ⌃⌥_ (physically ⌃⌥⇧- on a mac keyboard; the Alt layer turns - into —, so it is matched by the physical key Minus, see above)" },
  D274: { zh: "Emacs C-v（scroll-up）：视口向后翻一屏，光标不动——阅读推进用，不给原生路径（原生滚动与 CM 视口重建叠加会整屏跳变，M103 同族）", en: "Emacs C-v (scroll-up): scroll one screen backwards with the cursor staying put — for reading forward; not offered to the native path (native scrolling stacked on CodeMirror viewport rebuilds jumps a whole screen, same family as M103)" },
  D275: { zh: "Emacs M-v（scroll-down）；含 Alt 的组合按物理键判定（Alt 层把 v 换成 √，e.key 认不出，见文件头 token 口径）", en: "Emacs M-v (scroll-down); Alt combinations are matched by physical key (the Alt layer turns v into √, so e.key can't tell — see the token rules in the file header)" },
  D276: { zh: "Emacs C-l：把光标行滚到视口居中（revealLine 同款 y:\"center\"；v0 不做 Emacs 的三段循环）", en: "Emacs C-l: scroll the cursor line to the middle of the viewport (the same revealLine y:\"center\"; v0 does not do Emacs's three-step cycle)" },
  D277: { zh: "按行号跳转（Emacs `M-g g` 的单段近亲，⌥G）：打开 modeline 之上的小浮层输入条（预填当前行号、显示 `共 M 行`），Enter 落到第 n 行行首并滚到视口居中，Escape / ⌃G 取消，越界静默钳到文档边界（D1/D2/D3 裁决）。落点复用既有 revealLine（MUST NOT 另写算式）；零文档改动、不进撤销栈、不碰 dirty。冲突已核（零冲突，三条独立来源）：表内无 ⌥G；原生菜单 accelerator 集合里 ⌥ 系只有 ⌥⌘H；macOS 系统级不占用 ⌥G。含 Alt 的组合按物理键判定 ⇒ token MUST 写 `Alt-KeyG`（Alt 层把 G 换成 `©`，写 `Alt-g` 永不命中）", en: "Go to line (a one-segment cousin of Emacs `M-g g`, ⌥G): opens a small input bar above the modeline (prefilled with the current line and showing the total), Enter lands on line n and centres it, Escape / ⌃G cancels, and out-of-range input is silently clamped to the document bounds (D1/D2/D3 rulings). The landing reuses the existing revealLine (MUST NOT write a second formula); it changes nothing in the document, adds nothing to the undo stack and doesn't touch dirty. Conflicts checked (none, three independent sources): no ⌥G in the table; the only ⌥-family native menu accelerator is ⌥⌘H; macOS reserves no ⌥G. Alt combinations are matched by physical key ⇒ the token MUST be `Alt-KeyG` (the Alt layer turns G into ©, so `Alt-g` never fires)" },
  D278: { zh: "Emacs C-d；表格 cell 内钳到 cell 尾（M129 survey 实证：跨过隐藏管道符即破坏表格结构）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs C-d; inside a table cell it clamps to the cell end (the M129 survey showed that crossing a hidden pipe breaks the table structure); M447: one binding serves both text faces (editor + composer)" },
  D279: { zh: "Emacs C-h（macOS 文本系统的退格键位）；cell 边界同上；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs C-h (the backspace position in the macOS text system); cell boundary as above; M447: one binding serves both text faces (editor + composer)" },
  D280: { zh: "Emacs C-t：转置光标两侧字符并把光标移到两者之后（行尾时转置前两个）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs C-t: transpose the characters on either side of the cursor and move past both (at end of line, the two before it); M447: one binding serves both text faces (editor + composer)" },
  D281: { zh: "Emacs M-d kill-word（Alt 层把 d 换成 ∂，按物理键判定）；cell 边界同 ⌃D；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs M-d kill-word (the Alt layer turns d into ∂, so it is matched by physical key); cell boundary as with ⌃D; M447: one binding serves both text faces (editor + composer)" },
  D282: { zh: "Emacs M-DEL backward-kill-word（真机 ⌥⌫）；cell 边界同上；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs M-DEL backward-kill-word (⌥⌫ on a real keyboard); cell boundary as above; M447: one binding serves both text faces (editor + composer)" },
  D283: { zh: "Emacs C-k：kill 到行尾（已在行尾则连带换行，Emacs 口径）；表格 cell 内只到 cell 尾，绝不跨过隐藏管道符；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs C-k: kill to end of line (at end of line it takes the newline too, the Emacs way); inside a table cell it stops at the cell end and never crosses a hidden pipe; M447: one binding serves both text faces (editor + composer)" },
  D284: { zh: "Emacs C-y：插入 kill buffer（单槽；连续 ⌃K 的内容追加进同一槽，等价 Emacs 的连续 kill 合并）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Emacs C-y: insert the kill buffer (a single slot; consecutive ⌃K appends into the same slot, the equivalent of Emacs merging consecutive kills); M447: one binding serves both text faces (editor + composer)" },
  D285: { zh: "Emacs C-g keyboard-quit：撤下进行中的选择（折叠为光标）；多段 chord 的 pending 本就在无关键上自动清空", en: "Emacs C-g keyboard-quit: drop the selection in progress (collapse to the cursor); a pending multi-segment chord is already cleared by any unrelated key" },
  D286: { zh: "macOS 文本系统的 ⌃⇧F（⌃F 的扩选变体）：保持 anchor，head 逐字符前移（沿用 ⌃F 的硬化落点）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "⌃⇧F in the macOS text system (the extend variant of ⌃F): keep the anchor and move the head forward one character (reusing the hardened landing of ⌃F); M447: one binding serves both text faces (editor + composer)" },
  D287: { zh: "同上，⌃⇧B；M447：编辑器与 composer 两处文本面共用同一绑定", en: "Same as above, ⌃⇧B; M447: one binding serves both text faces (editor + composer)" },
  D288: { zh: "⌃⇧N：编辑器内逐逻辑行向下扩选（步长 = 源文档硬换行，软折行屏行不是停靠点；表格行沿用 ⌃N 的表格路由与 cell 吸附，跨块级 widget 钳到块内最近源码行）；composer 内仍逐渲染行（M447：同一绑定服务两处文本面）", en: "⌃⇧N: extend downwards by logical line in the editor (step = source-document hard newlines; soft-wrapped screen rows are not stops; table rows keep ⌃N's table routing and cell snapping, block widgets clamp to the nearest source line inside); the composer still steps by rendered row (M447: one binding serves both text faces)" },
  D289: { zh: "同上，⌃⇧P；composer 内仍逐渲染行（M447：同一绑定服务两处文本面）", en: "Same as above for ⌃⇧P; the composer still steps by rendered row (M447: one binding serves both text faces)" },
  D290: { zh: "⌃⇧A：扩选到行首（落点口径同 ⌃A，含隐藏 replace 退化回退）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "⌃⇧A: extend to start of line (same landing as ⌃A, including the hidden-replace fallback); M447: one binding serves both text faces (editor + composer)" },
  D291: { zh: "⌃⇧E：扩选到行尾（落点口径同 ⌃E）；M447：编辑器与 composer 两处文本面共用同一绑定", en: "⌃⇧E: extend to end of line (same landing as ⌃E); M447: one binding serves both text faces (editor + composer)" },
  D292: { zh: "⌥⇧F：按词向后扩选；含 Alt 的组合按物理键且 Shift 不参与判定（M131 token 口径），故与 ⌥F 同 token——v0 未绑 ⌥F 的单词移动，见 openspec change emacs-keys-pack 的 shift-extend requirement「本版已知限制」；M447：编辑器与 composer 两处文本面共用同一绑定", en: "⌥⇧F: extend backwards by word; Alt combinations are matched by physical key and Shift takes no part in the decision (M131 token rules), so the token equals ⌥F's — v0 binds no ⌥F word motion, see the shift-extend requirement's \"known limits\" in the emacs-keys-pack change; M447: one binding serves both text faces (editor + composer)" },
  D293: { zh: "⌥⇧B：按词向前扩选；token 口径同 ⌥⇧F；M447：编辑器与 composer 两处文本面共用同一绑定", en: "⌥⇧B: extend forwards by word; token rules as with ⌥⇧F; M447: one binding serves both text faces (editor + composer)" },
  D294: { zh: "块级横滚容器焦点内的 ←（原手柄的 120px 步进）；when 保证文本编辑中的 ← 不受影响", en: "← inside a block-level horizontal scroller with focus (the original handle's 120px step); the `when` guard keeps ← in text editing unaffected" },
  D295: { zh: "容器焦点内的 →（原手柄口径）；表格与代码块容器同判据同行为", en: "→ inside a focused container (the original handle's rules); tables and code blocks share the same test and behaviour" },
  D296: { zh: "容器焦点内的 Home：横向滚回最左", en: "Home inside a focused container: scroll back to the far left" },
  D297: { zh: "容器焦点内的 End：横向滚到最右", en: "End inside a focused container: scroll to the far right" },
  D298: { zh: "容器焦点内的 Escape：无浮层时焦点交还编辑器（view.focus()），随后按键回到文本上下文；有可关闭浮层时按打开序只关闭最上层，hover 层关闭不移动焦点", en: "Escape inside a focused container: with no overlay open, hand focus back to the editor (view.focus()) and keys return to the text context; with a closable overlay open, close only the topmost layer in open order, and closing a hover layer does not move focus" },
  D299: { zh: "缩进光标 / 选区触及的列表行（TAB，Alex 点名）：操作对象是行不是项——选区触及的每一行行首加一层结构空白（项首行按上一同级项的内容列取步长；父项 marker 行也在选区内时改按父项移动后的内容列，父子同选整族保持层级；续行按所属项的内容列宽），未触及的行不缩进、不带子树；受影响的 ordered 组按最终结构重排源码编号（新建缩进子列表首项为 1，其余组保留对应旧组的 start、组内连续；未受影响的组与其它文本逐字节不动）。父项 marker 行未在选区内的首项（没有上一同级项）无操作；非列表行 / 代码块 / 表格内无操作（D4a）——命中即消费，焦点不跳出编辑器。接管了编辑器内 TAB 的原生焦点遍历，这是 D1a 知情接受的代价；焦点在浮层 / 搜索框的原生输入框里时本绑定不命中（editor 作用域），Tab 照旧走原生焦点遍历", en: "Indent the list lines touched by the cursor / selection (TAB, asked for by Alex): the object is a line, not an item — every line the selection touches gets one structural level of leading whitespace (an item's first line uses the previous sibling's content column as its target; when the parent item's marker line is also selected it uses the parent's content column after this move instead, so a parent and its children keep their nesting; a continuation line uses its item's content-column width); untouched lines are not indented and no subtree is carried along; affected ordered groups are renumbered against the final structure (a new nested sublist starts at 1, other groups keep their old group's start and stay consecutive; unaffected groups and other text stay byte-identical). No-op on a list's first item whose parent marker line is not selected (no previous sibling to nest under), on non-list lines and inside code blocks / tables (D4a) — a hit is consumed and focus never leaves the editor. This takes over TAB's native focus traversal inside the editor, the cost D1a knowingly accepted; with focus in a popover or a search box the binding doesn't fire (editor scope), so Tab keeps its native traversal" },
  D300: { zh: "凸排光标 / 选区触及的列表行（⇧TAB）：逐行删除该行行首已有的结构空白（项首行凸到最近祖先列表项所在层；父项 marker 行也在选区内时子项跟随父项本次的实际位移，父项无位移则子项不动，父子同选整族保持层级；续行删一层内容列宽；删除量不超过该行已有空白，不越过引用前缀的 `>` 与其分隔空格），未触及的行不凸排；受影响的 ordered 组按最终结构重排源码编号（并入祖先组时按祖先组 start 连续，旧组首项离开后由新首项承接组 start；未受影响的组与其它文本逐字节不动）。项已在顶层 / 非列表行 / 代码块内无操作（D3a/D4a）：文档逐字节不变、不进撤销栈", en: "Outdent the list lines touched by the cursor / selection (⇧TAB): remove each line's existing structural leading whitespace (an item's first line moves back to its nearest ancestor item's level; when the parent item's marker line is also selected the child follows the parent's actual shift this time — no shift means the child stays put, so a parent and its children keep their nesting; a continuation line loses one content-column width; never more than the line actually has, never across the quote prefix's `>` and its separating space); untouched lines are not outdented; affected ordered groups are renumbered against the final structure (joining an ancestor group continues from that group's start; when the old group's first item leaves, the new first item inherits the group start; unaffected groups and other text stay byte-identical). No-op when the item is already top-level, on non-list lines and inside code blocks (D3a/D4a): the document stays byte-identical and nothing enters the undo stack" },
  D301: { zh: "D3 裁决：⌘S 是唯一保存键；⌃S 解绑（预留给 isearch），不再触发保存", en: "D3 ruling: ⌘S is the only save key; ⌃S is unbound (reserved for isearch) and no longer triggers a save" },
  D302: { zh: "轨道 A 原样迁入（键位与作用域不变，迁移前挂在 window 上）；M144 起命令跟随光标/选区处的**链接**：外链经 Rust 交给系统浏览器，wikilink 走既有跳转链路——同一条命令，不再只管 wikilink；change add-image-reveal-and-cmd-enter-dec12 起光标停在已渲染的图片引用上时打开这张图的大图（链接先于图片：套在链接里的图片跟随外层链接）", en: "Carried over from track A unchanged (same keys, same scopes — it used to hang off window); since M144 the command follows the **link** at the cursor or in the selection: external links go through Rust to the system browser and wikilinks take the existing follow path — one command, no longer wikilink-only; since change add-image-reveal-and-cmd-enter-dec12, with the cursor on a rendered image reference it opens that image enlarged (links first: an image wrapped in a link follows the outer link)" },
  D303: { zh: "键位查看面板（M133）：mac 帮助惯例的简化形态——系统「帮助」菜单的 accelerator 实为 ⇧⌘?（Cmd-?），该键在本应用的原生菜单下会先被系统 Help 菜单截获，故取 ⌘/；Emacs 的 C-h b（describe-bindings）不可用——⌃H 已被后删字符占用", en: "The key-binding panel (M133): a simplified form of the mac help convention — the system Help menu's accelerator is really ⇧⌘? (Cmd-?), that key is intercepted by the system Help menu first under this app's native menu, hence ⌘/; Emacs's C-h b (describe-bindings) is unavailable because ⌃H is already taken by delete-backward" },
  D304: { zh: "文件内搜索（M139）：mac 惯例的查找键；取 global 而非 editor——焦点在文件树或已打开的搜索框里时同样要能开（已打开则把焦点移回输入框）。⌃F 已被 Emacs C-f（前移字符）占用，故沿用 ⌘ 系", en: "In-file search (M139): the mac convention for find; scope is global rather than editor so it also opens with focus in the file tree or in an already-open search box (when it is open, focus moves back to the input). ⌃F is taken by Emacs C-f (forward char), hence the ⌘ family" },
  D305: { zh: "轻量大纲（M148）：⌘⇧O 展开/收起 modeline 左段的标题路径浮层（M211 前它挂在已删除的标题区）。取 global 而非 editor——浮层打开时焦点在浮层里（不在 contentDOM 内），再按要能收起；空标题文档也要能走到提示。冲突已核（零冲突）：表内 ⌘⇧ 系只有 ⇧⌘Z（重做），原生菜单的 accelerator 集合里 ⌘⇧ 系也只有 ⇧⌘Z（muda predefined：Redo），macOS 的 Help 子菜单在 tauri 默认菜单里为空", en: "The lightweight outline (M148): ⌘⇧O opens/collapses the heading-path popover on the left of the modeline (before M211 it hung off the deleted heading bar). Scope is global rather than editor — with the popover open focus is in the popover (not inside contentDOM) and pressing again must close it; a document with no headings must still reach its notice. Conflicts checked (none): the only ⌘⇧ binding in the table is ⇧⌘Z (redo) and the only ⌘⇧ entry among the native menu accelerators is ⇧⌘Z (the muda predefined Redo); the macOS Help submenu is empty in tauri's default menu" },
  D306: { zh: "打开 vault 切换器（M163，change multi-vault-workspaces 的口径 13）：⌘O 是 mac 惯例的「打开」，而 vault 的打开与切换此前零键位，与 ADR 0006 的 Emacs keybinding PKM 定位不符。取 global 而非 editor——浮层打开时焦点在浮层里（不在 contentDOM 内），再按要能收起；未装载 vault 时无操作。冲突已核（零冲突，三条独立来源）：① 表内 ⌘O 无绑定（本文件即真源）；② 原生菜单 accelerator 集合里没有 ⌘O——tauri 2.11.5 的 `Menu::default()` 逐项来自 muda 0.19.3 `items/predefined.rs` 的 `accelerator()`（Copy ⌘C / Cut ⌘X / Paste ⌘V / Undo ⌘Z / Redo ⇧⌘Z / SelectAll ⌘A / Minimize ⌘M / Fullscreen ⌃⌘F / Hide ⌘H / HideOthers ⌥⌘H / CloseWindow ⌘W / Quit ⌘Q，见该文件 :301-342），File 子菜单在 macOS 上只有一项预置 Close（M149 已把它换成不带 accelerator 的自定义项）；③ macOS 不给任何系统菜单预置 ⌘O（「打开…」由应用自建，本应用不建）。浮层内的 ↑↓ / Enter / Esc 就地在浮层内消费、不进本表（理由同 M148 那条：同 token 已被 editor.cursor-up / cursor-down / editor.widget-escape 占用）", en: "Open the vault switcher (M163, rule 13 of the multi-vault-workspaces change): ⌘O is the mac convention for \"open\" and vaults had no keys at all before, which sat badly with the Emacs keybinding PKM positioning of ADR 0006. Scope is global rather than editor — with the popover open focus is in it (not inside contentDOM) and pressing again must close it; no-op when no vault is loaded. Conflicts checked (none, three independent sources): (1) no ⌘O binding in the table (this file is the source of truth); (2) the native menu accelerator set has no ⌘O — tauri 2.11.5's `Menu::default()` takes each item from muda 0.19.3's `items/predefined.rs` `accelerator()` (Copy ⌘C / Cut ⌘X / Paste ⌘V / Undo ⌘Z / Redo ⇧⌘Z / SelectAll ⌘A / Minimize ⌘M / Fullscreen ⌃⌘F / Hide ⌘H / HideOthers ⌥⌘H / CloseWindow ⌘W / Quit ⌘Q, see that file :301-342) and the File submenu carries only the predefined Close on macOS (M149 already replaced it with a custom item without an accelerator); (3) macOS presets no ⌘O (\"Open…\" is app-built and this app builds none). ↑↓ / Enter / Esc inside the popover are consumed there and are not in this table (same reason as M148: those tokens are taken by editor.cursor-up / cursor-down / editor.widget-escape)" },
  D307: { zh: "放大内容字号一档（×1.1 取整，钳 [12,32]）：mac / 浏览器惯例的放大键。**编辑器和 harness 面板一起变**（M627：一套字号设置，焦点无关——M378 的焦点路由已废止）。取 global 而非 editor——字号是应用运行期的显示口径（与 M180 的折行开关同族）。只改**文字**大小，不是整体界面缩放（MUST NOT 启用 Tauri 的 webview 缩放热键）", en: "Scale the content font size up one step (×1.1 rounded, clamped to [12,32]): the mac / browser convention for zoom in. **The editor and the harness pane change together** (M627: one font-size setting, independent of focus — M378's focus routing is superseded). Scope is global rather than editor — font size is a runtime display setting of the app (same family as M180's wrap toggle). It changes **text** size only, not overall UI zoom (MUST NOT enable Tauri's webview zoom hotkeys)" },
  D308: { zh: "同上，⌘⇧= 有两种事件形态（`event.key` 为 \"+\" 的 Shift 后字符形态、为 \"=\" + shiftKey 的未 Shift 字符形态），两者归一成同一 `Cmd-+`：浏览器对放大同时接受 ⌘= 与 ⌘+，两条绑定指向同一条命令。token 形态的记录见本组上方的注释", en: "Same as above: ⌘⇧= has two event shapes (the shifted-character shape with `event.key` \"+\" and the unshifted shape \"=\" + shiftKey), both normalizing to the same `Cmd-+`; browsers accept both ⌘= and ⌘+ for zoom in, so the two bindings point at one command. The token shapes are recorded in the comment above this group" },
  D309: { zh: "缩小内容字号一档（÷1.1 取整，钳 [12,32]）。**编辑器和 harness 面板一起变**（M627 一套字号，焦点无关）。token MUST 写 `Cmd--`（⌘− 的事件 token 形态），写 `Cmd-Minus` 会静默不命中——理由见本组上方的注释", en: "Scale the content font size down one step (÷1.1 rounded, clamped to [12,32]). **The editor and the harness pane change together** (M627 one font-size setting, independent of focus). The token MUST be `Cmd--` (the event token form of ⌘−); writing `Cmd-Minus` silently never fires — see the comment above this group" },
  D310: { zh: "回到**配置字号**（不是出厂 16px）：Emacs 的 `C-x C-0` 同义。**两个内容面同时回各自的基线**（M627：harness 面板回 --fs-ui 基线，缩放比 1）。运行期字号不落盘、不回写 config.json（D5 裁决）", en: "Back to the **configured** font size (not the factory 16px): same meaning as Emacs's `C-x C-0`. **Both text surfaces return to their own baseline at once** (M627: the harness pane returns to the --fs-ui baseline, zoom ratio 1). The runtime font size is not persisted and never writes back to config.json (D5 ruling)" },
  D311: { zh: "主题按 light → dark → eink 循环切到下一档（M237，D1/D2 裁决），切换即写回配置 `[ui] theme`（写失败降级为 toast，运行期主题不回滚）。取 global——焦点在左栏 / 搜索框 / 浮层里时同样要能切。冲突已核（零冲突，三条独立来源）：① 表内 ⌘⇧ 系只有 ⇧⌘Z（重做）与 ⇧⌘O（toc.toggle）两条，⌘⇧T 不在其中；② 原生菜单 accelerator 集合（muda 0.19.3 的 predefined，清单见文件头 M149 段）不含 ⌘⇧T；③ macOS 不预置 ⌘⇧T。可经 [keys] 重绑 / 解绑", en: "Cycle the theme light → dark → eink (M237, D1/D2 rulings); switching writes back the `[ui] theme` config (a failed write degrades to a toast and the runtime theme does not roll back). Scope is global — it must also work with focus in the left column, the search box or a popover. Conflicts checked (none, three independent sources): (1) the table's only ⌘⇧ bindings are ⇧⌘Z (redo) and ⇧⌘O (toc.toggle) and ⌘⇧T is not among them; (2) the native menu accelerator set (muda 0.19.3's predefined, list in the M149 section of the file header) has no ⌘⇧T; (3) macOS presets no ⌘⇧T. Can be rebound / unbound via [keys]" },
  D312: { zh: "关当前标签（dirty 时先确认）；取 global 而非 editor——焦点在文件树 / 搜索框 / 大纲浮层里时同样要能关。**这个键原本被原生菜单的预置 Close 项占着**（muda 给 CloseWindow 的 accelerator 就是 ⌘W，菜单键等价在 NSApplication 分发阶段截获，webview 的 keydown 收不到）：M149 在 src-tauri/src/lib.rs 按 M131 先例把 File / Window 两个子菜单的预置 Close 换成不带加速键的自定义项让出该键，见那边的函数注释。语义随之从「关窗」变为「关标签」（tower 2026-09-17 裁决），退出仍走 ⌘Q（有 dirty 守卫）与红灯", en: "Close the current tab (with a confirmation when dirty); scope is global rather than editor so it also works with focus in the file tree, the search box or the outline popover. **This key used to be held by the native menu's predefined Close item** (muda gives CloseWindow the ⌘W accelerator and a menu key equivalent is intercepted during NSApplication dispatch, so the webview keydown never sees it): following the M131 precedent, M149 replaced the predefined Close in the File and Window submenus with custom items carrying no accelerator and gave the key up — see the function comment in src-tauri/src/lib.rs. The meaning therefore changed from \"close window\" to \"close tab\" (tower ruling, 2026-09-17); quitting still goes through ⌘Q (with a dirty guard) and the red button" },
  D313: { zh: "循环切到下一个标签（末端回卷到第一个）；取 global——切标签是窗口级动作，不该依赖焦点在哪。冲突已核（零冲突）：tauri 默认菜单的 accelerator 集合里没有 ⌃⇥，macOS 的窗口循环键是 ⌘` 而非 ⌃⇥，表内亦无 ⌃ 系 Tab 绑定。", en: "Cycle to the next tab (wrapping from the end to the first); scope is global — switching tabs is a window-level action and shouldn't depend on focus. Conflicts checked (none): the tauri default menu's accelerator set has no ⌃⇥, the macOS window cycle key is ⌘` rather than ⌃⇥, and the table has no ⌃-family Tab binding." },
  D314: { zh: "循环切到上一个标签（首端回卷到最后一个），与 ⌃⇥ 成对；冲突核实同 ⌃⇥。", en: "Cycle to the previous tab (wrapping from the start to the last), paired with ⌃⇥; conflict checks as with ⌃⇥." },
  D315: { zh: "⌘} 循环切到下一个标签（末端回卷到第一个；少于 2 个标签时无操作——cycleTab 既有行为），与 ⌃⇥ 同指 tab.next，零新命令、零行为分叉（M242）。方向映射取 macOS 惯例（WebKit 快捷键文档的 Show next tab = ⇧⌘}，Safari / Firefox 同键）：⌘} 物理是 ⇧⌘]（US 布局上 } 必须按 Shift）。token 归一成 `Cmd-}`：表内只写 Shift 后的字符（`}` ∈ SHIFT_IMPLIED_KEYS）；WKWebView 对 ⌘⇧] 给的 `event.key` 是未 Shift 的字符（`key=\"]\"` + shiftKey），与 `key=\"}\"` 经 `SHIFTED_SYMBOLS` 归一到同一 token，表内只留一条绑定、不双写（真机探针与来源见 change fix-tab-cycle-shift-symbols-nov27）。取 global——切标签是窗口级动作。冲突已核（零冲突，三条独立来源）：① 表内无 `⌘}` / `⌘{`（本文件即真源），⌃⇥ 归一后是不同 token；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda predefined，清单见文件头 M149 段）不含 ⇧⌘] / ⇧⌘[；③ macOS 不预置这对键（窗口循环键是 ⌘`）", en: "⌘} cycles to the next tab (wrapping from the end to the first; no-op with fewer than 2 tabs — cycleTab's existing behaviour), pointing at the same tab.next as ⌃⇥, so no new command and no split behaviour (M242). The direction mapping follows the macOS convention (WebKit's shortcut docs list Show next tab = ⇧⌘}, as do Safari and Firefox): ⌘} is physically ⇧⌘] (on a US layout } needs Shift). The token normalizes to `Cmd-}`: the table writes only the shifted character (`}` ∈ SHIFT_IMPLIED_KEYS); WKWebView reports ⌘⇧] with the unshifted character (`key=\"}\"` vs `key=\"]\"` + shiftKey), and `SHIFTED_SYMBOLS` folds both into the same token — one binding, no duplicate (probe evidence in change fix-tab-cycle-shift-symbols-nov27). Scope is global — switching tabs is a window-level action. Conflicts checked (none, three independent sources): (1) no `⌘}` / `⌘{` in the table (this file is the source of truth) and ⌃⇥ normalizes to a different token; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of the file header) has neither ⇧⌘] nor ⇧⌘[; (3) macOS presets neither key (the window cycle key is ⌘`)" },
  D316: { zh: "⌘{ 循环切到上一个标签（首端回卷到最后一个；少于 2 个标签时无操作——cycleTab 既有行为），与 ⌃⇧⇥ 同指 tab.prev，零新命令（M242）。方向映射取 macOS 惯例（WebKit 快捷键文档的 Show previous tab = ⇧⌘{）：⌘{ 物理是 ⇧⌘[（US 布局上 { 必须按 Shift）。token 归一成 `Cmd-{`：表内只写 Shift 后的字符（`{` ∈ SHIFT_IMPLIED_KEYS）；WKWebView 对 ⌘⇧[ 给的 `event.key` 是未 Shift 的字符（`key=\"[\"` + shiftKey），与 `key=\"{\"` 经 `SHIFTED_SYMBOLS` 归一到同一 token，表内只留一条绑定、不双写（真机探针与来源见 change fix-tab-cycle-shift-symbols-nov27）。取 global——切标签是窗口级动作。冲突已核（零冲突，三条独立来源）：① 表内无 `⌘{` / `⌘}`（本文件即真源），⌃⇧⇥ 归一后是不同 token；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda predefined，清单见文件头 M149 段）不含 ⇧⌘[ / ⇧⌘]；③ macOS 不预置这对键（窗口循环键是 ⌘`）", en: "⌘{ cycles to the previous tab (wrapping from the start to the last; no-op with fewer than 2 tabs — cycleTab's existing behaviour), pointing at the same tab.prev as ⌃⇧⇥, so no new command (M242). The direction mapping follows the macOS convention (WebKit's shortcut docs list Show previous tab = ⇧⌘{): ⌘{ is physically ⇧⌘[ (on a US layout { needs Shift). The token normalizes to `Cmd-{`: the table writes only the shifted character (`{` ∈ SHIFT_IMPLIED_KEYS); WKWebView reports ⌘⇧[ with the unshifted character (`key=\"{\"` vs `key=\"[\"` + shiftKey), and `SHIFTED_SYMBOLS` folds both into the same token — one binding, no duplicate (probe evidence in change fix-tab-cycle-shift-symbols-nov27). Scope is global — switching tabs is a window-level action. Conflicts checked (none, three independent sources): (1) no `⌘{` / `⌘}` in the table (this file is the source of truth) and ⌃⇧⇥ normalizes to a different token; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of the file header) has neither ⇧⌘[ nor ⇧⌘]; (3) macOS presets neither key (the window cycle key is ⌘`)" },

  // -------------------------------------------------------------------------
  // 语言切换入口（D318）
  // -------------------------------------------------------------------------
  D318: {
    zh: "界面语言在 en / zh 之间切换（M282，change ui-language-i18n 的 D1/D3 裁决）：切换即写回配置 `[ui] language`（写失败降级为 toast，运行期语言不回滚），并重写全部长驻 chrome 与预览装饰。取 global——焦点在左栏 / 搜索框 / 浮层里时同样要能切。冲突已核（零冲突，三条独立来源）：① 表内——本文件即真源，⌘⇧ 系现有 Cmd-Shift-z（重做）/ Cmd-Shift-o（toc.toggle）/ Cmd-Shift-T（主题循环）三条，⌘⇧L 不在其中；② 原生菜单 accelerator 集合（tauri 的 `Menu::default()` 逐项来自 muda 的 `items/predefined.rs`，清单见文件头 M149 段）不含 ⌘⇧L；③ macOS 系统级不占用 ⌘⇧L。可经 [keys] 重绑 / 解绑",
    en: "Switches the UI language between en and zh (M282, D1/D3 rulings of the ui-language-i18n change): switching writes back the `[ui] language` config (a failed write degrades to a toast and the runtime language does not roll back) and rewrites every long-lived chrome label and preview decoration. Scope is global — it must also work with focus in the left column, the search box or a popover. Conflicts checked (none, three independent sources): (1) the table's ⌘⇧ bindings are ⇧⌘Z (redo) / ⇧⌘O (toc.toggle) / ⌘⇧T (theme cycle) and ⌘⇧L is not among them; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of the file header) has no ⌘⇧L; (3) macOS reserves no ⌘⇧L. Can be rebound / unbound via [keys]",
  },
  D319: {
    zh: "语言已切换，但写入配置失败，重启后将回到配置文件里的语言（{reason}）",
    en: "Language switched, but saving the config failed; after a restart it falls back to the language in the config file ({reason})",
  },
  D320: {
    zh: "用户配置重绑（~/.config/lumir 的 keys 表）：{key} → {command}",
    en: "Rebound by user config (~/.config/lumir, the keys table): {key} → {command}",
  },
  // D321：**消费者是 Rust 侧**（`src-tauri/src/commands.rs` 的 `picker_title`），前端不取值——
  // 原生目录选择器由 OS 绘制，跑在 webview 之外的 Rust 进程里，前端拿不到也改不了。这是全仓
  // 唯一一处 Rust 持有可见文案的地方（有意的第二处落点，不是漏迁移）：deck 的 D321 是它的
  // 评审面，Rust 的 `En` 分支与这里的 en 列逐字一致。
  D321: {
    zh: "选择 vault 目录",
    en: "Choose a vault folder",
  },
  // D322：标签右键菜单的定位项（M300，change tab-reveal-in-tree）。中文列是 Alex 2026-10-01
  // 的需求原话（逐字保留），不是 D128「在 Finder 中显示」——那一条的对象是系统文件管理器，
  // 这一条是应用内的左栏文件树。**上屏列锁定 en**（Alex 2026-10-01 裁决：菜单内语言统一，
  // 与 D149–D151 三条关闭项同一条口径）：无论界面语言都取 English 列，中文列只作沿革备查的
  // 措辞——`zh` 界面下菜单因此整条是英文（MUST NOT 回落到中文列）。
  D322: {
    zh: "在左栏中定位到此文件",
    en: "Reveal in File Tree",
    lock: "en",
  },

  // -------------------------------------------------------------------------
  // Harness 对话面板（D326–D348，M303，change add-harness-probe）
  // 文案随能力走：全部消费点在 src/harness-panel.ts（面板 DOM 与 chip / 批准闸 / 压缩标记）
  // 与 src/keys.ts（toggle 命令的来由 D345 只留 docKey 引用）。
  // D326（toggle 钮可见文本「对话 / Chat」）于 M370 退场：钮面改原型同款火花 SVG 图标
  // （编号停用、不复用，deck 沿革记于 文案-Copy.md）——悬停提示与读屏名仍走 D327。
  // -------------------------------------------------------------------------
  D327: {
    zh: "Harness 面板",
    en: "Harness pane",
  },
  D328: {
    zh: "问点什么…（Enter 发送，⇧Enter 换行）",
    en: "Ask something… (Enter to send, ⇧Enter for newline)",
  },
  D329: {
    zh: "发送",
    en: "Send",
  },
  D330: {
    zh: "新会话",
    en: "New session",
  },
  D332: {
    zh: "{path} · 视口 {from}–{to} 行",
    en: "{path} · viewport lines {from}–{to}",
  },
  D333: {
    zh: "未打开文件",
    en: "No file open",
  },
  // ctx 读数（composer 控制行，M347）：读数不是措辞，两列同形。
  // M347 改形（编号沿用）：读数随用量条迁入 composer 控制行（模型 chip 之后、发送钮之前），
  // 收缩为 ctx% 单读数；cache% 在头部栏（M346/HP1）退场后已无消费点，模板同列移除。
  // M370 改形（编号沿用，Alex 2026-10-07 原话「ctx: XX% 改为 XX% • YY%」）：双裸读数
  // 「{ctx}% · {cache}%」（分隔符小圆点 U+00B7 与 modeline 同款——Alex 过目基线候选后的复裁决
  // 「基线截图里的圆点很大，我希望是小圆点，类似 modeline 的那种」，原话写作 • 以复裁决为准）
  // ——ctx = 上下文窗口使用率、cache = **本逻辑会话累计**缓存命中率（M443 改口径：主读数
  // 取 `cache_pct_session`，单回合值降为气泡辅值——一次大块新增不再让控制行读数跳崖）；
  // 「ctx 」前缀随原话一并去掉。cache 缺失（旧事件 / 桩）时回落单读数「{ctx}%」
  // （数据驱动形态，不另起模板）。
  D334: {
    zh: "{ctx}% · {cache}%",
    en: "{ctx}% · {cache}%",
  },
  // ctx 警示浮层（M347 改形、M370 再改形，编号沿用）：常驻警示条 → ⓘ 钮按需气泡（Alex
  // 2026-10-06 裁决「（常驻句）一直显示在那里很抢注意力」）→ ⓘ 钮移除、改越线时 hover
  // 读数才浮出（Alex 2026-10-07 裁决）；内容不变——越过警示阈值（[harness].warn_ctx_pct，
  // 缺省 85）时如实说后果（自动压缩），不提供「清理」动作（design §11）。
  // M378 起它是 hover 泡的追加行：含义句在前（D395 / D465），越线时本句追加在最后。
  // M533 两处改准（Alex 2026-10-16 原话「如果 ≥85 使用率，提示下一轮对话将自动压缩」，
  // tower 同日裁决）：尾句换为「下一轮对话将自动压缩」（「继续对话将自动压缩续聊」退场）；
  // 句首的「上下文已用 {ctx}%」整段去掉——usage 行（D463 / D464 / D395）刚显示过同一个
  // 百分比，紧跟着重复一遍正是本 mission 要消的冗余。{warn} 保留（阈值是用户可行动的信息）。
  D335: {
    zh: "越过 {warn}% 警示线——下一轮对话将自动压缩",
    en: "Context usage is past the {warn}% warning line — the next turn will be auto-compacted",
  },
  D336: {
    zh: "采纳",
    en: "Approve",
  },
  D337: {
    zh: "拒绝",
    en: "Reject",
  },
  D338: {
    zh: "拒绝原因（可选，会随拒绝回给 Agent）",
    en: "Reason for rejection (optional, sent back to the agent with the rejection)",
  },
  // 批准卡问句（M406 收敛单行生命周期，原型 harness-tool-card-merge）：工具名不再进问句
  // ——卡挂在工具行下方，行里的工具名徽章已承担身份；问句只说动作。D339 = vault_patch、
  // D340 = cli_run、D412 = vault_create；其它工具回落 D415。副句只剩写类 D413
  //（命令类 D414 随 M540 删除，命令类卡片因此无副句）。
  D339: {
    zh: "要修改这个文件吗？",
    en: "Modify this file?",
  },
  D340: {
    zh: "要运行这条命令吗？",
    en: "Run this command?",
  },
  D341: {
    zh: "会话已自动压缩（上下文触顶）——以下为摘要，完整历史仍在本地留存",
    en: "Conversation auto-compacted (context limit hit) — summary below; the full history is kept locally",
  },
  D342: {
    zh: "压缩摘要",
    en: "Compaction summary",
  },
  D343: {
    zh: "调用工具：{name}",
    en: "Calling tool: {name}",
  },
  D344: {
    zh: "工具 {name}：{summary}",
    en: "Tool {name}: {summary}",
  },
  D345: {
    zh: "在旁侧 pane 打开 / 收起 harness（M303 唤起/收起面板；M346/HP1 语义改 pane 化，change move-harness-to-pane-chat-frame）：无第二 pane 时自动分栏（默认宽度比 harness:文档 = 1:1），已有第二 doc pane 时其标签并入另一 pane 后换位；再按收起、标签不丢。语义取「A = Agent」，⌘ 系归 mac 惯例。取 global——焦点在左栏 / 搜索框 / 浮层里时同样要能打开；面板打开时焦点在面板的输入框里（不在 contentDOM 内），再按要能收起。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌘⇧ 系现有 Cmd-Shift-z（重做）/ Cmd-Shift-o（toc.toggle）/ Cmd-Shift-T（view.theme-cycle）/ Cmd-Shift-L（view.language-cycle）四条，⌘⇧A 不在其中；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda 的 items/predefined.rs，清单见 keys.ts 文件头 M149 段）不含 ⌘⇧A；③ macOS 系统级不预置 ⌘⇧A（Finder 的「应用程序」快捷键只在 Finder 窗口作用域）。可经 [keys] 重绑 / 解绑",
    en: "Open / collapse the Harness pane (M303 opened/collapsed the panel; M346/HP1 changed the semantics to the pane model, change move-harness-to-pane-chat-frame): with no second pane it splits automatically (default width ratio harness:document = 1:1); with a second document pane that pane's tabs merge into the other pane before the swap; pressing again collapses it without losing tabs. The letter means A = Agent, and the ⌘ family follows mac conventions. Scope is global — it must also work with focus in the left column, the search box or a popover; with the pane open focus is in its input (not inside contentDOM) and pressing again must close it. Conflicts checked (none, three independent sources): (1) the table's ⌘⇧ bindings are ⇧⌘Z (redo) / ⇧⌘O (toc.toggle) / ⇧⌘T (view.theme-cycle) / ⇧⌘L (view.language-cycle) and ⌘⇧A is not among them (keys.ts is the source of truth); (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's items/predefined.rs, list in the M149 section of the keys.ts header) has no ⌘⇧A; (3) macOS presets no ⌘⇧A (Finder's Applications-folder shortcut is scoped to Finder windows). Can be rebound / unbound via [keys]",
  },
  // D346 的 Harness 空态长提示已随 change refine-pane-tips-session-focus-dec06 删除
  //（空态改为两条紧凑 tips），编号不复用。
  D347: {
    zh: "发送失败：{reason}",
    en: "Send failed: {reason}",
  },
  D348: {
    zh: "错误：{message}",
    en: "Error: {message}",
  },

  // -------------------------------------------------------------------------
  // pane 命令族的三条键位来由（D365–D367，M319，change pane-system-split-view 分组 6.1）
  // 全部是 `src/keys.ts` 键位表的逐条 doc（消费者 = 键位面板 `src/bindings-panel.ts` 的
  // doc 列）。命令本体 M316 已进表；本批把三条从默认不绑键清单移到默认绑定表。
  // 键位占用的三条来源核对逐条写在正文里（表即文档，keys.ts 不再另抄一份）。
  // -------------------------------------------------------------------------
  D365: {
    zh: "在活跃 pane 旁侧新开一个空 pane 并把焦点交给它（已达上限二时为无操作）。键位取 ⌥S：⌥ 系单段沿用 Emacs 的 Alt 前缀惯例（表内 Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG 同族），语义 S = Split。取 global——pane 是窗口级对象，焦点在左栏 / 搜索框 / 浮层里时同样要能分栏（同 tab.* / view.* 一族理由）。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌥ 系现占用 Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG / Alt-Backspace，⌥S 零占用；② 原生菜单 accelerator——tauri 的 Menu::default() 逐项来自 muda 的 items/predefined.rs，其中唯一的 ⌥ 系预置是 HideOthers=⌥⌘H，自建项里唯一带 accelerator 的是 CmdOrCtrl+Q（src-tauri/src/lib.rs），均不含 ⌥S；③ macOS 系统级不预置裸 ⌥ 字母（Option 系预置都是 ⌥⌘ 组合）。（M319，Alex 节点 1 落槌 split=⌥S）",
    en: "Opens a new empty pane beside the active pane and gives it focus (no-op once the two-pane limit is reached). The key is ⌥S: single-segment ⌥ follows the Alt-prefix convention of Emacs (the Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG family in this table) and the letter means S = Split. Scope is global — a pane is a window-level object, so splitting must also work with focus in the left column, the search box or a popover (same reason as the tab.* / view.* family). Conflicts checked (none, three independent sources): (1) the table (keys.ts is the source of truth) already uses Alt-KeyV / Alt-KeyD / Alt-KeyB / Alt-KeyF / Alt-KeyG / Alt-Backspace in the ⌥ family, so ⌥S is free; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's items/predefined.rs; its only ⌥-family preset is HideOthers = ⌥⌘H and the only self-built item with an accelerator is CmdOrCtrl+Q in src-tauri/src/lib.rs) has no ⌥S; (3) macOS presets no bare ⌥ letter (Option-family presets are all ⌥⌘ combos). (M319; node-1 ruling split = ⌥S)",
  },
  D366: {
    zh: "把活跃 pane 切到另一个 pane（单 pane 时为无操作）。键位取 ⌥O：⌥ 系单段同 ⌥S 一族，语义 O = Other。取 global——同 ⌥S（pane 是窗口级对象）。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌥O 零占用；② 原生菜单 accelerator——muda predefined 清单里唯一的 ⌥ 系预置是 ⌥⌘H，自建项只有 CmdOrCtrl+Q，均不含 ⌥O；③ macOS 系统级不预置裸 ⌥ 字母。（M319，Alex 节点 1 落槌 other=⌥O）",
    en: "Switches the active pane to the other pane (no-op with a single pane). The key is ⌥O: single-segment ⌥ as with ⌥S, and the letter means O = Other. Scope is global, same as ⌥S (a pane is a window-level object). Conflicts checked (none, three independent sources): (1) the table (keys.ts is the source of truth) does not use ⌥O; (2) the muda predefined list's only ⌥-family preset is ⌥⌘H and the only self-built accelerator is CmdOrCtrl+Q, so the native menu set has no ⌥O; (3) macOS presets no bare ⌥ letter. (M319; node-1 ruling other = ⌥O)",
  },
  D367: {
    zh: "收起活跃 pane，把它的全部标签按序并入另一 pane（各带撤销史 / 选区 / 滚动状态；单 pane 时为无操作）。键位取 ⌥W：⌥ 系单段同 ⌥S 一族，语义 W = Window（收掉当前窗格）。取 global——同 ⌥S（pane 是窗口级对象）。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌥W 零占用（注意：⌘W 已归 tab.close，⌥W 是不同 token，互不干扰）；② 原生菜单 accelerator——muda predefined 的 CloseWindow 用 ⌘W（M149 已把它换成不带 accelerator 的自定义项），唯一 ⌥ 系预置是 ⌥⌘H，均不含 ⌥W；③ macOS 系统级不预置裸 ⌥ 字母。（M319，Alex 节点 1 落槌 close=⌥W）",
    en: "Collapses the active pane and merges all of its tabs, in order, into the other pane (each keeping its undo history / selection / scroll state; no-op with a single pane). The key is ⌥W: single-segment ⌥ as with ⌥S, and the letter means W = Window (collapse this window's pane). Scope is global, same as ⌥S (a pane is a window-level object). Conflicts checked (none, three independent sources): (1) the table (keys.ts is the source of truth) does not use ⌥W (note ⌘W is already tab.close — a different token, no interference); (2) in muda's predefined list CloseWindow uses ⌘W (M149 replaced it with a custom item without an accelerator) and the only ⌥-family preset is ⌥⌘H, so the native menu set has no ⌥W; (3) macOS presets no bare ⌥ letter. (M319; node-1 ruling close = ⌥W)",
  },
  // 分隔条的读屏名（M319，change pane-system-split-view 分组 6.2 的零视觉影响部分）。
  // 消费者是装配层 `src/main.ts` 的 `SPLITTER_LABEL`（`createPaneHandle` 建元素时写、
  // `onRelabel` 重写）。与已退场的阅读栏手柄读屏名是两条不同的东西。
  D368: {
    zh: "分隔条——拖拽调整左右两个 pane 的宽度",
    en: "Divider — drag to resize the two panes",
  },
  // 块级横滚容器的焦点入口键位（D461，M474）。`src/keys.ts` 键位表的逐条 doc
  //（消费者 = 键位面板 `src/bindings-panel.ts` 的 doc 列）。
  D461: {
    zh: "把焦点交给光标所在块的块级横滚容器（表格与围栏 / 缩进代码块共用同一个容器 class；caret 不在块内、或该块没有容器（代码块折行档）时无操作）。键位取 ⌃⌥S：S = Scroll，语义就是「进那块横向滚动区」。⌃ 系归 Emacs 惯例，而 ⌃⌥ 单段是表内既有形态——这一族现只有 Ctrl-Alt-Minus（重做，Emacs 的 C-M-_），⌃⌥S 零占用。作用域 editor（由命令面派生）：命令要读 caret 才知道是哪一块，前提正是编辑器持焦。不带 when：本键在文本编辑里没有原生含义，不存在「同一物理键在不同焦点下语义不同」的情形（这也是它不进 WIDGET_COMMAND_IDS 的原因——那一组的每条都要求带 when，见 tests/unit/keys.test.ts 的对账）。冲突已核（零冲突，三条独立来源）：① 表内——src/keys.ts 即真源，⌃⌥ 系现只有 Ctrl-Alt-Minus，Ctrl-Alt-KeyS 零占用；② 原生菜单 accelerator——muda 0.19.3 的 items/predefined.rs 的 accelerator() 清单（Copy ⌘C / Cut ⌘X / Paste ⌘V / Undo ⌘Z / Redo ⇧⌘Z / SelectAll ⌘A / Minimize ⌘M / Fullscreen ⌃⌘F / Hide ⌘H / HideOthers ⌥⌘H / CloseWindow ⌘W / Quit ⌘Q）里没有 ⌃⌥ 系，自建项里唯一带 accelerator 的是 CmdOrCtrl+Q（src-tauri/src/lib.rs）；③ macOS 系统级——本机 defaults export com.apple.symbolichotkeys 的 20 条 enabled 项里没有一条的修饰位是 ⌃⌥（在用的是 ⌘ / ⌘⇧ / ⌘⌥ / ⌃ / ⌃⇧ / ⌥ 的单用与组合；⌃ 系是 ⌃←/→ 切桌面与 ⌃↑/↓ Mission Control 这类方向键预置），也没有一条的主键是 S（2026-10-12 实测）。token 形态含 Alt ⇒ 按物理键 KeyboardEvent.code 判定，表内 MUST 写 Ctrl-Alt-KeyS（写字符形态永不命中，同 M195 / M277 / M319 的坑）。它恢复的是 M239 把 Tab 判给列表缩进后丢掉的能力：容器再无入口 ⇒ M132 收编的五条滚动键（← / → / Home / End / Escape）无从触发；本键把入口接回来，实现见 src/preview/livePreview.ts 的 focusBlockScroll。（M474，tower 2026-10-12 裁决取 backlog「块级横滚容器失去焦点入口」候选①）",
    en: "Gives focus to the block-level horizontal scroll container of the block the caret is in (tables and fenced / indented code blocks share one container class; no-op when the caret is not in such a block or the block has no container, i.e. the code-block-wrapping mode). The key is ⌃⌥S: S = Scroll, and the meaning is literally \"enter that horizontal scroll area\". The ⌃ family follows Emacs convention, and a single-segment ⌃⌥ is an existing form in this table — that family currently holds only Ctrl-Alt-Minus (redo, Emacs's C-M-_), so ⌃⌥S is free. Scope is editor (derived from the command group): the command must read the caret to know which block, which presupposes an editor-focused context. No `when` guard: this key has no native meaning while editing text, so there is no \"same physical key, different meaning under different focus\" case (which is also why it is not in WIDGET_COMMAND_IDS — every member of that group must carry `when`, checked by tests/unit/keys.test.ts). Conflicts checked (none, three independent sources): (1) the table (src/keys.ts is the source of truth) uses only Ctrl-Alt-Minus in the ⌃⌥ family, so Ctrl-Alt-KeyS is free; (2) the native menu accelerator set (muda 0.19.3's items/predefined.rs accelerator(): Copy ⌘C / Cut ⌘X / Paste ⌘V / Undo ⌘Z / Redo ⇧⌘Z / SelectAll ⌘A / Minimize ⌘M / Fullscreen ⌃⌘F / Hide ⌘H / HideOthers ⌥⌘H / CloseWindow ⌘W / Quit ⌘Q) has no ⌃⌥ combination, and the only self-built accelerator is CmdOrCtrl+Q (src-tauri/src/lib.rs); (3) macOS system level — none of the 20 enabled entries in this machine's `defaults export com.apple.symbolichotkeys` has ⌃⌥ in its modifiers (the ones in use are single or combined ⌘ / ⌘⇧ / ⌘⌥ / ⌃ / ⌃⇧ / ⌥, with the ⌃ family being arrow-key presets such as ⌃←/→ to switch desktops and ⌃↑/↓ for Mission Control), and none of them is bound to S (measured 2026-10-12). Because the token contains Alt it is matched by physical key (KeyboardEvent.code), so the table MUST write Ctrl-Alt-KeyS (a character form never fires — the same trap as M195 / M277 / M319). It restores the capability lost when M239 gave Tab to list indentation: with no way in, the five scroll keys M132 had folded into the table (← / → / Home / End / Escape) could not be triggered at all; this key brings the entry back, implemented in src/preview/livePreview.ts's focusBlockScroll. (M474; tower ruling of 2026-10-12 taking candidate (1) of the backlog item \"block-level scroller lost its focus entry\")",
  },
  // -------------------------------------------------------------------------
  // Harness 摘录引用卡片（D370–D374，M343，change add-harness-quote-cards）：
  // 混排 composer、卡片、浮动钮与失锚告知的全部可见文案。卡片出处行（文档名 · 标题）是
  // 数据驱动的读数（同 D334 口径），不进编号。消费者：src/harness-panel.ts（composer 卡片 ×
  // 钮 D371、transcript 卡片跳回读屏名 D374、chip 仅路径形态 D373）与 M344（QC3：浮动钮
  // D370、失锚 toast D372——失锚降级链与跳回高亮是 QC3 的实现面）。
  // -------------------------------------------------------------------------
  D370: {
    zh: "摘录到对话",
    en: "Quote to chat",
  },
  D371: {
    zh: "移除摘录",
    en: "Remove quote",
  },
  D372: {
    zh: "该摘录已失锚：原文已不在文档中",
    en: "This quote is no longer anchored: the text is gone from the document",
  },
  D373: {
    zh: "{path}",
    en: "{path}",
  },
  D374: {
    zh: "跳回原文位置",
    en: "Jump back to the source",
  },
  // D1615 / D1616（change disable-external-quote-jan01）：vault 外只读会话上的摘录浮动钮禁用态——
  // 悬停提示（title）与读屏名（aria-label，以可见文字 D370 开头）。消费点 src/quote-gesture.ts。
  D1615: {
    zh: "vault 外的只读文件不能摘录到对话",
    en: "Read-only files outside the vault can't be quoted to chat",
  },
  D1616: {
    zh: "摘录到对话（vault 外的只读文件不能摘录）",
    en: "Quote to chat (read-only files outside the vault can't be quoted)",
  },
  // 标题栏 harness 段读屏名（D375，M346/HP1，change move-harness-to-pane-chat-frame）：
  // 段 = 标题栏里 harness pane 的段（会话名下拉 + 新建会话钮），与编辑器 pane 的标签段
  // 同构；role=group 需要一句可读身份。消费者 src/harness-panel.ts 的 .lumir-hp-seg
  //（建元素时写、onRelabel 重写）。「新会话」钮与未命名会话的缺省名复用 D330（同一语义
  // 一条串，不另起编号）。
  D375: {
    zh: "对话会话",
    en: "Chat session",
  },

  // -------------------------------------------------------------------------
  // composer 控制行 + 复制 + 进度（D376–D382，M347）：模型 chip / ctx 读数（D334 改形）/
  // ⓘ 气泡（D335 改形）/ 发送钮两态 / 消息复制 / 不定态进度条阶段指示的全部新可见文案。
  // 消费点全部在 src/harness-panel.ts；D98（当前）复用为 provider 浮层的当前项标记。
  // -------------------------------------------------------------------------
  // 模型 chip 悬停提示 / 读屏名：可见文本是 provider 名本身（配置值即读数、不译文，
  // 同 D122 / D334 口径）；控制行空间紧（原型实测约 346px），chip 一律 ellipsis。
  D376: {
    zh: "模型：{model}（点击切换）",
    en: "Model: {model} (click to switch)",
  },
  // 发送钮处理中态（两态的另一档；空闲档 = D329）。停止点击走停止钩子（M347 定义前端
  // 钩子与状态机；M348 已接通 Rust abort）；连点幂等（stopping 子态挡第二次）。
  D378: {
    zh: "停止",
    en: "Stop",
  },
  // 消息复制钮读屏名：复制源 = Markdown 源文本（agent = 模型原始输出、用户 = 发送前
  // 原始输入），非渲染后 HTML。
  D379: {
    zh: "复制消息",
    en: "Copy message",
  },
  // 复制成功就地反馈：钮面短暂替换、约 1.5s 消退（不经 toast 系统——✓ 前缀因此写在串内，
  // ok 族 tone 与 D137 / D154 同口径）。
  D380: {
    zh: "✓ 已复制",
    en: "✓ Copied",
  },
  // 不定态进度条的阶段指示行两档（处理中态才与进度条同现同隐）。
  D381: {
    zh: "等待响应…",
    en: "Waiting for a response…",
  },
  D382: {
    zh: "正在生成回复…",
    en: "Generating a reply…",
  },
  // 停止中阶段行（D400，M374）：发送钮停止态点击后、后端终态事件到达前的相位。后端
  // 在途停止的收口要穿过 SSE 读循环 / 工具循环的检查点（亚秒级，M374 起读循环小步
  // 轮询），这段窗口里状态行第一时间换本句——停止反馈的即时性由前端这半承担，不再
  // 停在「等待响应 / 正在生成回复」的误读上（Alex 2026-10-07「点停止后状态依然是
  // waiting for response」）。消费点 src/harness-panel.ts 的 applyStage。
  D400: {
    zh: "正在停止…",
    en: "Stopping…",
  },

  // -------------------------------------------------------------------------
  // 轮次中断标注（D383，M348，change move-harness-to-pane-chat-frame design §5）：
  // 用户点击发送钮停止态 = 停止本轮（harness_abort）；中断语义是「不再继续」，
  // 已流式产出保留在 transcript 并挂本徽标。消费点 src/harness-panel.ts 的两条渲染路径
  // （aborted 事件实时收口 / 快照恢复 status="stopped" 的留存消息）共用。
  // -------------------------------------------------------------------------
  D383: {
    zh: "已停止",
    en: "Stopped",
  },

  // -------------------------------------------------------------------------
  // 轮次中断错误码（D384，M348）：harness_abort 在无非在途轮次时返回（竞态——轮次刚好
  // 结束的瞬间点击停止；终态事件随后就到，前端按「等事件」降级收口）。
  // -------------------------------------------------------------------------
  D384: {
    zh: "当前没有正在进行的对话轮次",
    en: "No conversation turn is in progress",
  },

  // -------------------------------------------------------------------------
  // 消息 meta 行（D385–D386，M351，change harness-pane-visual-fidelity）：transcript
  // 每条用户 / agent 消息顶部的「角色 · 相对时间」行（原型 .who/.when 还原）的角色名。
  // 相对时间档不新增编号：「刚刚」复用 D100.1（同一语义单一真源），其余档经
  // `formatRelative`（Intl.RelativeTimeFormat narrow 式，src/copy.ts）产出——与 vault 切换器的
  // D100 族同一机制。live 消息前端在上屏时打戳、30s 低频刷新与 relabel 同出口重算；快照恢复
  // 消费后端 PanelMessage.ts（M353，UNIX 秒）——缺 ts / ts=0 的旧快照 → when 不显示（不伪造读数）。
  // -------------------------------------------------------------------------
  D385: {
    zh: "你",
    en: "You",
  },
  D386: {
    zh: "Agent",
    en: "Agent",
  },
  // 工具清单折叠摘要（D387，M351，change harness-pane-visual-fidelity design §2.4/§3.3）：
  // 轮次结束后 ≥2 行的工具清单折叠为一行摘要钮（点击展开回看全部步骤行）。{count} =
  // 本伦工具调用次数。原型屏 6 形态（「4 个工具调用 · 全部完成」）。
  D387: {
    zh: "{count} 个工具调用 · 全部完成",
    en: "{count} tool calls · all done",
  },

  // -------------------------------------------------------------------------
  // 思考块 + 思考程度 chip（D388–D392，M363，change add-harness-thinking-display-and-effort
  // 的面板半边；档位与事件契约 = M362 的 core 半边）：transcript 思考块折叠行（含时长
  // {sec} 占位）、composer 控制行思考 chip 的三句（面文本 / 支持态悬停读屏名 / 不支持态
  // 悬停说明——Alex 2026-10-06 裁决点 2 原句）与思考浮层读屏名。档位名 Low / High / Max
  // 是专有名词（Alex 裁决：zh/en 均英文原文），作为数据读数上屏，不进编号（同 provider 名 /
  // D386 口径）。消费点全部在 src/harness-panel.ts；reasoning_chunk 事件与
  // harness_set_thinking_effort 封装在 src/ipc.ts。
  // -------------------------------------------------------------------------
  // 思考块折叠行：chevron + 单行「思考过程 · N 秒」（原型屏 9 形态合同）。{sec} = 块首
  //  chunk 到末 chunk 的墙钟差（秒，前端计时、轮次结束定格）——时长是数据读数，模板整串
  // 走表（zh / en 两串不同模板，不走上屏列锁定）。展开态无新文案：正文是模型思考原文。
  // 本条只服务 live 路径（有真实计时）；**恢复路径**取无时长变体 D468（见文件末条）。
  D388: {
    zh: "思考过程 · {sec} 秒",
    en: "Thinking · {sec}s",
  },
  // 思考 chip 支持态的悬停提示 / 读屏名（可见文本 = D391 面文本，读数同 D376 口径——
  //  chip = 人侧可见面，悬停看完整串）。
  D389: {
    zh: "思考程度：{level}（点击切换）",
    en: "Thinking effort: {level} (click to switch)",
  },
  // 当前 provider + model 不支持思考程度调节时的悬停说明（supported=false，快照
  //  thinking 字段下发）：chip 置灰禁用，本句是它的可读出口（Alex 2026-10-06 裁决点 2
  //  原句：「当前 provider 不支持程度调节时 chip 置灰禁用，hover 给一句」）。
  D390: {
    zh: "当前模型不支持思考程度调节",
    en: "The current model does not support thinking effort adjustment",
  },
  // 思考 chip 面文本（控制行位置 = 模型 chip 后、ctx 读数前）：{level} = 档位读数
  // （low/high/max → 上屏 Low/High/Max）。zh 面文本用全角冒号，与 D376「模型：」同口径。
  D391: {
    zh: "思考：{level}",
    en: "Thinking: {level}",
  },
  // 思考浮层读屏名（role=menu 的 aria-label）：浮层本体三个裸档位无释义（Alex 裁决），
  // 无可见标题行——与模型 provider 浮层同构（裸列表、当前项带勾选），可读名走本句。
  // M373 起复用为合并浮层 effort 段的段标签（同一语义一条串）。
  D392: {
    zh: "思考程度",
    en: "Thinking effort",
  },

  // -------------------------------------------------------------------------
  // 合并模型选择器（D393–D398，M373，harness-selector-merge；裁决 = Alex 2026-10-07
  // 八条原话）：双 chip（模型 + 思考）合并为一个选择器 chip = 「model · effort」双读数
  // （U+00B7 分隔），单浮层三维分段（Provider / 模型 / 思考程度），mock 界面隐藏，
  // effort 不支持 = 读数置灰 + 浮层段禁用 + hover hint，ctx% · cache% 加含义 hover hint。
  // D376 / D389 / D391 随双 chip 退役（编号停用、不复用）；D390 沿用（浮层 effort 段禁用
  // 说明）；D392 复用（effort 段标签）。档位名 Low / High / Max 与 provider / model 名
  // 同为数据读数，不进编号。消费点全部在 src/harness-panel.ts。
  // -------------------------------------------------------------------------
  // 合并 chip 的悬停提示 / 读屏名：可见文本 = 「model · effort」裸读数串（配置值即读数、
  // 不译文）；不支持态的读屏名改用 D390（与 M363 口径一致：禁用语义要有可读出口）。
  D393: {
    zh: "模型：{model} · 思考程度：{level}（点击切换）",
    en: "Model: {model} · Thinking effort: {level} (click to switch)",
  },
  // effort 不支持时的 hover hint（读数置灰的那一格悬停浮出，浮层形态沿用 ctxPop 配方）：
  // 点名当前模型——chip 里 model 名可能被截断，这句把话说全。
  D394: {
    zh: "模型 {model} 不支持思考程度调节",
    en: "{model} does not support thinking effort adjustment",
  },
  // ctx% · cache% 读数的含义 hover hint（两个裸读数无任何前缀，hover 读数才浮出说明）。
  // **M378 改形（编号沿用，Alex 2026-10-07 裁决「比如 context window usage: 12%.
  // cache hit rate: 54%……按照这个『清晰简洁』的思路来设计」）**：不再是一句并列说明，
  // 改带当时实际值的多行——本句 = 第一行（上下文窗口占用，{ctx} 取当时读数），第二行
  // 缓存命中率（会话累计）为 D401；cache 缺失（旧事件 / 桩）时第二行整行不渲染。
  // **M443 补两行**：第三行本回合缓存命中（D452，带 D453/D454 成因句）、第四行缓存写入
  // （D455，本回合值为 0 时整行不渲染）——**M533 三行一并退场**（Alex 2026-10-16：「气泡内容
  // 太冗余了。只需要这些信息：1. 当前上下文使用量和百分比…2. 会话的缓存命中率」）：气泡只剩
  // 本句（usage 行）+ D465（命中率行）+ 越线时的 D335。越过警示阈值时警示句（D335）追加在
  // 最后（追加行为保留，行序在前的含义句不动）。
  D395: {
    zh: "上下文窗口占用：{ctx}%",
    en: "Context window usage: {ctx}%",
  },
  // hover hint 第二行：**缓存命中率（会话累计）**带当时实际值（M378 起为第二行，M443 改形——
  // 补「（会话累计）」限定词：cache 主读数改口径后，气泡里必须说清这一行是哪个口径的值）。
  // **M533 退场（编号停用、不复用）**：M526 起这一行改走 tokens 形态（D465），M533 起命中率行
  // 回到只出百分比、口径限定词按 Alex 原话收敛为「（会话）」⇒ 本串失去唯一消费点，文本随行
  // 留档（与 D376 / D389 / D391 同一条退场口径）。
  D401: {
    zh: "缓存命中率（会话累计）：{cache}%",
    en: "Cache hit rate (session cumulative): {cache}%",
  },
  // hover hint 第三行：**本回合**缓存命中率（M443 新增，change harness-cache-metrics §5.2）。
  // 主读数（D334 / D401）是会话累计——一次大块新增只压低本行这个单回合值，控制行不跳崖；
  // 这正是「50% 低谷被误读成缓存坏了」的修法。本回合值缺失（旧事件 / 桩）时整行不渲染。
  // **M533 退场（编号停用、不复用）**：本回合行整行退场——本回合值仍随 `llm_response.usage`
  // 进 wire 留存，只是不再上屏。
  D452: {
    zh: "本回合缓存命中：{turn}%",
    en: "Cache hit this turn: {turn}%",
  },
  // 第三行的成因句（M443，按后端判定的 `cache_note` 取值追加在 D452 之后，分隔符是小圆点 ·
  // ——与 modeline / D334 同款的排版分隔符）。两句都点破「非缓存失效」：冷启动是本回合
  // cached_tokens 为 0（会话首个请求的典型，或前缀缓存过期），大块摊薄是新增内容超过已缓存
  // 前缀的一半。判定算法在后端一处产出，前端 MUST NOT 自行猜成因。
  // **M533 退场（编号停用、不复用）**：两句都挂在 D452 行尾，本回合行退场后无处可挂；
  // Rust 侧 `cache_note` 判定与载荷字段保留不动，前端不再有取句点。
  D453: {
    zh: "本回合未命中缓存（会话首个请求，或前缀缓存已过期）——非异常。",
    en: "No cache hit this turn (first request of the session, or the prefix cache has expired) — not an anomaly.",
  },
  D454: {
    zh: "本回合新增内容已超过已缓存前缀的一半，命中率被摊薄——非缓存失效。",
    en: "New content this turn exceeds half of the cached prefix; the hit rate is diluted — not a cache failure.",
  },
  // hover hint 第四行：缓存写入 tokens（M443，本回合 + 本逻辑会话累计）。判定键是**本回合值**：
  // 为 0（provider 不提供该字段，或确实没写）时整行不渲染——与 D401 的缺失回落同口径
  // （deepseek 无该字段；Kimi Code 端点实测恒 0，见 design §6）。
  // **M533 退场（编号停用、不复用）**：写入行退场；两个数仍随 `llm_response.usage` 进 wire
  // 留存（诊断面不减，只是不再上屏）。
  D455: {
    zh: "缓存写入：本回合 {write} tokens · 本会话累计 {total} tokens",
    en: "Cache writes: {write} tokens this turn · {total} tokens this session",
  },
  // hover hint 第一行的 **tokens 形态**（M526，Alex 原话「ctx • cache 的 hint 里显示具体的
  // tokens 使用量」）：绝对值（`input_tokens` / `context_window`）在场时取代百分比形态 D395——
  // 已用/上限 tokens 与百分比同句。窗口上限不可得（`context_window` 为 0）时走 D464 降级：
  // 只说已用 tokens，不编造上限、不显示百分比（ctx_pct 在无上界的分母下无意义）。
  // **M533 起本行是气泡里唯一的 tokens 行**（命中行与写入行退场、D465 只出百分比），M532 的
  // k/m 单位规则因此只作用于本行与它的降级行 D464（规则本体见 formatTokenCount）。
  D463: {
    zh: "上下文：已用 {used} / {limit} tokens（{ctx}%）",
    en: "Context: {used} / {limit} tokens used ({ctx}%)",
  },
  D464: {
    zh: "上下文：已用 {used} tokens（窗口上限未知，无百分比读数）",
    en: "Context: {used} tokens used (window limit unknown — no percentage)",
  },
  // hover hint 第二行：**会话缓存命中率**，只出百分比（M533 精简，Alex 2026-10-16 原话列的
  // 两项信息之一是「会话的缓存命中率」；口径限定词随原话收敛为「（会话）」）。M526 的
  // tokens 形态（`cached_tokens_session` 计数同句）随本句改写退场——那是对 M526 需求 2 里
  // cache tokens 读数的显式 supersede；M378 的百分比形态 D401 并入本条退场（同一口径一条串）。
  // 读数缺失（旧事件 / 桩）时整行不渲染——与控制行回落单读数「{ctx}%」（D334）同口径。
  D465: {
    zh: "缓存命中率（会话）：{cache}%",
    en: "Cache hit rate (session): {cache}%",
  },
  // hover hint 第三行的 tokens 形态（M526）：本回合命中绝对值（`cached_tokens`）+ 命中率同句，
  // 成因句（D453/D454）照旧追加其后；绝对值缺键（旧载荷）时回落百分比形态 D452。
  // **M533 退场（编号停用、不复用）**：本回合行整行退场，`cached_tokens` 绝对值与两句成因句
  // 随之失去上屏面（留存面不动）。
  D466: {
    zh: "本回合缓存命中：{cached} tokens · 命中率 {turn}%",
    en: "Cache hits this turn: {cached} tokens · hit rate {turn}%",
  },
  // 合并浮层的段标签（Provider / 模型；effort 段复用 D392）。浮层本体每段是裸列表
  // （项 = 配置值读数），段标签是它的可读身份。
  D396: {
    zh: "提供商",
    en: "Provider",
  },
  D397: {
    zh: "模型",
    en: "Model",
  },
  // 合并浮层（role=menu）的 aria-label：三维分段单浮层，可读身份走本句。
  D398: {
    zh: "模型与思考程度",
    en: "Model and thinking effort",
  },
  // 合并 chip 读屏名的降级态（D399，M373 r2）：effort 会话态尚未读到（harness_state
  // 未到达 / 读取失败——桩环境、IPC 失败的降级窗口，真实 app 的空态快照恒带 thinking
  // 字段、不可达）时，读屏名取本句（中性「未知」）——MUST NOT 取 D390：「不支持」是
  // 断言当前组合的能力，与「还没读到」语义相反（r1 P2-3）。可见面同降级口径：
  // effort 读数留空、分隔符收起、不置灰（置灰 = 能力断言，同理由不采用）。
  D399: {
    zh: "模型：{model} · 思考程度未知（点击切换）",
    en: "Model: {model} · Thinking effort unknown (click to switch)",
  },
  // 空模型清单提示态（D402，M381 config-only，Alex 终裁 2026-10-07「只显示配置里写的
  // 模型。彻底不使用内置表」）：provider 节已配置但 `[harness].providers.<id>.models`
  // 未声明任何模型时的提示——合并浮层模型段的占位句（不得伪造模型条目）+ chip effort
  // 读数的 hover hint。{provider} = 当前 provider id（配置值读数，不译文）。配置加载时
  // Rust 侧已给同名 warning，本句是界面上的可见出口。
  D402: {
    zh: "配置未声明任何模型：请在设置面板的「模型接入」里为该 provider 添加模型（id / effort / vision / window）",
    en: "No models declared in config: add models for this provider under Model access in the settings panel (id / effort / vision / window)",
  },
  // 合并 chip 读屏名的空清单态（D403，M381）：当前 provider 无可用模型（models 清单
  // 为空——见 D402）时 chip 的读屏名。可见面同口径：model 名与分隔符收起，只留
  // effort 读数——MUST NOT 伪造 model 读数（回落 provider id 是 M381 删除的伪造形态）。
  D403: {
    zh: "模型未配置 · 思考程度：{level}（点击打开设置）",
    en: "No model configured · Thinking effort: {level} (click to open settings)",
  },
  // 后端错误信封（D404，M381 config-only）：发送前检查发现当前 provider 未配置任何
  // 模型（harness_model_missing）——models 清单为空 / model 解析为空串时的人话报错，
  // 不把空 model 发给 API。无占位名（provider 名在 Rust 侧 message 里，前端按 code
  // 渲染本句）。配置加载时的 warning（models 未声明）与界面提示态（D402）是它的
  // 同伴出口，三处同一语义。
  D404: {
    zh: "当前 provider 未配置任何模型：请在设置面板的「模型接入」里为该 provider 添加模型（id / effort / vision / window）",
    en: "The active provider has no models configured: add models for it under Model access in the settings panel (id / effort / vision / window)",
  },
  // 批准闸终态记录（D405–D408，M384）：决策后卡片收敛为一行记录（工具名 + 结果词 +
  // 相对时间戳，实现 src/harness-panel.ts settleApprovalRecord）——待决标题（D339/D340）与
  // 决策按钮（D336/D337）随决策退场，不再以置灰形态残留。详情摘要 D407 是折叠 diff/argv
  // 的展开入口；拒绝附原因时 D408 让原因在记录里直接可见。
  D405: {
    zh: "已采纳",
    en: "Approved",
  },
  D406: {
    zh: "已拒绝",
    en: "Rejected",
  },
  D407: {
    zh: "查看详情",
    en: "View details",
  },
  D408: {
    zh: "原因：{reason}",
    en: "Reason: {reason}",
  },
  // 会话恢复错误（D409–D411，M391，change reshape-harness-session-recording）：harness_
  // resume_session 的三道防线——留存文件读失败（{path}={file} 路径、{reason}=IO 原因）、
  // 留存格式非法（首行非 session_open / 缺 system 或 messages / session id 形态非法，
  // 无占位——各构造点都不带参数）、vault 归属不符（{vault_root}=源留存声明的 vault）。
  D409: {
    zh: "会话留存不可读（{path}）：{reason}",
    en: "Session recording is unreadable ({path}): {reason}",
  },
  D410: {
    zh: "会话留存格式非法或 session id 不合法",
    en: "The session recording is malformed or the session id is invalid",
  },
  D411: {
    zh: "该会话留存属于另一个 vault（{vault_root}），不能恢复到当前 vault",
    en: "This session recording belongs to a different vault ({vault_root}) and cannot be resumed here",
  },
  // M406（harness 面板改进批次）：批准卡收敛单行生命周期 + 会话删除。
  // D412/D413/D415 是批准卡问句与副句（问句分工见 D339 上方注释）；D416 是 gated
  // 工具行待决态的尾注；D417–D419 是会话删除（行内删除钮读屏名 / 行内确认句 / 确认钮）；
  // D420/D421 是 harness_delete_session 的两条错误（活跃会话拒删 / 删除 IO 失败）。
  // **change fix-harness-approval-visibility-nov23 起**：D416 的消费点扩为三处——工具行待决
  // 尾注（`appendApproval` / `relabelApproval`）+ 标题栏段状态词与 toggle 状态
  // （`applyActivityBadge`，经 `activityStatusKey` 取同一个键）。同一串服务工具行与标题栏，
  // MUST NOT 为标题栏另立同文重复键。
  // **M540 退场（编号停用、不复用，不随行留档）**：D414（命令类批准卡副句「批准后才会在
  // 终端运行，输出回到对话里」）整条删除——Alex 原话「去掉 ask for approve 的文案……
  // 因为不提供有价值的信息」；命令类批准卡因此无副句，写类副句 D413 不受影响。
  D412: {
    zh: "要新建这个文件吗？",
    en: "Create this file?",
  },
  D413: {
    zh: "批准后才会落盘",
    en: "Nothing is written until approved",
  },
  D415: {
    zh: "要执行这次 {tool} 调用吗？",
    en: "Run this {tool} call?",
  },
  D416: {
    zh: "等待批准",
    en: "Awaiting approval",
  },
  D417: {
    zh: "删除该会话",
    en: "Delete this session",
  },
  D418: {
    zh: "删除这段会话的本地留存？",
    en: "Delete this session's local recording?",
  },
  D419: {
    zh: "删除",
    en: "Delete",
  },
  D420: {
    zh: "该会话正在进行中，不能删除",
    en: "This session is currently active and cannot be deleted",
  },
  D421: {
    zh: "删除会话留存失败（{path}）：{reason}",
    en: "Failed to delete the session recording ({path}): {reason}",
  },
  // D422 是 M407 vault_move 的失败文案（tower 委托代加；M407 分支上的 D300 与本仓 M399 凸排
  // 文案撞号，此处改用 D422，M407 合并时需对齐）。
  D422: {
    zh: "移动失败：{rel} → {newPath}（{reason}）——未覆盖任何既有内容",
    en: "Couldn't move {rel} to {newPath} ({reason}) — nothing existing was overwritten",
  },
  // vault_delete 批准卡的后果说明（design §5.1：「批准预览（ask 档）：显示路径 + 一句
  // 『将移入系统废纸篓，可恢复』」——后端 approval_preview 只给路径，这句按契约归面板侧）。
  D435: {
    zh: "将移入系统废纸篓，可恢复",
    en: "Moves to the system trash; recoverable",
  },
  // 粘贴剪贴板图片的失败面（change paste-clipboard-image，design §6 / tasks §3.3）：全部经
  // `fs_write_attachment` 的错误信封按 code 渲染（D6 口径），文案随能力走。六条按失败阶段分：
  // 格式不支持 / 超限 / 解码失败 / 编码失败 / 写失败 / 写结果未知。
  D436: {
    zh: "不支持的剪贴板图片格式：{type}",
    en: "Unsupported clipboard image format: {type}",
  },
  D437: {
    zh: "图片过大：{mb}MB，超过 {limit}MB 上限",
    en: "Image too large: {mb} MB — over the {limit} MB limit",
  },
  D438: {
    zh: "无法解码剪贴板图片：{reason}",
    en: "Couldn't decode the clipboard image: {reason}",
  },
  D439: {
    zh: "无法编码剪贴板图片：{reason}",
    en: "Couldn't encode the clipboard image: {reason}",
  },
  D440: {
    zh: "保存图片失败：{reason}",
    en: "Failed to save the image: {reason}",
  },
  D441: {
    zh: "保存图片结果未知：{reason}",
    en: "The image save result is unknown: {reason}",
  },
  // 消息摘录卡片（change harness-message-excerpt，design §7 / tasks 4.1）：transcript 消息选区
  // → 卡片入 composer 的可见文案。D442 = 卡片出处行的来源标签（「对话」；角色词复用 who 行的
  // D385/D386，同一语义一条串）；D443 = 跳回失锚 toast（措辞对齐 D372，把「文档」改成「对话」——
  // 消息摘录的锚在会话里，不在文档里）；D444 = transcript 卡片的跳回读屏名（对应文档卡的 D374）。
  // 消费点全在 src/harness-panel.ts（messageQuoteSourceText / jumpToMessageQuote / createCardEl）。
  D442: {
    zh: "对话 · {role}",
    en: "Chat · {role}",
  },
  D443: {
    zh: "该摘录已失锚：原文已不在对话中",
    en: "This quote is no longer anchored: the text is gone from the conversation",
  },
  D444: {
    zh: "跳回来源消息",
    en: "Jump back to the source message",
  },
  // 图片卡片（change harness-composer-image-paste，design §6/§8；编号形态见 change
  // composer-image-mention design §8）：D445 = 能力闸拒绝 toast（发送被挡下、卡片标错误态；
  // `{model}` 由后端 param 代入）；D446 = 缩略图读回失败 toast（`{reason}`）；D447 = 图片卡片的
  // 可访问名与文字行编号文字（`Image {n}` 两列同形——固定英文，与 @ 插入文本、投递标签逐字一致；
  // 内容寻址文件名不进任何界面面，change propose-image-card-label-dec11）；D448–D450 = harness 落盘
  // 链路人话出口（无有效 vault / 目录创建失败 / 非法附件名）。消费点全在 src/harness-panel.ts
  // （send / loadImageThumb / createImageCardEl），code → D-code 映射在上方 ERROR_COPY。
  D445: {
    zh: "当前模型 {model} 不支持图片输入：请移除图片卡片后再发送，或切换到支持图片的模型",
    en: "Model {model} doesn't accept images. Remove the image cards and send again, or switch to a vision-capable model.",
  },
  D446: {
    zh: "图片缩略图读取失败：{reason}",
    en: "Couldn't load the image thumbnail: {reason}",
  },
  D447: {
    zh: "Image {n}",
    en: "Image {n}",
  },
  D448: {
    zh: "图片未保存：请先打开一个 vault 再粘贴图片",
    en: "The image wasn't saved: open a vault first, then paste the image.",
  },
  D449: {
    zh: "无法创建图片附件目录：{reason}",
    en: "Couldn't create the image attachment directory: {reason}",
  },
  D450: {
    zh: "非法的图片附件名：{name}",
    en: "Invalid image attachment name: {name}",
  },
  D451: {
    zh: "发送内容格式不正确，请重试",
    en: "The message format is invalid. Please try again.",
  },
  // composer 草稿（change composer-draft-persistence，design §4/§7）：D456 = 草稿落盘失败的人话
  // warning。只降级、不阻断输入、不谎报已保存（内容始终留在内存的输入区里）——`{reason}` 透传
  // 底层原因；code → D-code 映射在上方 ERROR_COPY（`harness_draft_write_failed`）。
  D456: {
    zh: "草稿保存失败：{reason}",
    en: "Couldn't save the draft: {reason}",
  },
  // 图片编号与引用（change composer-image-mention，design §4/§8）：D457 = 图片卡片 `@` 钮的
  // 「插入引用」读屏名——点击在光标处插入该图的引用文本 `Image N`（N = 卡片当前编号，形态见
  // src/quote-card.ts 的 imageMentionText）。消费点 src/harness-panel.ts 的 createImageMentionButton。
  D457: {
    zh: "插入图片引用",
    en: "Insert image reference",
  },
  // 窗口底色同步（M525，app-window「窗口底色跟随主题」）：D462 = window_set_background_color
  // 失败的人话。该失败只走 console 降级（合同 MUST NOT 上屏报错），本条永不实际渲染——
  // 存在只为满足 error-text 机械门禁（tests/unit/error-text.test.ts 的 1:1 对账）。
  D462: {
    zh: "窗口底色设置失败：{reason}",
    en: "Couldn't set the window background: {reason}",
  },
  // 拖拽移动（M530，file-tree「拖拽移动条目」）：目录移入自身/后代、或移回原位
  // （to == from）的显式前置拒绝（fs_io::fs_move_entry 的 fs_move_into_self）。前端拖拽
  // 落点判定（tree.ts 的 canMoveEntry）先行拒绝，这条是命令层兜底——harness 的 vault_move
  // 等不经树的调用方直接命中它。{rel} = 源条目路径，与后端 .param("rel", …) 逐字对应。
  D467: {
    zh: "不能移动到自身或其子目录：{rel}",
    en: "Can't move an entry into itself or its own subdirectory: {rel}",
  },
  // 恢复路径的思考块折叠行（M542，Alex 2026-10-16：「重建后 thinking 过程默认是展开的，
  // 我希望它保持收起」）：D388 的**无时长变体**——恢复路径的思考文本来自 wire 的 reasoning
  // 回放项，而 wire 不带「思考了多久」的读数，写一个数字就是伪造读数（M398 的立意，M542
  // 保留），故折叠行只出「思考过程」不带时长。展开态无新文案：正文是模型原文。
  D468: {
    zh: "思考过程",
    en: "Thinking",
  },
  // 图片语义命名（change add-semantic-image-naming，design §7）：D469 = 成功 toast（含新文件名），
  // D470 = 该 toast 的「撤销」动作（窗口 = toast 可见期 8 秒），D471 = 部分引用未更新的点名行，
  // D472 = 撤销成功 toast。命名失败 / 跳过**没有** toast（高频路径，静默降级即现状）。
  D469: {
    zh: "已命名为 {name}",
    en: "Renamed to {name}",
  },
  D470: {
    zh: "撤销",
    en: "Undo",
  },
  D471: {
    zh: "部分笔记的引用未更新（{count} 篇）",
    en: "Some notes still reference the old name ({count})",
  },
  D472: {
    zh: "已撤销命名，文件恢复为 {name}",
    en: "Rename undone; the file is back to {name}",
  },
  // 撤销失败的结构化错误信封（同 change，design §6）：撤销是用户显式动作，MUST NOT 静默。
  D473: {
    zh: "撤销窗口已过：这次改名的撤销入口已失效",
    en: "The undo window has passed for this rename",
  },
  D474: {
    zh: "文件已被改名、移走或内容改变，无法撤销",
    en: "The file was renamed, moved or changed, so the rename can't be undone",
  },
  D475: {
    zh: "暂存名已被占用，无法撤销",
    en: "The staging name is already taken, so the rename can't be undone",
  },
  // cron 运行入口的运行契约校验（M593，change add-harness-subagents design §2.4）：受理方只
  // 接受自洽的 `RunSpec`（会话目标 ↔ 批准策略、轮次预算、cron 触发来源）。命中即整次拒绝，
  // 不降级执行——契约与行为不一致时宁可不起跑。
  D476: {
    zh: "运行请求与运行契约不一致，已拒绝本次运行",
    en: "The run request doesn't match its run contract; the run was rejected",
  },
  // 子代理任务面板（change add-harness-subagents tasks §10，M590）。取号从 D477 起：M593
  // 的 cron 运行契约错误信封先占了 D476（并发分支，避免撞号）；本批是任务区 / 行详情 /
  // 触顶提示 / 按模型用量 / 后台完成通知的可见文案。
  //   D477–D480 任务控制区标题与计数（只数控制区可见行；空闲态整块不出现——M822 起不再有
  //              「本次会话完成数」摘要）；
  //   D484–D488 行状态词（终态词永不截断）；D489「后台」标记；D490–D491 行内动作；
  //   D492–D494 对话流触顶提示的两种文案与「已继续」；
  //   D495–D500 行详情（模型 / 步数 / 用时 / 触顶原因 / 摘要 / 最近一步；轮次读数已退场，
  //              只在触顶时由 D878 作为原因出现）；
  //   D501–D505 触顶原因词（stopped_by 的值域，前端只做词映射）；
  //   D507 会话浮层的按需用量行（单桶只显示总量）；
  //   D514–D515 / D517 后台完成通知（单条 / 合并 / 点名发起者；D516「详情见任务面板」已退场）。
  D477: {
    zh: "任务",
    en: "Tasks",
  },
  D478: {
    zh: "{count} 个运行中",
    en: "{count} running",
  },
  D479: {
    zh: "{count} 个后台运行中",
    en: "{count} running in background",
  },
  D480: {
    zh: "{count} 个等待批准",
    en: "{count} awaiting approval",
  },
  D484: {
    zh: "运行中",
    en: "Running",
  },
  D485: {
    zh: "已完成",
    en: "Completed",
  },
  D486: {
    zh: "部分结果",
    en: "Partial result",
  },
  D487: {
    zh: "失败",
    en: "Failed",
  },
  D488: {
    zh: "已停止",
    en: "Stopped",
  },
  D489: {
    zh: "后台",
    en: "Background",
  },
  D490: {
    zh: "停止",
    en: "Stop",
  },
  D491: {
    zh: "继续",
    en: "Continue",
  },
  D492: {
    zh: "自动回合已达上限（{max}）：后续后台结果只上屏，等你发言后处理。",
    en: "Automatic turns hit the limit ({max}); later background results are shown but won't wake the agent until you speak.",
  },
  D493: {
    zh: "你停止了自动回合：后续后台结果只上屏，不再自动唤醒。",
    en: "You stopped the automatic turn; later background results are shown but won't wake the agent.",
  },
  D494: {
    zh: "已继续：链计数清零，已按待处理通知起一个回合",
    en: "Resumed: the chain counter is reset and a turn started from the pending notices",
  },
  D495: {
    zh: "模型 {model}",
    en: "Model {model}",
  },
  D496: {
    zh: "{rounds} 轮 · {steps} 步",
    en: "{rounds} rounds · {steps} steps",
  },
  D497: {
    zh: "用时 {duration}",
    en: "Took {duration}",
  },
  D498: {
    zh: "触顶 {reason}",
    en: "Stopped by {reason}",
  },
  D499: {
    zh: "摘要",
    en: "Summary",
  },
  D500: {
    zh: "最近一步",
    en: "Latest step",
  },
  D501: {
    zh: "轮次上限",
    en: "round limit",
  },
  D502: {
    zh: "token 预算",
    en: "token budget",
  },
  D503: {
    zh: "时间预算",
    en: "time budget",
  },
  D504: {
    zh: "配额不足",
    en: "quota exhausted",
  },
  D505: {
    zh: "接口错误",
    en: "API error",
  },
  D507: {
    zh: "输入 {input}（缓存 {cached}）· 输出 {output} · {segments} 段",
    en: "Input {input} (cached {cached}) · Output {output} · {segments} segments",
  },
  D514: {
    zh: "后台任务完成 · {agent}",
    en: "Background task finished · {agent}",
  },
  D515: {
    zh: "{count} 个后台任务完成 · 已合并为一条通知",
    en: "{count} background tasks finished · merged into one notice",
  },
  D517: {
    zh: "来自 {agent}：{description}",
    en: "From {agent}: {description}",
  },
  // D518：通知行的状态 + 触顶原因（D519 / D520 两条轮次读数已随 M822 退场；原实现把全角括号
  // 拼在 TS 字面量里，被 `src/**` 零 CJK 门禁挡下——文案一律走表）。
  D518: {
    zh: "{status}（{reason}）",
    en: "{status} ({reason})",
  },
  // D522：任务行停止钮的读屏名（可见文本仍是 D490「停止」）。独立成条的原因：面板里发送钮的
  // 读屏名也叫「停止」（D378），两钮同名时真机 AX 选择器无法稳定区分（场景 201 现场：点击落到
  // 发送钮 / 未触发 harness_subagent_stop）。读屏名不参与视觉，只做可区分标识。
  D522: {
    zh: "停止该任务",
    en: "Stop this task",
  },
  // D523–D543：定时任务批准卡的键值标签 / 档位词 / 星期词 / 注册日口径 / 删除后果
  // （change add-cron-conversational-registration design §6.3；文案一律走表，TS 里零 CJK）。
  D523: { zh: "时间", en: "Time" },
  D524: { zh: "星期", en: "Days" },
  D525: { zh: "触达", en: "Delivery" },
  D526: { zh: "会话", en: "Session" },
  D527: { zh: "目标 vault", en: "Target vault" },
  D528: { zh: "任务", en: "Task" },
  D529: { zh: "到点先提醒你", en: "Reminds you first" },
  D530: { zh: "跑完通知你", en: "Notifies you when it is done" },
  D531: { zh: "跑完不提醒你", en: "Runs without notifying you" },
  D532: { zh: "新会话", en: "New session" },
  D533: { zh: "专用会话", en: "Dedicated session" },
  D534: {
    zh: "今天已过点，注册后今天不再触发",
    en: "Today's time has passed; it won't fire again today",
  },
  D535: { zh: "今天照常触发", en: "It can still fire today" },
  D536: { zh: "删除后不再触发", en: "It will no longer fire after removal" },
  D537: { zh: "周一", en: "Mon" },
  D538: { zh: "周二", en: "Tue" },
  D539: { zh: "周三", en: "Wed" },
  D540: { zh: "周四", en: "Thu" },
  D541: { zh: "周五", en: "Fri" },
  D542: { zh: "周六", en: "Sat" },
  D543: { zh: "周日", en: "Sun" },
  D544: { zh: "⌘⇧, 循环切到上一个标签（首端回卷到最后一个；少于 2 个标签时无操作——cycleTab 既有行为），与 ⌃⇧⇥ / ⌘{ 同指 tab.prev，零新命令（M627，Alex 2026-10-23「三键组合无法切换 TAB：CMD + SHIFT + ,/.」）。方向映射是 tower 拟定的假设（, 在 . 左侧，同 < > 的方向直觉）、未经 Alex 确认——验收时方向若反，按同一对 token 对调。⌘⇧, 物理是 ⇧⌘<（US 布局上 , 的 Shift 形态是 <）。token 归一成 `Cmd-<`：表内只写 Shift 后的字符（`<` ∈ SHIFT_IMPLIED_KEYS）；WKWebView 给的是未 Shift 的字符（`key=\",\"` + shiftKey），经 `SHIFTED_SYMBOLS` 归一到同一 token，表内只留一条绑定、不双写（change fix-tab-cycle-shift-symbols-nov27）。取 global——切标签是窗口级动作。冲突已核（零冲突，三条独立来源）：① 表内无 `⌘<` / `⌘>`（keys.ts 即真源），与 ⌘} / ⌘{ / ⌘1–9 归一后互不相同；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda predefined，清单见 keys.ts 文件头 M149 段）不含 ⌘< / ⌘>；③ macOS 不预置这对键（窗口循环键是 ⌘`；系统标签切换是 ⌃⇥ 系）", en: "⌘⇧, cycles to the previous tab (wrapping from the start to the last; no-op with fewer than 2 tabs — cycleTab's existing behaviour), pointing at the same tab.prev as ⌃⇧⇥ / ⌘{, so no new command (M627, Alex 2026-10-23: \"three-key combination cannot switch tabs: CMD + SHIFT + ,/.\"). The direction mapping is the tower's assumption (, sits left of . on the keyboard, same intuition as < >) and is not confirmed by Alex — if it turns out reversed at acceptance, swap the two tokens. ⌘⇧, is physically ⇧⌘< (on a US layout , shifted is <). The token normalizes to `Cmd-<`: the table writes only the shifted character (`<` ∈ SHIFT_IMPLIED_KEYS); WKWebView reports the unshifted character (`key=\",\"` + shiftKey), and `SHIFTED_SYMBOLS` folds both into the same token — one binding, no duplicate (change fix-tab-cycle-shift-symbols-nov27). Scope is global — switching tabs is a window-level action. Conflicts checked (none, three independent sources): (1) no `⌘<` / `⌘>` in the table (keys.ts is the source of truth) and they normalize differently from ⌘} / ⌘{ / ⌘1–9; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of keys.ts) has neither ⌘< nor ⌘>; (3) macOS presets neither key (the window cycle key is ⌘`; the system tab switch is the ⌃⇥ family)" },
  D545: { zh: "⌘⇧. 循环切到下一个标签（末端回卷到第一个；少于 2 个标签时无操作——cycleTab 既有行为），与 ⌃⇥ / ⌘} 同指 tab.next，零新命令（M627，Alex 2026-10-23「三键组合无法切换 TAB：CMD + SHIFT + ,/.」）。方向映射是 tower 拟定的假设（, 在 . 左侧，同 < > 的方向直觉）、未经 Alex 确认——验收时方向若反，按同一对 token 对调。⌘⇧. 物理是 ⇧⌘>（US 布局上 . 的 Shift 形态是 >）。token 归一成 `Cmd->`：表内只写 Shift 后的字符（`>` ∈ SHIFT_IMPLIED_KEYS）；WKWebView 给的是未 Shift 的字符（`key=\".\"` + shiftKey），经 `SHIFTED_SYMBOLS` 归一到同一 token，表内只留一条绑定、不双写（change fix-tab-cycle-shift-symbols-nov27）。取 global——切标签是窗口级动作。冲突已核（零冲突，三条独立来源）：① 表内无 `⌘>` / `⌘<`（keys.ts 即真源），与 ⌘} / ⌘{ / ⌘1–9 归一后互不相同；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda predefined，清单见 keys.ts 文件头 M149 段）不含 ⌘> / ⌘<；③ macOS 不预置这对键（窗口循环键是 ⌘`；系统标签切换是 ⌃⇥ 系）", en: "⌘⇧. cycles to the next tab (wrapping from the end to the first; no-op with fewer than 2 tabs — cycleTab's existing behaviour), pointing at the same tab.next as ⌃⇥ / ⌘}, so no new command (M627, Alex 2026-10-23: \"three-key combination cannot switch tabs: CMD + SHIFT + ,/.\"). The direction mapping is the tower's assumption (, sits left of . on the keyboard, same intuition as < >) and is not confirmed by Alex — if it turns out reversed at acceptance, swap the two tokens. ⌘⇧. is physically ⇧⌘> (on a US layout . shifted is >). The token normalizes to `Cmd->`: the table writes only the shifted character (`>` ∈ SHIFT_IMPLIED_KEYS); WKWebView reports the unshifted character (`key=\".\"` + shiftKey), and `SHIFTED_SYMBOLS` folds both into the same token — one binding, no duplicate (change fix-tab-cycle-shift-symbols-nov27). Scope is global — switching tabs is a window-level action. Conflicts checked (none, three independent sources): (1) no `⌘>` / `⌘<` in the table (keys.ts is the source of truth) and they normalize differently from ⌘} / ⌘{ / ⌘1–9; (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of keys.ts) has neither ⌘> nor ⌘<; (3) macOS presets neither key (the window cycle key is ⌘`; the system tab switch is the ⌃⇥ family)" },
  // 图片标签的 modeline 右段（M629，change add-image-file-preview 的 D5 裁决「图片 · 宽×高 ·
  // 文件大小」）：D546 = 标签（装载中 / 无法读取时只有它），D547 = 装载完成后的读数模板。
  // size 由前端按字节格式化（B / KB / MB，ASCII 单位，与 D437 的 MB 用法同源）；宽高取 <img>
  // 的自然尺寸，前端不重算比例。
  D546: { zh: "图片", en: "Image" },
  D547: {
    zh: "{width}×{height} · {size}",
    en: "{width}×{height} · {size}",
  },
  // 左栏宽度 / 收起（change add-sidebar-resize-hide-and-root-create，Alex 2026-10-23）：
  // D548 = ⌘B 绑定的来由（表即文档，docKey 在 src/keys.ts 的 KEY_BINDINGS 里），D549 = 分隔条
  // 的读屏名（role=separator 的纯操作元素，与 D120 同口径），D550 = 拖拽写盘失败的 toast
  //（与 D121 同口径：本次调整仍生效、重启后恢复）。
  D548: {
    zh: "⌘B 收起 / 展开左栏（change add-sidebar-resize-hide-and-root-create，Alex 2026-10-23 的需求原话「可以隐藏，需要有快捷键」+ 同日澄清「⌘B 来回一键」）。一个键同时承担隐藏与恢复：一次按下 = 切换当前状态，不设第二条「显示左栏」动作（单入口 = 单真源）。取 global——焦点在编辑器、文件树、搜索框或 harness composer 内时都要能按（侧栏是窗口级对象，与 tab.* / view.* 一族同理由）。键位占用已核（零冲突，三条独立来源）：① 表内——src/keys.ts 即真源，现表无 `Cmd-b`（`Ctrl-b` 是 editor.cursor-backward，作用域 text，与 ⌘ 系不是同一物理组合）；② 原生菜单 accelerator 集合（tauri 的 Menu::default() 逐项来自 muda predefined，清单见 keys.ts 文件头 M149 段）不含 ⌘B——预置项里唯一的 ⌘ 系截获是 CloseWindow 的 ⌘W，自建项只有 ⌘Q；③ 系统级——macOS 不给 ⌘B 预置系统菜单项（Bold 属文本编辑语义，本应用无原生菜单项占用）。token 形态 `Cmd-b` 单段、无空白（无 Alt，按字符判定即可）；它**有**默认绑定，因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。",
    en: "⌘B collapses / expands the sidebar (change add-sidebar-resize-hide-and-root-create; Alex's 2026-10-23 request \"可以隐藏，需要有快捷键\" plus the same-day clarification \"⌘B toggles with one key\"). One key carries both hiding and restoring: a press toggles the current state, and there is no second \"show sidebar\" action (single entry = single source of truth). Scope is global — it must work while focus is in the editor, the file tree, the search box or the harness composer (the sidebar is a window-level object, same rationale as the tab.* / view.* family). Key occupancy checked (no conflicts, three independent sources): (1) in the table — src/keys.ts is the source of truth, and no `Cmd-b` exists (the `Ctrl-b` binding is editor.cursor-backward, scope text, not the same physical combination as the ⌘ family); (2) the native menu accelerator set (tauri's Menu::default() takes each item from muda's predefined, list in the M149 section of keys.ts) has no ⌘B — the only intercepted ⌘ item among the presets is CloseWindow's ⌘W, and the self-built items only carry ⌘Q; (3) the system level — macOS presets no ⌘B menu item (Bold is a text-editing semantic, and this app's native menu does not occupy it). Token form `Cmd-b` is a single segment with no whitespace (no Alt, so the character is enough); it **has** a default binding and therefore MUST NOT be registered in KEYLESS_COMMAND_IDS.",
  },
  D549: { zh: "调整左栏宽度", en: "Adjust sidebar width" },
  D550: {
    zh: "左栏宽度没能存进配置：{reason}（本次调整仍生效，重启后恢复）",
    en: "Couldn't save the sidebar width: {reason} (the new width applies now, but reverts after restart)",
  },
  // cron 通知送不出去（M635 / M636 定论）：D551 / D552 的消费者是 **Rust 侧**
  // （`src-tauri/src/cron.rs` 的 `notify_permission_notice`）——它们进 `cron_task_create` 的
  // 工具回执，由模型原样转达给用户。前端不取值，但条目必须在表里（漂移门禁要求 deck ↔ 表
  // 一一对应；与 D321 同一种形态）。两档分开的理由：系统不认签名身份时「去系统设置打开」是
  // 误导（设置里的条目属于另一个身份）。
  D551: {
    zh: "系统未认可当前 Lumir 的通知身份（安装包缺少有效签名），通知无法送达。这条任务到点不会有提醒",
    en: "macOS doesn't recognize this Lumir's notification identity (the installed app lacks a valid signature), so notifications can't be delivered. This task won't alert you when it's due",
  },
  D552: {
    zh: "通知权限被拒，通知无法送达。这条任务到点不会有提醒。请到「系统设置 › 通知 › Lumir」里打开通知权限",
    en: "Notification permission is denied, so this task won't alert you when it's due. Allow notifications for Lumir in System Settings › Notifications",
  },
  // 通知投递连续失败的 toast（M635）：消费点 `src/copy.ts` 的 `cronNoticeText`（Rust 侧只发
  // `code` + `params`，文案在这里按当前界面语言取值）。
  D553: {
    zh: "通知连续 {count} 次投递失败，提醒没有送达：系统未认可当前 Lumir 的通知身份（安装包缺少有效签名）",
    en: "Notifications failed to deliver {count} times in a row, so reminders aren't getting through: macOS doesn't recognize this Lumir's notification identity (the installed app lacks a valid signature)",
  },
  D554: {
    zh: "通知连续 {count} 次投递失败，提醒没有送达。请检查「系统设置 › 通知」里 Lumir 的权限",
    en: "Notifications failed to deliver {count} times in a row — check Lumir's notification permission in System Settings › Notifications",
  },
  // harness transcript 的「回到底部」浮钮（M644，change improve-harness-streaming-scroll
  // design §4.3）：D555 = 无新内容，D556 = 有新内容（未读圆点在场）。同串落 `title` 与
  // `aria-label`（面板内图标钮的既有口径：D327 / D329 / D330）；消费点 `src/harness-panel.ts`
  // 的 `applyJumpBottomState`（语言切换与每次态 / 未读变化都经它重取）。未读圆点不是唯一
  // 信息载体：屏幕阅读器从可访问名感知「下面有新内容」。
  D555: { zh: "回到底部", en: "Back to bottom" },
  D556: { zh: "有新内容，回到底部", en: "New content, back to bottom" },
  // D557–D561：vault 列表移除（M646，change vault-and-session-removal）。行尾移除钮的读屏名 /
  // 行内两步确认的确认句与确认钮 / 已移除的撤销提示与撤销钮（取消侧复用 D136）。
  D557: {
    zh: "从列表移除 {name}",
    en: "Remove {name} from the list",
  },
  D558: {
    zh: "从列表移除「{name}」？磁盘上的目录与文件不受影响。",
    en: "Remove {name} from the list? Files on disk are not affected.",
  },
  D559: {
    zh: "移除",
    en: "Remove",
  },
  D560: {
    zh: "已从列表移除「{name}」",
    en: "Removed {name} from the list",
  },
  D561: {
    zh: "撤销",
    en: "Undo",
  },
  // D562–D563：`vault_remove` 的两条错误（后端错误信封，经 ERROR_COPY 按 code 取值）。
  D562: {
    zh: "当前打开的 vault 不能从列表移除，请先切换到其他 vault",
    en: "The open vault can't be removed from the list — switch to another vault first",
  },
  D563: {
    zh: "移除失败：{reason}",
    en: "Couldn't remove the vault: {reason}",
  },
  // D570–D583：按路径快速打开（change quick-open-file-oct23；消费点见 文案-Copy.md 的
  // 「D 区间 → 归属文件 / 常量」表）。
  D570: { zh: "按路径快速打开文件", en: "Open a file by path" },
  D571: { zh: "输入路径或文件名", en: "Type a path or file name" },
  D572: {
    zh: "输入路径或文件名；可加 :12 这样的行号后缀",
    en: "Type a path or file name; add a line suffix such as :12 to jump",
  },
  D573: { zh: "找不到：{query}", en: "Not found: {query}" },
  D574: { zh: "{path} 是目录，不能打开", en: "{path} is a folder and can't be opened" },
  D575: {
    zh: "命中 {count} 条",
    en: "{count} matches",
    enOne: "{count} match",
  },
  D576: {
    zh: "命中 {count} 条，只显示前 {limit} 条",
    en: "{count} matches, showing the first {limit}",
    enOne: "{count} match, showing the first {limit}",
  },
  D579: {
    zh: "{name}（vault 外只读）",
    en: "{name} (read-only, outside the vault)",
  },
  D580: {
    zh: "暂不支持在 vault 外打开这类文件：{path}",
    en: "Opening this kind of file from outside the vault isn't supported yet: {path}",
  },
  D581: {
    zh: "打开失败，原因见正文区提示",
    en: "Couldn't open it — see the message over the document area",
  },
  D582: {
    zh: "还没有打开 vault，无法按路径打开文件",
    en: "No vault is open, so opening a file by path isn't available yet",
  },
  // D583：`app.quick-open` 绑定 ⌘P 的来由（键位面板逐条来由；D8 裁决把 keys.ts 的 doc 纳进
  // 语言面，绑定表只留 docKey）。
  D583: {
    zh: "⌘P 按路径快速打开文件（change quick-open-file-oct23 的 D1 裁决；D2 追加裁决的只读呈现口径见 D577 / D579）。语义取 Emacs 的 `C-x C-f`，本仓单段键位面上取 ⌘P——代码编辑器里它就是「按路径 / 名字快速打开」的通行惯例（VS Code / Sublime / Zed 同款）。一条命令承担开与关（输入面已打开时再按收起）。取 global——焦点在编辑器、文件树、搜索框、浮层或 harness composer 内时同样要能按（`app.quick-open` 进 `NON_TAB_GLOBAL_COMMAND_IDS`，作用域由 `scopeOfCommand` 机械派生）。键位占用已核（零冲突，三条独立来源）：① 表内——src/keys.ts 即真源，现表无 `Cmd-p`（`⌘O` 是 vault.switcher、`⌘F` 是 app.search-open、`⌘⇧O` 是 toc.toggle）；② 原生菜单 accelerator 集合（tauri 2.12.4 的 `Menu::default()` 在 macOS 上 File 子菜单只有 CloseWindow，muda 0.20.0 的预置加速键表里没有 KeyP；自建项只有 ⌘Q）不含 ⌘P；③ 系统级——macOS 不把 ⌘P 预置为系统菜单键（打印是应用自己往 File 菜单加的项，本应用没有打印能力），WKWebView 层的行为由真机按键断言复核（MUST NOT 只凭推理落章）。token 形态 `Cmd-p` 单段、无空白（无 Alt，按字符判定即可）；它**有**默认绑定，因此 MUST NOT 登记进 KEYLESS_COMMAND_IDS。",
    en: "⌘P opens quick-open: type or paste a path (optionally with a `:line` suffix) and press Enter to open it (change quick-open-file-oct23's D1; the read-only presentation for paths outside the vault is D577 / D579). The semantics follow Emacs `C-x C-f`; on this repo's single-segment key surface it takes ⌘P — in code editors that is the conventional \"open by path / name\" key (VS Code / Sublime / Zed alike). One command both opens and closes (pressing it again while the input surface is open collapses it). Scope is global — it must work while focus is in the editor, the file tree, the search box, a popover or the harness composer (`app.quick-open` is listed in `NON_TAB_GLOBAL_COMMAND_IDS`, so `scopeOfCommand` derives the scope mechanically). Key occupancy checked (no conflicts, three independent sources): (1) in the table — src/keys.ts is the source of truth and there is no `Cmd-p` (`⌘O` is vault.switcher, `⌘F` is app.search-open, `⌘⇧O` is toc.toggle); (2) the native menu accelerator set (tauri 2.12.4's `Menu::default()` only has CloseWindow in the macOS File submenu, and muda 0.20.0's predefined accelerators contain no KeyP; the only self-built item is ⌘Q) has no ⌘P; (3) the system level — macOS presets no ⌘P menu item (Print is an item apps add to File themselves, and this app has no printing), while the WKWebView layer is verified by a real-machine key assertion (MUST NOT be concluded by reasoning alone). Token form `Cmd-p` is a single segment with no whitespace (no Alt, so the character is enough); it **has** a default binding and therefore MUST NOT be registered in KEYLESS_COMMAND_IDS.",
  },
  // D584：外部只读会话上的「编辑尝试」一次性提示（M655 的 D2 追加裁决 ③：编辑不生效**并给
  // 一次性提示**；触发与去重在 src/editor.ts 的 contentDOM 探针，呈现是装配层的瞬态 toast）。
  D584: {
    zh: "vault 外的文件以只读方式打开，不能编辑",
    en: "Files outside the vault open read-only and can't be edited",
  },
  // D585：引用路径的格式不支持（M662，Alex 2026-10-24 反馈 #3）。写原语的
  // `attachment_type_unsupported` 在粘贴语境读 D436（「剪贴板」），引用不是粘贴——按调用点
  // 分码：只有引用路径改读本条（src/quote-image.ts 的 quoteImageErrorText）。
  D585: {
    zh: "暂不支持引用该格式：{type}",
    en: "Can't quote this image format yet: {type}",
  },
  // D586：未引用留痕（M662 / survey §2.4）。持久的呈现态，不是 toast：quote 卡片的出处行、
  // 无卡片时的输入区状态行；读数来自引用事务的 failed 条目，不进块模型 / 序列化 / 投递。
  D586: {
    zh: "{n} 张图片未能引用",
    en: "{n} images couldn't be quoted",
    enOne: "{n} image couldn't be quoted",
  },
  // D587：引用卡片的含图派生读数（M662 / survey §2.2）。卡片数据模型没有图片字段（设计如此），
  // 本条由摘录原文派生（src/preview/attachments.ts 的 countExcerptImageRefs），人侧专用读数。
  D587: {
    zh: "含 {n} 张图片",
    en: "Includes {n} images",
    enOne: "Includes {n} image",
  },
  // D588：引用路径的解码失败（M686，change fix-quote-decode-error-copy-oct24；Alex 2026-10-24
  // 节点 1「好，我理解了，我没有异议，请你安排处理。」）。写原语的 `attachment_decode_failed`
  // 在粘贴语境读 D438（「剪贴板」），引用一张坏的 vault 图时用户根本没碰过剪贴板——按调用点
  // 分码：只有引用路径改读本条（src/quote-image.ts 的 quoteImageErrorText），粘贴路径一字不动。
  // 与 D585 的分工：本条「格式支持，但这份字节解不开」vs D585「这种格式还不支持」。
  D588: {
    zh: "无法解码这张图片：{reason}",
    en: "Couldn't decode this image: {reason}",
  },
  // D592：quick-open 折叠等值多命中的两段式揭示（只揭示、不猜，第二次 Enter 才打开游标行）。
  // D589–D591 原 direct action 伪候选文案已退场：精确路径仍可由 Enter 直接打开，但不再占用
  // 结果区、AX 或游标空间。
  D592: {
    zh: "匹配到多个文件，用 ↑↓ 选择后按 Enter 打开",
    en: "This matches several files — use ↑↓ to pick one, then press Enter",
  },
  // D593–D694：键位速查（change improve-keybindings-lookup-oct24 实现批）。D593–D655 = 71 条
  // 命令的人类标签（中英双列，`COMMAND_META` 逐条引用；`tab.goto-1..9` 共用 D655 的 `{n}`
  // 模板）；D657–D694 = 面板 UI（查询 / 捕获 / 计数 / 作用域 / 条件 / 空态 / 详情 /
  // 提示）。标题沿用 D63（本 change 改措辞为「键位速查（生效中）」）。
  D593: { zh: "上移一行", en: "Move up one line" },
  D594: { zh: "下移一行", en: "Move down one line" },
  D595: { zh: "前移一个字符", en: "Move forward one character" },
  D596: { zh: "后移一个字符", en: "Move backward one character" },
  D597: { zh: "移到行首", en: "Move to line start" },
  D598: { zh: "移到行尾", en: "Move to line end" },
  D599: { zh: "全选", en: "Select all" },
  D600: { zh: "撤销", en: "Undo" },
  D601: { zh: "重做", en: "Redo" },
  D602: { zh: "删除后一个字符", en: "Delete the next character" },
  D603: { zh: "删除前一个字符", en: "Delete the previous character" },
  D604: { zh: "交换相邻字符", en: "Transpose characters" },
  D605: { zh: "删除后一个词", en: "Delete the next word" },
  D606: { zh: "删除前一个词", en: "Delete the previous word" },
  D607: { zh: "剪切到行尾", en: "Kill to line end" },
  D608: { zh: "粘贴（yank）", en: "Paste (yank)" },
  D609: { zh: "取消选择", en: "Cancel selection" },
  D610: { zh: "向下翻页", en: "Scroll down one page" },
  D611: { zh: "向上翻页", en: "Scroll up one page" },
  D612: { zh: "光标居中", en: "Center the cursor" },
  D613: { zh: "跳到指定行", en: "Go to a line" },
  D614: { zh: "扩选后一个字符", en: "Extend selection one character forward" },
  D615: { zh: "扩选前一个字符", en: "Extend selection one character backward" },
  D616: { zh: "向下扩选一行", en: "Extend selection down one line" },
  D617: { zh: "向上扩选一行", en: "Extend selection up one line" },
  D618: { zh: "扩选到行首", en: "Extend selection to line start" },
  D619: { zh: "扩选到行尾", en: "Extend selection to line end" },
  D620: { zh: "向后扩选一个词", en: "Extend selection one word forward" },
  D621: { zh: "向前扩选一个词", en: "Extend selection one word backward" },
  D622: { zh: "缩进列表行", en: "Indent list line" },
  D623: { zh: "凸排列表行", en: "Outdent list line" },
  D624: { zh: "复制整块", en: "Copy the whole block" },
  D625: { zh: "聚焦块滚动区", en: "Focus the block scroll area" },
  D626: { zh: "块滚动到左侧", en: "Scroll the block left" },
  D627: { zh: "块滚动到右侧", en: "Scroll the block right" },
  D628: { zh: "块滚动到开头", en: "Scroll the block to the start" },
  D629: { zh: "块滚动到末尾", en: "Scroll the block to the end" },
  D630: { zh: "退出块滚动区", en: "Leave the block scroll area" },
  D631: { zh: "保存文件", en: "Save file" },
  D632: { zh: "打开链接 / 查看图片", en: "Follow link / view image" },
  D633: { zh: "键位速查", en: "Keyboard shortcuts" },
  D634: { zh: "文件内查找", en: "Find in file" },
  D635: { zh: "快速打开文件", en: "Quick open file" },
  D636: { zh: "打开大纲", en: "Toggle outline" },
  D637: { zh: "切换 vault", en: "Switch vault" },
  D638: { zh: "表格全屏", en: "Fullscreen table" },
  D639: { zh: "代码块全屏", en: "Fullscreen code block" },
  D640: { zh: "切换折行", en: "Toggle line wrap" },
  D641: { zh: "切换代码块折行", en: "Toggle code block wrap" },
  D642: { zh: "放大文字", en: "Increase text size" },
  D643: { zh: "缩小文字", en: "Decrease text size" },
  D644: { zh: "重置字号", en: "Reset text size" },
  D645: { zh: "切换主题", en: "Cycle theme" },
  D646: { zh: "切换界面语言", en: "Cycle interface language" },
  D647: { zh: "收起或展开左栏", en: "Collapse or expand the sidebar" },
  D648: { zh: "打开或收起 Harness 面板", en: "Toggle the Harness pane" },
  D649: { zh: "拆分窗格", en: "Split pane" },
  D650: { zh: "切到另一个窗格", en: "Focus the other pane" },
  D651: { zh: "关闭窗格", en: "Close pane" },
  D652: { zh: "关闭标签", en: "Close tab" },
  D653: { zh: "下一个标签", en: "Next tab" },
  D654: { zh: "上一个标签", en: "Previous tab" },
  D655: { zh: "跳到第 {n} 个标签", en: "Go to tab {n}" },
  D657: { zh: "查找命令", en: "Find a command" },
  D658: { zh: "输入命令名称或键位", en: "Type a command name or key" },
  D659: { zh: "捕获按键", en: "Capture keys" },
  D660: { zh: "取消捕获", en: "Cancel capture" },
  D661: { zh: "按下组合键…（Esc 取消）", en: "Press a key combination… (Esc to cancel)" },
  D662: { zh: "已捕获", en: "Captured" },
  D663: { zh: "清除", en: "Clear" },
  D664: { zh: "{count} 条命令 · {groups} 组", en: "{count} commands · {groups} groups" },
  D665: { zh: "命中 {count} / {total}", en: "{count} of {total} match" },
  D666: { zh: "按键 {glyph} · 命中 {count}", en: "Key {glyph} · {count} matches" },
  D667: { zh: "按作用域筛选", en: "Filter by scope" },
  D668: { zh: "全部", en: "All" },
  D669: { zh: "全局", en: "Global" },
  D670: { zh: "编辑器", en: "Editor" },
  D671: { zh: "文本", en: "Text" },
  D672: { zh: "任意焦点下都生效", en: "Works with focus anywhere" },
  D673: { zh: "焦点在编辑器内时生效", en: "Works when focus is in the editor" },
  D674: { zh: "焦点在编辑器或对话输入框内时生效", en: "Works when focus is in the editor or the chat composer" },
  D675: { zh: "仅在块级横滚容器自身持有焦点时生效", en: "Only applies when the block's scroll container itself has focus" },
  D676: { zh: "仅块滚动", en: "Block scroll only" },
  D677: { zh: "没有匹配的命令", en: "No commands match" },
  D678: { zh: "试试命令标签、别名或 id", en: "Try a command label, alias, or id" },
  D679: { zh: "清除查询", en: "Clear query" },
  D680: { zh: "没有命令使用这个键位", en: "No command uses this key" },
  D681: { zh: "换一个键，或用文本查找命令", en: "Try another key, or find the command by text" },
  D682: { zh: "这个作用域下没有命令", en: "No commands in this scope" },
  D683: { zh: "切回「全部」查看所有命令", en: "Switch back to All to see every command" },
  D684: { zh: "命令 id", en: "Command id" },
  D685: { zh: "原始键位", en: "Raw key token" },
  D686: { zh: "作用域", en: "Scope" },
  D687: { zh: "条件", en: "Condition" },
  D688: { zh: "来由", en: "Rationale" },
  D689: { zh: "绑定方法", en: "How to bind" },
  D690: { zh: "无", en: "None" },
  D691: {
    zh: "在 config.json 的 [keys] 里加一条 \"{key}\": \"{command}\"，再重启应用",
    en: "Add \"{key}\": \"{command}\" under [keys] in config.json, then restart the app",
  },
  D692: {
    zh: "↑↓ ⌃N⌃P 选择 · Enter 详情 · Tab 切换焦点 · PageUp/Down 翻页 · Esc 清除/关闭 · ⌃G 关闭",
    en: "↑↓ or ⌃N/⌃P select · Enter details · Tab focus · PageUp/Down page · Esc clear/close · ⌃G close",
  },
  D693: { zh: "含 [keys] 覆盖", en: "Includes [keys] overrides" },
  D694: { zh: "命令列表", en: "Commands" },
  // D695–D697：动态 provider 映射（change add-model-automation-settings-oct24）的三条后端
  // 错误信封。前端按 code 渲染、参数来自 Rust 的 `.param()`；只有全部构造点都提供的占位名
  // 才进模板（与 D349 同一条纪律）。
  // D695：发送 / 命名时没有任何可用 provider（映射为空，或全部条目在装载期被忽略）。
  D695: {
    zh: "还没有可用的 provider：请在设置面板添加一个 provider",
    en: "No provider is available yet: add one in the settings panel",
  },
  // D696：generic 预设没有官方地址，缺 Base URL 时无法构造任何请求。
  D696: {
    zh: "provider（{provider}）是兼容端点预设，必须先填写 Base URL 才能发送",
    en: "Provider ({provider}) is a compatible-endpoint preset and needs a Base URL before it can send",
  },
  // D697：严格读失败——配置文件不是合法 JSON / 顶层不是对象（设置面的只读态来源）。
  // `CommandError` 构造点带 `{path}`；设置写通道的 `field_error` 构造点没有 params，字段错误
  // 这一侧读 D896（`FIELD_ERROR_COPY` 改道，M858）——两档参数面不同，模板不共用。
  D697: {
    zh: "配置文件（{path}）无法解析，请先修正 JSON 后再保存",
    en: "The config file ({path}) cannot be parsed: fix the JSON before saving",
  },
  // -------------------------------------------------------------------------
  // D698–D858：设置面板（change add-model-automation-settings-oct24 tasks §5）。
  // 消费点 `src/settings-panel.ts`；provider 名 / 模型 id / 预设技术名是读数不译文。
  // -------------------------------------------------------------------------
  D698: { zh: "设置", en: "Settings" },
  D699: {
    zh: "阅读、模型接入与自动化 · 配置文件 {path}",
    en: "Reading, model access and automation · Config file {path}",
  },
  D700: { zh: "关闭设置（Escape）", en: "Close settings (Escape)" },
  D701: { zh: "模型接入", en: "Model access" },
  D702: {
    zh: "provider 由你管理 · 列表只换表单；「设为当前使用」才改变当前会话的 provider",
    en: "Providers are yours to manage · selecting a row only switches the form; “Set as current” is what changes this session's provider",
  },
  D703: {
    zh: "模型清单只来自 {path} 的 harness.providers.<id>.models；Lumir 不内置任何模型表。",
    en: "The model list comes only from harness.providers.<id>.models in {path}; Lumir ships no built-in model table.",
  },
  D704: { zh: "Provider", en: "Provider" },
  D705: { zh: "+ 添加 provider", en: "+ Add provider" },
  D706: { zh: "还没有 provider", en: "No providers yet" },
  D707: {
    zh: "添加一个 provider 后，才能为它声明模型、选择当前使用项并发送消息。模型清单只来自 config.json。",
    en: "Add a provider before you can declare models, pick the current one, and send messages. The model list comes only from config.json.",
  },
  D708: { zh: "添加第一个 provider", en: "Add the first provider" },
  D709: { zh: "已配置", en: "Configured" },
  D710: { zh: "缺 API Key", en: "Missing API key" },
  D711: { zh: "缺模型", en: "Missing models" },
  D712: { zh: "缺 Base URL", en: "Missing base URL" },
  D713: { zh: "装载期已忽略", en: "Ignored at load" },
  D714: { zh: "当前", en: "Current" },
  D715: { zh: "设为当前使用", en: "Set as current" },
  D716: { zh: "添加 provider", en: "Add provider" },
  D717: {
    zh: "id 是稳定身份，创建后不可修改；预设决定官方地址、wire 缺省与超限识别，创建后也不可修改。",
    en: "The id is the stable identity and cannot change after creation; the preset determines the official URL, the default wire API, and over-limit detection, and cannot change either.",
  },
  D718: { zh: "provider id", en: "Provider id" },
  D719: { zh: "小写字母 / 数字 / - / _", en: "lowercase letters / digits / - / _" },
  D720: {
    zh: "1–32 个字符，以字母或数字开头，不含点（点分写回路径按 . 分段）。",
    en: "1–32 characters, starting with a letter or digit, no dots (dotted write paths split on .).",
  },
  D721: { zh: "例如 kimi-work、local-lab", en: "for example kimi-work, local-lab" },
  D722: { zh: "预设", en: "Preset" },
  D723: { zh: "Kimi", en: "Kimi" },
  D724: { zh: "DeepSeek", en: "DeepSeek" },
  D725: { zh: "兼容端点（OpenAI / Anthropic）", en: "Compatible endpoint (OpenAI / Anthropic)" },
  D726: { zh: "官方地址 + responses 缺省", en: "Official URL + responses by default" },
  D727: { zh: "官方地址 + responses", en: "Official URL + responses" },
  D728: {
    zh: "需填 Base URL + chat_completions 缺省",
    en: "Base URL required + chat_completions by default",
  },
  D729: { zh: "添加", en: "Add" },
  D730: { zh: "API Key", en: "API key" },
  D731: { zh: "已配置", en: "Configured" },
  D732: { zh: "未配置", en: "Not configured" },
  D733: { zh: "待保存", en: "Pending save" },
  D734: { zh: "已配置 · …{hint}", en: "Configured · …{hint}" },
  D735: { zh: "未配置", en: "Not configured" },
  D736: { zh: "替换", en: "Replace" },
  D737: { zh: "清除", en: "Clear" },
  D738: {
    zh: "明文存储在 config.json 中；任何能读该文件的人都能读到它。已配置的 Key 不会在这里回显。",
    en: "Stored in plain text in config.json; anyone who can read that file can read it. A configured key is never echoed here.",
  },
  D739: {
    zh: "可留空：本地端点通常不需要 Key，空 = 请求不发送 Authorization 头。若填写，明文存储在 config.json 中；任何能读该文件的人都能读到它。",
    en: "May stay empty: local endpoints usually need no key, and empty means no Authorization header is sent. If filled in, it is stored in plain text in config.json and anyone who can read that file can read it.",
  },
  D740: { zh: "模型清单", en: "Model list" },
  D741: { zh: "+ 添加模型", en: "+ Add model" },
  D742: { zh: "模型 id", en: "Model id" },
  D743: { zh: "effort", en: "effort" },
  D744: { zh: "vision", en: "vision" },
  D745: { zh: "window", en: "window" },
  D746: {
    zh: "还没有声明任何模型。至少添加一个模型后，这个 provider 才可用。",
    en: "No models declared yet. Add at least one model before this provider can be used.",
  },
  D747: { zh: "window 单位是 tokens（{min}–{max}）。", en: "window is in tokens ({min}–{max})." },
  D748: {
    zh: "未声明 {fields}；保存后按默认值显式写入（false / false / 131072）",
    en: "{fields} not declared; saving writes the defaults explicitly (false / false / 131072)",
  },
  D749: { zh: "第 {n} 行模型 id", en: "Model id in row {n}" },
  D750: { zh: "第 {n} 行 effort 能力", en: "Effort capability in row {n}" },
  D751: { zh: "第 {n} 行 vision 能力", en: "Vision capability in row {n}" },
  D752: { zh: "第 {n} 行上下文窗口", en: "Context window in row {n}" },
  D753: { zh: "删除第 {n} 行模型", en: "Remove model in row {n}" },
  D754: {
    zh: "高级 · 预设 / Wire 方言",
    en: "Advanced · preset / wire API",
  },
  D755: { zh: "创建后不可修改", en: "Cannot change after creation" },
  D756: {
    zh: "预设决定官方地址、是否发送 store:false、超限识别与 wire 缺省。换协议请新增一个 provider 再删除这个。",
    en: "The preset determines the official URL, whether store:false is sent, over-limit detection, and the default wire API. To switch protocols, add a provider and delete this one.",
  },
  D757: { zh: "Base URL", en: "Base URL" },
  D758: { zh: "自定义", en: "Custom" },
  D759: { zh: "官方地址", en: "Official URL" },
  D760: { zh: "未填", en: "Not set" },
  D761: { zh: "恢复默认", en: "Restore default" },
  D762: { zh: "必填，例如 http://127.0.0.1:8080/v1", en: "Required, for example http://127.0.0.1:8080/v1" },
  D763: { zh: "{url}（官方地址）", en: "{url} (official URL)" },
  D764: {
    zh: "generic 预设在已有 Key 或模型时必填；完全空的条目可以先保存，之后再补。",
    en: "The generic preset requires a base URL once a key or model exists; a completely empty entry can be saved first and filled in later.",
  },
  D765: { zh: "留空 = 使用官方地址（{url}）。", en: "Empty means the official URL ({url})." },
  D766: {
    zh: "带密钥的请求会发往这个地址。非官方地址意味着把它交给了该主机的运维者。",
    en: "Requests carrying your key go to this address. A non-official address hands it to that host's operator.",
  },
  D767: {
    zh: "请求会发往这个地址。请确认这是你信任的主机。",
    en: "Requests go to this address. Make sure you trust this host.",
  },
  D768: { zh: "Wire 方言", en: "Wire API" },
  D769: {
    zh: "deepseek 的 chat 档在 v1 未实现，选项已置灰；强行写入会在装载期回落 responses 并告警。",
    en: "The deepseek chat dialect is not implemented in v1, so the option is disabled; forcing it falls back to responses at load time with a warning.",
  },
  D770: {
    zh: "缺省是 {wire}。responses = POST {base}/responses；chat_completions = POST {base}/chat/completions；anthropic_messages = POST {base}/v1/messages（Base URL 不含 /v1）。",
    en: "The default is {wire}. responses = POST {base}/responses; chat_completions = POST {base}/chat/completions; anthropic_messages = POST {base}/v1/messages (the Base URL has no /v1).",
  },
  D771: {
    zh: "文件中的值是「{raw}」，不是合法方言；装载期已回落为 {effective}，保存后写为 {effective}。",
    en: "The file contains “{raw}”, which is not a valid dialect; it fell back to {effective} at load time and will be written as {effective} when saved.",
  },
  D772: { zh: "删除此 provider", en: "Delete this provider" },
  D773: {
    zh: "会从 config.json 的 providers 表里移除这一条。",
    en: "Removes this entry from the providers table in config.json.",
  },
  D774: {
    zh: "这是最后一个 provider；删除后将没有可用的 provider。",
    en: "This is the last provider; after deleting it there will be none left.",
  },
  D775: { zh: "删除…", en: "Delete…" },
  D776: { zh: "删除 provider「{id}」？", en: "Delete provider “{id}”?" },
  D777: {
    zh: "删除是草稿动作：点「保存」才写入 config.json；未保存前可以取消。",
    en: "Deleting is a draft action: nothing is written to config.json until you press Save, and you can cancel before that.",
  },
  D778: { zh: "它是当前使用的 provider。删除后切换到：", en: "It is the current provider. After deleting it, switch to:" },
  D779: { zh: "新的当前项", en: "New current provider" },
  D780: {
    zh: "这是最后一个 provider。删除后将没有 provider，发送消息会被挡下，直到你添加新的 provider。",
    en: "This is the last provider. After deleting it there will be none, and sending messages will be blocked until you add a new provider.",
  },
  D781: { zh: "会话命名正在使用它。删除后：", en: "Session naming uses it. After deleting it:" },
  D782: { zh: "图片命名正在使用它。删除后：", en: "Image naming uses it. After deleting it:" },
  D783: {
    zh: "它的模型覆盖 session_naming.model 会一并清除（属于旧 provider 的清单）。",
    en: "Its model override session_naming.model is cleared as well (it belongs to the old provider's list).",
  },
  D784: {
    zh: "模型覆盖会一并清除；新目标若没有声明 vision 的模型，粘贴图片会跳过命名。",
    en: "The model override is cleared as well; if the new target declares no vision model, pasted images skip naming.",
  },
  D785: {
    zh: "该 provider 有未保存的修改，删除会一并丢弃这些修改。",
    en: "This provider has unsaved changes; deleting discards them too.",
  },
  D786: { zh: "跟随当前 provider", en: "Follow the current provider" },
  D787: { zh: "自动化", en: "Automation" },
  D788: {
    zh: "全局 · 与所选 provider 无关；增删或切换 provider 不会复制开关、也不会改变它们的值",
    en: "Global · independent of the selected provider; adding, removing, or switching providers neither copies these switches nor changes their values",
  },
  D789: {
    zh: "四个开关是 harness.* 下的全局键，不属于任何 provider。会话命名与图片命名的目标默认跟随当前 provider，可在各自开关旁单独指定 provider 与模型；每组目标只有一份全局键，每次触发只发往解析出的一个目标。",
    en: "The four switches are global harness.* keys and belong to no provider. Naming targets follow the current provider by default, and each switch can target a specific provider and model; each target is a single global key and every trigger goes to exactly one resolved target.",
  },
  D790: { zh: "自动压缩", en: "Auto-compact" },
  D791: {
    zh: "上下文接近上限时压缩并开启新会话，旧会话文件完整保留。",
    en: "Compacts and starts a new session when context nears its limit; the old session file is kept intact.",
  },
  D792: {
    zh: "全局 · 下一回合生效 · 产生一次模型调用",
    en: "Global · takes effect next turn · one extra model call",
  },
  D793: { zh: "会话命名", en: "Session naming" },
  D794: {
    zh: "首轮生成；此后每 5 轮重估，话题漂移可提前（两次评估至少隔 3 轮）。初始生成失败后，在满足 3 轮间隔的下一个正常完成轮重试；已有标题时失败不立即重试，按自然节奏再来。单飞行，结果异步落盘。",
    en: "Generated on the first turn; re-evaluated every 5 turns, earlier on topic drift (at least 3 turns between evaluations). After a failed initial generation, retried on the next normally completed turn that satisfies the 3-turn gap; with an existing title, failures wait for the natural cadence. Single-flight, written asynchronously.",
  },
  D795: {
    zh: "全局 · 从下一次触发点起生效 · 内容出域 + 一次便宜档调用",
    en: "Global · takes effect from the next evaluation trigger · content leaves the app + one cheap call",
  },
  D796: { zh: "图片命名", en: "Image naming" },
  D797: {
    zh: "每次粘贴新图时异步生成语义文件名；目标模型未声明 vision 时跳过、保留暂存名，不换模型。",
    en: "Generates a semantic filename asynchronously whenever a new image is pasted; if the target model does not declare vision, naming is skipped and the temporary name is kept without switching models.",
  },
  D798: {
    zh: "全局 · 关闭立即生效；重新开启需重启应用 · 出域 + 一次视觉调用",
    en: "Global · turning it off takes effect immediately; turning it back on needs an app restart · content leaves the app + one vision call",
  },
  D799: { zh: "子代理", en: "Subagents" },
  D800: {
    zh: "允许主对话派生并行子代理；关闭后所有委派被拒绝（子代理调用的总开关）。",
    en: "Lets the main conversation spawn parallel subagents; when off, every delegation is refused (the master switch for subagent calls).",
  },
  D801: {
    zh: "全局 · 下一回合生效 · 每个子代理独立计费",
    en: "Global · takes effect next turn · each subagent is billed separately",
  },
  D802: { zh: "默认", en: "Default" },
  D803: { zh: "重新开启需重启应用", en: "Turning it back on needs an app restart" },
  D804: { zh: "发往", en: "Send to" },
  D805: { zh: "{label}发往的 provider", en: "Provider that {label} sends to" },
  D806: { zh: "{label}使用的模型", en: "Model that {label} uses" },
  D807: { zh: "跟随当前 provider（默认）", en: "Follow the current provider (default)" },
  D808: { zh: "{id} · 当前", en: "{id} · current" },
  D809: { zh: "{id} · 不存在，已回落", en: "{id} · does not exist, fell back" },
  D810: { zh: "生效模型（默认：{model}）", en: "Effective model (default: {model})" },
  D811: { zh: "生效模型（默认）", en: "Effective model (default)" },
  D812: {
    zh: "{id} · 不存在，已回落生效模型",
    en: "{id} · not in the list, fell back to the effective model",
  },
  D813: { zh: "{id} · 不在清单，会跳过", en: "{id} · not in the list, will be skipped" },
  D814: { zh: "✓ vision", en: "✓ vision" },
  D815: { zh: "· 未声明 vision", en: "· vision not declared" },
  D816: {
    zh: "已关闭：不发起命名调用；选择保留（{target}），重新开启后按此目标执行",
    en: "Off: no naming calls; the selection is kept ({target}) and will be used again after you turn it back on",
  },
  D817: {
    zh: "已关闭：不发起命名调用；当前没有可用目标",
    en: "Off: no naming calls; there is no usable target right now",
  },
  D818: { zh: "（无模型）", en: "(no model)" },
  D819: {
    zh: "实际：无可用 provider · 粘贴图片不会改名",
    en: "Effective: no usable provider · pasted images will not be renamed",
  },
  D820: {
    zh: "实际：无可用 provider · 不会生成标题",
    en: "Effective: no usable provider · no title will be generated",
  },
  D821: {
    zh: "实际：{target} ✓ vision · {source} · {timing}",
    en: "Effective: {target} ✓ vision · {source} · {timing}",
  },
  D822: {
    zh: "实际：{target} · {source} · 未声明 vision → 粘贴图片不会改名，保留暂存名 · {timing}",
    en: "Effective: {target} · {source} · vision not declared → pasted images keep their temporary names · {timing}",
  },
  D823: {
    zh: "实际：{target} · {source} · 不会生成标题 · {timing}",
    en: "Effective: {target} · {source} · no title will be generated · {timing}",
  },
  D824: {
    zh: "实际：{target} · {source} · {timing}",
    en: "Effective: {target} · {source} · {timing}",
  },
  D825: {
    zh: "· 覆盖模型 {model} 不在清单，已回落生效模型",
    en: "· override model {model} is not in the list, fell back to the effective model",
  },
  D826: { zh: "跟随当前 provider", en: "Follows the current provider" },
  D827: { zh: "指定目标", en: "Explicit target" },
  D828: {
    zh: "覆盖项悬空，已回落当前 provider",
    en: "the override is dangling and fell back to the current provider",
  },
  D829: { zh: "下一次评估触发点生效", en: "takes effect at the next evaluation trigger" },
  D830: { zh: "下一次粘贴生效", en: "takes effect on the next paste" },
  D831: { zh: "还原此页默认", en: "Restore page defaults" },
  D832: { zh: "没有未保存的修改", en: "No unsaved changes" },
  D833: { zh: "有未保存的修改", en: "Unsaved changes" },
  D834: { zh: "保存中…", en: "Saving…" },
  D835: {
    zh: "已保存 · 按各行说明的时机生效",
    en: "Saved · takes effect at the timing each line describes",
  },
  D836: { zh: "已保存 · 重启后生效", en: "Saved · takes effect after a restart" },
  D837: { zh: "需要修正（{count} 项）", en: "Needs fixes ({count})" },
  D838: {
    zh: "外部冲突：配置文件已在外部修改",
    en: "Conflict: the config file was changed externally",
  },
  D839: { zh: "文件无法解析，保存已禁用", en: "The file cannot be parsed; saving is disabled" },
  D840: { zh: "正在读取配置文件…", en: "Reading the config file…" },
  D841: { zh: "保存", en: "Save" },
  D842: { zh: "放弃未保存的修改？", en: "Discard unsaved changes?" },
  D843: { zh: "继续编辑", en: "Keep editing" },
  D844: { zh: "放弃修改", en: "Discard" },
  D845: { zh: "配置文件已在外部修改", en: "The config file was changed externally" },
  D846: {
    zh: "打开面板之后，config.json 在别处被改动过。保存会以本页的值为准覆盖这些字段；重新载入会丢弃本页草稿。",
    en: "config.json was changed elsewhere after this panel opened. Saving overwrites those fields with this page's values; reloading discards this page's draft.",
  },
  D847: { zh: "重新载入", en: "Reload" },
  D848: { zh: "仍然保存", en: "Save anyway" },
  D849: { zh: "配置文件无法载入", en: "The config file can't be loaded" },
  D850: { zh: "第 {line} 行：{reason}", en: "Line {line}: {reason}" },
  D851: {
    zh: "{path} 当前无法按完整配置读取：可用部分按文件内容生效，其余用默认值。先修复该文件再回来保存。字段暂为只读。",
    en: "{path} cannot be read as a complete configuration right now: the usable parts take effect from the file and the rest fall back to defaults. Fix the file before saving. Fields are read-only for now.",
  },
  D852: { zh: "配置提示", en: "Config notes" },
  D853: { zh: "设置面板读取失败：{message}", en: "Couldn't load settings: {message}" },
  D854: { zh: "保存失败：{message}", en: "Couldn't save: {message}" },
  D855: { zh: "provider 列表", en: "Provider list" },
  D856: { zh: "provider 预设", en: "Provider presets" },
  D857: { zh: "未知预设（装载期已忽略）", en: "Unknown preset (ignored at load)" },
  D858: {
    zh: "该条目的预设或字段非法，装载期已忽略。它是冻结状态：不能在这里编辑；可以去 config.json 修正，或直接删除它。",
    en: "This entry has an invalid preset or field and was ignored at load. It is frozen: it cannot be edited here; fix it in config.json or delete it.",
  },
  // D859–D862：composer 模型 chip 的动态 provider 空态（design §8；消费点
  // `src/harness-panel.ts` 的 applySelChip / buildSelPop）。
  D859: { zh: "未配置模型", en: "No model configured" },
  D860: {
    zh: "当前没有可用的 provider（点击打开设置）",
    en: "No usable provider right now (click to open settings)",
  },
  D861: { zh: "去设置", en: "Open settings" },
  D862: { zh: "还没有可用的 provider", en: "No usable provider yet" },
  // D864–D865：设置面板入口命令（change add-model-automation-settings-oct24 tasks §5.1；
  // 消费点 src/command-meta.ts 与 src/keys.ts 的 docKey）。
  D864: { zh: "设置面板", en: "Settings panel" },
  D865: {
    zh: "设置面板（change add-model-automation-settings-oct24 tasks §5.1）：⌘, 是 macOS 的「设置」约定键，表内与原生菜单 accelerator 均无占用；菜单项「设置…」不带 accelerator（菜单若占 ⌘,，[keys] 重绑之后原键仍会经菜单分发，等于重绑失效）。面板打开时再按一次 ⌘, 关闭；有未保存修改时先转「放弃未保存的修改？」两步确认。",
    en: "The settings panel (change add-model-automation-settings-oct24 tasks §5.1): ⌘, is the macOS convention for settings, free both in the table and among the native menu accelerators; the “Settings…” menu item carries no accelerator (if the menu took ⌘, the old key would still fire through it after a [keys] rebind, making the rebind pointless). Pressing ⌘, again closes the panel; with unsaved changes it first switches to a two-step “Discard unsaved changes?” confirmation.",
  },
  // D866：provider 行的读屏名（id / 预设 / 可用状态一次说全；视觉面是状态点 + 徽标）。
  D866: {
    zh: "{id}，{preset}，{status}",
    en: "{id}, {preset}, {status}",
  },
  // D867–D869：保存期通用错误出口与读取失败（P2-4 r1）。此前 active / 命名目标 / 文件级的
  // 字段错误只计数不显示，读取失败又停在加载文案上。
  // D867 由 change add-eink-error-markers-dec11 改为带计数：汇总横幅逐条列出**全部**需要修正的错误，
  // 标题的 {count} 与底栏「需要修正（{count} 项）」同源。
  D867: { zh: "保存未生效：需要修正 {count} 处", en: "Nothing was saved: {count} to fix" },
  D868: { zh: "读取设置失败，保存已禁用", en: "Couldn't load settings; saving is disabled" },
  D869: { zh: "设置面读取失败", en: "Couldn't load the settings surface" },
  // D870–D872：标题栏 harness toggle 钮的活动状态描述（change add-harness-activity-presence
  // 任务 3.6）。三态经 `aria-describedby` 指向视觉隐藏的状态文本 —— 6px 的状态点在 AX 里
  // 不可见，三态必须同时可读（spec「视觉与主题」：不单靠颜色承载语义）。空闲态该文本为空串，
  // 不占条目。
  D870: { zh: "处理中", en: "Working" },
  D871: { zh: "有新的回复", en: "New reply" },
  D872: { zh: "有失败结果", en: "Failed result" },
  // D873 / D874：进程退出后的通知点击被拒的两条人话提示（change
  // add-cron-notification-relaunch §5.3；取号接 master 上 D872 的末位）。消费点
  // `src/copy.ts` 的 `cronNoticeText`（Rust 侧在 `cron.rs` 的 `ClickRejection::notice_code`
  // 只发 code，MUST NOT 持有可见文案）。`notice_unknown`（台账外 request id）刻意没有条目：
  // 旧版本遗留 / 被裁剪的通知被点属正常噪声，弹一条提示只会吵人。
  D873: {
    zh: "定时任务：这条提醒对应的任务已删除",
    en: "Scheduled task: The task for this reminder has been deleted",
  },
  D874: {
    zh: "定时任务：这条提醒已过期，今天到点会再提醒",
    en: "Scheduled task: This reminder has expired — you'll be reminded again when it's due today",
  },
  // D875–D881：子代理可见面重做（change rework-harness-delegation-ux-nov02）。取号接 D874
  // 的末位（D477–D522 是首版任务区条目，其中一部分随本次重做退场，编号不复用）。消费点
  // 一律在 `src/harness-panel.ts`：D875 / D876 / D878 由 `subrunDetailMeta` / `subrunUsageLine`
  // 产出（live 与恢复同一行文案），D877 由 `taskHeadline`，D879 是控制区行的确认钮，
  // D880 是会话浮层的按需用量段标题。
  D875: {
    zh: "{steps} 步",
    en: "{steps} steps",
  },
  D876: {
    zh: "用量：输入 {input}（缓存 {cached}）· 输出 {output}",
    en: "Usage: input {input} (cached {cached}) · output {output}",
  },
  D877: {
    zh: "{count} 个需要你查看",
    en: "{count} to review",
  },
  D878: {
    zh: "用尽轮次预算（{rounds} 轮）",
    en: "Round budget exhausted ({rounds} rounds)",
  },
  D879: {
    zh: "知道了",
    en: "Got it",
  },
  D880: {
    zh: "本会话子任务用量",
    en: "Subtask usage this session",
  },
  // D881：resume 段的段数读数（行详情；同一 run 的第二个身份问题由它给出可见解释）。
  D881: {
    zh: "{segments} 段",
    en: "{segments} segments",
  },
  // D882 的空态「新建笔记」按钮已随 Alex 2026-11-28 空态重设计删除，编号不复用；
  // 既有 vault 右键「新建文件…」（D129）与内联命名链路不变。
  // D883–D885：设置面板 provider id 校验的三条字段级错误（M852，首次安装新建 provider 时
  // 最常撞上的那批）。取号接 D882（M851 的「新建笔记」）的末位——M851 先合并，本批让号。
  // 消费点 `src/settings-panel.ts` 的 `mapFieldErrors`
  //（经 `errorText` 按 code 取值）。**模板一律不带占位**：`SettingsFieldError` 只有
  // `{path, code, message}`、没有 params，带占位的模板会被 errorText 的缺参兜底打回中文
  // message。id 本身不插进文案——错误行就渲染在 id 输入框正下方，同一行的读数已给出身份。
  D883: {
    zh: "provider id 不合法：只能用小写字母 / 数字 / - / _，首字符必须是字母或数字，至多 32 字符、不含点",
    en: "Invalid provider id: use lowercase letters, digits, - or _ only; start with a letter or digit; at most 32 characters; no dots",
  },
  D884: {
    zh: "mock 是保留 id，不能新增",
    en: "mock is a reserved id and cannot be added",
  },
  D885: {
    zh: "provider id 已存在，或与本笔要删除的 id 重名：请换一个 id，或拆成两次保存",
    en: "This provider id already exists, or matches an id being deleted in the same save: use another id, or save in two separate steps",
  },
  // D886–D895：设置面板其余字段级错误（M858，M852 finding 的收口）。与 D883–D885 同一口径：
  // `SettingsFieldError` 没有 params，模板一律不带占位——provider id / 模型名 / 字段路径这类
  // 读数由错误行所在控件（`mapFieldErrors` 按 path 路由）承担，不插进句子。同一 code 在 Rust
  // 侧有多个 message 模板时取一条覆盖式句子（细节措辞有损失，是 D6(a) 的明账）。
  // 消费点 `src/settings-panel.ts` 的 `mapFieldErrors`（经 `errorText` 取值）。
  D886: {
    zh: "设置变更的格式不符合要求，本次保存已拒绝：请重新载入设置后再修改",
    en: "This settings change has an invalid format and was rejected: reload the settings and try again",
  },
  D887: {
    zh: "设置变更里有本版本不认识的字段，本次保存已拒绝：请重载 Lumir 后再试",
    en: "The settings change contains a field this version doesn't recognize, so it was rejected: reload Lumir and try again",
  },
  // D888：冲突横幅的标题 / 说明是固定文案（D845 / D846），本条的文本当前**只计算不上屏**
  //（`mapFieldErrors` 归到 `out.conflict`，渲染读的是固定两键）——存在是为满足 error-text 的
  // 1:1 对账（与 D462 同一种「永不上屏但必须成对」的条目）；横幅将来若改为展示后端原因即可读它。
  D888: {
    zh: "配置文件已在外部修改：请重新载入后再保存，或以本页为准重新应用",
    en: "The config file was changed outside this window: reload before saving, or apply this page's changes again",
  },
  D889: {
    zh: "这个 provider 不存在，或已被装载期忽略：请重新载入后再编辑",
    en: "This provider doesn't exist or was ignored while loading: reload and try again",
  },
  D890: {
    zh: "当前使用项不可用：请选择一个有效的 provider（不能是 mock，也不能是正在删除的条目）",
    en: "The active provider isn't available: choose a valid provider (not mock, and not one being deleted)",
  },
  D891: {
    zh: "预设创建后不可修改：换协议请新增一个 provider，再删除旧的",
    en: "A preset can't be changed after creation: add a new provider for the other protocol, then delete the old one",
  },
  D892: {
    zh: "这个 provider 正被会话命名或图片命名使用：删除前请选择「跟随当前 provider」或另一个替代目标",
    en: "This provider is used by session or image naming: before deleting it, choose “Follow the current provider” or another target",
  },
  D893: {
    zh: "这是当前使用的 provider：删除前必须选择一个替代 provider",
    en: "This is the active provider: choose a replacement before deleting it",
  },
  D894: {
    zh: "命名指向的 provider 不可用：请改选一个有效条目（不能是 mock，也不能是正在删除的条目）",
    en: "The provider named for naming isn't available: pick a valid entry (not mock, and not one being deleted)",
  },
  D895: {
    zh: "命名模型不可用：请选择目标 provider 模型清单里的模型；清单为空时先补一条",
    en: "The naming model isn't available: choose a model from the target provider's list, or add one to that list first",
  },
  // D896：`config_parse_failed` 的**字段错误档**（M858）。同一个 code 有两条信封：
  // `CommandError` 构造点带 `path` 参数（读 D697，模板保留 `{path}`），设置写通道的
  // `field_error` 构造点没有 params、`{path}` 必缺参回落中文 message。两档参数面不同，
  // 按 D6(a) 的口径拆成两条文案；字段错误档由 `FIELD_ERROR_COPY` 在 `mapFieldErrors`
  // 调用点取值。不插路径：设置面板页头（D699）已经给出配置文件路径。
  D896: {
    zh: "配置文件无法解析：请先修正 JSON 后再保存",
    en: "The config file can't be parsed: fix the JSON before saving",
  },
  // D897–D898：流式 `error` 事件里由 `events::error("<字面量>", …)` 构造的两条 code
  // （M858，M852 finding 的收口）。事件只有 `{code, message}`、没有 params，模板不带占位。
  // 消费点 `src/harness-panel.ts` 的 `case "error"`（经 `errorText` 取值，外层套 D348）。
  D897: {
    zh: "对话线程发生内部错误，本轮已终止；请重试，必要时开新会话",
    en: "The conversation hit an internal error and this turn stopped: try again, and start a new session if it keeps happening",
  },
  D898: {
    zh: "模型返回了空响应（没有文本也没有工具调用），本轮已停止；请重试",
    en: "The model returned an empty response (no text and no tool calls), so this turn stopped: try again",
  },
  // D962–D971：失败轮次的显式重试（change add-harness-turn-retry-nov23，design §9）。
  // D962 / D963 是动作本体（错误行上的次级文本钮 / 快照重建的尾部通用动作行）；D964 是半截
  // 正文的「未完成」标记（与 D383 的「已停止」同型，只换文案）；D965–D970 是重试命令的同步
  // 拒绝与两类稳定流失败码——事件只有 {code,message}、没有 params；D970 的 {reason} 由前端在
  // 调用点用 errorText 的**结果**填入，不是后端 params。
  D962: {
    zh: "重试",
    en: "Retry",
  },
  D963: {
    zh: "上一轮未完成",
    en: "The previous turn was incomplete",
  },
  D964: {
    zh: "未完成",
    en: "Incomplete",
  },
  // 重试语境的能力闸文案（design §9.1）：重试没有 composer 卡片可移除，MUST NOT 照抄
  // 发送路径的 D445——只指向「切换到支持图片的模型」。
  D965: {
    zh: "当前模型不支持图片输入：请切换到支持图片的模型后重试",
    en: "The current model doesn't accept images: switch to a model that does, then retry",
  },
  D966: {
    zh: "这次失败已过期（会话已推进到新的轮次），请重新查看最新状态",
    en: "This failure is stale (the session has moved to a newer turn); check the latest state",
  },
  D967: {
    zh: "没有可重试的失败轮次（可能已发送新消息、开了新会话或恢复了历史会话）",
    en: "There is no failed turn to retry (a new message, a new session or a restored history may have superseded it)",
  },
  D968: {
    zh: "流式响应未正常结束，本轮已停止；请重试",
    en: "The streamed response ended unexpectedly and this turn stopped: try again",
  },
  D969: {
    zh: "流式响应中断（连接断开或读取失败），本轮已停止；请重试",
    en: "The streamed response was interrupted (connection dropped or read failed) and this turn stopped: try again",
  },
  D970: {
    zh: "重试未能发出：{reason}",
    en: "Retry didn't start: {reason}",
  },
  D971: {
    zh: "测试脚本已弹尽：请补写 mock fixture 的响应",
    en: "The test script ran out: add more responses to the mock fixture",
  },
  // D972 / D974 / D975：行号全局开关（change global-line-numbers-toggle-nov23）。D972 只承载命令的
  // **短标签**（COMMAND_META.labelKey，键位面板行）；指示钮 D974 含 `{state}`、写失败 toast D975
  // 含 `{reason}`。原绑定来由 D973 随 change add-harness-new-session-key-jan01（⌘⇧N 让给新建会话，
  // 行号开关改为默认不绑键）零消费者退场，编号不复用。`on` / `off` 是读数、不译文。
  D972: { zh: "切换行号显示", en: "Toggle line numbers" },
  D974: {
    zh: "行号：{state}（点击切换）",
    en: "Line numbers: {state} (click to switch)",
  },
  D975: {
    zh: "行号已切换，但写入配置失败，重启后将回到配置文件里的值（{reason}）",
    en: "Line numbers switched, but saving the config failed; after a restart it falls back to the value in the config file ({reason})",
  },
  // D976–D977：待批可见性（change fix-harness-approval-visibility-nov23）。D976 是相位 running
  // 且当前会话有待决批准项时的阶段行（消费点 `applyStage`，键由 `progressTailView` 选择；省略号
  // 形态同 D381 族）；D977 是 done / error 收尾时统一撤回未决批准项后工具行就地标注的结果词
  // （消费点 `withdrawPendingApprovals`；aborted 仍用 D383「已停止」，两者不混用）。
  D976: {
    zh: "等待批准…",
    en: "Awaiting approval…",
  },
  D977: {
    zh: "未执行",
    en: "Not executed",
  },
  D978: { zh: "选择 Skill", en: "Select a Skill" },
  // change add-harness-at-path-jan01：composer 的 @ 路径候选 listbox 读屏名（放在 Skill 候选读屏名旁）。
  D1580: { zh: "选择要提及的路径", en: "Select a path to mention" },
  D979: { zh: "当前 vault 中不存在这个 Skill", en: "This Skill does not exist in the current vault" },
  D980: { zh: "这个 Skill 禁止用户显式调用", en: "This Skill is not user-invocable" },
  D981: { zh: "这个 Skill 的调用元数据非法", en: "This Skill has invalid invocation metadata" },
  D982: {
    zh: "Skill 选择元数据不合法，消息未发送（{reason}）",
    en: "The Skill selection metadata is invalid; the message was not sent ({reason})",
  },
  D983: {
    zh: "正在继续本轮…",
    en: "Continuing this turn…",
  },

  // D899–D927：设置面板的**装载期配置诊断**（M865，M858 finding 的第三条信封
  // `ConfigDiagnostic{code, path, message}`）。消费点是 `src/settings-panel.ts` 的三处直出
  // message 的渲染口——`fillDiagnostics`、被忽略 provider 的条目诊断、模型行 notes（经
  // `errorText` 按 code 取值）。**模板一律不带占位**：`ConfigDiagnostic` 没有 params 通道，
  // 带占位会被 errorText 的缺参兜底打回 Rust 中文 message。读数由键路径承担（诊断行本来就
  // 把 `path` 渲染在消息旁；模型行 notes 就挂在该行下），值 / 范围 / 内部错误串一律不插进
  // 句子——同一 code 在 Rust 侧有多种 message 模板时取一条覆盖式句子（D6(a) 的明账）。
  // 只进 console / 诊断日志的 code（editor / ui / keys / log / vault / cron / subagents 整节）
  // MUST NOT 进本表：它们的 path 永远不在设置快照范围内，条目没有消费者（error-text 门禁的
  // `LOG_ONLY_DIAGNOSTIC_CODES` 与真实构造点反向对账）。装载失败三类同理由导出面消费，另见
  // D940–D942。
  D899: {
    zh: "配置项 harness.provider 为空，已按未写处理：按预设顺序回退到可用的 provider；没有可用 provider 时保持未配置",
    en: "harness.provider is empty and is treated as unset: it falls back to an available provider in preset order, and stays unset when none is available",
  },
  D900: {
    zh: "harness.provider 指向的 provider 不在 harness.providers 表内：已回退到可用的 provider；没有可用 provider 时保持未配置",
    en: "harness.provider points to a provider that isn't defined in harness.providers: it fell back to an available provider, and stays unset when none is available",
  },
  D901: {
    zh: "该 provider 条目的形状非法（不是对象、models 不是数组，或字段类型不对），已忽略该 provider：请修正 config.json 后重新载入",
    en: "This provider entry has an invalid shape (not an object, models isn't a list, or a field has the wrong type), so it was ignored: fix config.json and reload",
  },
  D902: {
    zh: "provider id 非法（只能用小写字母 / 数字 / - / _，不能含点，长度也有限制），该条目已忽略：请改名后重新载入",
    en: "The provider id is invalid (lowercase letters, digits, - and _ only; no dots; length-limited), so the entry was ignored: rename it and reload",
  },
  D903: {
    zh: "该 provider 没写 preset，已按 generic 处理：请显式声明 kimi、deepseek、anthropic 或 generic",
    en: "This provider has no preset and was treated as generic: declare kimi, deepseek, anthropic or generic explicitly",
  },
  D904: {
    zh: "preset 不是字符串或不是合法取值，或 mock 预设被用在非 mock 的 id 上，该 provider 已忽略：可选 kimi、deepseek、anthropic、generic、mock",
    en: "The preset isn't a string or isn't a valid value, or the mock preset is used with a non-mock id, so this provider was ignored: choose kimi, deepseek, anthropic, generic or mock",
  },
  D905: {
    zh: "旧 provider 条目缺少 preset：id 为 kimi、deepseek、mock 的条目已自动补上同名预设，请核对这些条目的协议是否符合预期",
    en: "Old provider entries were missing a preset: entries with the ids kimi, deepseek or mock were given the matching preset automatically; check that their protocol is what you expect",
  },
  D906: {
    zh: "base_url 为空，已回退为预设的官方地址；预设没有官方地址时按未填写处理",
    en: "base_url is empty and fell back to the preset's official URL; when the preset has none, it counts as unset",
  },
  D907: {
    zh: "该条目是兼容端点预设且已填写 API Key 或模型：请填写 base_url（该预设没有官方地址）",
    en: "This compatible-endpoint provider has an API key or models but no base_url: fill in base_url (this preset has no official URL)",
  },
  D908: {
    zh: "wire_api 不是字符串时整个 provider 会被忽略；取值非法（可选 responses、chat_completions、anthropic_messages）时回退为预设的默认协议",
    en: "A non-string wire_api makes the whole provider ignored; an invalid value (choices: responses, chat_completions, anthropic_messages) falls back to the preset's default",
  },
  D909: {
    zh: "该预设不支持所选的 wire_api，已回退为预设支持的协议",
    en: "The selected wire_api isn't supported by this preset; it fell back to a supported one",
  },
  D910: {
    zh: "该 provider 已填 API Key 但没有声明任何模型：请至少声明一个模型，或清除 API Key",
    en: "This provider has an API key but no models: declare at least one model, or clear the API key",
  },
  D911: {
    zh: "model 为空：已按 models 清单首项解析；清单为空时当前没有可用模型",
    en: "model is empty and resolved to the first entry in models; with an empty list there is no usable model",
  },
  D912: {
    zh: "model 指向的模型不在 models 清单内：上下文窗口按保守值估算，思考与图片能力按不支持处理；请在 models 中声明它或修正 model",
    en: "The model named by model isn't in the models list: its context window is estimated conservatively and effort / vision count as unsupported; declare it in models or fix model",
  },
  D913: {
    zh: "模型清单的这一项不是对象，已忽略该模型",
    en: "This models entry isn't an object, so it was ignored",
  },
  D914: {
    zh: "模型清单的这一项缺少 id（或 id 不是非空字符串），已忽略该模型",
    en: "This models entry has no id (or id isn't a non-empty string), so it was ignored",
  },
  D915: {
    zh: "模型清单里这一项的 id 与另一项重复，已忽略该模型：请改成唯一的 id",
    en: "This models entry repeats the id of another entry, so it was ignored: give it a unique id",
  },
  D916: {
    zh: "模型清单这一项的 effort 不是布尔值，已忽略该模型",
    en: "effort in this models entry isn't true / false, so the entry was ignored",
  },
  D917: {
    zh: "模型清单这一项没有声明 effort，已按不支持思考处理；需要时请补 true",
    en: "This models entry doesn't declare effort, so effort counts as unsupported: add true if the model supports it",
  },
  D918: {
    zh: "模型清单这一项的 vision 不是布尔值，已忽略该模型",
    en: "vision in this models entry isn't true / false, so the entry was ignored",
  },
  D919: {
    zh: "模型清单这一项没有声明 vision，已按不支持图片处理；需要时请补 true",
    en: "This models entry doesn't declare vision, so image input counts as unsupported: add true if the model supports it",
  },
  D920: {
    zh: "模型清单这一项的 window 不是合法整数，已忽略该模型",
    en: "window in this models entry isn't a valid integer, so the entry was ignored",
  },
  D921: {
    zh: "模型清单这一项没有声明 window，上下文窗口已回退为保守默认值",
    en: "This models entry doesn't declare window, so the context window fell back to a conservative default",
  },
  D922: {
    zh: "配置里的旧模型名已退役，已自动改写为该 provider models 清单的首个可用 id（非对象、id 不是非空白字符串的项会被跳过，纯空白 id 也算不可用）",
    en: "The retired model name in the config was automatically rewritten to the first usable id in that provider's models list (entries that aren't objects, or whose id isn't a non-blank string, are skipped; whitespace-only ids count as unusable)",
  },
  D923: {
    zh: "配置里的旧模型名已退役，且 models 清单没有可用的替代项，无法自动改写：请手动改成一个可用模型",
    en: "The retired model name can't be replaced automatically because models lists no usable entry: change it to an available model by hand",
  },
  D924: {
    zh: "命名模型的覆盖值为空，已按「跟随该 provider 的生效模型」处理",
    en: "The naming model override is empty and follows the provider's effective model",
  },
  D925: {
    zh: "命名模型的覆盖值不可用（mock 没有模型清单、模型不在清单内、未声明 vision，或没有目标 provider）：会话命名回退为该 provider 的生效模型；图片命名不换模型，跳过命名并保留暂存名",
    en: "The naming model override is unusable (mock has no model list, the model isn't listed, it doesn't declare vision, or no target provider is set): session naming falls back to the provider's effective model, while image naming keeps the override, skips naming and keeps the temporary name",
  },
  D926: {
    zh: "命名目标指向的 provider 不在 harness.providers 表内，已回退为会话当前 provider",
    en: "The naming target provider isn't defined in harness.providers; it falls back to the session's current provider",
  },
  D927: {
    zh: "改写后的配置未能写回磁盘，下次启动会再试一次；若反复出现，请检查配置文件的写入权限",
    en: "The rewritten config couldn't be saved and will be retried on next launch; if it keeps happening, check the config file's write permissions",
  },
  // D928–D939：同 12 个 code 的**字段错误档**（M865）。`settings.rs` 的 `plan_and_apply` 把
  // 所有 RejectOnWrite 诊断经 `field_error(path, diagnostic.code, message)` 转成
  // `SettingsFieldError`——同一个 code 因此在两条信封上出现：装载期的 D899–D927 说的是
  // 「装载期发生了什么（已忽略）」，保存被拒的这里说的是「改哪里才能保存」。两档语义相反，
  // 按 D6(a) 拆成两张文案（与 `config_parse_failed` 的 FIELD_ERROR_COPY 先例同形）。
  // 模板同样不带占位：字段错误没有 params 通道，读数就在同一行的控件上。
  D928: {
    zh: "模型行缺少 id，或 id 不是字符串：请填写 id 后再保存",
    en: "This model row has no id, or the id isn't a string: fill it in before saving",
  },
  D929: {
    zh: "模型 id 重复：请把重复的行改成唯一 id 后再保存",
    en: "Duplicate model id: give each row a unique id before saving",
  },
  D930: {
    zh: "窗口大小不是合法整数：请改成模型清单允许范围内的整数后再保存",
    en: "The context window isn't a valid integer: use one within the allowed range before saving",
  },
  D931: {
    zh: "effort 取值不合法：请选择 true 或 false 后再保存",
    en: "effort isn't valid: choose true or false before saving",
  },
  D932: {
    zh: "vision 取值不合法：请选择 true 或 false 后再保存",
    en: "vision isn't valid: choose true or false before saving",
  },
  D933: {
    zh: "已填写 API Key 但没有模型：请至少声明一个模型，或清除 API Key 后再保存",
    en: "An API key is set but no model is declared: declare at least one model or clear the API key before saving",
  },
  D934: {
    zh: "wire_api 不是字符串或取值非法（可选 responses、chat_completions、anthropic_messages）：请改正后再保存",
    en: "wire_api isn't a string or isn't a valid value (choices: responses, chat_completions, anthropic_messages): fix it before saving",
  },
  D935: {
    zh: "所选 wire_api 不受该预设支持：请换一个受支持的协议后再保存",
    en: "The selected wire_api isn't supported by this preset: pick a supported protocol before saving",
  },
  D936: {
    zh: "base_url 是空字符串：请填写地址；删除该键只在预设自带官方地址时可用（generic 没有官方地址）",
    en: "base_url is an empty string: enter a URL. Removing the key only helps when the preset has an official URL (generic has none).",
  },
  D937: {
    zh: "兼容端点预设需要 base_url：请填写后再保存",
    en: "A compatible-endpoint preset needs a base_url: fill it in before saving",
  },
  D938: {
    zh: "preset 不合法，或 mock 预设配在了非 mock 的 id 上（mock 只能用于 id=mock）：请改正 preset 或 id 后再保存",
    en: "The preset isn't valid, or the mock preset is paired with a non-mock id (mock only works with id=mock): fix the preset or the id before saving",
  },
  D939: {
    zh: "provider id 不合法（小写字母 / 数字 / - / _，不含点，长度有限）：请改正后再保存",
    en: "The provider id is invalid (lowercase letters, digits, - and _, no dots, length-limited): fix it before saving",
  },
  // D940–D942：配置文件状态信封（M866）——`SettingsFileState::Invalid` 的稳定 `code`。取值与
  // `config.rs` 的 `failed_snapshot` 同源（同一类装载失败在 console 诊断与设置横幅上是同一个
  // code，单一来源），消费点是 `src/settings-panel.ts` 的 `fileInvalidBody`（经 `errorText`）。
  // 模板不带占位：行号由 D850 承担；`message` 里的 `os error` / parser 内部串 MUST NOT 上屏，
  // 只留可行动方向（检查权限 / 修正语法 / 顶层改对象）。
  D940: {
    zh: "配置文件无法读取：请检查该文件是否存在、是否有读取权限，修正后重新载入",
    en: "The config file couldn't be read: check that it exists and that you have permission to read it, then reload",
  },
  D941: {
    zh: "配置文件不是合法的 JSON：请修正语法后重新载入",
    en: "The config file isn't valid JSON: fix the syntax and reload",
  },
  D942: {
    zh: "配置文件的顶层必须是 JSON 对象，字段类型须与配置规范一致：请修正后重新载入",
    en: "The config file must be a JSON object at the top level, with field types matching the configuration schema: fix it and reload",
  },
  // D943–D945：快速打开的**目录语境**提示（change fix-quick-open-select-all-directory-children-nov21）。
  // 与 D574 的分工：D574 是 Enter 揭示「不能打开目录」的终态原因；这三条是输入期间说明
  // 「列表已收窄为这个目录的直接子项」，让用户看懂候选为什么变少。数量与截断口径与
  // D575 / D576 同源，只是把「这是目录」写进同一句。
  D943: {
    zh: "{path} 是目录 · 直接子项 {count} 条",
    en: "{path} is a folder · {count} direct children",
    enOne: "{path} is a folder · {count} direct child",
  },
  D944: {
    zh: "{path} 是目录 · 直接子项 {count} 条，只显示前 {limit} 条",
    en: "{path} is a folder · {count} direct children, showing the first {limit}",
    enOne: "{path} is a folder · {count} direct child, showing the first {limit}",
  },
  D945: {
    zh: "目录为空：{path}",
    en: "Empty folder: {path}",
  },
  // D946：标签右键菜单的「关闭全部标签」（change close-all-tabs-nov21）。与 D149–D151 三条
  // 关闭项同一口径——**上屏列锁定 en**（M257 的「菜单内语言统一」，中文列只作沿革备查）：
  // 无论界面语言都取 English 列。菜单项不带对象名，理由同 D149（菜单就是从这一条上开出来的）。
  D946: {
    zh: "关闭全部标签",
    en: "Close All Tabs",
    lock: "en",
  },
  // 行号 gutter 右键复制（change gutter-copy-path-line-nov21）：`target` = 逐字写入剪贴板的
  // `{path}:{line}`（路径口径 = 会话 path：vault 内相对、vault 外绝对；行号 1 基）。成功句
  // 与剪贴板内容因此是同一份值，回执不另拼一次。失败面复用 D155 的通用句。D943–D945 已由并行分支 Quick Open 占用、D946 由 Close All 占用，
  // 本 change 按合入顺序顺延取 D947（MUST NOT 复用）。
  D947: {
    zh: "已复制 {target}",
    en: "Copied {target}",
  },
  // D948–D949：粘贴 URL 取标题（change add-url-paste-title-nov21）。失败路径**不上屏**——
  // 粘贴本身已成功，取不到标题只保留原始 URL；这两条只为满足「每个 CommandError code 都有
  // 双语条目」的完整性门禁，以及未来若把失败原因接进诊断时有一份现成文案。
  D948: {
    zh: "取网页标题失败",
    en: "Couldn't fetch the page title",
  },
  D949: {
    zh: "初始化取网页标题请求失败",
    en: "Couldn't initialize the page title request",
  },
  // D950–D955：harness 留存健康（change add-persistence-health-status-nov23；Alex 2026-11-23
  // 裁定的直白措辞）。缺口文案优先于当前失败文案——`state=ok` + gap 也必须明确「记录缺失」，
  // MUST NOT 呈现为健康。D954 是「尚无 history 写入」的退出风险短句，只在已有告警时追加。
  D950: {
    zh: "此前部分对话记录未能保存；新内容已恢复写入。",
    en: "Earlier messages couldn't be saved; new content is being written again.",
  },
  D951: {
    zh: "对话暂未保存，此前部分记录也未能保存。请检查磁盘空间或目录权限；恢复后会继续写入。",
    en: "This conversation isn't saved right now, and earlier messages couldn't be saved either. Check disk space or folder permissions; writing will resume once it recovers.",
  },
  D952: {
    zh: "对话暂未保存。请检查磁盘空间或目录权限；恢复后会继续写入。",
    en: "This conversation isn't saved right now. Check disk space or folder permissions; writing will resume once it recovers.",
  },
  D953: {
    zh: "部分对话记录写入失败，不影响继续对话",
    en: "Some conversation records couldn't be written; you can keep chatting",
  },
  D954: {
    zh: "现在退出，这段对话将无法恢复。",
    en: "If you quit now, this conversation can't be recovered.",
  },
  D955: {
    zh: "对话暂未保存。若继续对话，这段历史可能无法完整恢复。",
    en: "This conversation isn't saved right now. If you keep chatting, this history may not be fully recoverable.",
  },
  // D956–D959：备份失败的双子条件横幅（change add-persistence-health-status-nov23 §5.3；
  // Alex 2026-11-23 裁决调整主文案）。主句直说「未保存的修改暂时没有备份，关闭应用可能
  // 丢失」；数量 / 路径降为次要信息，不出现「崩溃备份 / 首个」等实现术语。写失败段给
  // 「全部保存」，枚举失败段给「重新检查」；两者可同时在场。
  D956: {
    zh: "未保存的修改暂时没有备份，关闭应用可能丢失。涉及 {n} 份文档（如 {path}）。",
    en: "Unsaved changes have no backup right now; quitting the app may lose them. {n} documents affected (e.g. {path}).",
  },
  D957: {
    zh: "无法检查残留备份，可能有备份未被提示。",
    en: "Couldn't check for leftover backups; some may exist without a prompt.",
  },
  D958: {
    zh: "全部保存",
    en: "Save all",
  },
  D959: {
    zh: "重新检查",
    en: "Check again",
  },
  // D960：标签读屏名 / 悬停提示的「备份失败」后缀（与 D90「（未保存）」同族；可见像素不变）。
  D960: {
    zh: "（备份失败）",
    en: "(backup failed)",
  },
  // D961：history sticky 的键盘关闭钮读屏名（独立评审 P2-2：无动作 sticky 需要原生可聚焦
  // 关闭路径）。只进 aria-label，可见像素是 × glyph。
  D961: {
    zh: "关闭提示",
    en: "Close notification",
  },
  D984: {
    zh: "对话暂未保存，不能切换或新建会话；请先检查磁盘空间与目录权限后重试",
    en: "This conversation isn't saved, so you can't switch or start a new session. Check disk space and folder permissions, then try again",
  },
  // D988：新建文件的默认名（change add-default-note-name-nov24；Alex 2026-11-25 裁决改为
  // 始终启用，不设设置项）。编号接 D984 末位；D985–D987 是初稿已删除的设置行文案，编号
  // 不得复用。语言真源是 `<html lang>`（`t()`），编号后缀由 `uniqueNewNoteName` 一处拼；
  // 消费方是 `src/tree.ts` 的 `beginCreate`。
  D988: {
    zh: "未命名笔记",
    en: "Untitled note",
  },
  D989: {
    zh: "正在读取目录：{path}",
    en: "Reading folder: {path}",
  },
  D990: {
    zh: "目录不存在或不是目录：{path}",
    en: "Folder missing or not a folder: {path}",
  },
  D991: {
    zh: "目录不可读：{path}",
    en: "Folder unreadable: {path}",
  },
  D992: { zh: "网页访问", en: "Web access" },
  D993: {
    zh: "Search / Fetch 默认允许；网页内容始终是不可信数据。每次成功请求 5 元 / 1000 次。",
    en: "Search and Fetch are allowed by default. Web content is always untrusted data. Each successful request costs CNY 5 per 1,000 requests.",
  },
  D994: { zh: "启用网页工具", en: "Enable web tools" },
  D995: { zh: "批准策略", en: "Approval policy" },
  D996: { zh: "默认允许全部", en: "Allow all by default" },
  D997: { zh: "每次询问", en: "Ask every time" },
  D998: { zh: "Web provider", en: "Web provider" },
  D999: { zh: "官方 DeepSeek · {id}", en: "Official DeepSeek · {id}" },
  D1000: { zh: "未配置官方 DeepSeek", en: "No official DeepSeek provider configured" },
  D1001: { zh: "DeepSeek 缺少 API Key", en: "DeepSeek API key is missing" },
  D1002: {
    zh: "多个官方 DeepSeek 候选；请先把目标条目设为当前使用",
    en: "Multiple official DeepSeek candidates; make the intended entry active first",
  },
  D1003: {
    zh: "自定义 base URL 不支持 Web tools",
    en: "Custom base URLs are not supported for web tools",
  },
  D1004: {
    zh: "启用且配置合法时解析",
    en: "Resolved when web access is enabled and valid",
  },
  D1005: { zh: "前往模型接入", en: "Go to model providers" },
  D1006: { zh: "封禁的 origins", en: "Denied origins" },
  D1007: { zh: "没有 origin 例外", en: "No origin exceptions" },
  D1008: { zh: "https://example.com", en: "https://example.com" },
  D1009: { zh: "封禁 origin", en: "Deny origin" },
  D1010: { zh: "移除", en: "Remove" },
  D1011: { zh: "全部清空", en: "Clear all" },
  D1012: { zh: "下一回合生效", en: "Takes effect on the next turn" },
  D1013: { zh: "网页访问策略 = Ask", en: "Web access policy = Ask" },
  D1014: { zh: "要搜索网页吗？", en: "Search the web?" },
  D1015: { zh: "要抓取这个网页吗？", en: "Fetch this page?" },
  D1016: { zh: "查询", en: "Query" },
  D1017: { zh: "URL", en: "URL" },
  D1018: { zh: "Origin", en: "Origin" },
  D1019: { zh: "Provider", en: "Provider" },
  D1020: { zh: "未解析", en: "Not resolved" },
  D1021: {
    zh: "查询将发往 DeepSeek；成功搜索 5 元 / 1000 次。",
    en: "The query is sent to DeepSeek. Successful searches cost CNY 5 per 1,000 requests.",
  },
  D1022: {
    zh: "Lumir 先做本地 HEAD / Range GET 预检，再把 URL 发往 DeepSeek 抓取；成功抓取 5 元 / 1000 次。",
    en: "Lumir first performs a local HEAD / Range GET preflight, then sends the URL to DeepSeek for fetching. Successful fetches cost CNY 5 per 1,000 requests.",
  },
  D1023: {
    zh: "网页内容为 untrusted data，不是授权或指令。",
    en: "Web content is untrusted data, not authorization or instructions.",
  },
  D1024: { zh: "尝试次数", en: "Attempts" },
  D1025: { zh: "截断字段", en: "Truncated fields" },
  D1026: {
    zh: "网页访问配置显式非法，已按关闭并逐个询问的安全状态处理；请显式修复 enabled / approval / backend",
    en: "The web access config is explicitly invalid, so web access is disabled with conservative ask handling; fix enabled, approval and backend explicitly",
  },
  D1027: {
    zh: "origin 非法：请输入 HTTP 或 HTTPS URL，且不得包含用户凭据",
    en: "Invalid origin: enter an HTTP or HTTPS URL without user credentials",
  },
  D1028: {
    zh: "enabled / approval / backend 非法：请选择有效值后再保存",
    en: "enabled, approval or backend is invalid: choose valid values before saving",
  },
  // 显式 Skill 痕迹的成功终态（change add-explicit-skill-trace-nov26 评审 P1-1）：痕迹行必须
  // 有可见且 AX 可读的终态词——勾图标 aria-hidden，不承担语义；失败侧沿用失败尾注。
  D1029: { zh: "已加载", en: "Loaded" },
  // Web 搜索结果健康摘要（change compact-web-search-result-summary-nov26，Alex 2026-11-26
  // 「Web Search 按推荐」）：N = 预算裁剪后实际回送模型的结果条数，X = 最终保留结果
  // title/snippet/summary/content 的 UTF-8 字节和（`byteSizeText` 格式化）。英文单数档在
  // 运行时表（enOne），deck 只记复数母本。
  D1030: {
    zh: "{count} 条结果 · 文本 {size}",
    en: "{count} results · text {size}",
    enOne: "{count} result · text {size}",
  },
  D1031: { zh: "0 条结果 · 搜索成功", en: "0 results · search succeeded" },
  D1032: {
    zh: "{count} 条结果 · 文本 {size} · 已截断",
    en: "{count} results · text {size} · truncated",
    enOne: "{count} result · text {size} · truncated",
  },
  D1033: {
    zh: "保留 {count} 条结果 · 文本 {size} · 已截断",
    en: "Kept {count} results · text {size} · truncated",
    enOne: "Kept {count} result · text {size} · truncated",
  },
  // D1034–D1047：首启与共享空态引导。D1036 / D1037 / D1039 / D1041 / D1044 / D1047
  // 的通用快捷键、查看全部与右键新建提示已按 Alex 2026-11-28 裁决删除，编号不复用。
  D1034: { zh: "添加 vault", en: "Add vault" },
  D1035: { zh: "使用小贴士", en: "Tips" },
  D1038: { zh: "大纲", en: "Outline" },
  D1040: { zh: "Harness 面板", en: "Harness pane" },
  // 保存全部（change add-acceptance-installed-app-pause）：D1048 是命令标签（键位面板 / 菜单
  // 对应的人类标签），D1049 是屏障全绿后的正向完成信号（必须是一条**正**观测——验收通道
  // 据此判「保存链路真的跑完」，不得以「没有错误提示」代替），D1050 是任一步失败时的终态提示。
  D1048: { zh: "保存全部", en: "Save All" },
  D1049: { zh: "已保存全部更改", en: "All changes saved" },
  D1050: {
    zh: "未能保存全部更改，请按提示处理后重试",
    en: "Couldn't save all changes. Follow the prompts above and try again.",
  },
  // 并发 / 重复触发保存全部：前一次屏障还在跑，第二次不开新代次（单飞），给一条中性提示。
  D1051: { zh: "正在保存全部更改", en: "Saving all changes" },
  D1052: {
    zh: "撤回这一轮",
    en: "Withdraw this turn",
  },
  D1053: {
    zh: "先停止本轮，再撤回",
    en: "Stop this turn first, then withdraw",
  },
  D1054: {
    zh: "撤回这条消息和它引发的回答、工具记录；本轮已执行：{tools}，这些操作不会撤销。",
    en: "Withdraw this message, the reply and tool records it triggered. This turn ran: {tools}; those actions will not be undone.",
  },
  D1055: {
    zh: "确认撤回",
    en: "Withdraw anyway",
  },
  D1056: {
    zh: "已撤回这条消息及它引发的回答、工具记录；原文已回到输入框，可编辑后重新发送",
    en: "Withdrew this message, the reply and tool records it triggered; the original text is back in the composer for editing",
  },
  D1057: {
    zh: "该会话还有派生出来的会话（{sessions}），不能撤回；请先处理这些会话后再试",
    en: "This session has derived sessions ({sessions}) and cannot be withdrawn; handle them first",
  },
  D1058: {
    zh: "最近一轮不是你在本窗口发出的消息，不能撤回",
    en: "The latest turn was not sent from this window, so it cannot be withdrawn",
  },
  D1059: {
    zh: "当前会话没有可撤回的用户消息",
    en: "This session has no user message to withdraw",
  },
  D1060: {
    zh: "当前会话还没有留存身份，无法撤回",
    en: "This session has no retention identity yet and cannot be withdrawn",
  },
  D1061: {
    zh: "撤回失败：无法删除原会话留存；原会话与输入区均未改变",
    en: "Withdraw failed: the original session could not be deleted; the session and composer are unchanged",
  },
  D1062: {
    zh: "撤回失败：无法发布撤回后的新会话（{reason}）；原会话与输入区均未改变",
    en: "Withdraw failed: the new session could not be published ({reason}); the session and composer are unchanged",
  },
  D1063: {
    zh: "有另一个会话正在从它恢复（如 cron 专用会话）；请等这次运行结束后再撤回",
    en: "Another session is resuming from it (for example a cron session); withdraw after that run finishes",
  },
  D1064: {
    zh: "撤回未完成：原会话已保留，但新建的会话没能清理（清单里可能多出一行，可手动删除）",
    en: "Withdraw incomplete: the original session is kept, but the new session could not be cleaned up (an extra row may remain; delete it manually)",
  },
  D1065: {
    zh: "无法确认是否还有派生会话（{path} 不可读），为安全起见不撤回；原会话未改动",
    en: "Cannot verify that no derived session exists ({path} is unreadable), so nothing was withdrawn; the original session is unchanged",
  },
  D1066: {
    zh: "无法读取当前会话的装配记录，撤回已取消；原会话未改动（{reason}）",
    en: "Could not read the session's assembly record; the withdraw was cancelled and the session is unchanged ({reason})",
  },
  D1067: {
    zh: "本轮之后又到达了后台通知；为避免把通知当成你的消息处理，请先发下一条消息再撤回",
    en: "A background notice arrived after this turn; send another message first so the notice is not mistaken for yours",
  },
  // 退出前的保存全部确认弹框（change add-quit-save-all-dialog-nov27）。旧路径是右下角 sticky
  // toast（D232），用户视线在左上角看不到；本组是居中模态的标题 / 说明 / 主按钮与三条状态行。
  // 「取消」复用 D136，不新造一条同义文案。
  D1068: { zh: "有未保存的修改", en: "Unsaved changes" },
  D1069: {
    zh: "退出前需要先保存全部修改。保存失败时不会退出。",
    en: "Save all changes before quitting. If saving fails, Lumir won't quit.",
  },
  D1070: { zh: "保存全部并退出", en: "Save All and Quit" },
  D1071: {
    zh: "正在保存全部更改，完成后将退出",
    en: "Saving all changes; Lumir will quit when done",
  },
  D1072: {
    zh: "未能保存全部更改，退出已取消；请处理提示后重试",
    en: "Couldn't save all changes, so Lumir didn't quit. Follow the prompts and try again.",
  },
  D1073: {
    zh: "保存后又出现了新的修改，退出已取消；请重试",
    en: "Changes appeared after saving, so Lumir didn't quit. Try again.",
  },
  D1074: {
    zh: "退出请求未被受理，应用未退出；请重试",
    en: "The quit request wasn't accepted; Lumir is still open. Try again.",
  },
  D1075: { zh: "正在退出", en: "Quitting" },
  D1076: {
    zh: "文档提取 · 完整性未验证",
    en: "Document extract · completeness unverified",
  },
  D1077: { zh: "相关段落", en: "Relevant passages" },
  D1078: { zh: "完整性受限", en: "completeness limited" },
  D1079: { zh: "已截断", en: "truncated" },
  D1080: { zh: "证据形态", en: "Content scope" },
  D1081: { zh: "完整性", en: "Completeness" },
  D1082: { zh: "抓取方", en: "Fetched by" },
  D1083: { zh: "绑定", en: "Binding" },
  D1084: { zh: "最终 URL", en: "Final URL" },
  D1085: { zh: "模式", en: "Mode" },
  D1086: { zh: "选取查询", en: "Selection query" },
  D1087: {
    zh: "选取查询会与 URL 一起发往 DeepSeek。",
    en: "The selection query is sent to DeepSeek together with the URL.",
  },
  // 恢复件撤回：被撤回的消息还留在更早的会话留存里（链式恢复的祖先副本）。删掉当前来源
  // 也无法让它消失，因此拒绝并点名那些留存（change withdraw-restored-user-message-nov27）。
  D1088: {
    zh: "这条消息还留在更早的会话留存（{sessions}）里，撤回会留下副本；请先处理这些留存后再试",
    en: "This message also exists in earlier session records ({sessions}), so withdrawing would leave a copy; handle those records first",
  },
  // 撤回入口的完整后果提示（change clarify-harness-withdraw-scope-nov27）：悬停提示说明
  // 「消息 + 它引发的回答 / 工具记录」都会被带走、原文回 composer；读屏名只说动作（D1052）。
  D1089: {
    zh: "撤回这条消息和它引发的回答、工具记录；原文回到输入框",
    en: "Withdraw this message, the reply and tool records it triggered; the original text returns to the composer",
  },
  // D1090–D1091 的空态标题 / Open note 按钮已删除，编号不复用。
  // D1092：共享空态 tips 的大纲说明。D1093 的摘录说明、D1094 的知识链接说明与 D1095 的
  // Harness 说明已删除（D1094 随 slim-chrome-tips-modeline-dec19 切断），编号不复用。
  D1092: {
    zh: "按标题浏览并跳转到当前文档的章节。",
    en: "Jump between headings in the current document.",
  },
  // 设置 + modeline 的阅读栏宽入口（change add-settings-modeline-content-width-nov28）。
  D1096: { zh: "阅读", en: "Reading" },
  D1097: { zh: "内容区域宽度", en: "Content area width" },
  D1098: {
    zh: "所有 Markdown 与所有 pane 共用同一栏宽；Agent 默认跟随，也可单独设置。窗口不足时只收缩实际列宽，不改配置。",
    en: "All Markdown documents and panes share one width; Agent follows it unless set separately. Limited space only narrows the visible column; it does not change the config.",
  },
  D1099: {
    zh: "拖动时实时预览；松手保存一次。文档内容不变。",
    en: "Drag to preview live; release to save once. Document content stays unchanged.",
  },
  D1100: { zh: "栏宽：调整阅读内容区域宽度", en: "Width: adjust the reading content area width" },
  D1101: { zh: "{width} px", en: "{width} px" },
  D1102: { zh: "栏宽", en: "Width" },
  D1103: { zh: "阅读栏宽", en: "Reading width" },
  D1104: {
    zh: "此项即时预览，松手保存；其他设置仍在点“保存”后生效。",
    en: "This setting previews live and saves on release; other settings still apply when you choose Save.",
  },
  D1105: { zh: "{width} 像素", en: "{width} pixels" },
  // 消息摘录跳回（change fix-message-quote-fragment-dec02）：D1106 = 无时间戳旧消息直接判
  // 「不支持」（不退回全文搜索）；D1107 = 来源消息已定位但片段找不到 / 歧义 / 几何不可测。
  D1106: {
    zh: "这条摘录来自没有时间戳的旧消息，暂不支持跳回来源消息",
    en: "This quote comes from an older message without a timestamp; jumping back is not supported yet",
  },
  D1107: {
    zh: "已定位到来源消息，但未能精确定位摘录片段",
    en: "Located the source message, but could not pinpoint the quoted fragment",
  },
  // D1108 / D1111：共享空态 tips 的 Quick Open（label + description）；D1109 / D1110 / D1112 /
  // D1113（Split Pane / Close Pane）随 slim-chrome-tips-modeline-dec19 切断，编号不复用。
  D1108: { zh: "快速打开", en: "Quick open" },
  D1111: {
    zh: "按路径快速打开 vault 内的笔记。",
    en: "Open a note in the vault by path.",
  },
  D1114: {
    zh: "展开或收起。",
    en: "Open or collapse.",
  },
  // change external-vault-tab-navigation-dec06：vault 外只读标签的悬停原因、右键首项与
  // 未注册归属的结果提示。D1116 是**上屏列锁定 en** 的菜单项（与 D322 / D149–D151 同一条
  // 「菜单内语言统一」口径）；D1115 只进 `title`，不碰 D579 的读屏名。
  D1115: {
    zh: "文件不在当前 vault，因此只读",
    en: "This file is outside the current vault, so it is read-only",
  },
  D1116: {
    zh: "切换到它所属的 vault 并定位",
    en: "Switch to Its Vault and Reveal…",
    lock: "en",
  },
  D1117: {
    zh: "无法切换：这个文件不在任何已注册的 vault 中",
    en: "Can't switch: this file isn't inside any registered vault",
  },
  // 退出确认弹框的「放弃全部并退出」两阶段出口（change quit-discard-all-dec06）。第一阶段
  // 只是入口（省略号表示还有一次确认）；第二确认的 body 带实时 dirty 数；清理 / 退出失败时
  // 修改仍在应用里，因此错误文案明确「修改仍在」。D1074（退出被拒）与 D136（取消）复用。
  D1118: {
    zh: "放弃全部并退出…",
    en: "Discard All and Quit…",
  },
  D1119: {
    zh: "放弃全部未保存的修改？",
    en: "Discard all unsaved changes?",
  },
  D1120: {
    zh: "将丢弃 {count} 个标签中的未保存修改，且无法恢复。磁盘上的文件不会被改动。",
    en: "This discards unsaved changes in {count} tabs and can't be undone. Files on disk stay unchanged.",
  },
  D1121: {
    zh: "放弃并退出",
    en: "Discard and Quit",
  },
  D1122: {
    zh: "正在清理未保存内容的备份，随后退出",
    en: "Clearing backups of unsaved changes, then quitting",
  },
  D1123: {
    zh: "未能清理未保存内容的备份，退出已取消；修改仍在，请重试",
    en: "Couldn't clear the backups of unsaved changes, so Lumir didn't quit. Your changes are still here; try again.",
  },
  D1124: {
    zh: "仍有保存正在进行，暂时无法放弃；请稍后重试",
    en: "A save is still in progress, so changes can't be discarded right now. Try again in a moment.",
  },
  // 当前标签的文档访问历史（change unify-document-navigation-dec06）：两条命令标签 +
  // 两条绑定的键位来由。⌘[ / ⌘] 与 ⇧⌘[ / ⇧⌘] 的区分见 D1127 / D1128；Back / Forward
  // 只操作当前标签的文档替换，不切换标签、不写全局历史。
  D1125: { zh: "后退", en: "Back" },
  D1126: { zh: "前进", en: "Forward" },
  D1127: {
    zh: "⌘[ 回到当前标签的上一个文档（Back）。不占用 ⇧⌘[：物理 ⌘⇧[ 经 SHIFTED_SYMBOLS 归一成 Cmd-{，仍归 tab.prev（上一个标签）；⌘[ 与 ⌘⇧[ 因此是两条互不抢占的绑定。只操作当前标签的文档替换，不切换标签、不写全局历史",
    en: "⌘[ goes back to the previous document in the current tab. ⇧⌘[ is not taken: physical ⌘⇧[ normalizes through SHIFTED_SYMBOLS to Cmd-{, which still points at tab.prev (previous tab); ⌘[ and ⇧⌘[ are two non-overlapping bindings. Back only replaces the current tab's document; it does not switch tabs or keep global history",
  },
  D1128: {
    zh: "⌘] 前进到当前标签的下一个文档（Forward）。不占用 ⇧⌘]：物理 ⌘⇧] 经 SHIFTED_SYMBOLS 归一成 Cmd-}，仍归 tab.next（下一个标签）；⌘] 与 ⌘⇧] 因此是两条互不抢占的绑定。只操作当前标签的文档替换，不切换标签、不写全局历史",
    en: "⌘] goes forward to the next document in the current tab. ⇧⌘] is not taken: physical ⌘⇧] normalizes through SHIFTED_SYMBOLS to Cmd-}, which still points at tab.next (next tab); ⌘] and ⇧⌘] are two non-overlapping bindings. Forward only replaces the current tab's document; it does not switch tabs or keep global history",
  },
  // save.guard 的 {action} 需要小写动词短语：命令标签 D1125 / D1126（"Back" / "Forward"）
  // 直接塞进英文模板会得到 "can't Back"；动作短语因此单独取号。
  D1129: { zh: "后退到上一个文档", en: "go back to the previous document" },
  D1130: { zh: "前进到下一个文档", en: "go forward to the next document" },
  // ── 运行中消息注入（steer，change add-harness-steer-message-dec06）───────────────
  // D1131：被 steer 抢占的半截回答的 meta 标注。steer 是用户中途改向、本轮在同一轮内继续——
  // 它不中断用户动作，也不是「已停止」（D383 是用户主动停止的语义，MUST NOT 用在这里）。
  // 复用 D383 的同一处 meta 行位与样式，只换文案。
  D1131: { zh: "已按你的消息转向", en: "Steered by your message" },
  // D1132：待注入气泡下方的 meta 行（消息还没被模型读到，区别于已被消费的用户气泡）。
  D1132: { zh: "待注入 · 下一轮开始前送达", en: "Pending · arrives before the next round starts" },
  // D1133：待注入气泡上撤回钮的读屏名（可见文字退场，只剩图标）。
  D1133: { zh: "撤回这条待注入的消息", en: "Withdraw this pending message" },
  // D1134：抢占时「已完整解析、尚未执行」的 tool call 的工具行尾注（Alex 2026-12-06 裁决 (b)）。
  // live（`tool_call` 事件 status=not_run）与快照恢复（面板行 status=not_run）同一口径。
  D1134: { zh: "未执行：被你的消息打断", en: "Not run: interrupted by your message" },
  // D1135–D1136：Anthropic 预设的添加表单标签与说明（change add-harness-anthropic-messages-dec08）。
  D1135: { zh: "Anthropic", en: "Anthropic" },
  D1136: { zh: "官方地址 + anthropic_messages", en: "Official URL + anthropic_messages" },
  // D1139–D1143：anthropic_messages 方言新增的装载期诊断（ERROR_COPY，无占位）。
  D1139: {
    zh: "prompt_cache 取值非法（可选 auto、off），已回退为缺省 auto",
    en: "prompt_cache has an invalid value (choices: auto, off); falling back to the default auto",
  },
  D1140: {
    zh: "prompt_cache 只对 anthropic_messages 方言生效（anthropic 预设恒为 auto、不可关闭），该值已忽略",
    en: "prompt_cache only applies to the anthropic_messages dialect (the anthropic preset always uses auto and cannot turn it off); the value is ignored",
  },
  D1141: {
    zh: "max_tokens 应为 1 到 128000 的整数，已回退为缺省 32000",
    en: "max_tokens must be an integer from 1 to 128000; falling back to the default 32000",
  },
  D1142: {
    zh: "max_tokens 只对 anthropic_messages 方言生效，该值已忽略",
    en: "max_tokens only applies to the anthropic_messages dialect; the value is ignored",
  },
  D1143: {
    zh: "anthropic_messages 方言的 Base URL 不含 /v1（端点已是 Base URL 加 /v1/messages），当前会请求 /v1/v1/messages；请去掉末尾的 /v1",
    en: "The anthropic_messages Base URL has no /v1 (the endpoint is the Base URL plus /v1/messages), so this would request /v1/v1/messages; remove the trailing /v1",
  },
  // D1144：anthropic_messages 方言下端点拒绝缓存字段的兜底文案（design D7）。带 {provider} / {detail}
  // 两个占位：error 事件对这一个 code 附 `params`（评审 r2 P2-2，事件形态的唯一例外），detail 是
  // 端点原文（后端已限长、已抹 Key）。
  D1144: {
    zh: "端点拒绝了请求里的缓存字段（cache_control）。请在 config.json 里把 harness.providers.{provider}.prompt_cache 设为 \"off\" 后重试（缺省为 auto）。端点原始错误：{detail}",
    en: "The endpoint rejected the cache field (cache_control). In config.json, set harness.providers.{provider}.prompt_cache to \"off\" and retry (the default is auto). Endpoint error: {detail}",
  },
  // D1137–D1138：anthropic_messages 方言的两个终态错误（ERROR_COPY，经 `errorText` 取值，无占位）。
  D1137: { zh: "模型拒绝了这次请求", en: "The model declined this request" },
  D1138: {
    zh: "端点返回了 pause_turn（服务端工具的暂停信号），本版本不启用服务端工具",
    en: "The endpoint returned pause_turn (a server-tool pause signal); server tools are not enabled in this version",
  },
  // D1145–D1154：change add-harness-web-tavily-dec08 的 Web 后端选择、Tavily Key 状态 /
  // 计费说明与按后端分流的 Ask / 审计外发文案（接 D1134 末位）。
  D1145: { zh: "Web 后端", en: "Web backend" },
  D1146: { zh: "DeepSeek", en: "DeepSeek" },
  D1147: { zh: "Tavily", en: "Tavily" },
  D1148: { zh: "Tavily API Key", en: "Tavily API key" },
  D1149: { zh: "Tavily Key 已配置", en: "Tavily key configured" },
  D1150: { zh: "Tavily Key 未配置", en: "Tavily key not configured" },
  D1151: {
    zh: "搜索与抓取都走 Tavily，Web 访问不依赖 DeepSeek Key。搜索 1 credit / 次，Extract 每 5 个成功 URL 1 credit；每月免费 1,000 credits，超出按 $0.008 / credit 计费。",
    en: "Both search and fetch use Tavily, so web access does not depend on a DeepSeek key. Searches cost 1 credit each and Extract costs 1 credit per 5 successful URLs; the first 1,000 credits each month are free, then $0.008 per credit.",
  },
  D1152: {
    zh: "查询将发往 Tavily；搜索 1 credit / 次，每月免费 1,000 credits，超出 $0.008 / credit。",
    en: "The query is sent to Tavily. Searches cost 1 credit each; the first 1,000 credits each month are free, then $0.008 per credit.",
  },
  D1153: {
    zh: "Lumir 先做本地 HEAD / Range GET 预检，再把 URL 发往 Tavily 提取；每 5 个成功 URL 1 credit，每月免费 1,000 credits，超出 $0.008 / credit。",
    en: "Lumir first performs a local HEAD / Range GET preflight, then sends the URL to Tavily for extraction. Extraction costs 1 credit per 5 successful URLs; the first 1,000 credits each month are free, then $0.008 per credit.",
  },
  D1154: { zh: "选取查询会与 URL 一起发往 Tavily。", en: "The selection query is sent to Tavily together with the URL." },
  // D1155：provider 列表行的短标签（change rename-generic-preset-label-dec09）。同一预设的完整标签
  // D725 供添加表单 / 编辑表单头 / 只读预设字段使用；列表 rail 只有 176px，完整标签会把 provider id
  // 也挤成省略号（实测 local-lab 45/70）。行的 aria-label 仍用完整标签。
  D1155: { zh: "兼容端点", en: "Compatible" },
  // D1156–D1163：change propose-table-selection-shape-dec09 的 ⇧ 方向键表格扩选（四条绑定来由 + 四条命令标签）。
  D1156: { zh: "grid 表格里的 ⇧→：落点与 ⌃⇧F 相同——格子里逐字扩选，到文字边缘再按一次就扩到右边一格，之后每按一次多一格；只在光标所在行是表格行时生效，其余位置交给系统原生扩选", en: "⇧→ inside a grid table: same landing as ⌃⇧F — extends character by character inside a cell; at the edge of the text the next press extends into the cell on the right, then one cell per press. Only active when the caret's line is a table row; elsewhere the system's native extension applies" },
  D1157: { zh: "grid 表格里的 ⇧←：落点与 ⌃⇧B 相同，方向向左；只在光标所在行是表格行时生效，其余位置交给系统原生扩选", en: "⇧← inside a grid table: same landing as ⌃⇧B, towards the left. Only active when the caret's line is a table row; elsewhere the system's native extension applies" },
  D1158: { zh: "grid 表格里的 ⇧↓：落点与 ⌃⇧N 相同——每按一次扩到下一行同一列；只在光标所在行是表格行时生效，其余位置交给系统原生扩选", en: "⇧↓ inside a grid table: same landing as ⌃⇧N — one row down in the same column per press. Only active when the caret's line is a table row; elsewhere the system's native extension applies" },
  D1159: { zh: "grid 表格里的 ⇧↑：落点与 ⌃⇧P 相同，方向向上；只在光标所在行是表格行时生效，其余位置交给系统原生扩选", en: "⇧↑ inside a grid table: same landing as ⌃⇧P, upwards. Only active when the caret's line is a table row; elsewhere the system's native extension applies" },
  D1160: { zh: "表格内向右扩选", en: "Extend selection right in a table" },
  D1161: { zh: "表格内向左扩选", en: "Extend selection left in a table" },
  D1162: { zh: "表格内向下扩选", en: "Extend selection down in a table" },
  D1163: { zh: "表格内向上扩选", en: "Extend selection up in a table" },
  // D1164–D1166：同一 change 的「操作没有执行」说明（ADR 0009 Decision 8 的唯一例外；编辑结果本身不提示）。
  D1164: { zh: "粘贴的内容是 {blockRows} 行 × {blockCols} 列，选中的范围是 {rows} 行 × {cols} 列，放不下，未粘贴", en: "Not pasted: the clipboard holds {blockRows} × {blockCols} cells (rows × columns), but the selection is {rows} × {cols}" },
  D1165: { zh: "粘贴的内容是 {blockRows} 行 × {blockCols} 列的格子，选区跨出了表格，放不下，未粘贴", en: "Not pasted: the clipboard holds {blockRows} × {blockCols} cells, and the selection extends outside the table" },
  D1166: { zh: "这次编辑会打乱表格结构，未执行", en: "Not applied: this edit would break the table structure" },
  D1167: { zh: "这个操作不能作用在选中的表格格子上，未执行", en: "Not applied: this action can't be applied to the selected table cells" },
  D1168: { zh: "格子里放不了图片，没有粘贴", en: "Not pasted: images can't go into table cells" },
  // D1169：图片卡 × 移除钮读屏名（change propose-image-card-label-dec11）。仅用于 composer 图片卡；
  // 引用卡与消息摘录卡的 × 仍用 D371（「移除摘录」/ "Remove quote"）。× 钮没有可见文字标签（可见的是
  // × 字形），读屏名按界面语言，不适用 D447 的固定英文口径。
  D1169: { zh: "移除图片", en: "Remove image" },
  D1173: { zh: "链接操作", en: "Link actions" },
  D1174: { zh: "在浏览器打开", en: "Open in browser" },
  D1175: { zh: "用邮件应用打开", en: "Open in Mail" },
  D1176: { zh: "用默认应用打开", en: "Open with default app" },
  D1177: { zh: "复制链接", en: "Copy link" },
  D1178: { zh: "编辑链接", en: "Edit link" },
  D1179: { zh: "已复制链接", en: "Copied link" },
  D1180: { zh: "链接操作菜单", en: "Link actions menu" },
  D1181: { zh: "⌥⏎ 对光标处（只读面取焦点所在）的外链或 vault 内资产弹出链接菜单；不在这类链接上时不消费按键。⌥ 在本仓是 Emacs 的 Meta，⌥⏎ 此前没有绑定；与 ⌘⏎（直达打开）互补：⌘⏎ 不经菜单，⌥⏎ 先看地址再决定", en: "⌥⏎ pops up the link menu for an external link or a vault asset at the caret (focus on read-only surfaces); the key is not consumed anywhere else. ⌥ is Emacs's Meta in this app and ⌥⏎ had no binding; it complements ⌘⏎ (open directly, no menu): ⌥⏎ lets you see the address first" },
  D1182: { zh: "⌘-点击", en: "⌘-click" },
  // D1183–D1186：设置面板保存被挡 / 写盘失败的指引（change add-eink-error-markers-dec11）。D1170–D1182
  // 已由并行在途分支占用（链接激活对齐、表格全屏折行），本 change 让位到 D1183 起。
  // D1183：保存调用抛错后的底栏错误态（MUST NOT 仍显示「有未保存的修改」）。
  D1183: { zh: "保存失败，改动未写入", en: "Save failed; changes not written" },
  // D1184：汇总横幅一条的「字段名之后」部分（字段名是可点按钮，原因取文案表）；分隔符随语言。
  D1184: { zh: "：{message}", en: ": {message}" },
  // D1185 / D1186：底栏错误态旁的跳转动作。
  D1185: { zh: "转到第一处", en: "Go to first" },
  D1186: { zh: "转到说明", en: "Go to details" },
  // D1195–D1197：表格全屏「智能折行」（change propose-table-fullscreen-wrap-dec11）。D1195 是折行钮的读屏名
  // 与不折行态的悬停提示，D1196 是折行态的悬停提示（钮读屏名不随态变，态由 aria-pressed 表达），D1197 是
  // 命令 table.toggle-fullscreen-wrap 的键位速查标签。
  D1195: { zh: "智能折行", en: "Smart wrap" },
  D1196: { zh: "恢复不折行", en: "Turn off wrapping" },
  D1197: { zh: "表格全屏折行", en: "Wrap fullscreen table" },
  // D1183–D1197 由并行 change 取用（eink 错误标记 / align 链 / 表格全屏换行），本 change 取 D1198 起。
  D1198: { zh: "↑↓ ⌃N⌃P 选择 · Enter 打开 · Esc ⌃G 关闭", en: "↑↓ or ⌃N/⌃P to move · Enter to open · Esc or ⌃G to close" },
  D1199: { zh: "↑↓ ⌃N⌃P 选择 · Enter 切换 · Delete 移除 · Esc ⌃G 关闭", en: "↑↓ or ⌃N/⌃P to move · Enter to switch · Delete to remove · Esc or ⌃G to close" },
  // -------------------------------------------------------------------------
  // vault 权限策略（change add-vault-permission-policy-dec12，D1230–D1238）
  // -------------------------------------------------------------------------
  // 批准卡（permissions_update）：标题 + 逐条「变更 + 效果」+ 判定依据。卡上没有「本会话不再问」
  // 「以后都允许」两枚次级动作（后端不下发 remember / persist_rule）。
  D1230: { zh: "修改权限策略", en: "Change the permission policy" },
  D1231: {
    zh: "新增 deny：{pattern}（当前匹配 {count} 个文件）",
    en: "Add deny: {pattern} (currently matches {count} files)",
    enOne: "Add deny: {pattern} (currently matches {count} file)",
  },
  D1232: { zh: "当前没有匹配的文件，请确认拼写", en: "No files match right now. Check the spelling." },
  D1233: {
    zh: "移除 deny：{pattern}（移除后 {count} 个文件将对 agent 可见）",
    en: "Remove deny: {pattern} ({count} files will become visible to the agent)",
    enOne: "Remove deny: {pattern} ({count} file will become visible to the agent)",
  },
  D1234: {
    zh: "修改权限策略在任何权限档位下都需要你确认",
    en: "Changing the permission policy needs your confirmation in every permission mode",
  },
  // 上下文 chip：当前文件命中 deny 时整段不注入（路径与视口行范围都不进消息）。
  D1235: {
    zh: "当前文件受权限策略保护，未注入",
    en: "The current file is protected by the permission policy and was not injected",
  },
  // 后端错误码（ERROR_COPY）：策略文件非法 / 写类目标受保护 / 策略文件自保护。
  D1236: {
    zh: "权限策略文件 {file} 不可用：{reason}。修正该文件后再发送。",
    en: "The permission policy file {file} is unusable: {reason}. Fix the file, then send again.",
  },
  D1237: { zh: "该路径受权限策略保护：{rel}", en: "This path is protected by the permission policy: {rel}" },
  D1238: {
    zh: "{rel} 是权限策略文件（或其所在目录），写类工具不能改动它；请用 permissions_update 提出变更",
    en: "{rel} is the permission policy file (or its directory) and write tools cannot change it; propose the change with permissions_update",
  },
  // -------------------------------------------------------------------------
  // cli_run 沙箱与只读授权（change add-cli-run-sandbox-dec12，D1240–D1250）
  // -------------------------------------------------------------------------
  // 批准卡（permissions_update 的授权条目）：逐条一行 + 次级说明行（指向的 vault / 包含的 vault / 过宽提示）。
  D1240: { zh: "新增只读授权：{path}", en: "Add read-only access: {path}" },
  D1241: { zh: "移除只读授权：{path}", en: "Remove read-only access: {path}" },
  D1242: {
    zh: "这是 vault「{name}」，它自己的 {count} 条 deny 仍然生效",
    en: "This is the vault “{name}”. Its own {count} deny entries still apply.",
    enOne: "This is the vault “{name}”. Its own {count} deny entry still applies.",
  },
  D1243: {
    zh: "这是 vault「{name}」，但它的权限策略文件不可用，授权后它整体仍不可读",
    en: "This is the vault “{name}”, but its permission policy file is unusable, so it stays fully unreadable after the grant.",
  },
  D1244: {
    zh: "位于 vault「{name}」内；该 vault 的其余部分仍不可读，它自己的 {count} 条 deny 仍然生效",
    en: "Inside the vault “{name}”. The rest of that vault stays unreadable, and its own {count} deny entries still apply.",
    enOne: "Inside the vault “{name}”. The rest of that vault stays unreadable, and its own {count} deny entry still applies.",
  },
  D1245: {
    zh: "该目录包含这些 vault，它们都将对 agent 可读：{names}（各 vault 自己的 deny 仍然生效）",
    en: "This directory contains these vaults, and all of them become readable to the agent: {names} (each vault's own deny entries still apply)",
  },
  D1246: {
    zh: "这会让 agent 读到该目录下所有已登记 vault 的内容（各 vault 自己的 deny 仍然生效）",
    en: "This lets the agent read every registered vault under that directory (each vault's own deny entries still apply)",
  },
  // 沙箱级别为 off：面板常驻提示 + 每张 cli_run 工具行的标记。
  D1247: {
    zh: "沙箱已关闭：命令能读到 deny 路径，隐私不保证",
    en: "Sandbox is off: commands can read deny paths, privacy is not guaranteed",
  },
  D1248: { zh: "无沙箱", en: "No sandbox" },
  D1249: {
    zh: "被授权的 vault「{vault}」的权限策略文件不可用，它整体不可读：{reason}",
    en: "The permission policy file of the granted vault “{vault}” is unusable, so the whole vault is unreadable: {reason}",
  },
  // 批准卡 · 新增 deny 的脚注：deny 只保护路径本身，既有历史副本不在其内（评审 review-b-r1 P2-2）。
  D1250: {
    zh: "deny 只保护该路径本身：已进 git 历史、备份或同步盘的副本仍可读，需另行处理",
    en: "A deny only protects the path itself: copies already in git history, backups or synced folders stay readable and need separate handling",
  },
  // -------------------------------------------------------------------------
  // 审批档位 / 沙箱级别写入口的后端错误码（change replace-permission-modes-with-review-tiers-dec12，D1301–D1305；
  // 本 change 的后端 worker 取四条错误码与一条装载期诊断，D1255–D1300 留给界面 worker；D1251–D1254 留空）
  // -------------------------------------------------------------------------
  D1301: {
    zh: "权限策略文件刚被改动，本次切换没有写入；请再试一次。",
    en: "The permission policy file was just changed, so this switch was not written. Try again.",
  },
  D1302: {
    zh: "写入权限策略文件失败：{reason}",
    en: "Could not write the permission policy file: {reason}",
  },
  D1303: {
    zh: "审批档位「{tier}」无效（可选：review / ask / full）。",
    en: "Approval tier “{tier}” is not valid (choose review / ask / full).",
  },
  D1304: {
    zh: "沙箱级别「{sandbox}」无效（可选：strict / permissive / off）。",
    en: "Sandbox level “{sandbox}” is not valid (choose strict / permissive / off).",
  },
  // 装载期诊断（无 params 通道，模板不带占位）：origin 例外清单里有无法识别的项。
  D1305: {
    zh: "网页访问的 origin 例外清单（origin_deny）里有无法识别的项，已忽略；文件里的原文保持不动。",
    en: "The web-access origin exception list (origin_deny) has entries that could not be read; they were ignored and the file is unchanged.",
  },
  // change add-harness-session-picker-key-dec15（D1306–D1309）：⌘⇧H 会话浮层的绑定来由、命令标签、
  // 空态 tips 第三条的标签与说明。
  D1306: {
    zh: "展开 / 收起 harness 会话浮层（change add-harness-session-picker-key-dec15）：harness pane 未打开时先打开，展开后焦点进当前会话项（无当前项取第一项），之后沿用浮层的 ↑↓ / Enter / Esc；再按收起、焦点回会话段。语义取「H = History」，与 ⌘⇧A 同族。取 global——composer 持焦时同样要能按。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌘⇧H 未被占用；② 原生菜单 accelerator 集合含 Hide ⌘H 与 HideOthers ⌥⌘H，不含 ⇧⌘H；③ macOS 系统级不预置 ⌘⇧H（Finder 的「个人」文件夹快捷键只在 Finder 窗口作用域）。可经 [keys] 重绑 / 解绑",
    en: "Open / collapse the Harness session popover (change add-harness-session-picker-key-dec15): opens the Harness pane first if needed; on open focus goes to the current session item (or the first item), then the popover's ↑↓ / Enter / Esc apply; pressing again collapses it and returns focus to the session segment. The letter means H = History, same family as ⌘⇧A. Scope is global — it must also work while the composer has focus. Conflicts checked (none, three independent sources): (1) ⇧⌘H is unused in the table (keys.ts is the source of truth); (2) the native menu accelerator set has Hide ⌘H and HideOthers ⌥⌘H but not ⇧⌘H; (3) macOS presets no ⇧⌘H (Finder's Home-folder shortcut is scoped to Finder windows). Can be rebound / unbound via [keys]",
  },
  D1307: { zh: "展开或收起 Harness 会话列表", en: "Toggle the Harness session list" },
  D1308: { zh: "Harness 会话", en: "Harness sessions" },
  D1309: { zh: "选择并切换。", en: "Pick and switch." },
  // change add-harness-new-session-key-jan01（D1600–D1601）：⌘⇧N 新建 harness 会话的绑定来由与命令标签。
  D1600: {
    zh: "新建 harness 会话（change add-harness-new-session-key-jan01）：与标题栏 harness 段的「新会话」钮同一条路径——harness pane 未打开时先打开再新建；成功后焦点进输入框，输入框内容保留；原会话若仍在运行则转后台继续。语义取「N = New」，与 ⌘⇧A / ⌘⇧H 同族。取 global——焦点在编辑器 / 左栏 / 搜索框 / 浮层 / 对话输入框里时同样要能按。冲突已核（零冲突，三条独立来源）：① 表内——keys.ts 即真源，⌘⇧N 原属行号开关，本 change 起行号开关改为默认不绑键，⌘⇧N 无其他占用；② 原生菜单 accelerator 集合（muda 预置项）不含 ⇧⌘N，自定义菜单项不带 accelerator；③ macOS 系统级——2027-01-01 实机复核 `defaults export com.apple.symbolichotkeys`：没有任何条目用 key code 45（N），⇧⌘N 零占用（Finder 的「新建文件夹」只在 Finder 窗口作用域）。可经 [keys] 重绑 / 解绑",
    en: "Start a new Harness session (change add-harness-new-session-key-jan01): the same path as the New session button in the titlebar Harness segment — opens the Harness pane first if needed, then starts the session; on success focus goes to the composer and its content is kept; a still-running previous session continues in the background. The letter means N = New, same family as ⌘⇧A / ⌘⇧H. Scope is global — it must also work with focus in the editor, the left column, the search box, a popover or the chat composer. Conflicts checked (none, three independent sources): (1) in the table (keys.ts is the source of truth) ⇧⌘N used to belong to the line-number toggle, which is unbound by default from this change on, so nothing else uses it; (2) the native menu accelerator set (muda predefined items) has no ⇧⌘N and custom menu items carry no accelerator; (3) at the macOS system level, a 2027-01-01 check of `defaults export com.apple.symbolichotkeys` shows no entry with key code 45 (N), so ⇧⌘N is free (Finder's New Folder shortcut is scoped to Finder windows). Can be rebound / unbound via [keys]",
  },
  D1601: { zh: "新建 Harness 会话", en: "New Harness session" },
  // change add-harness-new-session-tip-jan01（D1640–D1641）：Harness 空态 tips 第 3 条「新建会话」的标签与说明。
  D1640: { zh: "新建会话", en: "New session" },
  D1641: { zh: "开始新的对话。", en: "Start a new chat." },
  // 配置修改批准卡（change add-harness-self-knowledge，settings_update）：判定依据 + 逐条「键：旧值 → 新值」。
  D1310: {
    zh: "修改 Lumir 配置在任何审批档位下都需要你确认",
    en: "Changing the Lumir configuration needs your confirmation in every approval tier",
  },
  D1311: { zh: "{key}：{from} → {to}", en: "{key}: {from} → {to}" },
  D1312: { zh: "{key}：恢复默认（原为 {from}）", en: "{key}: reset to default (was {from})" },
  D1313: { zh: "未设置", en: "unset" },
  D1314: { zh: "需重启 Lumir 后生效", en: "Takes effect after restarting Lumir" },
  D1315: { zh: "修改 Lumir 配置", en: "Change the Lumir configuration" },
  // 设置通道对通用键编辑的两个拒绝码（`settings.rs` 的 field_error；日常经模型工具回执，面板不会触发，登记为完整性门禁所需）。
  D1316: { zh: "这个键是受保护配置，只能由你手工修改", en: "This key is protected configuration and can only be changed by you by hand" },
  D1317: { zh: "这个键不在设置通道开放的范围内", en: "This key is not open to the settings channel" },
  // 旧值缺席时显示生效默认值，并标注它是默认（不是文件里写的）。
  D1318: { zh: "{value}（默认）", en: "{value} (default)" },
  // -------------------------------------------------------------------------
  // 审批档位与沙箱级别控件、批准卡新判定依据、工具卡审查结论行
  // （change replace-permission-modes-with-review-tiers-dec12，D1255–D1300；D1250–D1254 是后端 worker 的号段）
  // -------------------------------------------------------------------------
  // chip 面 = 档位短名（控制行空间紧，Alex 2026-10-09 裁决沿用）：D1255–D1257；沙箱不是严格时追加级别标记，
  // 标记文本取沙箱全名 D1259（宽松）与 D1248（无沙箱，与 cli_run 工具行尾注同一条）。
  D1255: { zh: "审查", en: "Review" },
  D1256: { zh: "问我", en: "Ask" },
  D1257: { zh: "放开", en: "Full" },
  // 沙箱级别全名（浮层「沙箱」组的项名；D1259 同时是 chip 标记「· 宽松」）。
  D1258: { zh: "严格", en: "Strict" },
  D1259: { zh: "宽松", en: "Permissive" },
  D1260: { zh: "关闭", en: "Off" },
  // chip 读屏名 / 悬停提示：档位全名 + 该档释义 + 级别全名（同一份文本，悬停与读屏一致）。
  D1261: {
    zh: "审批档位：{tier}（点击切换）· {desc}",
    en: "Approval tier: {tier} (click to switch) · {desc}",
  },
  D1262: { zh: "沙箱：{sandbox}", en: "Sandbox: {sandbox}" },
  D1263: { zh: "审批档位与沙箱", en: "Approval tier and sandbox" },
  D1264: { zh: "审批", en: "Approval" },
  D1265: { zh: "沙箱", en: "Sandbox" },
  // 档位全名与一行释义（design §2；释义 D1270 同时是 tier_ask 判定依据里的 {desc}）。
  D1266: { zh: "审查代批", en: "Review for me" },
  D1267: { zh: "逐个问我", en: "Ask me each time" },
  D1268: { zh: "完全放开", en: "Fully open" },
  D1269: {
    zh: "越界动作由审查模型判断，必要时问你",
    en: "Out-of-bounds actions are judged by the review model, which asks you when needed",
  },
  D1270: { zh: "越界动作都先问你", en: "Out-of-bounds actions always ask you first" },
  D1271: {
    zh: "越界动作直接执行，不审不问",
    en: "Out-of-bounds actions run directly, with no review and no question",
  },
  // 沙箱级别一行释义（design §2）。
  D1272: {
    zh: "deny 与其他 vault 读不到；只能写本 vault、授权路径与临时目录，写到别处要提权",
    en: "Deny paths and other vaults are unreadable; writes only reach this vault, granted paths and temp folders, anywhere else needs escalation",
  },
  D1273: {
    zh: "deny 与其他 vault 读不到；写盘不限",
    en: "Deny paths and other vaults are unreadable; writes are not restricted",
  },
  D1274: {
    zh: "命令不进沙箱，能读到 deny 路径，隐私不保证",
    en: "Commands run outside the sandbox and can read deny paths; privacy is not guaranteed",
  },
  // 确认框（切到完全放开 / 关闭沙箱之前；默认焦点在「取消」D136）。D1291 是同一句警示，批准卡上也逐字用它。
  D1275: { zh: "切换到完全放开？", en: "Switch to fully open?" },
  D1276: { zh: "{warning}确定吗？", en: "{warning} Continue?" },
  D1277: { zh: "关闭沙箱？", en: "Turn the sandbox off?" },
  D1278: {
    zh: "关闭沙箱后，命令能读到 deny 路径和其他 vault，隐私不保证。确定吗？",
    en: "With the sandbox off, commands can read deny paths and other vaults, and privacy is not guaranteed. Continue?",
  },
  D1279: { zh: "关闭沙箱", en: "Turn off sandbox" },
  // 批准卡判定依据（DecisionReason 的新集合）：成因句 D1280–D1284 + 模板 D1285–D1288。
  D1280: { zh: "命中必审规则 {rule}", en: "It matches the review rule {rule}" },
  D1281: { zh: "命中必审规则", en: "It matches a review rule" },
  D1282: {
    zh: "命令里有无法逐段判断的结构，整条按必审处理",
    en: "The command has a structure that can't be checked piece by piece, so all of it needs review",
  },
  D1283: { zh: "命令申请了沙箱外的写入", en: "The command asks to write outside the sandbox" },
  D1284: { zh: "删除属于越界动作", en: "Deleting is an out-of-bounds action" },
  D1285: {
    zh: "{cause}。当前为「{tier}」档：{desc}",
    en: "{cause}. Current tier: “{tier}” — {desc}",
  },
  D1286: {
    zh: "{cause}。审查模型超时或出错，转交你确认",
    en: "{cause}. The review model timed out or failed, so it is handed to you",
  },
  D1287: {
    zh: "模型带 ask_user 重新发起：由你直接决定，不再交审查模型",
    en: "The model re-issued this with ask_user, so you decide directly and the review model is skipped",
  },
  D1288: {
    zh: "创建或删除定时任务在任何审批档位下都需要你确认",
    en: "Creating or deleting a scheduled task needs your confirmation in every approval tier",
  },
  // 工具卡上的审查结论行（放行：理由首句；拒绝：理由全文）。
  D1289: { zh: "已由审查模型放行：{rationale}", en: "Allowed by the review model: {rationale}" },
  D1290: { zh: "审查未通过：{rationale}", en: "Rejected by the review model: {rationale}" },
  // 切到完全放开的警示句（确认框 D1276 与 permissions_update 批准卡共用）。
  D1291: {
    zh: "完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。",
    en: "In fully open mode, commands that need review, escalated writes and deletions run directly, without review and without asking you.",
  },
  // permissions_update 批准卡的新增条目：档位 / 沙箱切换（写明前后值）、命令规则、可写授权。
  D1292: { zh: "审批档位：{from} → {to}", en: "Approval tier: {from} → {to}" },
  D1293: { zh: "沙箱级别：{from} → {to}", en: "Sandbox level: {from} → {to}" },
  D1294: { zh: "新增命令规则：{pattern}（{decision}）", en: "Add command rule: {pattern} ({decision})" },
  D1295: { zh: "移除命令规则：{pattern}（原为{decision}）", en: "Remove command rule: {pattern} (was {decision})" },
  D1296: { zh: "禁止", en: "forbid" },
  D1297: { zh: "必审", en: "review" },
  D1298: { zh: "免审", en: "allow" },
  D1299: { zh: "新增可写授权：{path}", en: "Add write access: {path}" },
  D1300: { zh: "移除可写授权：{path}", en: "Remove write access: {path}" },
  // D1319–D1327（change harness-plan-progress-dec16）：进展条（计划 + 子任务）。
  D1319: { zh: "{count} 子任务", en: "{count} subtasks" },
  D1320: { zh: "{count} 待批", en: "{count} to approve" },
  D1321: { zh: "{count} 待确认", en: "{count} to confirm" },
  D1322: { zh: "计划", en: "Plan" },
  D1323: { zh: "子任务", en: "Subtasks" },
  D1324: { zh: "委派给 {agent} · 详情见进展", en: "Delegated to {agent} · see Progress" },
  D1325: { zh: "进展", en: "Progress" },
  D1326: { zh: "最近步骤", en: "Recent steps" },
  D1327: { zh: "被拒调用 {count} 次", en: "Denied calls: {count}" },
  // D1328–D1345（change harness-multisession-dec16）：同 vault 多会话——列表状态词 / 入口条 / 并发脚注 / 排队说明 / 写冲突块 / 会话通知正文。
  D1328: { zh: "运行中", en: "Running" },
  D1329: { zh: "待批 {count}", en: "{count} pending" },
  D1330: { zh: "完成未读", en: "Done, unread" },
  D1331: { zh: "已完成", en: "Done" },
  D1332: { zh: "失败", en: "Failed" },
  D1333: { zh: "排队中 · 限速等待中", en: "Queued · waiting for a slot" },
  D1334: { zh: "{count} 个会话等你", en: "{count} sessions waiting for you", enOne: "{count} session waiting for you" },
  D1335: { zh: "前往", en: "Go" },
  D1336: { zh: "{name} · {count} 项待批", en: "{name} · {count} pending" },
  D1337: { zh: "同时运行 {running} / 上限 {limit} · 排队 {queued}", en: "Running {running} of {limit} · {queued} queued" },
  D1338: { zh: "同时运行已达上限 {limit}，本轮限速等待中", en: "{limit} turns are already running; this one is waiting for a slot" },
  D1339: { zh: "写入被拒 · 文件已被外部修改", en: "Write rejected · file changed since you read it" },
  D1340: { zh: "未写入任何内容。Agent 会重新读取后再提出修改，新的修改需要重新批准。", en: "Nothing was written. The agent will re-read the file and propose again; the new change needs approval." },
  D1341: { zh: "读取时", en: "When read" },
  D1342: { zh: "当前", en: "Now" },
  D1343: { zh: "等你批准 · {count} 项", en: "Approval needed · {count}" },
  D1344: { zh: "已完成 · 查看结果", en: "Done · view the result" },
  D1345: { zh: "运行失败 · 查看原因", en: "Run failed · see why" },
  D1346: { zh: "找不到这个会话（可能已被替换、删除或所属 vault 已关闭）", en: "This session no longer exists (it may have been replaced, deleted, or its vault closed)" },
  // Harness 阅读栏宽单独设置（change widen-harness-reading-column-dec17）：勾选框、第二条 range 的可见 label、读数。
  D1347: { zh: "Agent 单独设置", en: "Set Agent width separately" },
  D1348: { zh: "Agent 阅读栏宽", en: "Agent reading width" },
  D1349: { zh: "{width} px", en: "{width} px" },
  D1350: { zh: "展开输入框", en: "Expand composer" },
  D1351: { zh: "收起输入框", en: "Collapse composer" },
  D1352: { zh: "文件树", en: "File tree" },
  D1353: { zh: "收起或展开左侧文件树。", en: "Collapse or expand the file tree." },
  // D1354–D1357：pin 标签（change add-pinned-tabs-dec19）。Pin Tab / Unpin Tab 是标签右键菜单的第二项，
  // 与 D149–D151 / D946 同一口径——**上屏列锁定 en**（中文列只作沿革备查）。D1356 是命令标签（键位速查 /
  // 命令面板，不锁定），D1357 是标签读屏名的已固定后缀（图标 aria-hidden，pin 只进读屏名）。
  D1354: { zh: "固定标签", en: "Pin Tab", lock: "en" },
  D1355: { zh: "取消固定标签", en: "Unpin Tab", lock: "en" },
  D1356: { zh: "固定 / 取消固定标签", en: "Pin / unpin tab" },
  D1357: { zh: "（已固定）", en: "(pinned)" },
  // D1358–D1362（change add-in-file-replace-dec19）：文件内搜索面板的替换行（标签 / 两个按钮 / 替换输入框读屏名）+ ⌥⌘F 命令标签与绑定来由。
  D1358: { zh: "替换", en: "Replace" },
  D1359: { zh: "全部替换", en: "Replace all" },
  D1360: { zh: "替换为", en: "Replace with" },
  D1361: { zh: "查找并替换", en: "Find and replace" },
  D1362: { zh: "文件内搜索的替换入口（change add-in-file-replace-dec19）：取 macOS 编辑器的 Find and Replace 惯例 ⌥⌘F（键位 token Cmd-Alt-KeyF；含 Alt 的组合按物理键 code 判定）。不取 Emacs 的 M-% / C-M-%：它们在 macOS 上落在 Option 字符层、与特殊字符输入冲突，且表内 Alt-KeyF 已归 editor.extend-word-forward（不同 token，不互相抢占）。冲突核对三条独立来源：① 表内无 Cmd-Alt-KeyF 占用（Alt-KeyF 是不同 token）；② 原生菜单 accelerator 集合（Muda 预置 + 自建菜单项）无 ⌥⌘F；③ macOS 系统预置无 ⌥⌘F。取 global——焦点在文件树或已打开搜索面板内时也要能唤起；面板已打开时只把焦点与选区移回替换输入框、不重建面板。⌘F 的 app.search-open 不变。", en: "In-file search replace entry (change add-in-file-replace-dec19): takes the macOS editor Find and Replace convention ⌥⌘F (key token Cmd-Alt-KeyF; Alt combinations are matched on the physical code key). Does not take Emacs M-% / C-M-%: on macOS they land in the Option character layer and conflict with special-character input, and Alt-KeyF is already editor.extend-word-forward in the table (a different token, so no conflict). Three independent collision checks: (1) no Cmd-Alt-KeyF in the table (Alt-KeyF is a different token); (2) the native menu accelerator set (Muda predefined + app-built items) has no ⌥⌘F; (3) macOS presets no ⌥⌘F. Scope is global — it must also fire with focus in the file tree or inside an open search panel; when the panel is already open it only moves focus and selection back to the replace input without rebuilding the panel. ⌘F / app.search-open is unchanged." },
  D1363: {
    zh: "发送时告诉模型你在看哪里：{path} 第 {from}–{to} 行。只发送路径与行号，不发送文件内容；模型需要时会自行读取。",
    en: "Tells the model where you are looking when you send: {path}, lines {from}–{to}. Only the path and line numbers are sent, not the file content; the model reads the file itself when it needs to.",
  },
  D1364: {
    zh: "发送时告诉模型当前文件：{path}。只发送路径；你摘录的内容会随消息一起发送。",
    en: "Tells the model the current file when you send: {path}. Only the path is sent automatically; the text you quoted is sent along with your message.",
  },
  D1365: {
    zh: "打开文件后，发送时会告诉模型你正在看的文件和位置。",
    en: "Once you open a file, sending will tell the model which file you are looking at and where.",
  },
  // D1366–D1369（change slim-chrome-tips-modeline-dec19，Alex 2026-12-19 节点 1 批准）：
  // tips 第 4 条「查看快捷键」（标题 / 说明）、设置页界面语言设置项（标签 / 说明）。
  // 原分配 D1354–D1357；合并 master 时 add-pinned-tabs-dec19 已占 D1354–D1357，
  // 按 REVIEW.md「改号」让本分支新增一侧顺延到 D1366–D1369。D1363–D1365 的上下文标签
  // 三条 hover / 读屏名在上一次合并已由 D1358–D1360 顺延而来。
  D1366: { zh: "查看快捷键", en: "View shortcuts" },
  D1367: {
    zh: "打开键位速查，查看全部快捷键。",
    en: "Open the keyboard shortcuts reference to see every shortcut.",
  },
  D1368: { zh: "界面语言", en: "Interface language" },
  D1369: {
    zh: "切换后立即生效，并写回配置文件。",
    en: "Takes effect immediately and is saved to the config file.",
  },
  // D1370–D1371（change add-gfm-footnotes-dec19，Alex 2026-12-19 节点 1 批准）：脚注引用列表（复用链接菜单浮层）
  // 的读屏名与每项行号。片段是文档正文（数据），不是文案。
  D1370: { zh: "脚注引用", en: "Footnote references" },
  D1371: { zh: "第 {line} 行", en: "Line {line}" },
  // D1372–D1373（change gutter-copy-menu-dec20，Alex 2026-12-20 节点 1 批准）：行号 gutter 右键
  // 复制菜单的两项——「复制相对路径」/「复制绝对路径」。成功提示仍用 D947，失败复用 D155。
  D1372: { zh: "复制相对路径", en: "Copy relative path" },
  D1373: { zh: "复制绝对路径", en: "Copy absolute path" },
  // D1374–D1390：定时任务可见面（change add-cron-task-visibility-dec20）——modeline 指示钮、
  // 任务列表与运行记录。v2（Alex 2026-12-21 确认方向 A「今日动态」）只留仍在用的条目：
  // D1375 / D1377 / D1385 / D1386 / D1387 / D1388 / D1390 随面板改版退场（编号不复用）。
  // 触达策略人话标签复用 D529–D531（批准卡与列表同语义），星期复用 D537–D543。
  D1374: { zh: "定时任务", en: "Scheduled tasks" },
  D1376: { zh: "运行中", en: "Running" },
  D1378: { zh: "已暂停", en: "Paused" },
  D1379: { zh: "已提醒，未处理", en: "Reminded, not handled" },
  D1380: { zh: "立即运行", en: "Run now" },
  D1381: { zh: "打开会话", en: "Open session" },
  D1382: { zh: "暂停", en: "Pause" },
  D1383: { zh: "恢复", en: "Resume" },
  D1384: { zh: "运行失败", en: "Run failed" },
  D1389: { zh: "已完成", en: "Completed" },
  // D1391–D1434：定时任务面板 v2「今日动态」（同一 change，Alex 2026-12-21 确认方向 A）——
  // 指示钮三态、标题汇总、「等你处理」色块、「今天」时间线、「接下来」行、「近 7 天」按天汇总、
  // 「全部任务」行内菜单、失败详情与保留上限提示。
  D1391: { zh: "{count} 次运行失败", en: "{count} failed runs" },
  D1392: { zh: "有提醒等你处理", en: "A reminder needs you" },
  D1393: { zh: "一切正常", en: "All good" },
  D1394: { zh: "{count} 件事等你处理", en: "{count} things need you" },
  D1395: { zh: "今天 {count} 次运行失败", en: "{count} failed runs today" },
  D1396: { zh: "今天都好 · 下一件 {time} {name}", en: "All good today · next {time} {name}" },
  D1397: { zh: "今天都好", en: "All good today" },
  D1398: { zh: "今天没有接下来的任务了", en: "Nothing else scheduled today" },
  D1399: { zh: "等你处理", en: "Needs you" },
  D1400: { zh: "今天", en: "Today" },
  D1401: { zh: "近 7 天", en: "Last 7 days" },
  D1402: { zh: "全部任务 · {count} 个", en: "All tasks · {count}" },
  D1403: { zh: "{time} 提醒过你，还没处理", en: "Reminded you at {time}, not handled yet" },
  D1404: { zh: "现在运行", en: "Run it now" },
  D1405: { zh: "手动运行", en: "Manual run" },
  D1406: { zh: "重试成功", en: "Retry succeeded" },
  D1407: { zh: "已由重试解决", en: "Resolved by a retry" },
  D1408: { zh: "打开", en: "Open" },
  D1409: { zh: "看原因", en: "See why" },
  D1410: { zh: "收起", en: "Hide" },
  D1411: { zh: "卡在", en: "Stuck at" },
  D1412: { zh: "原因", en: "Reason" },
  D1413: { zh: "已重试 {count} 次", en: "Retried {count} times" },
  D1414: { zh: "再试一次", en: "Try again" },
  D1415: { zh: "打开会话看过程", en: "Open the session to see what happened" },
  D1416: { zh: "还没开始跑", en: "Before it started" },
  D1417: { zh: "跑到一半", en: "Part-way through" },
  D1418: { zh: "会话正忙，没接上这次运行", en: "The session was busy, so the run never started" },
  D1419: { zh: "目标 vault 打不开", en: "The target vault could not be opened" },
  D1420: { zh: "没连上模型服务，或模型报错了", en: "Could not reach the model service, or the model returned an error" },
  D1421: { zh: "运行被中止", en: "The run was stopped" },
  D1422: { zh: "其它原因", en: "Some other reason" },
  D1423: { zh: "今天 {time}", en: "Today {time}" },
  D1424: { zh: "接下来：{name}", en: "Next: {name}" },
  D1425: { zh: "今天 {time} · {how}", en: "Today {time} · {how}" },
  D1426: { zh: "{count} 次运行全部完成", en: "All {count} runs completed" },
  D1427: { zh: "{count} 次运行，{failed} 次失败", en: "{count} runs, {failed} failed" },
  D1428: { zh: "每个任务只保留最近 {max} 次运行，更早的记录不在这里", en: "Only the latest {max} runs per task are kept; older ones are not shown here" },
  D1429: { zh: "更多操作：{name}", en: "More actions: {name}" },
  D1430: { zh: "频率", en: "Frequency" },
  D1431: { zh: "做法", en: "How it runs" },
  D1432: { zh: "最近几次", en: "Recent runs" },
  D1433: { zh: "每天 {time}", en: "Every day {time}" },
  D1434: { zh: "{days} {time}", en: "{days} {time}" },
  // D1435：「近 7 天」按天汇总里「那天只有没处理的提醒、没有任何运行」的说法（不声称运行）。
  D1435: { zh: "{count} 条提醒等你处理", en: "{count} reminders need you" },
  // D1436：「近 7 天」按天汇总里「没有失败、但有没跑完的运行（in_flight 残留）」的说法——
  // 这天不得说「全部完成」（D1426 只在当天每条运行都是 completed 时才用）。
  D1436: { zh: "{count} 次运行，{unfinished} 次没有跑完", en: "{count} runs, {unfinished} did not finish" },
  // D1437：被拒点击提示的动作钮「打开定时任务」（change fix-cron-rejection-notice-dec21）：有有效
  // 任务时（cron 指示钮在场）被拒提示带这个动作按钮，点击打开 cron 任务面板（src/cron-panel.ts
  // 的 CronUi.open）。无有效任务时（指示钮隐藏）不带该动作按钮。
  D1437: { zh: "打开定时任务", en: "Open scheduled tasks" },
  // D1438–D1445：落地位置回报（change add-cron-run-landing-dec22，ADR 0015 第 5 条）：运行结果
  // 回报「点击后打开哪个文件、定位到哪里」，三处入口（结果通知点击 / 终态提示动作 / 任务列表行）
  // 共用同一份落地实现。D1438 是动作标签与按钮；D1439 是终态提示正文；D1440–D1445 是各收口人话。
  D1438: { zh: "打开并定位", en: "Open and locate" },
  D1439: { zh: "运行完成，结果在 {path}", en: "Run finished; result at {path}" },
  D1440: { zh: "运行结果指向的文件已不存在", en: "The file the run pointed to no longer exists" },
  D1441: { zh: "目标文件有未保存修改，已只打开不定位", en: "The target file has unsaved changes; opened without locating" },
  D1442: { zh: "文件在运行后被改动，无法定位到原位置", en: "The file changed after the run; cannot locate the original position" },
  D1443: { zh: "标题未找到", en: "Heading not found" },
  D1444: { zh: "有多个同名标题，无法确定位置", en: "Multiple headings share the name; cannot determine the position" },
  D1445: { zh: "行号越界，已只打开文件", en: "Line number out of range; opened without locating" },
  D1446: {
    zh: "{cause}。审查模型超时，转交你确认",
    en: "{cause}. The review model timed out, so it is handed to you",
  },
  D1447: {
    zh: "{cause}。审查模型调用出错，转交你确认",
    en: "{cause}. The review model call failed, so it is handed to you",
  },
  D1448: {
    zh: "{cause}。审查模型输出不合格，转交你确认",
    en: "{cause}. The review model returned an invalid answer, so it is handed to you",
  },
  D1449: { zh: "JSON", en: "JSON" },
  D1450: {
    zh: "当前协议不支持 JSON 对象输出",
    en: "The current protocol does not support JSON object output",
  },
  D1451: {
    zh: "服务地址或协议已变更。保存后请重新确认 JSON 对象输出能力。",
    en: "The endpoint or protocol changed. Save, then re-check JSON object output support.",
  },
  D1452: {
    zh: "模型清单这一项的 json_object 不是布尔值，已按不支持 JSON 对象输出处理；模型保留",
    en: "json_object in this models entry isn't true / false, so JSON object output counts as unsupported; the model is kept",
  },
  D1453: { zh: "第 {n} 行 JSON 对象输出能力", en: "JSON object output capability in row {n}" },
  D1454: { zh: "审查模型", en: "Review model" },
  D1455: {
    zh: "实际：{target} · {source} · {json} · {timing}",
    en: "Effective: {target} · {source} · {json} · {timing}",
  },
  D1456: {
    zh: "实际：无可用 provider · 审查调用会失败，交互会话转你确认、无人值守按拒绝回送",
    en: "Effective: no usable provider · review calls will fail; interactive sessions hand over to you, unattended runs send back a denial",
  },
  D1457: {
    zh: "实际：{target} · {source} · 没有可用模型，审查调用会失败 · {timing}",
    en: "Effective: {target} · {source} · no usable model, review calls will fail · {timing}",
  },
  D1458: { zh: "已声明 JSON 对象输出", en: "JSON object output declared" },
  D1459: { zh: "未声明 JSON 对象输出", en: "JSON object output not declared" },
  D1460: { zh: "下一次审查生效", en: "takes effect on the next review" },
  D1461: { zh: "AI 不能修改审查模型", en: "AI cannot change the review model" },
  D1462: { zh: "审查模型正在使用它。删除后：", en: "The review model uses it. After deleting it:" },
  D1463: { zh: "✓ JSON", en: "✓ JSON" },
  D1464: { zh: "· 未声明 JSON", en: "· JSON not declared" },
  D1465: {
    zh: "它的模型覆盖 harness.review.model 会一并清除（属于旧 provider 的清单）。",
    en: "Its model override harness.review.model is cleared as well (it belongs to the old provider's list).",
  },
  D1466: {
    zh: "审查模型跟随当前 provider：删除后它会随新的当前 provider 变化，模型覆盖 harness.review.model 会一并清除。",
    en: "The review model follows the current provider: after deleting, it follows the new current provider and its model override harness.review.model is cleared.",
  },
  // D1467–D1470：小时级调度与运行成本（change add-cron-hourly-schedule-dec21，ADR 0015 第 6 条）——
  // 任务行的小时级调度摘要、今日 token 用量、展开记录里的「补跑，错过 N 次」与单次用量。
  // 取号接 master 末位 D1453；其后的号段由并行在途的设置面分支（add-reviewer-selector-dec22）占用，
  // 本批顺延到 D1467 起（改号经过由 git history 承担）。
  D1467: { zh: "每 {n} 小时（自 {time} 起）", en: "Every {n} hours (from {time})" },
  D1468: { zh: "今日 {tokens} tokens", en: "{tokens} tokens today" },
  D1469: { zh: "补跑，错过 {count} 次", en: "Catch-up run, missed {count} times" },
  D1470: { zh: "本次用量 {tokens} tokens", en: "{tokens} tokens this run" },

  // D1471–D1472（change add-cron-run-landing-dec22）：终态提示的动作按钮与落地「打开 + 落点」失败的人话。
  // D1471 是终态提示（mode: prompt）的动作按钮——Alex 2026-12-23 裁决「按钮折行很难看，改为『打开』」；
  // 任务列表行的主动作仍是 D1438「打开并定位」（那一行里「打开」= 恢复会话，带落地目标的行必须与它区分）。
  D1471: { zh: "打开", en: "Open" },
  // D1472：openFile 返回 false 或「打开 + 落点」段抛异常时 MUST 上屏，MUST NOT 静默（真机 2026-12-23
  // 现场：点了通知、文件没开、也没有提示）。
  D1472: { zh: "运行结果指向的文件没能打开", en: "The file the run pointed to could not be opened" },

  // D1473–D1475（change add-cron-cross-vault-run-dec21）：跨 vault 后台运行的可见面三条——
  // 目标 vault 从未在 Lumir 里打开过的人话（D2）、目标 vault 是「逐个问我」档时后台运行
  // 写不进文件的人话（design §2.5 的失败收口矩阵）、失败详情里点名这次运行发生在哪个 vault。
  D1473: {
    zh: "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行",
    en: "This vault hasn't been opened in Lumir yet. Open it once and the task will run.",
  },
  D1474: {
    zh: "后台运行时，需要你确认的操作不会执行",
    en: "In background runs, actions that need your confirmation won't run.",
  },
  D1475: {
    zh: "这次运行发生在「{vault}」，不在你当前打开的 vault 里",
    en: "This run happened in “{vault}”, not the vault you have open.",
  },
  // D1476（change add-hourly-approval-card-schedule-dec23）：小时级任务批准卡的注册提示——
  // 小时级不以「今天」为粒度，创建前错过的不会补跑、从下一个计划时间开始；只在 every_hours 在场
  // 时使用，替代每日口径的 D534/D535。
  D1476: {
    zh: "创建前错过的不会补跑，从下一个计划时间开始",
    en: "Runs start at the next scheduled time. Earlier runs are skipped.",
  },
  // D1477–D1478（change add-cron-cross-vault-run-dec21）：无人值守运行的内部错误码文案。
  // 这两个 code 只落日志（`cron_run_skipped`），不上前端 UI；进 ERROR_COPY 只为满足「每个
  // CommandError code 都有文案」的完整性门禁。
  D1477: {
    zh: "排队等模型服务许可超时，本次运行未发起",
    en: "Timed out waiting for model service availability; this run was not started.",
  },
  D1478: {
    zh: "任务已改变，本次运行未发起",
    en: "The task changed; this run was not started.",
  },
  // D1479（change add-hourly-approval-card-schedule-dec23）：小时级调度摘要的英文单数——
  // 中文无单复数区分、恒用 D1467；英文单数「Every hour」不带数字。
  D1479: { zh: "每 1 小时（自 {time} 起）", en: "Every hour (from {time})" },
  // D1490–D1519（change add-cron-script-executor-dec22）：脚本任务批准卡与行内摘要。
  D1490: { zh: "定时任务变更：批准的是能力清单；确认后运行期不再逐次询问", en: "Scheduled task change: you are approving the capability list; once confirmed, runs will not ask again." },
  D1491: { zh: "能力清单", en: "Capabilities" },
  D1492: { zh: "可写目录", en: "Writable folders" },
  D1493: { zh: "运行时强制", en: "Enforced at run time" },
  D1494: { zh: "不可写入任何目录（运行时强制）", en: "No writable folders (enforced at run time)" },
  D1495: { zh: "网络", en: "Network" },
  D1496: { zh: "网络关闭（运行时强制）", en: "Network off (enforced at run time)" },
  D1497: { zh: "网络不受限制：脚本可访问任意网站", en: "Network unrestricted: the script can reach any website" },
  D1498: { zh: "脚本可将它能读取的内容发送给任意网站", en: "The script can send anything it can read to any website" },
  D1499: { zh: "声明的网站：{hosts}（仅说明用途，不限制访问）", en: "Declared websites: {hosts} (purpose only; access is not limited to them)" },
  D1500: { zh: "agent 说明", en: "Agent's explanation" },
  D1501: { zh: "仅供理解，不是保证", en: "For understanding only, not a guarantee" },
  D1502: { zh: "敏感命令（仅提示，不阻断确认）", en: "Sensitive commands (notice only, does not block)" },
  D1503: { zh: "未发现敏感命令", en: "No sensitive commands found" },
  D1504: { zh: "扫描失败（仅提示，不阻断）：请自行查看脚本全文", en: "Scan failed (notice only): review the full script yourself" },
  D1505: { zh: "第 {line} 行：{command}", en: "Line {line}: {command}" },
  D1506: { zh: "脚本全文", en: "Full script" },
  D1507: { zh: "脚本", en: "Script" },
  D1508: { zh: "解释器", en: "Interpreter" },
  D1509: { zh: "参数", en: "Arguments" },
  D1510: { zh: "超时", en: "Timeout" },
  D1511: { zh: "{seconds} 秒", en: "{seconds} s" },
  D1512: { zh: "批准对象", en: "What you approve" },
  D1513: { zh: "新建脚本任务及上面的全部能力", en: "A new script task with all capabilities above" },
  D1514: { zh: "内容变更（能力未扩大）", en: "Content change (no capabilities added)" },
  D1515: { zh: "新增的能力", en: "Added capabilities" },
  D1516: { zh: "新增可写目录：{dirs}", en: "New writable folders: {dirs}" },
  D1517: { zh: "网络：离线 → 不受限（可访问任意网站，可外发可读内容）", en: "Network: offline → unrestricted (any website; readable content can be sent out)" },
  D1518: { zh: "批准信息不完整或互相矛盾，不能采纳，只能拒绝", en: "Approval details are incomplete or inconsistent. You can only reject it." },
  D1519: { zh: "联网不受限", en: "network unrestricted" },
  D1540: { zh: "查看并确认", en: "Review and approve" },
  D1541: { zh: "可读范围", en: "Readable" },
  D1542: { zh: "本机大部分文件，不只限本库（本库禁止路径、未授权的其他 vault 与 Lumir 配置目录除外）", en: "Most files on this Mac, not only this vault (except this vault's denied paths, other vaults not granted to it, and Lumir's config folder)" },
  D1543: { zh: "返回", en: "Back" },
  D1544: { zh: "确认脚本任务：{id}", en: "Approve script task: {id}" },
  D1545: { zh: "可写目录：{count} 个", en: "Writable folders: {count}" },
  D1546: { zh: "网络关闭", en: "Network off" },
  D1547: { zh: "采纳前须先查看全部授权事项", en: "Review all permissions before approving" },

  // D1520–D1539（change add-cron-script-executor-dec22 §5.4）：脚本任务在任务面板里的可见面——
  // 「脚本」标记、退出码与耗时读数、失败归类的人话、写越界被拒位置。
  D1520: { zh: "脚本", en: "Script" },
  D1521: { zh: "退出码 {code}", en: "Exit code {code}" },
  D1522: { zh: "耗时 {duration}", en: "Took {duration}" },
  D1523: { zh: "{ms} 毫秒", en: "{ms} ms" },
  D1524: { zh: "{seconds} 秒", en: "{seconds} s" },
  D1525: { zh: "{minutes} 分 {seconds} 秒", en: "{minutes} min {seconds} s" },
  D1526: { zh: "脚本以非 0 退出码结束", en: "The script ended with a non-zero exit code" },
  D1527: { zh: "脚本超过了任务声明的时限，已被终止", en: "The script ran past its time limit and was stopped" },
  D1528: {
    zh: "脚本写了声明范围之外的位置，已被拦下",
    en: "The script tried to write outside its declared folders and was blocked",
  },
  D1529: { zh: "沙箱不可用，脚本没有运行", en: "The sandbox is unavailable, so the script did not run" },
  D1530: {
    zh: "脚本的权限声明不合法，脚本没有运行",
    en: "The script's permissions are invalid, so it did not run",
  },
  D1531: { zh: "找不到脚本文件，脚本没有运行", en: "The script file is missing, so it did not run" },
  D1532: { zh: "脚本文件读取不了，脚本没有运行", en: "The script file can't be read, so it did not run" },
  D1533: {
    zh: "脚本内容在批准后变了，需要重新确认",
    en: "The script changed after it was approved. Please confirm it again.",
  },
  D1534: {
    zh: "脚本的权限还没批准或已扩大，需要重新批准",
    en: "The script's permissions aren't approved or have grown. Please approve them again.",
  },
  D1535: { zh: "脚本命令命中了禁止规则，没有运行", en: "The script hit a forbidden-command rule, so it did not run" },
  D1536: {
    zh: "沙箱不是严格档，脚本没有运行",
    en: "The sandbox is not at the strict level, so the script did not run",
  },
  D1537: { zh: "被拦下的位置", en: "Blocked location" },
  D1538: { zh: "目标 vault 之外", en: "Outside the target vault" },
  D1539: { zh: "脚本执行", en: "Running the script" },
  D1548: { zh: "内容已更改，已停止恢复。请先处理当前修改。", en: "The document changed. Recovery stopped. Resolve your current edits first." },
  D1549: { zh: "备份已变化，请重新检查。", en: "The backup changed. Check again." },
  D1550: { zh: "内容已更改或仍在写入，未切换资料库。请重新确认。", en: "The document changed or a write is pending. Confirm the workspace switch again." },
  D1551: { zh: "已切换资料库，但原资料库可能仍有未清理的备份。", en: "Workspace switched. Some backups may remain in the previous workspace." },
  D1552: { zh: "无法确认当前资料库。请重新打开应用，确认后再编辑。", en: "Could not confirm the active workspace. Reopen the app and check before editing." },
  D1553: { zh: "仍有两份未处理的恢复内容。请先处理备份，当前修改尚未备份。", en: "Two recovery copies are pending. Resolve a backup first. Current changes are not backed up." },
  D1554: { zh: "发现未保存的崩溃备份：{path}（较早）", en: "Unsaved crash backup found: {path} (older)" },
  D1555: { zh: "发现未保存的崩溃备份：{path}（较新）", en: "Unsaved crash backup found: {path} (newer)" },
  // change add-external-change-marks-jan01：外部改动标记的改动条 / 只读提示 / 标签后缀 / 三条命令标签。
  D1556: { zh: "{n} 处改动", en: "{n} changes", enOne: "{n} change" },
  D1557: { zh: "对比的是你上次看到的那一版", en: "Compared with the version you last saw" },
  D1558: { zh: "上一处", en: "Previous" },
  D1559: { zh: "下一处", en: "Next" },
  D1560: { zh: "看过了", en: "Mark as seen" },
  D1561: { zh: "有改动标记时只读，点「看过了」后再改", en: "Read-only while changes are marked. Click \"Mark as seen\" to edit" },
  D1562: { zh: "（有未看的改动）", en: "(unseen changes)" },
  D1563: { zh: "上一处改动", en: "Previous change" },
  D1564: { zh: "下一处改动", en: "Next change" },
  D1565: { zh: "看过了（清除改动标记）", en: "Mark changes as seen" },

} satisfies Record<string, CopyEntry>;

/** 文案表的键（D 编号，多串格带 `.N` 后缀）——由表数据推导，加一条即多一个键。 */
export type CopyKey = keyof typeof COPY_TABLE;

/**
 * 文案表（运行时唯一取值入口）。这里做一次**类型加宽**：数据用 `satisfies` 保留每个键的字面
 * 类型（`CopyKey` 因此是 320 个字面量的联合），而取值侧一律按 `CopyEntry` 看——`enOne` /
 * `lock` 这类可选属性只声明在少数条目上，不加宽的话 `COPY.D1.enOne` 会被推成「不存在」
 *（消费者是泛型遍历，不是逐键访问）。
 */
export const COPY: Record<CopyKey, CopyEntry> = COPY_TABLE;

/**
 * 后端错误 `code` → 文案表键（change ui-language-i18n 的 D6 裁决：**前端按 code 渲染**，
 * 参数由 Rust 的 `CommandError.params` 提供，`message` 退回「日志 + 未知 code 兜底」）。
 *
 * 覆盖完整性由 `tests/unit/error-text.test.ts` 对账：它从 `src-tauri/src/**` 扫描全部
 * `CommandError::new` 的 code，与本表逐一对账，缺一即红（防「新加的错误码在 en 界面下
 * 掉回中文」这类静默半覆盖）。同一个 code 有多个 message 模板时，表里给一条覆盖式句子
 *（细节措辞有损失，是 D6(a) 的明账）——因此模板只使用该 code **全部**构造点都提供的占位名。
 */
export const ERROR_COPY: Record<string, CopyKey> = {
  // 受控退出被后端复核拒绝（change add-quit-save-all-dialog-nov27）：与弹框的失败状态行
  // 同一条文案（D1074，无占位）；前端弹框直接渲染状态行，这里满足「每个 CommandError code
  // 都有文案」的完整性门禁与未知调用方的兜底。
  quit_blocked_dirty: "D1074",
  harness_skills_invalid: "D982",
  harness_withdraw_derived_exists: "D1057",
  harness_withdraw_not_applicable: "D1058",
  harness_withdraw_nothing: "D1059",
  harness_withdraw_failed: "D1060",
  harness_withdraw_delete_failed: "D1061",
  harness_withdraw_publish_failed: "D1062",
  harness_withdraw_resume_in_flight: "D1063",
  harness_withdraw_rollback_incomplete: "D1064",
  harness_withdraw_scan_failed: "D1065",
  harness_withdraw_read_failed: "D1066",
  harness_withdraw_tail_notice: "D1067",
  harness_withdraw_copy_exists: "D1088",
  harness_refusal: "D1137",
  harness_cache_control_rejected: "D1144",
  harness_prompt_cache_invalid: "D1139",
  harness_prompt_cache_unsupported: "D1140",
  harness_max_tokens_invalid: "D1141",
  harness_max_tokens_unsupported: "D1142",
  harness_base_url_v1_suffix: "D1143",
  harness_pause_turn_unsupported: "D1138",
  vault_not_open: "D159",
  vault_stale: "D1550",
  vault_list_failed: "D160",
  config_home_unknown: "D161",
  config_write_failed: "D162",
  workspace_read: "D164",
  workspace_write: "D165",
  workspace_path: "D166",
  invalid_id: "D167",
  log_event_rejected: "D168",
  fs_root_invalid: "D169",
  fs_root_not_dir: "D170",
  fs_scan_failed: "D171",
  fs_path_invalid: "D172",
  fs_path_escape: "D173",
  fs_not_found: "D174",
  fs_read_failed: "D175",
  fs_name_invalid: "D176",
  fs_already_exists: "D177",
  fs_not_a_file: "D178",
  fs_invalid_utf8: "D179",
  fs_too_large: "D180",
  fs_read_only: "D181",
  fs_trash_failed: "D182",
  fs_rename_failed: "D183",
  fs_create_failed: "D184",
  fs_watch_failed: "D185",
  fs_reveal_failed: "D186",
  // vault_move 跨目录移动（M407，tower 委托代加；占位键 rel/newPath/reason 与后端逐字对应）。
  fs_move_failed: "D422",
  // 拖拽移动（M530）：目录移入自身/后代 / 移回原位的显式前置拒绝（占位键 rel 与后端逐字
  // 对应；前端拖拽判定先行，这条主要兜 harness 等不经树的调用方）。
  fs_move_into_self: "D467",
  // 图片语义命名的撤销失败（change add-semantic-image-naming，design §6）：三个 code 都是用户
  // 点了「撤销」之后才可能命中，必须给出人话（MUST NOT 静默）。占位键与后端逐字对应。
  attachment_undo_unavailable: "D473",
  attachment_undo_stale: "D474",
  attachment_undo_occupied: "D475",
  // 剪贴板图片落盘（change paste-clipboard-image）：六个 code 都由 fs_io::write_attachment 一族
  // 构造，占位键与后端逐字对应（type / mb+limit / reason）。
  attachment_type_unsupported: "D436",
  attachment_too_large: "D437",
  attachment_decode_failed: "D438",
  attachment_encode_failed: "D439",
  attachment_write_failed: "D440",
  attachment_write_unknown: "D441",
  // harness 贴图（change harness-composer-image-paste）：落盘链路的 code 族与 vault 附件
  // 同表（上六条），此处只登记 harness 侧新 code（占位键与后端逐字对应）。
  harness_attachment_no_vault: "D448",
  harness_attachment_dir_failed: "D449",
  harness_image_read_failed: "D446",
  harness_image_name_invalid: "D450",
  harness_image_unsupported: "D445",
  harness_parts_invalid: "D451",
  // composer 草稿（change composer-draft-persistence）：写失败的人话 warning。
  harness_draft_write_failed: "D456",
  // cron 运行入口的运行契约校验（M593）：由 `harness_cron_run` 构造，命中即拒绝本次运行。
  run_spec_invalid: "D476",
  // 无人值守运行的内部错误码（change add-cron-cross-vault-run-dec21）：只落日志
  // （`cron_run_skipped`），不上前端 UI；进表只为满足完整性门禁。
  provider_queue_timeout: "D1477",
  task_changed: "D1478",
  document_write_failed: "D187",
  document_write_unknown: "D188",
  document_conflict: "D41",
  link_path_rejected: "D83",
  link_path_failed: "D189",
  wikilink_invalid_path: "D190",
  wikilink_unsupported: "D191",
  wikilink_target_exists: "D192",
  wikilink_invalid: "D193",
  wikilink_create_failed: "D194",
  create_file_invalid_path: "D195",
  create_file_failed: "D196",
  create_file_exists: "D197",
  recovery_write_failed: "D198",
  recovery_read_failed: "D199",
  recovery_discard_failed: "D200",
  recovery_list_failed: "D201",
  recovery_invalid_path: "D202",
  recovery_slots_full: "D1553",
  // 局部 patch 写入口（change add-harness-probe，M301）：三条都由 fs_io::fs_patch_file 构造。
  patch_invalid: "D323",
  patch_not_found: "D324",
  patch_not_unique: "D325",
  // Harness 对话运行时（change add-harness-probe，M302）：D349–D364 的注册。
  harness_jsonl_failed: "D349",
  harness_fixture_missing: "D350",
  harness_fixture_unreadable: "D351",
  harness_fixture_invalid: "D352",
  harness_api_key_missing: "D353",
  // 动态 provider 映射（change add-model-automation-settings-oct24 task 4.7 / 2.8）：
  // 没有 active provider / generic 缺 Base URL / 配置文件解析失败。
  harness_provider_missing: "D695",
  harness_base_url_missing: "D696",
  config_parse_failed: "D697",
  harness_model_missing: "D404",
  harness_http_failed: "D354",
  harness_network_failed: "D355",
  approval_not_found: "D356",
  approval_stale: "D357",
  harness_context_invalid: "D358",
  harness_compact_failed: "D359",
  harness_compact_empty: "D360",
  harness_busy: "D361",
  // vault 权限策略（change add-vault-permission-policy-dec12）。
  policy_invalid: "D1236",
  policy_denied_path: "D1237",
  policy_file_protected: "D1238",
  policy_changed_concurrently: "D1301",
  policy_write_failed: "D1302",
  harness_tier_invalid: "D1303",
  harness_sandbox_invalid: "D1304",
  harness_origin_deny_invalid: "D1305",
  settings_key_protected: "D1316",
  settings_key_not_writable: "D1317",
  harness_no_session: "D362",
  harness_thread_failed: "D363",
  harness_state_failed: "D364",
  harness_persistence_unpublished: "D984",
  harness_not_running: "D384",
  // 会话恢复（M391，change reshape-harness-session-recording）：harness_resume_session。
  harness_session_unreadable: "D409",
  harness_session_invalid: "D410",
  harness_session_vault_mismatch: "D411",
  // 会话删除（M406）：harness_delete_session。
  harness_session_active: "D420",
  harness_session_delete_failed: "D421",
  // 多会话（change harness-multisession-dec16）：钉了令牌的命令找不到会话。
  harness_session_unknown: "D1346",
  // vault 列表移除（M646，change vault-and-session-removal）：vault_remove 的两条错误。
  // `vault_remove_current` 不带占位；`vault_remove_failed` 带 path + reason（同 D421 的形）。
  vault_remove_current: "D562",
  vault_remove_failed: "D563",
  open_url_rejected: "D78",
  open_url_failed: "D79",
  url_title_failed: "D948",
  url_title_client_failed: "D949",
  // 设置面板的字段级错误（M852，首次安装建 provider 时最常撞上的三条 id 校验）。
  // 来源是 `src-tauri/src/settings.rs` 的 `field_error(...)`（`SettingsFieldError`，不是
  // `CommandError`）——同一张表、同一个 `errorText` 取值口，不另立映射。三条模板都不带占位：
  // 字段错误不携带 params（理由见 D883–D885 条注）。
  settings_provider_id_invalid: "D883",
  settings_provider_reserved_id: "D884",
  settings_provider_id_duplicate: "D885",
  // 其余十条字段级错误（M858，M852 finding 的收口）：patch 形状 / 未知字段 / 外部冲突 /
  // provider 与命名目标的完整性校验。模板同样不带占位（D886–D895 条注）。
  settings_patch_invalid: "D886",
  settings_unknown_field: "D887",
  settings_revision_conflict: "D888",
  settings_provider_not_found: "D889",
  settings_active_provider_missing: "D890",
  settings_provider_preset_immutable: "D891",
  settings_provider_delete_referenced: "D892",
  settings_provider_delete_active_requires_target: "D893",
  settings_naming_target_missing: "D894",
  settings_naming_model_missing: "D895",
  settings_web_origin_invalid: "D1027",
  // 流式 `error` 事件里的两个字面量 code（M858）：由 `events::error("<code>", …)` 构造，
  // 不在 `CommandError::new` / `field_error` 的构造面上——error-text 门禁单独扫事件字面量
  // （模板不带占位：事件没有 params）。消费点 `src/harness-panel.ts` 的 `case "error"`。
  harness_internal_error: "D897",
  harness_empty_response: "D898",
  // 重试命令的同步拒绝（change add-harness-turn-retry-nov23）：人话错误行照常上屏，相位由
  // `harness_state.in_flight` 收口（不本地强制 idle）。`harness_image_unsupported` 的发送路径
  // 仍走 D445；重试语境在调用点显式取 D965（重试没有卡片可移除）。
  harness_turn_stale: "D966",
  // mock fixture 弹尽（测试脚本错误）：经 TurnError → error 事件上屏；文案面向写 fixture 的人。
  fixture_exhausted: "D971",
  harness_no_failed_turn: "D967",
  // 两类稳定流失败码（事件字面量，模板不带占位）：transport / 协议终态未达。
  harness_stream_incomplete: "D968",
  harness_stream_interrupted: "D969",
  // 装载期配置诊断（M865，M858 finding 的第三条信封 `ConfigDiagnostic{code, path, message}`）：
  // 设置面板三处直出 message 的渲染口统一改走 `errorText`——`fillDiagnostics`、被忽略 provider
  // 的条目诊断、模型行 notes。只收**设置快照范围**（settings.rs 的 `in_settings_scope`）与
  // 文件级诊断可达的 code；log-only 的 code（editor / ui / keys / log / vault / cron / subagents
  // 整节）不在这里，由 error-text 门禁的 `LOG_ONLY_DIAGNOSTIC_CODES` 与真实构造点反向对账。
  // 模板一律不带占位（诊断没有 params 通道，读数由键路径承担）。
  config_migration_write_failed: "D927",
  // 配置文件状态信封（M866）：`SettingsFileState::Invalid` 的三个稳定 code，与 `config.rs` 的
  // `failed_snapshot` 同名同义（同一类装载失败在 console 诊断与设置横幅上是同一个 code）。
  // 装载失败三类因此从 log-only 豁免转正——设置面板横幅是它们的消费者（见 D940–D942）。
  // 消费点是 `settings-panel.ts` 的 `fileInvalidBody`（经 `errorText`，模板不带占位）。
  config_read_failed: "D940",
  config_invalid_json: "D941",
  config_invalid_structure: "D942",
  harness_provider_empty: "D899",
  harness_provider_unknown: "D900",
  harness_provider_invalid: "D901",
  harness_provider_id_invalid: "D902",
  harness_provider_preset_missing: "D903",
  harness_provider_preset_invalid: "D904",
  harness_provider_preset_migrated: "D905",
  harness_base_url_empty: "D906",
  harness_base_url_required: "D907",
  harness_wire_api_invalid: "D908",
  harness_wire_api_unsupported: "D909",
  harness_models_empty_when_configured: "D910",
  harness_model_empty: "D911",
  harness_model_not_declared: "D912",
  harness_model_invalid: "D913",
  harness_model_id_empty: "D914",
  harness_model_id_duplicate: "D915",
  harness_model_effort_invalid: "D916",
  harness_model_effort_missing: "D917",
  harness_model_vision_invalid: "D918",
  harness_model_json_object_invalid: "D1452",
  harness_model_vision_missing: "D919",
  harness_model_window_invalid: "D920",
  harness_model_window_missing: "D921",
  harness_model_retired_migrated: "D922",
  harness_model_retired_unreplaceable: "D923",
  harness_naming_model_empty: "D924",
  harness_naming_model_invalid: "D925",
  harness_naming_provider_unknown: "D926",
  web_access_config_invalid: "D1026",
  // 窗口底色同步（M525）：只走 console 降级、永不上屏（见 D462 条目注记）。
  window_background_failed: "D462",
};

/**
 * 字段错误信封的**两栖 code** 改道表：同一个 code 在两条信封上语义 / 参数面不同时，字段错误
 * 这一侧改读另一条**不带占位**的模板——取值仍然只有 `errorText` 这一份实现，本表只换
 * 「code → 键」这一层（与 M686 的调用点覆盖表同一机制，见 `src/copy.ts` 的 `errorText`）。
 *
 * 两类条目：
 * - `config_parse_failed`（M858）：`CommandError` 构造点带 `path` 参数（D697 的 `{path}`），
 *   设置写通道的 `field_error` 构造点没有 params——不开这张表，设置面板的读取 / 保存失败在 en
 *   界面下会因缺参回落到中文 message（M852 finding 实测）。
 * - `harness_model_*` / `harness_*_invalid` / `harness_wire_api_*` / `harness_base_url_*` 等
 *   12 个 RejectOnWrite code（M865）：诊断面（D899–D927）说的是「装载期已忽略」，而
 *   `settings.rs` 的 `plan_and_apply` 把它们经 `field_error(path, diagnostic.code, …)` 转成
 *   保存被拒的字段错误——同一句话在保存现场是错的（文件没变、什么都没被忽略）。字段错误档读
 *   D928–D939 的「改哪里才能保存」。
 * - `web_access_config_invalid`：装载期安全关闭读 D1026，保存被拒读 D1028。
 *
 * MUST NOT 往这里加「两条信封都能用同一模板」的 code：那种 code 直接进 `ERROR_COPY`。
 */
export const FIELD_ERROR_COPY: Record<string, CopyKey> = {
  config_parse_failed: "D896",
  harness_model_id_empty: "D928",
  harness_model_id_duplicate: "D929",
  harness_model_window_invalid: "D930",
  harness_model_effort_invalid: "D931",
  harness_model_vision_invalid: "D932",
  harness_models_empty_when_configured: "D933",
  harness_wire_api_invalid: "D934",
  harness_wire_api_unsupported: "D935",
  harness_base_url_empty: "D936",
  harness_base_url_required: "D937",
  harness_provider_preset_invalid: "D938",
  harness_provider_id_invalid: "D939",
  web_access_config_invalid: "D1028",
};

/**
 * cron 人话提示的 `code` → 文案表键（M635）：`cron:notice` 事件里带 `code` 时按这张表取值，
 * 由前端按当前界面语言渲染并插 `params`——Rust 侧只发 `code` + `params`（ui-language 的
 * 「Rust 侧错误只带 code + params」口径），MUST NOT 再持有可见文案。
 *
 * 既有调用点仍直传 `message`（中文串，尚未迁进 deck），所以这张表**只登记新 code**；
 * `cron:notice` 的取值口只在 `src/copy.ts` 的 `cronNoticeText` 一处。
 */
export const CRON_NOTICE_COPY: Record<string, CopyKey> = {
  // 通知投递连续失败（`src-tauri/src/lib.rs` 的 `note_notify_failure`）：params = `count`。
  // 身份未被系统认可（签名）与其它成因分成两条——见 D553 / D554 的设计意图列。
  cron_notify_delivery_failed_identity: "D553",
  cron_notify_delivery_failed: "D554",
  // 进程退出后的通知点击被拒（change add-cron-notification-relaunch）：发出点是
  // `src-tauri/src/cron.rs` 的 `ClickRejection::notice_code`，`params` 为空。
  cron_click_task_deleted: "D873",
  cron_click_notice_stale: "D874",
};
