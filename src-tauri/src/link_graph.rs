//! link graph —— wikilink 语义的唯一解析实现（架构复查 P1-4，ADR 0003 §4）。
//!
//! 行为本体是冻结 spec [docs/specs/wikilink/link-semantics.md] v1.1（下称 spec）：
//! §2 词法分解、§3 名称→路径解析与标题锚点逐段下钻、§4.4 一键创建、§5 `![[...]]`
//! 双语义判别。前端只做 span 定位，语义一律经 invoke 查询本模块。
//! 机器可执行判定集：tests/wikilink-fixtures/cases.json（由 src-tauri/tests 全量断言）。
//!
//! 职责见 ADR 0002 §3：wikilink 链接图在 Rust core 维护；架构约束见 ADR 0002 §7：
//! 图结构不耦合 UI 层。本模块不依赖 tauri 类型。
//!
//! span 偏移按 Unicode code point 计数（fixture spanUnit 口径），Rust 侧即 chars() 下标。

use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use ts_rs::TS;

use crate::commands::CommandError;

/// 一条 wikilink 的词法分解结果（spec §2）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WikiLink {
    /// 整条链接的范围 `[start, end)`，code point 偏移，含 `!` 前缀。
    pub span: (usize, usize),
    /// target **path 段**的范围 `[start, end)`，code point 偏移（同上口径）。纯词法信息：
    /// 由 `scan_link` 在切掉 `![[`、`|alias`、`#heading` 与首尾空白之后算出，不改变任何
    /// 解析语义。消费方是异步改名的引用改写（change add-semantic-image-naming，
    /// design §5.2）——它只替换这一段的末段路径，其余字节逐字节不动。
    ///
    /// 空 path（如 `[[#h]]`）时是零宽区间（`start == end`）。
    pub path_span: (usize, usize),
    /// 是否 `![[...]]` embed 形态。
    pub embed: bool,
    /// target 的 path 段（去首尾空白，原文形态，不做大小写折叠）。
    pub path: String,
    /// heading path 各段（去空白、空段已剔除；块引用段保留 `^` 前缀原文）。
    pub heading_path: Vec<String>,
    /// 显示别名（第一个 `|` 之后的原文，可再含 `|`）；None = 无 `|`。
    pub alias: Option<String>,
    /// 含 `#^` 块引用段（spec §6：不支持，不做名称→目标解析）。
    pub block_ref: bool,
}

/// 解析三态 + 不支持（spec §3 与 §6）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum LinkStatus {
    Resolved,
    Ambiguous,
    Unresolved,
    Unsupported,
}

/// `![[...]]` 双语义判别结果（spec §5）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum EmbedTarget {
    Attachment,
    Note,
}

/// 锚点解析状态（spec §3.3）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum AnchorStatus {
    /// 链接不带 heading path。
    None,
    Found,
    Missing,
}

/// 锚点解析结果；`found` 时 `heading` 为落点标题文本、`line` 为其 1-based 行号。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct AnchorInfo {
    pub status: AnchorStatus,
    /// found：落点标题文本；missing：请求的最后一段；none：null。
    pub heading: Option<String>,
    /// found 时落点标题的 1-based 行号（前端滚动定位用），其余为 null。
    #[ts(type = "number | null")]
    pub line: Option<u32>,
}

/// `link_graph_resolve` 的解析结果 payload。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct LinkResolveResult {
    pub status: LinkStatus,
    /// resolved / ambiguous（chosen）的目标路径，vault 根相对；其余为 null。
    pub path: Option<String>,
    /// ambiguous 时的全部候选（字典序）；其余为空数组。
    pub candidates: Vec<String>,
    /// 仅 embed 形态且解析到文件时有值（spec §5）。
    pub embed_target: Option<EmbedTarget>,
    pub anchor: AnchorInfo,
}

/// `wikilink_create` 成功 payload：新增文件的 vault 根相对路径。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct CreateNoteResult {
    pub created: String,
}

// ---------------------------------------------------------------------------
// §2 词法
// ---------------------------------------------------------------------------

/// frontmatter 扫描行数上限（与 src/preview/frontmatter.ts 的 MAX_FRONTMATTER_LINES 同口径；
/// 语义见该常量的论证——词法排除区必须对齐渲染层的 properties 区块）。
const MAX_FRONTMATTER_LINES: usize = 512;

/// 识别并分解文本中的全部 wikilink（spec §2）。span 为 code point 偏移。
/// inline code / fenced code block / frontmatter 内部的 `[[...]]` 不识别；
/// 空 target、含嵌套方括号的序列不识别（§2.3 / §2.4）。
pub fn parse_links(text: &str) -> Vec<WikiLink> {
    let chars: Vec<char> = text.chars().collect();
    let excluded = excluded_ranges(&chars);
    let mut links = Vec::new();
    let mut i = 0;
    let mut xi = 0;
    while i < chars.len() {
        while xi < excluded.len() && i >= excluded[xi].1 {
            xi += 1;
        }
        if xi < excluded.len() && i >= excluded[xi].0 {
            i = excluded[xi].1;
            continue;
        }
        match chars[i] {
            // inline code：N 个反引号开启，恰好 N 个反引号闭合（GFM）；找不到闭合则按原文。
            '`' => {
                let run = run_len(&chars, i, '`');
                match find_closing_run(&chars, i + run, run) {
                    Some(end) => i = end,
                    None => i += run,
                }
            }
            '!' if chars.get(i + 1) == Some(&'[') && chars.get(i + 2) == Some(&'[') => {
                match scan_link(&chars, i, true) {
                    Ok((link, next)) => {
                        links.push(link);
                        i = next;
                    }
                    Err(next) => i = next,
                }
            }
            '[' if chars.get(i + 1) == Some(&'[') => {
                if i > 0 && chars[i - 1] == '!' {
                    // 紧邻的 `![[` 已由 '!' 分支处理（成功则跳过整条，失败则跳过 opener）。
                    i += 1;
                    continue;
                }
                match scan_link(&chars, i, false) {
                    Ok((link, next)) => {
                        links.push(link);
                        i = next;
                    }
                    Err(next) => i = next,
                }
            }
            _ => i += 1,
        }
    }
    links
}

/// 从 start 处（`!` 或首个 `[`）尝试识别一条链接；Err(下一扫描位) = 非法形态。
fn scan_link(chars: &[char], start: usize, embed: bool) -> Result<(WikiLink, usize), usize> {
    let open_len = if embed { 3 } else { 2 };
    let mut j = start + open_len;
    let close = loop {
        if j + 1 >= chars.len() {
            return Err(start + open_len);
        }
        match chars[j] {
            '[' | '\n' => return Err(start + open_len),
            ']' => {
                if chars[j + 1] == ']' {
                    break j;
                }
                return Err(start + open_len); // target 内含 ]（§2.4 不嵌套）
            }
            _ => j += 1,
        }
    };
    let inner: String = chars[start + open_len..close].iter().collect();
    // alias 由第一个 `|` 分隔，alias 内允许再出现 `|`（§2.1）。
    let (target_raw, alias) = match inner.find('|') {
        Some(p) => (&inner[..p], Some(inner[p + 1..].to_string())),
        None => (inner.as_str(), None),
    };
    let target = target_raw.trim();
    if target.is_empty() {
        return Err(start + open_len); // 空 target（§2.4）
    }
    let mut segs = target.split('#');
    let path = segs
        .next()
        .expect("split yields at least one")
        .trim()
        .to_string();
    let heading_path: Vec<String> = segs
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty()) // 空 heading 段忽略（§2.2）
        .collect();
    if path.is_empty() && heading_path.is_empty() {
        return Err(start + open_len); // 如 `[[#]]`：无任何目标
    }
    let block_ref = heading_path.iter().any(|s| s.starts_with('^'));
    // path 在原文里的词法范围（design §5.2 的 `path_span`）：`![[` 之后跳到 target 首个
    // 非空白字符，扫到 `#`（heading）/ `|`（alias）/ 闭合 `]]` 为止，再裁掉尾部空白。
    // 与上面 `path` 的字符串口径逐字节一致——两段都必须是同一份判据（REVIEW.md「同一语义
    // 两处真源」条），因此这里重新点数而不是从字符串偏移反推（target 的原貌可能带多字节
    // 空白与大小写差异）。
    let mut path_start = start + open_len;
    while path_start < close && chars[path_start].is_whitespace() {
        path_start += 1;
    }
    let mut path_end = path_start;
    while path_end < close && chars[path_end] != '#' && chars[path_end] != '|' {
        path_end += 1;
    }
    while path_end > path_start && chars[path_end - 1].is_whitespace() {
        path_end -= 1;
    }
    Ok((
        WikiLink {
            span: (start, close + 2),
            path_span: (path_start, path_end),
            embed,
            path,
            heading_path,
            alias,
            block_ref,
        },
        close + 2,
    ))
}

fn run_len(chars: &[char], from: usize, c: char) -> usize {
    chars[from..].iter().take_while(|&&x| x == c).count()
}

/// 从 from 起找长度恰好为 n 的反引号闭合串（GFM inline code 规则）。
fn find_closing_run(chars: &[char], from: usize, n: usize) -> Option<usize> {
    let mut k = from;
    while k < chars.len() {
        if chars[k] == '`' {
            let run = run_len(chars, k, '`');
            if run == n {
                return Some(k + n);
            }
            k += run;
        } else {
            k += 1;
        }
    }
    None
}

/// 不解析为链接的区块（§2.3）：frontmatter 与 fenced code block，返回 char 区间集。
fn excluded_ranges(chars: &[char]) -> Vec<(usize, usize)> {
    let mut lines: Vec<(usize, usize)> = Vec::new(); // (start, end 含 \n)
    let mut start = 0;
    for (i, &c) in chars.iter().enumerate() {
        if c == '\n' {
            lines.push((start, i + 1));
            start = i + 1;
        }
    }
    if start < chars.len() {
        lines.push((start, chars.len()));
    }
    let line_text = |idx: usize| -> String {
        let (s, e) = lines[idx];
        let t: String = chars[s..e].iter().collect();
        t.trim_end_matches(['\n', '\r']).to_string()
    };

    let mut ranges = Vec::new();
    let mut li = 0;
    // frontmatter：文件首部 --- 包围块（闭合 --- 或 ...，与 frontmatter.ts 同口径）。
    if !lines.is_empty() && line_text(0).trim() == "---" {
        let mut k = 1;
        while k < lines.len() && k <= MAX_FRONTMATTER_LINES {
            let t = line_text(k);
            if t.trim() == "---" || t.trim() == "..." {
                ranges.push((0, lines[k].1));
                li = k + 1;
                break;
            }
            k += 1;
        }
    }
    // fenced code block：行首 3+ 个相同 ` 或 ~ 开启，同样字符、长度 >= 开启串的纯围栏行闭合。
    let mut fence: Option<(char, usize)> = None;
    while li < lines.len() {
        let (s, e) = lines[li];
        let text = line_text(li);
        match fence {
            None => {
                let trimmed = text.trim_start();
                if let Some(fc @ ('`' | '~')) = trimmed.chars().next() {
                    let run = trimmed.chars().take_while(|&c| c == fc).count();
                    if run >= 3 {
                        fence = Some((fc, run));
                        ranges.push((s, e));
                    }
                }
            }
            Some((fc, n)) => {
                ranges.push((s, e));
                let t = text.trim();
                if !t.is_empty() && t.chars().all(|c| c == fc) && t.chars().count() >= n {
                    fence = None;
                }
            }
        }
        li += 1;
    }
    ranges
}

// ---------------------------------------------------------------------------
// 引用改写（change add-semantic-image-naming，design §5）
// ---------------------------------------------------------------------------

/// 文本改写点：**code point** 偏移（与本模块 span 同一单位）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextChange {
    pub from: usize,
    pub to: usize,
    pub insert: String,
}

/// target 的末段（文件名部分）：最后一个 `/` 之后的内容；无 `/` 即整段。
pub fn last_path_segment(path: &str) -> &str {
    match path.rfind('/') {
        Some(index) => &path[index + 1..],
        None => path,
    }
}

/// 把 target 的末段替换为新文件名，**目录前缀原样保留**（design §5.2：只替换末段）。
pub fn retargeted_path(path: &str, new_name: &str) -> String {
    match path.rfind('/') {
        Some(index) => format!("{}{new_name}", &path[..=index]),
        None => new_name.to_string(),
    }
}

/// 按「target 末段 = `from_name`」匹配，把命中链接的末段替换为 `to_name`；返回按 span
/// **从后往前**排好的改写点（同一文档多处引用时调用方从后往前应用，偏移不会串联）。
///
/// 匹配语义（design §5.2 的第二条判据）：末段比较走解析器同一套大小写折叠规则
///（`str::to_lowercase`，§3.1）——MUST NOT 另写一份折叠（REVIEW.md「同一语义两处真源」条）。
/// 这是**纯词法+大小写**判据，不查 vault 索引：调用方是「dirty 文档的内存对账」（刚粘贴未
/// 保存的引用在磁盘上不存在，解析器无从查起），文件名在 vault 内唯一由改名时的可用性探测
/// 保证（design §5.2 末段）。
///
/// 代码块 / 行内代码 / frontmatter 内的同串按解析口径不是链接（[`parse_links`] 不返回），
/// 因此天然不碰；`!` 前缀、目录前缀、`#heading`、`|alias` 与链接之外的正文全在 span 之外。
pub fn retarget_text(text: &str, from_name: &str, to_name: &str) -> Vec<TextChange> {
    let from_lower = from_name.to_lowercase();
    let mut changes: Vec<TextChange> = parse_links(text)
        .into_iter()
        .filter(|link| !link.path.is_empty())
        .filter(|link| last_path_segment(&link.path).to_lowercase() == from_lower)
        .map(|link| TextChange {
            from: link.path_span.0,
            to: link.path_span.1,
            insert: retargeted_path(&link.path, to_name),
        })
        .collect();
    changes.sort_by_key(|change| std::cmp::Reverse(change.from));
    changes
}

/// 把改写点应用到文本：按 `from` **升序**缝入（调用方无需自己排序；重叠 / 越界的改写点丢弃）。
///
/// 升序而不是降序：这里是构造新串，不是原地改写——先缝后一条会把前面的改写点甩到
/// 光标之前（那正是本函数初版把「同一行两条链接」改坏的那种写法）。
pub fn apply_text_changes(text: &str, changes: &[TextChange]) -> String {
    let mut ordered: Vec<&TextChange> = changes.iter().collect();
    ordered.sort_by_key(|change| change.from);
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0;
    for change in ordered {
        // `change.from < cursor` = 与前一条重叠 / 乱序输入；越界一律丢弃（不改坏文本）。
        if change.from < cursor || change.to > chars.len() || change.from > change.to {
            continue;
        }
        out.extend(chars[cursor..change.from].iter());
        out.push_str(&change.insert);
        cursor = change.to;
    }
    out.extend(chars[cursor..].iter());
    out
}

// ---------------------------------------------------------------------------
// §3.3 标题树
// ---------------------------------------------------------------------------

/// ATX 标题（文本 = 去掉 `#` 前缀与可选闭合 `#` 串后的内容；行号 1-based）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heading {
    pub level: u8,
    pub text: String,
    pub line: u32,
}

/// 提取文档标题树（frontmatter / fenced code 内的 `#` 行不是标题）。
pub fn extract_headings(text: &str) -> Vec<Heading> {
    let chars: Vec<char> = text.chars().collect();
    let excluded = excluded_ranges(&chars);
    let mut headings = Vec::new();
    let mut start = 0;
    let mut line_no = 0u32;
    let mut xi = 0;
    while start <= chars.len() {
        line_no += 1;
        let end = chars[start..]
            .iter()
            .position(|&c| c == '\n')
            .map(|p| start + p)
            .unwrap_or(chars.len());
        while xi < excluded.len() && start >= excluded[xi].1 {
            xi += 1;
        }
        let in_excluded = xi < excluded.len() && start >= excluded[xi].0;
        if !in_excluded && start < end {
            let line: String = chars[start..end].iter().collect();
            if let Some(h) = parse_atx(&line, line_no) {
                headings.push(h);
            }
        }
        if end >= chars.len() {
            break;
        }
        start = end + 1;
    }
    headings
}

fn parse_atx(line: &str, line_no: u32) -> Option<Heading> {
    let t = line.trim_start();
    let level = t.chars().take_while(|&c| c == '#').count();
    if level == 0 || level > 6 {
        return None;
    }
    let rest = &t[level..];
    if !rest.is_empty() && !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let mut content = rest.trim();
    // 闭合 `#` 串：以空白开头、纯 # 结尾的尾部序列（CommonMark 口径）。
    let trailing = content.chars().rev().take_while(|&c| c == '#').count();
    if trailing > 0 {
        let before = &content[..content.len() - trailing];
        if before.is_empty() || before.ends_with(char::is_whitespace) {
            content = before.trim();
        }
    }
    Some(Heading {
        level: level as u8,
        text: content.to_string(),
        line: line_no,
    })
}

/// heading path 逐段下钻（§3.3）：段文本精确匹配（裁决点 H：大小写敏感），
/// 与层级无关；多级时后段在前段子树内（层级更深、遇同级或更浅标题即止）查找。
fn drill<'a>(headings: &'a [Heading], segs: &[String]) -> Option<&'a Heading> {
    let mut idx = 0;
    let mut current: Option<&Heading> = None;
    for seg in segs {
        let parent_level = current.map(|h| h.level).unwrap_or(0);
        let mut found = None;
        let mut k = idx;
        while k < headings.len() {
            let h = &headings[k];
            if current.is_some() && h.level <= parent_level {
                break;
            }
            if h.text == *seg {
                found = Some(h);
                idx = k + 1;
                break;
            }
            k += 1;
        }
        current = Some(found?);
    }
    current
}

// ---------------------------------------------------------------------------
// 图：索引、解析（§3、§5）、一键创建（§4.4）
// ---------------------------------------------------------------------------

/// 是否 Markdown 笔记（大小写不敏感）。
pub fn is_markdown(path: &str) -> bool {
    path.to_lowercase().ends_with(".md")
}

/// 笔记链接图：vault 内全部文件路径 + `.md` 文档标题树。
/// 解析全程只读（spec §3）；唯一写入动作是 [`LinkGraph::create_note`]（§4.4）。
///
/// M33 性能重构（语义不变）：`files` 全集之上维护三组 HashMap 名称索引
/// （完整路径 / 段边界尾部 / stem），`match_candidates` 由全文件线性扫描改
/// O(1) 查桶——单条 resolve 在大 vault 由 O(文件数) 降为微秒级以下。
pub struct LinkGraph {
    /// 全部非目录文件（vault 根相对，`/` 分隔），有序保证确定性。
    files: BTreeSet<String>,
    /// `.md` 文件的标题树（锚点解析用）。
    docs: HashMap<String, Vec<Heading>>,
    /// 小写完整路径 → 原始路径，桶内字典序（§3.2 第 1 步根相对精确匹配）。
    path_index: HashMap<String, Vec<String>>,
    /// 小写段边界尾部（含完整路径；末段即文件名）→ 原始路径
    /// （§3.2 第 3 步路径后缀匹配、子步 a 完整文件名匹配）。
    tail_index: HashMap<String, Vec<String>>,
    /// 小写 stem（去扩展名）→ `.md` 路径（§3.2 子步 b；仅 .md 文件入桶）。
    stem_index: HashMap<String, Vec<String>>,
}

impl LinkGraph {
    /// 仅测试：索引内容的确定性指纹（全部文件路径 + 各文档标题数），供「前台索引不变」类断言。
    #[cfg(test)]
    pub(crate) fn fingerprint(&self) -> String {
        let mut docs: Vec<String> = self
            .docs
            .iter()
            .map(|(path, headings)| format!("{path}#{}", headings.len()))
            .collect();
        docs.sort();
        format!(
            "files={:?};docs={docs:?}",
            self.files.iter().collect::<Vec<_>>()
        )
    }

    pub fn new() -> Self {
        Self {
            files: BTreeSet::new(),
            docs: HashMap::new(),
            path_index: HashMap::new(),
            tail_index: HashMap::new(),
            stem_index: HashMap::new(),
        }
    }

    /// 建立/增量更新一个文件条目。`.md` 且给了内容则重建标题树；
    /// `.md` 无内容（读取失败）则丢弃旧标题树（宁缺毋滥）。
    pub fn upsert(&mut self, path: &str, content: Option<&str>) {
        if self.files.contains(path) {
            self.unregister_path(path);
        }
        self.files.insert(path.to_string());
        self.register_path(path);
        if is_markdown(path) {
            match content {
                Some(c) => {
                    self.docs.insert(path.to_string(), extract_headings(c));
                }
                None => {
                    self.docs.remove(path);
                }
            }
        }
    }

    /// 移除文件；若 path 是目录前缀则连同子孙一起移除（与 watch 级联删除同口径）。
    pub fn remove(&mut self, path: &str) {
        let mut removed: Vec<String> = Vec::new();
        if self.files.remove(path) {
            removed.push(path.to_string());
        }
        let prefix = format!("{path}/");
        let descendants: Vec<String> = self
            .files
            .range(prefix.clone()..)
            .take_while(|f| f.starts_with(&prefix))
            .cloned()
            .collect();
        for f in &descendants {
            self.files.remove(f);
        }
        removed.extend(descendants);
        for f in removed {
            self.unregister_path(&f);
            self.docs.remove(&f);
        }
    }

    /// 登记路径到三组名称索引（键全部小写；值保留原始大小写）。
    fn register_path(&mut self, path: &str) {
        let lower = path.to_lowercase();
        index_insert(&mut self.path_index, lower.clone(), path);
        index_insert(&mut self.tail_index, lower.clone(), path);
        for (i, _) in lower.match_indices('/') {
            index_insert(&mut self.tail_index, lower[i + 1..].to_string(), path);
        }
        if is_markdown(path) {
            let stem = stem_of(file_name(&lower)).to_string();
            index_insert(&mut self.stem_index, stem, path);
        }
    }

    fn unregister_path(&mut self, path: &str) {
        let lower = path.to_lowercase();
        index_remove(&mut self.path_index, &lower, path);
        index_remove(&mut self.tail_index, &lower, path);
        for (i, _) in lower.match_indices('/') {
            index_remove(&mut self.tail_index, &lower[i + 1..], path);
        }
        if is_markdown(path) {
            index_remove(&mut self.stem_index, stem_of(file_name(&lower)), path);
        }
    }

    /// 解析一条已词法分解的链接（spec §3 / §5）。
    pub fn resolve(&self, from: &str, link: &WikiLink) -> LinkResolveResult {
        if link.block_ref {
            return LinkResolveResult {
                status: LinkStatus::Unsupported,
                path: None,
                candidates: Vec::new(),
                embed_target: None,
                anchor: anchor_none(),
            };
        }
        let path_seg = link.path.trim();
        // §3.4：path 段为空 → 当前文件本身。
        if path_seg.is_empty() {
            return LinkResolveResult {
                status: LinkStatus::Resolved,
                path: Some(from.to_string()),
                candidates: Vec::new(),
                embed_target: link.embed.then(|| embed_target_of(from)),
                anchor: self.anchor_for(from, &link.heading_path),
            };
        }
        // §3.2：不支持 .. 与 ./，直接判 unresolved。
        if path_seg.split('/').any(|s| s == ".." || s == ".") {
            return unresolved_result();
        }
        let candidates = self.match_candidates(path_seg, link.embed);
        let (status, path) = match candidates.len() {
            0 => return unresolved_result(),
            1 => (LinkStatus::Resolved, candidates[0].clone()),
            // 裁决点 G：段数最少优先，并列取字典序第一。
            _ => (
                LinkStatus::Ambiguous,
                candidates
                    .iter()
                    .min_by_key(|c| (c.matches('/').count(), (*c).clone()))
                    .expect("non-empty")
                    .clone(),
            ),
        };
        LinkResolveResult {
            status,
            path: Some(path.clone()),
            candidates: if status == LinkStatus::Ambiguous {
                candidates
            } else {
                Vec::new()
            },
            embed_target: link.embed.then(|| embed_target_of(&path)),
            anchor: self.anchor_for(&path, &link.heading_path),
        }
    }

    /// 解析链接原文（command 入口）：恰好一条完整链接才合法。
    pub fn resolve_link(&self, from: &str, raw: &str) -> Result<LinkResolveResult, CommandError> {
        let link = parse_single(raw)?;
        Ok(self.resolve(from, &link))
    }

    /// 解析相对路径 md 链接（M145）：`[x](note.md)` 的目标是**相对当前文件所在目录**
    /// 的路径，与 wikilink 的名称匹配语义（§3.2 的根相对 / 名称 / 后缀三态）不同源，
    /// 因此不复用 `resolve`：`[x](note.md)` 与 `[[note]]` 指向的可能不是同一个文件。
    ///
    /// 命中即返回 vault 相对路径（大小写口径同 §3.1：精确大小写优先于折叠匹配）；
    /// 无扩展名的目标按 `.md` 补全再试一次（与 wikilink 的 stem 子步同一意图：作者写
    /// `[配置](配置)` 时指的是那篇笔记）。解析不到返回 None——调用方只提示、不创建。
    pub fn resolve_relative(&self, from: &str, target: &str) -> Option<String> {
        let path = relative_vault_path(from, target)?;
        if let Some(hit) = self.lookup_exact(&path) {
            return Some(hit);
        }
        if !path.to_lowercase().ends_with(".md") {
            if let Some(hit) = self.lookup_exact(&format!("{path}.md")) {
                return Some(hit);
            }
        }
        None
    }

    /// 全路径精确查询（大小写折叠桶内先取精确大小写，再取桶内字典序第一）。
    fn lookup_exact(&self, path: &str) -> Option<String> {
        let bucket = self.path_index.get(&path.to_lowercase())?;
        bucket
            .iter()
            .find(|p| p.as_str() == path)
            .or_else(|| bucket.first())
            .cloned()
    }

    /// §3.2 候选集构造：根相对精确路径 → 短路径（完整文件名 → 去扩展名）→ 路径后缀。
    /// 大小写不敏感（§3.1），精确大小写匹配者优先于折叠匹配者。
    /// 索引实现（M33）：桶键保证折叠命中，桶内按精确谓词分 exact / folded 两层，
    /// 语义与原全文件线性扫描逐谓词等价。
    fn match_candidates(&self, path_seg: &str, embed: bool) -> Vec<String> {
        let lower = path_seg.to_lowercase();
        let md_suffixed = lower.ends_with(".md");
        let mut exact: Vec<String> = Vec::new();
        let mut folded: Vec<String> = Vec::new();

        if path_seg.contains('/') {
            // 第 1 步：根相对精确路径（path 自带 .md 后缀时不重复拼接）。
            let exact_md = format!("{path_seg}.md");
            let pred_e = |f: &str| f == path_seg || (!md_suffixed && f == exact_md);
            collect_bucket(
                self.path_index.get(&lower),
                embed,
                &mut exact,
                &mut folded,
                &pred_e,
            );
            if !md_suffixed {
                collect_bucket(
                    self.path_index.get(&format!("{lower}.md")),
                    embed,
                    &mut exact,
                    &mut folded,
                    &pred_e,
                );
            }
            if exact.is_empty() && folded.is_empty() {
                // 第 3 步：路径后缀匹配，候选集构造与判定同第 2 步。
                let suf = format!("/{path_seg}");
                let suf_md = format!("{suf}.md");
                let pred_s = |f: &str| f.ends_with(&suf) || (!md_suffixed && f.ends_with(&suf_md));
                collect_bucket(
                    self.tail_index.get(&lower),
                    embed,
                    &mut exact,
                    &mut folded,
                    &pred_s,
                );
                if !md_suffixed {
                    collect_bucket(
                        self.tail_index.get(&format!("{lower}.md")),
                        embed,
                        &mut exact,
                        &mut folded,
                        &pred_s,
                    );
                }
            }
        } else {
            // 子步 a：完整文件名匹配（仅当 path 段含扩展名）。
            if path_seg.contains('.') {
                let pred_n = |f: &str| file_name(f) == path_seg;
                collect_bucket(
                    self.tail_index.get(&lower),
                    embed,
                    &mut exact,
                    &mut folded,
                    &pred_n,
                );
            }
            if exact.is_empty() && folded.is_empty() {
                // 子步 b：去扩展名匹配，仅 .md 文件（§5：附件按完整文件名，不走本子步）。
                // stem_index 只含 .md 文件，universe 过滤恒真。
                let pred_s = |f: &str| stem_of(file_name(f)) == path_seg;
                collect_bucket(
                    self.stem_index.get(&lower),
                    true,
                    &mut exact,
                    &mut folded,
                    &pred_s,
                );
            }
        }
        // §3.1：精确大小写匹配者优先。输出保持字典序（原实现由 BTreeSet 迭代序保证）。
        if exact.is_empty() {
            folded.sort();
            folded
        } else {
            exact.sort();
            exact
        }
    }

    fn anchor_for(&self, path: &str, heading_path: &[String]) -> AnchorInfo {
        if heading_path.is_empty() {
            return anchor_none();
        }
        let last = heading_path.last().cloned();
        match self.docs.get(path) {
            Some(headings) => match drill(headings, heading_path) {
                Some(h) => AnchorInfo {
                    status: AnchorStatus::Found,
                    heading: Some(h.text.clone()),
                    line: Some(h.line),
                },
                None => AnchorInfo {
                    status: AnchorStatus::Missing,
                    heading: last,
                    line: None,
                },
            },
            None => AnchorInfo {
                status: AnchorStatus::Missing,
                heading: last,
                line: None,
            },
        }
    }

    /// 计算一键创建的目标路径（§4.4，裁决点 I）：path 段不含 `/` 时创建于
    /// from 所在目录；含 `/` 时按 vault 根相对路径。目标必须解析为 unresolved。
    pub fn create_target(&self, from: &str, raw: &str) -> Result<String, CommandError> {
        validate_vault_relative(from).map_err(|message| {
            CommandError::new(
                "wikilink_invalid_path",
                format!("来源路径不合法：{message}"),
            )
        })?;
        let link = parse_single(raw)?;
        if link.block_ref {
            return Err(CommandError::new(
                "wikilink_unsupported",
                "块引用语法不支持，无法创建目标",
            ));
        }
        let res = self.resolve(from, &link);
        if res.status != LinkStatus::Unresolved {
            return Err(CommandError::new(
                "wikilink_target_exists",
                "该链接已可解析到既有文件（索引可能已过期），已改为重新解析",
            ));
        }
        let p = link.path.trim();
        if p.is_empty() {
            return Err(CommandError::new(
                "wikilink_invalid",
                "当前文件内锚点链接没有可创建的目标",
            ));
        }
        if validate_vault_relative(p).is_err() {
            return Err(CommandError::new(
                "wikilink_invalid_path",
                format!("目标路径不合法：{p}"),
            ));
        }
        // 与 §3.2 同口径：自带 .md 后缀不重复拼接。
        let p_md = if p.to_lowercase().ends_with(".md") {
            p.to_string()
        } else {
            format!("{p}.md")
        };
        if p.contains('/') {
            Ok(p_md)
        } else {
            match from.rsplit_once('/') {
                Some((dir, _)) => Ok(format!("{dir}/{p_md}")),
                None => Ok(p_md),
            }
        }
    }

    /// 一键创建（§4.4）：空内容、补齐中间目录、MUST NOT 覆盖既有文件
    /// （create_new 语义；已存在 = 索引过期，报错并提示重新解析）。创建后更新索引。
    pub fn create_note(
        &mut self,
        root: &Path,
        from: &str,
        raw: &str,
    ) -> Result<String, CommandError> {
        let rel = self.create_target(from, raw)?;
        let root_canonical = std::fs::canonicalize(root).map_err(|e| {
            CommandError::new(
                "wikilink_create_failed",
                format!("无法定位 vault 根目录 {}：{e}", root.display()),
            )
        })?;
        create_new_vault_file(&root_canonical, &rel).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                CommandError::new(
                    "wikilink_target_exists",
                    format!("目标已存在：{rel}（索引可能已过期），已改为重新解析"),
                )
            } else if is_unsafe_creation_error(&e) {
                CommandError::new("wikilink_invalid_path", format!("目标路径不安全：{e}"))
            } else {
                CommandError::new("wikilink_create_failed", format!("无法创建 {rel}：{e}"))
            }
        })?;
        self.upsert(&rel, Some(""));
        Ok(rel)
    }

    /// 通用文件创建（editable-non-md-files §3.8「另存为新文件」泛化的后端落点）。
    ///
    /// 与 [`Self::create_note`] 同一套写纪律——vault 内相对路径校验、内容为空、补齐中间
    /// 目录、MUST NOT 覆盖既有文件（`create_new_vault_file` 的 O_EXCL + 逐级
    /// `O_NOFOLLOW`/`mkdirat`，关掉符号链接逃逸与 TOCTOU 窗口）、创建后更新索引。
    /// 差别只有一点：目标路径由调用方**显式给出**，因此保留原扩展名（`note.txt` 的恢复
    /// 副本是 `note-恢复.txt`，无扩展名文件同样无扩展名），不经 wikilink 解析、也不强拼
    /// `.md`——`create_note` 的 md 语义保持不动，那条链路服务的是「从 wikilink 建笔记」。
    pub fn create_file(&mut self, root: &Path, rel: &str) -> Result<String, CommandError> {
        validate_vault_relative(rel).map_err(|message| {
            CommandError::new(
                "create_file_invalid_path",
                format!("目标路径不合法：{message}"),
            )
        })?;
        let root_canonical = std::fs::canonicalize(root).map_err(|e| {
            CommandError::new(
                "create_file_failed",
                format!("无法定位 vault 根目录 {}：{e}", root.display()),
            )
        })?;
        create_new_vault_file(&root_canonical, rel).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                CommandError::new("create_file_exists", format!("目标已存在：{rel}"))
                    .param("rel", rel)
            } else if is_unsafe_creation_error(&e) {
                CommandError::new("create_file_invalid_path", format!("目标路径不安全：{e}"))
            } else {
                CommandError::new("create_file_failed", format!("无法创建 {rel}：{e}"))
            }
        })?;
        self.upsert(rel, Some(""));
        Ok(rel.to_string())
    }
}

impl Default for LinkGraph {
    fn default() -> Self {
        Self::new()
    }
}

// vault 文件创建所需的系统调用窄封装：本模块只在此处声明并调用 C 接口，下面三个
// 包装函数把「裸 fd 的所有权接管」与「C 字符串指针的生命周期」收敛在函数体内，
// 调用方只见安全类型；每个 unsafe 的不安全前提在函数文档里逐条论证。
#[cfg(unix)]
unsafe extern "C" {
    fn open(path: *const std::ffi::c_char, flags: i32, ...) -> std::os::fd::RawFd;
    fn openat(
        dirfd: std::os::fd::RawFd,
        path: *const std::ffi::c_char,
        flags: i32,
        ...
    ) -> std::os::fd::RawFd;
    fn mkdirat(dirfd: std::os::fd::RawFd, path: *const std::ffi::c_char, mode: u32) -> i32;
}

/// `open(2)`：`path` 必须是 NUL 结尾的 C 字符串。
///
/// 不安全性收敛：内核只读取 `path` 指向的内存，`CStr` 保证 NUL 结尾且在调用期间
/// 存活；返回 fd 非负时为本次调用新分配、此前无 owner，移交 `OwnedFd` 后由其独占
/// close，不存在二次关闭。
#[cfg(unix)]
fn open_owned(path: &std::ffi::CStr, flags: i32) -> std::io::Result<std::os::fd::OwnedFd> {
    use std::os::fd::{FromRawFd, OwnedFd};
    let fd = unsafe { open(path.as_ptr(), flags, 0) };
    if fd < 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(unsafe { OwnedFd::from_raw_fd(fd) })
}

/// 以 `dir` 为基准调用 `openat(2)`（目录 fd 相对，避免 TOCTOU 路径重解析）；
/// 安全性前提同 `open_owned`。
#[cfg(unix)]
fn openat_owned(
    dir: std::os::fd::BorrowedFd<'_>,
    name: &std::ffi::CStr,
    flags: i32,
    mode: u32,
) -> std::io::Result<std::os::fd::OwnedFd> {
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    let fd = unsafe { openat(dir.as_raw_fd(), name.as_ptr(), flags, mode) };
    if fd < 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(unsafe { OwnedFd::from_raw_fd(fd) })
}

/// 以 `dir` 为基准调用 `mkdirat(2)`；目录已存在视为成功（幂等），其余错误原样返回。
/// 安全性前提同 `open_owned`（`name` 为 NUL 结尾 C 字符串，`dir` 为有效目录 fd）。
#[cfg(unix)]
fn mkdirat_checked(
    dir: std::os::fd::BorrowedFd<'_>,
    name: &std::ffi::CStr,
    mode: u32,
) -> std::io::Result<()> {
    use std::os::fd::AsRawFd;
    let result = unsafe { mkdirat(dir.as_raw_fd(), name.as_ptr(), mode) };
    if result < 0 {
        let error = std::io::Error::last_os_error();
        if error.kind() != std::io::ErrorKind::AlreadyExists {
            return Err(error);
        }
    }
    Ok(())
}

#[cfg(unix)]
fn create_new_vault_file(root: &Path, rel: &str) -> std::io::Result<std::fs::File> {
    use std::ffi::CString;
    use std::os::fd::AsFd;

    const O_RDONLY: i32 = 0;
    const O_WRONLY: i32 = 1;
    #[cfg(target_os = "macos")]
    const O_CREAT: i32 = 0x200;
    #[cfg(not(target_os = "macos"))]
    const O_CREAT: i32 = 0x40;
    #[cfg(target_os = "macos")]
    const O_EXCL: i32 = 0x800;
    #[cfg(not(target_os = "macos"))]
    const O_EXCL: i32 = 0x80;
    #[cfg(target_os = "macos")]
    const O_NOFOLLOW: i32 = 0x100;
    #[cfg(not(target_os = "macos"))]
    const O_NOFOLLOW: i32 = 0x20000;
    #[cfg(target_os = "macos")]
    const O_DIRECTORY: i32 = 0x00100000;
    #[cfg(not(target_os = "macos"))]
    const O_DIRECTORY: i32 = 0x00200000;

    fn cstring(path: &str) -> std::io::Result<CString> {
        CString::new(path)
            .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidInput, "路径包含 NUL 字符"))
    }

    let root_name = cstring(root.to_str().ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "vault 根目录不是有效 UTF-8",
        )
    })?)?;
    let mut dir: std::fs::File =
        open_owned(&root_name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)?.into();
    let components: Vec<&str> = rel.split('/').collect();
    let file_name = components.last().expect("validated non-empty target");
    for component in &components[..components.len() - 1] {
        let name = cstring(component)?;
        let flags = O_RDONLY | O_DIRECTORY | O_NOFOLLOW;
        match openat_owned(dir.as_fd(), &name, flags, 0) {
            Ok(next) => dir = next.into(),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                mkdirat_checked(dir.as_fd(), &name, 0o755)?;
                dir = openat_owned(dir.as_fd(), &name, flags, 0)?.into();
            }
            Err(error) => return Err(error),
        }
    }
    let name = cstring(file_name)?;
    let file: std::fs::File = openat_owned(
        dir.as_fd(),
        &name,
        O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW,
        0o644,
    )?
    .into();
    Ok(file)
}

#[cfg(not(unix))]
fn create_new_vault_file(_root: &Path, _rel: &str) -> std::io::Result<std::fs::File> {
    Err(std::io::Error::new(
        std::io::ErrorKind::Unsupported,
        "当前平台不支持安全的 vault 文件创建",
    ))
}

#[cfg(unix)]
fn is_unsafe_creation_error(error: &std::io::Error) -> bool {
    matches!(error.kind(), std::io::ErrorKind::PermissionDenied)
        || [libc_errno_eloop(), libc_errno_enotdir()]
            .contains(&error.raw_os_error().unwrap_or_default())
}

#[cfg(target_os = "linux")]
const fn libc_errno_eloop() -> i32 {
    40
}

#[cfg(target_os = "macos")]
const fn libc_errno_eloop() -> i32 {
    62
}

#[cfg(target_os = "linux")]
const fn libc_errno_enotdir() -> i32 {
    20
}

#[cfg(target_os = "macos")]
const fn libc_errno_enotdir() -> i32 {
    20
}

#[cfg(all(unix, not(any(target_os = "linux", target_os = "macos"))))]
const fn libc_errno_eloop() -> i32 {
    62
}

#[cfg(all(unix, not(any(target_os = "linux", target_os = "macos"))))]
const fn libc_errno_enotdir() -> i32 {
    20
}

#[cfg(not(unix))]
fn is_unsafe_creation_error(_error: &std::io::Error) -> bool {
    false
}

fn validate_vault_relative(path: &str) -> Result<(), String> {
    if path.is_empty() || path.starts_with('/') || path.contains('\\') {
        return Err("必须是非空的 vault 相对路径".to_string());
    }
    if path.split('/').any(|segment| segment.is_empty()) {
        return Err("路径包含空段".to_string());
    }
    for component in Path::new(path).components() {
        if !matches!(component, std::path::Component::Normal(_)) {
            return Err("路径必须只包含普通相对路径段".to_string());
        }
    }
    Ok(())
}

/// 标准 Markdown 链接目标 → vault 相对路径（M145）：以 `from` 所在目录为基准归一
/// `.` 与 `..`，并丢掉 `#fragment`（锚点部分按 M145 口径忽略，不做文档内跳转）。
/// 以 `/` 开头的目标按 vault 根相对（Obsidian 口径）。
///
/// 返回 None 的情况一律是「这个目标不该被当成 vault 内路径去解析」：空路径
///（`[x]()` 与纯锚点 `[x](#h)`）、含反斜杠（vault 路径统一 `/`）、`..` 越出 vault 根、
/// 归一后为空（`[x](..)` 这类指目标目录自身）、或来源路径自身带 `..`（基准不可信，
/// vault 相对路径不该出现它——不猜基准，宁可不解析）。
pub fn relative_vault_path(from: &str, target: &str) -> Option<String> {
    let path = target.split('#').next().unwrap_or("").trim();
    if path.is_empty() || path.contains('\\') {
        return None;
    }
    let mut segments: Vec<&str> = Vec::new();
    if !path.starts_with('/') {
        let mut dir = from.split('/');
        dir.next_back(); // 去掉文件名，只留所在目录
        for segment in dir.filter(|segment| !segment.is_empty()) {
            if segment == ".." {
                return None;
            }
            segments.push(segment);
        }
    }
    for segment in path.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            other => segments.push(other),
        }
    }
    if segments.is_empty() {
        return None;
    }
    Some(segments.join("/"))
}

fn parse_single(raw: &str) -> Result<WikiLink, CommandError> {
    let links = parse_links(raw);
    if links.len() != 1 {
        return Err(CommandError::new(
            "wikilink_invalid",
            "不是一条合法的 wikilink 链接文本",
        ));
    }
    Ok(links.into_iter().next().expect("len checked"))
}

/// 有序桶插入（字典序去重）：候选输出与原 BTreeSet 全集迭代口径一致。
fn index_insert(index: &mut HashMap<String, Vec<String>>, key: String, path: &str) {
    let bucket = index.entry(key).or_default();
    if let Err(i) = bucket.binary_search_by(|p| p.as_str().cmp(path)) {
        bucket.insert(i, path.to_string());
    }
}

fn index_remove(index: &mut HashMap<String, Vec<String>>, key: &str, path: &str) {
    if let Some(bucket) = index.get_mut(key) {
        if let Ok(i) = bucket.binary_search_by(|p| p.as_str().cmp(path)) {
            bucket.remove(i);
        }
        if bucket.is_empty() {
            index.remove(key);
        }
    }
}

/// 桶内条目按 universe 过滤（embed 时含非 .md 附件）后依精确谓词分层；
/// 桶键已保证折叠命中，未过精确谓词者即 folded。
fn collect_bucket(
    bucket: Option<&Vec<String>>,
    embed: bool,
    exact: &mut Vec<String>,
    folded: &mut Vec<String>,
    pred_e: &dyn Fn(&str) -> bool,
) {
    let Some(bucket) = bucket else {
        return;
    };
    for f in bucket.iter().filter(|f| embed || is_markdown(f)) {
        if pred_e(f) {
            exact.push(f.clone());
        } else {
            folded.push(f.clone());
        }
    }
}

/// 去扩展名 stem（§3.2 子步 b 口径：`.`-开头的隐藏文件按完整文件名）。
fn stem_of(name: &str) -> &str {
    name.rsplit_once('.')
        .filter(|(s, _)| !s.is_empty())
        .map(|(s, _)| s)
        .unwrap_or(name)
}

/// 路径的最后一段（文件名）。
fn file_name(f: &str) -> &str {
    f.rsplit('/').next().expect("non-empty")
}

fn anchor_none() -> AnchorInfo {
    AnchorInfo {
        status: AnchorStatus::None,
        heading: None,
        line: None,
    }
}

fn unresolved_result() -> LinkResolveResult {
    LinkResolveResult {
        status: LinkStatus::Unresolved,
        path: None,
        candidates: Vec::new(),
        embed_target: None,
        anchor: anchor_none(),
    }
}

fn embed_target_of(path: &str) -> EmbedTarget {
    if is_markdown(path) {
        EmbedTarget::Note
    } else {
        EmbedTarget::Attachment
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn links_of(text: &str) -> Vec<(String, bool)> {
        parse_links(text)
            .into_iter()
            .map(|l| (l.path.clone(), l.embed))
            .collect()
    }

    #[test]
    fn headings_skip_code_and_strip_closing_hashes() {
        let text = "# 一\n\n```\n# 不是标题\n```\n\n## 二 ##\n\n`行内 # 也不是`\n\n### 三\n";
        let headings = extract_headings(text);
        let texts: Vec<&str> = headings.iter().map(|h| h.text.as_str()).collect();
        assert_eq!(texts, ["一", "二", "三"]);
        assert_eq!(headings[0].line, 1);
        assert_eq!(headings[1].level, 2);
    }

    #[test]
    fn tilde_fence_is_excluded() {
        assert_eq!(links_of("~~~\n[[Beta]]\n~~~"), []);
    }

    #[test]
    fn unmatched_backtick_run_is_literal() {
        // 找不到闭合串时反引号按原文（GFM），其后的链接照常识别。
        assert_eq!(links_of("`开头 [[Beta]]"), [("Beta".to_string(), false)]);
    }

    fn link_paths_in(doc: &str) -> Vec<String> {
        parse_links(doc).into_iter().map(|l| l.path).collect()
    }

    #[test]
    fn frontmatter_exclusion_follows_ts_scan_limit() {
        // 首部区块跨过 200 行（旧上限）：闭合围栏第 302 行，区块内的链接按 frontmatter 排除，
        // 区块后的链接照常识别——与 src/preview/frontmatter.ts 的 scanFrontmatter 同口径。
        // 内嵌链接固定在第 250 行（>200、<512）：旧上限下区块整段不算 frontmatter，该链接会被
        // 误识别，本断言据此判红（反向验证见 mission 报告）。行长用字面值、不引用受测常量，
        // 否则常量变小会把文档一起缩短，测试对上限变化失去区分度。
        let mut doc = String::from("---\n");
        for i in 0..300 {
            if i == 248 {
                doc.push_str("note: \"[[InFm]]\"\n");
            } else {
                doc.push_str(&format!("key{i}: value\n"));
            }
        }
        doc.push_str("---\n[[After]]\n");
        assert_eq!(link_paths_in(&doc), ["After".to_string()]);
    }

    #[test]
    fn frontmatter_limit_matches_ts_constant() {
        // 上限的唯一真源在 src/preview/frontmatter.ts；本常量是第二份，改动只落到一处即静默
        // 漂移（REVIEW.md 「同一语义两处真源」条），故机械断言两侧相等。
        let source = std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../src/preview/frontmatter.ts"
        ))
        .expect("读不到 src/preview/frontmatter.ts");
        let prefix = "export const MAX_FRONTMATTER_LINES";
        assert_eq!(
            source.matches(prefix).count(),
            1,
            "frontmatter.ts 里应恰好有一处 {prefix}（口径真源唯一）"
        );
        let line = source
            .lines()
            .find(|line| line.trim_start().starts_with(prefix))
            .expect("frontmatter.ts 缺 MAX_FRONTMATTER_LINES 声明");
        let value = line
            .split('=')
            .nth(1)
            .expect("声明行缺 = 号")
            .trim()
            .trim_end_matches(';')
            .trim();
        assert_eq!(
            value.parse::<usize>().expect("右侧不是整数字面值"),
            MAX_FRONTMATTER_LINES,
            "Rust 上限与 frontmatter.ts: {line}"
        );
    }

    #[test]
    fn drill_requires_subtree_for_nested_segments() {
        let headings = extract_headings("# A\n## B\n# C\n## B\n");
        let seg = |s: &str| s.to_string();
        assert!(drill(&headings, &[seg("A"), seg("B")]).is_some());
        assert!(drill(&headings, &[seg("C"), seg("B")]).is_some());
        // A 的子树内没有更深的 B 之外的匹配后，第二段不会跨到 C 的子树
        assert_eq!(
            drill(&headings, &[seg("A"), seg("B"), seg("B")]).map(|h| h.line),
            None
        );
    }

    #[test]
    fn create_target_rejects_trailing_slash() {
        let mut g = LinkGraph::new();
        g.upsert("a.md", Some("[[foo/]]"));
        let err = g.create_target("a.md", "[[foo/]]").unwrap_err();
        assert_eq!(err.code, "wikilink_invalid_path");
    }

    #[test]
    fn create_target_rejects_escaping_from_paths() {
        let g = LinkGraph::new();
        for from in ["../a.md", "/tmp/a.md", "dir/../a.md"] {
            let err = g.create_target(from, "[[new]]").unwrap_err();
            assert_eq!(err.code, "wikilink_invalid_path", "from={from}");
        }
        let err = g.create_target("a.md", "[[../../new]]").unwrap_err();
        assert_eq!(err.code, "wikilink_invalid_path");
    }

    /// `create_file` 的写纪律（editable-non-md-files §3.8 另存泛化）：显式路径、保留扩展名、
    /// 补齐中间目录、MUST NOT 覆盖既有文件、路径校验与 create_note 同一套。
    #[test]
    fn create_file_preserves_extension_and_never_overwrites() {
        let dir = TempVaultDir::new();
        // 判据的前提是「拿到的是新建空目录」：复用残留目录时本断言即红（pid 回收撞名的现场）。
        assert!(
            std::fs::read_dir(&dir.0).unwrap().next().is_none(),
            "临时 vault 必须是新建的空目录：{}",
            dir.0.display()
        );
        let mut graph = LinkGraph::new();

        // 保留原扩展名（含无扩展名文件）；嵌套目录自动补齐
        for rel in [
            "note-恢复.txt",
            "config-恢复.yaml",
            "LICENSE-恢复",
            "sub/deep/a-恢复.rs",
        ] {
            let created = graph.create_file(&dir.0, rel).expect("create_file");
            assert_eq!(created, rel);
            let target = dir.0.join(rel);
            assert!(target.is_file(), "{rel} 应被创建");
            assert_eq!(
                std::fs::read(&target).unwrap(),
                Vec::<u8>::new(),
                "内容必须为空"
            );
        }

        // 目标已存在：报错且不覆盖既有内容（O_EXCL）
        let occupied = dir.0.join("taken.txt");
        std::fs::write(&occupied, "既有内容").unwrap();
        let err = graph
            .create_file(&dir.0, "taken.txt")
            .expect_err("已存在必须报错");
        assert_eq!(err.code, "create_file_exists");
        assert_eq!(std::fs::read_to_string(&occupied).unwrap(), "既有内容");

        // 路径校验与 create_note 同源：绝对路径 / `..` / 空段 / 反斜杠一律拒
        for bad in ["/abs.txt", "../escape.txt", "a//b.txt", "", "dir\\win.txt"] {
            let err = graph
                .create_file(&dir.0, bad)
                .expect_err("非法路径必须报错");
            assert_eq!(err.code, "create_file_invalid_path", "path={bad:?}");
        }
    }

    /// 临时 vault 目录：每次在系统临时目录里**独占新建**一个目录，`Drop` 时递归删除。
    ///
    /// 目录名 MUST 带足熵（pid + 序号 + 随机段；`rand` 已是直接依赖，零新增），且用
    /// `create_dir` 而非 `create_dir_all`：pid 会被系统回收，只按 pid + 序号命名的目录一旦被
    /// 上一轮异常退出残留下来，`create_dir_all` 会静默复用它，测试就带着残留文件开跑（本模块
    /// `create_file_preserves_extension_and_never_overwrites` 曾因此间歇红）。撞名即换随机段
    /// 重试，绝不复用既有目录；`Drop` 清理让正常退出不留残留。
    struct TempVaultDir(PathBuf);
    static DIR_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

    impl TempVaultDir {
        fn new() -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-linkgraph-test-{}-{}-{:016x}",
                    std::process::id(),
                    DIR_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(err) => panic!("create temp vault {}: {err}", path.display()),
                }
            }
            panic!("create temp vault: 16 次随机目录名全部撞名");
        }
    }

    impl Drop for TempVaultDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn relative_path_normalizes_dot_segments() {
        // 相对当前文件所在目录归一（`. ` 丢弃、`..` 回退一层）
        assert_eq!(
            relative_vault_path("notes/index.md", "../docs/a.md").as_deref(),
            Some("docs/a.md")
        );
        assert_eq!(
            relative_vault_path("notes/index.md", "./sub/./a.md").as_deref(),
            Some("notes/sub/a.md")
        );
        // 以 `/` 开头 = vault 根相对
        assert_eq!(
            relative_vault_path("notes/index.md", "/docs/a.md").as_deref(),
            Some("docs/a.md")
        );
        // 根目录下的文件：目录段为空
        assert_eq!(
            relative_vault_path("index.md", "docs/a.md").as_deref(),
            Some("docs/a.md")
        );
        // 锚点部分忽略
        assert_eq!(
            relative_vault_path("index.md", "a.md#section").as_deref(),
            Some("a.md")
        );
        // 指目录自身（`[x](./)`）：归一到所在目录，交给系统打开那个文件夹
        assert_eq!(
            relative_vault_path("notes/a.md", "./").as_deref(),
            Some("notes")
        );
    }

    #[test]
    fn relative_path_rejects_unusable_targets() {
        // 越出 vault 根、含反斜杠、空路径（纯锚点）、归一后为空
        for target in ["../../etc/passwd.md", "..\\win.md", "#section", "..", ""] {
            assert_eq!(
                relative_vault_path("notes/a.md", target),
                None,
                "target={target}"
            );
        }
        assert_eq!(relative_vault_path("../a.md", "../b.md"), None);
    }

    #[test]
    fn resolve_relative_is_directory_relative_not_name_based() {
        let mut g = LinkGraph::new();
        g.upsert("docs/guide.md", None);
        g.upsert("notes/guide.md", None);
        g.upsert("notes/index.md", None);
        // 同名的两篇笔记：相对路径按目录解析，绝不退化成名称匹配
        assert_eq!(
            g.resolve_relative("notes/index.md", "guide.md").as_deref(),
            Some("notes/guide.md")
        );
        assert_eq!(
            g.resolve_relative("notes/index.md", "../docs/guide.md")
                .as_deref(),
            Some("docs/guide.md")
        );
        // 不存在就如实 unresolved（不猜同名的其它文件）
        assert_eq!(g.resolve_relative("notes/index.md", "other.md"), None);
        // 无扩展名按 `.md` 补全（与 wikilink 的 stem 子步同意图）
        assert_eq!(
            g.resolve_relative("notes/index.md", "guide").as_deref(),
            Some("notes/guide.md")
        );
    }

    #[test]
    fn resolve_relative_prefers_exact_case_then_folded() {
        let mut g = LinkGraph::new();
        g.upsert("notes/Readme.md", None);
        assert_eq!(
            g.resolve_relative("notes/index.md", "Readme.md").as_deref(),
            Some("notes/Readme.md")
        );
        assert_eq!(
            g.resolve_relative("notes/index.md", "readme.md").as_deref(),
            Some("notes/Readme.md")
        );
    }

    // -----------------------------------------------------------------------
    // path_span 与引用改写（change add-semantic-image-naming，tasks §5）
    // -----------------------------------------------------------------------

    #[test]
    fn path_span_covers_only_the_path_segment() {
        let cases = [
            ("![[pasted-abc.webp]]", (3usize, 18usize), "pasted-abc.webp"),
            ("[[notes/a.webp|别名]]", (2, 14), "notes/a.webp"),
            ("![[ a.webp #小节 ]]", (4, 10), "a.webp"),
            ("[[a.webp#h]]", (2, 8), "a.webp"),
        ];
        for (text, span, path) in cases {
            let links = parse_links(text);
            assert_eq!(links.len(), 1, "{text}");
            assert_eq!(links[0].path_span, span, "{text}");
            let chars: Vec<char> = text.chars().collect();
            let got: String = chars[span.0..span.1].iter().collect();
            assert_eq!(got, path, "{text}");
            assert_eq!(links[0].path, path, "{text}");
        }
        // 空 path（只有锚点）是零宽区间。
        let links = parse_links("[[#小节]]");
        assert_eq!(links[0].path_span.0, links[0].path_span.1);
    }

    #[test]
    fn retarget_text_rewrites_only_the_last_segment() {
        let text = "见 ![[notes/pasted-0123456789abcdef.webp|示意图]] 与 ![[PASTED-0123456789ABCDEF.WEBP#小节]]";
        let changes = retarget_text(
            text,
            "pasted-0123456789abcdef.webp",
            "harness-arch-012345.webp",
        );
        assert_eq!(changes.len(), 2, "大小写变体与两种形态都要命中");
        let next = apply_text_changes(text, &changes);
        assert_eq!(
            next,
            "见 ![[notes/harness-arch-012345.webp|示意图]] 与 ![[harness-arch-012345.webp#小节]]"
        );
        // 确定性：同一输入两次得到同一组改写点。
        assert_eq!(
            changes,
            retarget_text(
                text,
                "pasted-0123456789abcdef.webp",
                "harness-arch-012345.webp"
            )
        );
    }

    #[test]
    fn retarget_text_skips_code_inline_code_and_frontmatter() {
        let text = "---\ncover: pasted-abc.webp\n---\n\n```\n![[pasted-abc.webp]]\n```\n\n行内 `![[pasted-abc.webp]]` 与真链接 ![[pasted-abc.webp]]\n";
        let changes = retarget_text(text, "pasted-abc.webp", "new-name.webp");
        assert_eq!(
            changes.len(),
            1,
            "代码块 / 行内代码 / frontmatter 内的同串不碰"
        );
        let next = apply_text_changes(text, &changes);
        assert!(next.contains("```\n![[pasted-abc.webp]]\n```"), "{next}");
        assert!(next.contains("行内 `![[pasted-abc.webp]]`"), "{next}");
        assert!(next.contains("真链接 ![[new-name.webp]]"), "{next}");
        // 除链接末段外逐字节不变（差异长度 = 旧名与新名之差）。
        assert_eq!(
            next.len(),
            text.len() - "pasted-abc.webp".len() + "new-name.webp".len()
        );
    }

    #[test]
    fn retarget_text_ignores_other_files_and_empty_paths() {
        let text = "[[pasted-abc.webp]] [[other.webp]] [[]]";
        let changes = retarget_text(text, "pasted-abc.webp", "new.webp");
        assert_eq!(changes.len(), 1);
        assert_eq!(
            apply_text_changes(text, &changes),
            "[[new.webp]] [[other.webp]] [[]]"
        );
    }

    #[test]
    fn apply_text_changes_is_order_independent() {
        let text = "[[a.webp]] 中间 [[a.webp]]";
        let changes = retarget_text(text, "a.webp", "bb.webp");
        // 乱序输入也得到同一结果（函数内部按 from 倒序缝入）。
        let mut shuffled = changes.clone();
        shuffled.reverse();
        assert_eq!(
            apply_text_changes(text, &changes),
            apply_text_changes(text, &shuffled)
        );
    }
}
