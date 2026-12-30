//! 文件 IO / 监听 —— 全类型递归枚举 + watch 增量事件流（add-vault-workspace）。
//!
//! 职责见 ADR 0002 §3：vault 内文件的读取与变更监听全部在 Rust core 完成，
//! webview 不直接触文件系统。架构约束见 ADR 0002 §7：本模块不依赖 tauri/UI
//! 类型——watch 以 `impl Fn(Vec<FsChange>)` 回调交付纯数据，由 commands 层
//! 决定如何 emit 成 `fs:entry_changed` 事件。
//!
//! 文本文档保存使用同目录临时文件替换目标：可保存面是注册表全部文本类（md / code / text
//! 三族，editable-non-md-files 起），image/binary 类扩展名被拒绝（见 [`save_document`]）。
//! 枚举路径顺带惰性清除超龄的跨进程保存 tmp ghost（磁盘隐形累积治理，
//! 阈值见 [`GHOST_TMP_MAX_AGE`]，在途写入不受影响）。

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use ignore::Match;
use notify::{EventKind, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};
use ts_rs::TS;

use crate::commands::CommandError;
use crate::config::IgnoreTier;

pub mod script_files;

/// SVG 栅格化（change svg-image-quote-oct24）的模块声明在这里、而不是 crate 根的 `lib.rs`：
/// 该 mission 的改动面（scope）不含 crate 根，`#[path]` 指回同目录的 `src/svg_raster.rs`，
/// 与在 `lib.rs` 里写 `mod svg_raster;` 完全等价（模块路径因此是 `crate::fs_io::svg_raster`）。
#[path = "svg_raster.rs"]
pub(crate) mod svg_raster;

/// 保存临时文件模式（两条）。**必须两条**才能与既有判据「`.` 开头且含 `.lumir-`」逐条等价：
/// - `.lumir-*` —— 名字在**开头**就是 `.lumir-`（`.lumir-notes.md` / `.lumir-` / `.lumir-1`）；
/// - `.*.lumir-*` —— 首个 `.` 之后另有内容再出现 `.lumir-`（本 app 产生的
///   `.{目标名}.lumir-{pid}-{seq}-{rand}`，如 `.note.md.lumir-123-0-0a1b2c3d4e5f6071`，
///   以及 `..lumir-1`）。
///
/// 只写后者会漏掉「以 `.lumir-` 开头」的名字（r2/r3 评审用真 `git check-ignore` 实测过
/// `.lumir-notes.md`）——那等于顺手把一个今天隐藏的文件改成可见，对拍测试也会红。
const LUMIR_TMP_PATTERNS: [&str; 2] = [".lumir-*", ".*.lumir-*"];

/// 用字面量行建一个 gitignore 匹配器。根固定为 `.`：本仓的规则一律按「相对匹配器所属目录」
/// 的路径喂进来（两档名字与用户规则同口径），`ignore` crate 对根 `.` 有专门的「不剥前缀」
/// 分支，正是我们要的（`Gitignore::strip` 的 `.` 特例）。
fn build_matcher<'a>(lines: impl IntoIterator<Item = &'a str>) -> Gitignore {
    compile_matcher(lines, false)
}

/// [`build_matcher`] 的**折叠**版本：名字清单先经 [`crate::policy::fold_name`]（NFD + Unicode 完整
/// case folding，与 APFS 的名字等价关系一致），查询时路径同样先折叠，再用大小写敏感匹配器比较。
/// 不用 `ignore` 的 `case_insensitive`：它底层是正则 `(?i)`，只做简单折叠，`.DS_ſtore` 与 `ß`/`ss`
/// 这类等价名会漏（change deny-unicode-casefold）；旧匹配器仍保留为并集的另一路（`hidden_write_legacy`）。
/// 已知边界：折叠作用于 gitignore 模式原文，`[...]` 字符类里的 `ß` 会变成 `[ss]`（单字符类），与折叠后路径
/// 的两字符 `ss` 不对应。默认清单（`.git`、`.DS_Store`、`.lumir-*`）不受影响，只在用户把带字符类的
/// 非 ASCII 名字配为 hidden 时出现；此时旧匹配器那一路仍按旧口径判，不比旧实现更松。唯一消费者是写入口的 `hidden` 闸
/// （[`IgnorePolicy::hidden_hit_for_write`]）；分类与枚举仍走大小写敏感的 [`build_matcher`]。
fn build_matcher_folded<'a>(lines: impl IntoIterator<Item = &'a str>) -> Gitignore {
    let folded: Vec<String> = lines.into_iter().map(crate::policy::fold_name).collect();
    compile_matcher(folded.iter().map(String::as_str), false)
}

/// 匹配器的唯一编译器：**名字清单**与**匹配语义（大小写）**是两件事，编译只在这里做一次，
/// 调用点 MUST NOT 各自再拼一遍 builder（REVIEW.md「同一语义两处真源」条）。
fn compile_matcher<'a>(
    lines: impl IntoIterator<Item = &'a str>,
    case_insensitive: bool,
) -> Gitignore {
    let mut builder = GitignoreBuilder::new(".");
    // `case_insensitive` 只影响**其后**加入的 glob；必须在 `add_line` 之前设。
    // 该 API 返回 Result 只为将来能报错（crate 内有 TODO），当前取值不会失败。
    builder
        .case_insensitive(case_insensitive)
        .expect("case_insensitive 开关不会失败");
    for line in lines {
        // 字面量由本文件持有：写错在编译期不可见，在这里以 panic 暴露（不是用户输入路径）
        builder.add_line(None, line).expect("规则字面量必须合法");
    }
    builder.build().unwrap_or_else(|_| empty_matcher())
}

/// 空匹配器（永不命中）。用于「规则文件编译失败」的降级：一份写坏的 `.gitignore` 不该让
/// 整次枚举失败，也不该变成「隐藏一切」。
fn empty_matcher() -> Gitignore {
    GitignoreBuilder::new(".")
        .build()
        .expect("空匹配器必须可构造")
}

/// 临时文件模式匹配器（[`LUMIR_TMP_PATTERNS`] 这一份字面量）。
/// 消费者是 ghost 惰性清除（[`remove_ghost_tmp_if_stale`]）与 `IgnorePolicy` 的 hidden 匹配器
/// （两者共用同一份字面量，MUST NOT 各抄一份）。
fn lumir_tmp_matcher() -> &'static Gitignore {
    static MATCHER: OnceLock<Gitignore> = OnceLock::new();
    MATCHER.get_or_init(|| build_matcher(LUMIR_TMP_PATTERNS.iter().copied()))
}

/// 条目按当前规则表的去向（spec「全类型递归枚举」：**来源决定去向**）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryClass {
    /// **hidden 档**命中 ⇒ 不可见：不进枚举结果、不进 watch 事件流、不进索引，子树不枚举
    ///（行为与今日的硬编码名单逐条一致）。
    Hidden,
    /// **用户规则**命中 ⇒ 惰性可见：出一行（`lazy: true`）、不递归、不进索引。
    Lazy,
    /// 其余 ⇒ 出一行（`lazy: false`）、递归、进索引。
    Visible,
}

/// 用户规则的单个来源（`<root>/.gitignore`、递归途中的嵌套 `.gitignore`、`<root>/.git/info/exclude`）。
struct UserSource {
    /// 规则文件所在目录的 vault 相对路径（`""` = vault 根）。判定时用它把路径折成本地相对
    /// 形式——`.gitignore` 的模式只对它所在的目录及其子孙有意义。
    dir: String,
    matcher: Gitignore,
}

/// 忽略规则表的三档来源（change ignore-tiers-map，语义承接 ignore-tiers-config）：`hidden` /
/// `lazy` 两档的名字由 `config.json` 的 `[vault].ignore` 地图给出（名字 → 档位；缺省 = 代码
/// 内置的 [`crate::config::DEFAULT_IGNORE`] 整图），保存临时文件模式恒定硬编码，其后才是用户规则。
///
/// **名字的书写形式有语义**：无尾斜杠名字字面量在**任意深度**匹配同名的**文件与目录** ⇒
/// 与既有名字等值判定逐条等价（「同名文件与目录一视同仁」因此保留）。写成 `target/` 会变成
/// 「只匹配目录、同名文件不受影响」——那是有意的改判，本 change 不做。配置名字经
/// `config::validate_ignore_map` 校验（不含 gitignore 元字符），所以这里的字面量语义成立。
///
/// A3 档（`build` / `out` / `vendor`）经 Alex 2026-09-28 裁决**不纳入**默认：通用英文词的
/// 误伤概率高于收窄收益（且它们若写进了 `.gitignore`，照样落进用户规则、惰性可见）。
///
/// 一份规则表 + 物化集合（change vault-open-ignore-set §2.1 / §4.4 + change
/// ignore-tiers-config）：纯 std 类型、**不引 tauri**（ADR 0002 §7），由 `commands.rs` 在
/// vault 装载时构造，交给 `scan_workspace` / `scan_dir` / `watch` /
/// `expand_new_dir_subtrees` / `validate_new_name` / `find_vault_entry_by_name` 等使用点——
/// 一份策略、多个使用点，MUST NOT 在下游各自再造一份判定（REVIEW.md「同一语义两处真源」条）。
///
/// 判定链固定为四步：**`hidden` 档先判且命中即定格 → `lazy` 档次判且命中即定格 →
/// 用户规则（最深匹配决定）→ 其余可见**。用户规则的取反只能在自己那一层生效，翻不动前两档
/// （性能与索引确定性的护栏，见 change `vault-open-ignore-set` design §2.6 的三条理由）。
///
/// **生效时点**：装载时编译一次，随 vault 存活；规则文件与 `vault.rule_files` 的改动一律
/// **下次装载**生效（本会话不重编，依据见 design §4.5——可见集不随规则变化，变的只是「哪些
/// 子树被主动枚举」）。
#[derive(Clone)]
pub struct IgnorePolicy {
    inner: Arc<IgnorePolicyInner>,
}

struct IgnorePolicyInner {
    /// vault 根（读嵌套 `.gitignore` 用）。
    root: PathBuf,
    /// `hidden` 档匹配器：配置名字 + 恒定临时文件模式（`LUMIR_TMP_PATTERNS` 不入配置面）。
    /// **大小写敏感**——它是分类 / 枚举的口径（「名字匹配不折叠大小写」是 `vault.ignore`
    /// 地图的既有边界，见 spec「已知边界」）。
    hidden: Gitignore,
    /// `hidden` 档匹配器的**大小写不敏感**版本：**同一份名字清单、同一个编译器**
    ///（[`compile_matcher`]），只换匹配语义。消费者只有写入口的 hidden 闸
    ///（[`IgnorePolicy::hidden_hit_for_write`]）：写操作判定的是**文件系统身份**，
    /// macOS 默认 APFS 上 `.GIT` 与 `.git` 是同一个目录（M656 r1 P1-1 现场）。
    hidden_write: Gitignore,
    /// 旧写入口匹配器（`ignore` 的 `(?i)` 大小写不敏感，未折叠）：与 `hidden_write` 取并集，保证新折叠
    /// 不比旧实现放宽（change deny-unicode-casefold；与 `policy::fold_legacy` 同一理由，可同条件删除）。
    hidden_write_legacy: Gitignore,
    /// `lazy` 档匹配器：配置名字。
    lazy: Gitignore,
    /// 用户规则来源，**优先级从高到低**排列（深层 `.gitignore` > 浅层 > `info/exclude`）。
    /// 判定取「第一个给出确定结论的来源」——即 git 的「最深匹配决定」。
    sources: Mutex<Vec<UserSource>>,
    /// `.gitignore` 这个来源是否启用：只有它出现在规则文件清单里才读递归途中的嵌套
    /// `.gitignore`（列表 = 来源清单，不是「规则作用域的声明」，见 design §2.9 语义 1/2）。
    nested_gitignore: bool,
    /// 已登记过嵌套 `.gitignore` 探读的目录（`""` 为根）。惰性：只探一次。
    nested_seen: Mutex<HashSet<String>>,
    /// 「已按需展开」的目录集合（vault 相对路径）——watch 判定惰性子树是否实时的唯一依据。
    /// 随 vault 装载重建，MUST NOT 跨 vault 串用。
    materialized: Mutex<HashSet<String>>,
}

impl IgnorePolicy {
    /// 装载时构造（`commands::prepare_vault_open` 调用）：编译 `hidden` / `lazy` 两档名字
    /// 与 `rule_files` 清单里的用户规则。
    ///
    /// 名字来自 `config::VaultConfig::ignore`（名字 → 档位；缺省已由 `VaultConfig::default()`
    /// 填成 [`crate::config::DEFAULT_IGNORE`] 的整图）。这里按档位把同一张地图过滤成两个匹配器
    /// ——分区只写这一处，调用点 MUST NOT 各自再分一遍（REVIEW.md「同一语义两处真源」条）。
    /// `hidden` 匹配器恒定并入 [`LUMIR_TMP_PATTERNS`]——保存临时文件模式不在配置面内
    ///（数据损坏面）。
    ///
    /// 清单里每一项都按**「vault 根的规则文件」**解释（§2.9 语义 2）：读的是它自己那个路径，
    /// 但模式一律**相对 vault 根**匹配——所以 `.git/info/exclude` 与根 `.gitignore` 的匹配
    /// 作用域都是整个 vault（前者不是「相对 `.git/info`」的规则）。同深度（都在 vault 根）
    /// 按**清单顺序**决定优先级，因此出厂清单 `[".gitignore", ".git/info/exclude"]` 下
    /// 根 `.gitignore` 优先于 `info/exclude`，与 git 口径一致。
    ///
    /// 文件不存在 / 不是常规文件 ⇒ 静默跳过（`.git/info/exclude` 在非 git vault 里本来就不存在，
    /// 这是常态）。嵌套 `.gitignore` 不在这里读——它们由枚举 / 按需枚举递归途中逐层登记
    ///（[`Self::register_nested`]）。
    pub fn load(
        root: &Path,
        rule_files: &[String],
        ignore: &BTreeMap<String, IgnoreTier>,
    ) -> IgnorePolicy {
        let mut sources: Vec<UserSource> = Vec::new();
        let mut nested_gitignore = false;
        for file in rule_files {
            // 只有 `.gitignore` 这一个来源带「嵌套逐层读取」的固有语义；别的来源
            //（如 `.git/info/exclude`）只在它自己的那个路径上生效。
            if file == ".gitignore" {
                nested_gitignore = true;
            }
            if let Some(matcher) = read_rule_file(root, file) {
                insert_source(&mut sources, "", matcher);
            }
        }
        // hidden 档的名字清单只构造一次（配置地图里档位为 `hidden` 的名字 + 恒定临时文件
        // 模式），再由**同一个编译器**编出两个匹配器：分类用的大小写敏感版、写入口用的
        // 大小写不敏感版。两版共享这份清单，MUST NOT 各建一份名字列表。
        let hidden_names: Vec<&str> = ignore
            .iter()
            .filter(|(_, tier)| **tier == IgnoreTier::Hidden)
            .map(|(name, _)| name.as_str())
            .chain(LUMIR_TMP_PATTERNS.iter().copied())
            .collect();
        let hidden_matcher = build_matcher(hidden_names.iter().copied());
        let hidden_write_matcher = build_matcher_folded(hidden_names.iter().copied());
        let hidden_write_legacy = compile_matcher(hidden_names.iter().copied(), true);
        let lazy_matcher = build_matcher(
            ignore
                .iter()
                .filter(|(_, tier)| **tier == IgnoreTier::Lazy)
                .map(|(name, _)| name.as_str()),
        );
        IgnorePolicy {
            inner: Arc::new(IgnorePolicyInner {
                root: root.to_path_buf(),
                hidden: hidden_matcher,
                hidden_write: hidden_write_matcher,
                hidden_write_legacy,
                lazy: lazy_matcher,
                sources: Mutex::new(sources),
                nested_gitignore,
                nested_seen: Mutex::new(HashSet::new()),
                materialized: Mutex::new(HashSet::new()),
            }),
        }
    }

    /// 路径是否命中 `hidden` 档（含恒定临时文件模式）：任一组件（含最后一段）命中才算。
    ///
    /// `matched_path_or_any_parents` 让祖先命中同样传染给子孙——与既有组件判定同形。
    ///
    /// **大小写敏感**：这是分类 / 枚举口径（`vault.ignore` 的「名字匹配不折叠大小写」边界）。
    /// 写入口 MUST 用 [`Self::hidden_hit_for_write`]——见那里的理由。
    pub fn hidden_hit(&self, rel: &str, is_dir: bool) -> bool {
        self.inner
            .hidden
            .matched_path_or_any_parents(rel, is_dir)
            .is_ignore()
    }

    /// 写入口的 `hidden` 判定：**大小写不敏感**（与 [`Self::hidden_hit`] 同一份名字清单、
    /// 同一个编译器，只换匹配语义）。
    ///
    /// 为什么写入口必须折叠大小写：这里判定的是**文件系统身份**，不是显示名。macOS 默认
    /// 大小写不敏感 APFS 上 `.GIT` 与 `.git` 是同一个目录，且 `realpath`（`resolve_in_vault`
    /// 的 canonicalize）**保留输入大小写**——大小写敏感的字符串判定会把 `.GIT/config` 当普通
    /// 文件放行，finding 的零批准执行链原样复活（M656 r1 P1-1 实证）。
    ///
    /// 分类 / 枚举仍用大小写敏感的 [`Self::hidden_hit`]：改它等于改变文件树的呈现
    ///（`.GIT` 行出现 / 消失），属另一个决定，不在写入口判据里。
    fn hidden_hit_for_write(&self, rel: &str, is_dir: bool) -> bool {
        self.inner
            .hidden_write
            .matched_path_or_any_parents(crate::policy::fold_name(rel), is_dir)
            .is_ignore()
            || self
                .inner
                .hidden_write_legacy
                .matched_path_or_any_parents(rel, is_dir)
                .is_ignore()
    }

    /// canonical 绝对路径 → vault 相对路径（`/` 分隔；vault 根本身为 `""`）。
    ///
    /// 只给写入口用：`resolve_in_vault` 的 canonical 结果折回来，才能看见「这个可见名字
    /// 在磁盘上到底指向哪里」（vault 内 symlink 指向 hidden 条目时字符串判定看不出来，
    /// M656 r1 P2-1）。不在 vault 内（`resolve_in_vault` 之后理论上不会发生）或路径不是
    /// 合法 UTF-8 时为 None——那表示「没有额外的真身可判」，不是命中。
    fn vault_relative_of(&self, canon: &Path) -> Option<String> {
        let root = self.inner.root.canonicalize().ok()?;
        let parts: Vec<&str> = canon
            .strip_prefix(&root)
            .ok()?
            .components()
            .filter_map(|c| match c {
                Component::Normal(s) => s.to_str(),
                _ => None,
            })
            .collect();
        Some(parts.join("/"))
    }

    /// 路径是否命中 `lazy` 档：祖先命中同样传染（展开后的子孙仍是惰性行，与用户规则同口径）。
    pub fn lazy_hit(&self, rel: &str, is_dir: bool) -> bool {
        self.inner
            .lazy
            .matched_path_or_any_parents(rel, is_dir)
            .is_ignore()
    }

    /// 判定一个条目（vault 相对路径 + 磁盘类型）的去向。判定顺序是唯一的一条链：
    /// **hidden → lazy → 用户规则 → 可见**；前两档命中即定格，用户规则的取反翻不动它们。
    pub fn classify(&self, rel: &str, is_dir: bool) -> EntryClass {
        if self.hidden_hit(rel, is_dir) {
            return EntryClass::Hidden;
        }
        if self.lazy_hit(rel, is_dir) {
            return EntryClass::Lazy;
        }
        if self.user_ignored(rel, is_dir) {
            return EntryClass::Lazy;
        }
        EntryClass::Visible
    }

    /// 用户规则是否命中（含 gitignore 的「祖先被排除 ⇒ 子孙全被排除」语义）。
    ///
    /// 按优先级从高到低问每个来源，**第一个给出确定结论的来源决定**（忽略 ⇒ true，
    /// 取反 ⇒ false）——这正是 git「同一路径上最深的匹配决定」的口径，也让用户规则内部的
    /// 取反（`drafts/` 忽略 + `!drafts/keep/` 放回）照常生效。
    pub fn user_ignored(&self, rel: &str, is_dir: bool) -> bool {
        let sources = self.inner.sources.lock().expect("ignore sources poisoned");
        for source in sources.iter() {
            let Some(local) = relative_to_dir(&source.dir, rel) else {
                continue; // 规则只对它所在目录及其子孙有意义
            };
            match source.matcher.matched_path_or_any_parents(local, is_dir) {
                Match::Ignore(_) => return true,
                Match::Whitelist(_) => return false,
                Match::None => {}
            }
        }
        false
    }

    /// 登记某个目录里可能存在的嵌套 `.gitignore`（**递归进入可见目录**时调用；惰性、只探一次）。
    ///
    /// 代价是一次 `read_to_string` 的失败尝试（目录数 ≈ 目录数），换来「嵌套规则与枚举同源」。
    /// 只在 `.gitignore` 这个来源启用时探读。
    ///
    /// **唯一的调用点是 `scan_workspace_at`**：规则栈只在递归进入**可见**目录时逐层叠加。
    /// 惰性子树内部 MUST NOT 读它的 `.gitignore`（祖先已排除，结论不会变；真读了会让嵌套来源的
    /// 白名单短路根来源的祖先排除判定，见 [`scan_dir`] 里那段说明与 M292 r1 评审 P1-1）。
    fn register_nested(&self, dir_rel: &str) {
        if !self.inner.nested_gitignore || dir_rel.is_empty() {
            // 根 `.gitignore` 已由 [`Self::load`] 按 `rule_files` 登记过：这里再读一次只会
            // 往来源表里插一份等价副本（判定结果不变，白付一次读盘）。
            return;
        }
        {
            let mut seen = self.inner.nested_seen.lock().expect("nested seen poisoned");
            if !seen.insert(dir_rel.to_string()) {
                return;
            }
        }
        let file = join_rel(dir_rel, ".gitignore");
        let Ok(text) = std::fs::read_to_string(self.inner.root.join(&file)) else {
            return; // 不存在 / 不是常规文件：静默跳过（常态）
        };
        let mut builder = GitignoreBuilder::new(".");
        for line in text.lines() {
            // 单行写错只丢那一行：一份有笔误的 .gitignore 不该让整个 vault 的判定变脸
            let _ = builder.add_line(None, line);
        }
        let matcher = builder.build().unwrap_or_else(|_| empty_matcher());
        let mut sources = self.inner.sources.lock().expect("ignore sources poisoned");
        insert_source(&mut sources, dir_rel, matcher);
    }

    /// 登记「该目录已按需展开」（`fs_scan_dir` 成功返回时调用）：它是 watch 判定惰性子树
    /// 事件是否实时的唯一开关（§4.4）。
    fn mark_materialized(&self, dir_rel: &str) {
        self.inner
            .materialized
            .lock()
            .expect("materialized poisoned")
            .insert(dir_rel.to_string());
    }

    /// 该目录是否已被按需展开过。
    ///
    /// `pub(crate)`：命令层的「切换 vault 后上一 vault 的物化登记不生效」这条不变量要在
    /// `commands` 的测试里直接观察（物化集合跨 vault 串用是静默的性能问题，不靠推断宣称没有）。
    pub(crate) fn is_materialized(&self, dir_rel: &str) -> bool {
        self.inner
            .materialized
            .lock()
            .expect("materialized poisoned")
            .contains(dir_rel)
    }

    /// 清除某个路径的物化登记（含其子孙）：目录被删 / 改名后旧路径不再“展开着”，
    /// 新路径的登记由用户下次展开时重建（§4.3）。
    fn forget_materialized(&self, rel: &str) {
        let mut materialized = self
            .inner
            .materialized
            .lock()
            .expect("materialized poisoned");
        materialized.retain(|p| p != rel && !p.starts_with(&format!("{rel}/")));
    }
}

/// 把一个来源按优先级插进来源表：**深度大者在前**（深层 `.gitignore` > 浅层 > vault 根的
/// `.gitignore` / `info/exclude`），同深度按进入顺序（即清单顺序）——所以出厂清单
/// `[".gitignore", ".git/info/exclude"]` 下根 `.gitignore` 优先于 `info/exclude`。
/// 判定从前往后取第一个确定结论，正是 git 的「最深匹配决定」。
fn insert_source(sources: &mut Vec<UserSource>, dir: &str, matcher: Gitignore) {
    let depth = source_depth(dir);
    let at = sources
        .iter()
        .position(|s| source_depth(&s.dir) < depth)
        .unwrap_or(sources.len());
    sources.insert(
        at,
        UserSource {
            dir: dir.to_string(),
            matcher,
        },
    );
}

fn source_depth(dir: &str) -> usize {
    if dir.is_empty() {
        0
    } else {
        dir.split('/').count()
    }
}

/// 读一份用户规则文件（vault 相对路径）并编译成匹配器；不存在 / 不是常规文件 / 读不开 ⇒ None。
///
/// 读的是**原样路径**而不是 `resolve_in_vault` 的结果：符号链接形态的 `.gitignore`
///（共享忽略设置的一种常见做法）照常生效，与 git 的行为一致。
fn read_rule_file(root: &Path, file: &str) -> Option<Gitignore> {
    let text = std::fs::read_to_string(root.join(file)).ok()?;
    let mut builder = GitignoreBuilder::new(".");
    for line in text.lines() {
        let _ = builder.add_line(None, line);
    }
    Some(builder.build().unwrap_or_else(|_| empty_matcher()))
}

/// `rel` 相对 `dir` 的本地路径（`dir` 为空串即根，返回 `rel` 本身）；`rel` 不在 `dir` 之下
/// 时返回 None（该来源不参与判定）。
fn relative_to_dir<'a>(dir: &str, rel: &'a str) -> Option<&'a str> {
    if dir.is_empty() {
        return Some(rel);
    }
    if rel == dir {
        return None; // 规则文件所在目录自身不由它自己的模式判定
    }
    rel.strip_prefix(dir)?.strip_prefix('/')
}

/// 单附件大小上限（spec：建议 50MB），防止误读大文件撑破常驻内存合同。
pub const ATTACHMENT_MAX_BYTES: u64 = 50 * 1024 * 1024;

/// watch 事件 debounce 窗口（裁决点 B）：窗口内连续事件合并为一批推送。
pub const DEBOUNCE: Duration = Duration::from_millis(100);

/// 保存临时文件 ghost 的年龄阈值：超过此值的 `.lumir-` 残留由枚举路径惰性
/// 清除（见 [`scan_workspace`]）。同进程保存的 tmp 生命周期是毫秒级
/// （create → rename），在途写入远年轻于此阈值，不会被误删；只有进程崩溃
/// 留下的跨进程 ghost 才会超龄。
pub const GHOST_TMP_MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);

/// 条目类型：文件 / 目录。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum FsEntryKind {
    File,
    Dir,
}

/// 枚举条目：相对路径（`/` 分隔）、类型、大小、mtime（Unix 毫秒），以及**惰性标记**。
///
/// `lazy`（change vault-open-ignore-set §4.3）：true 表示这一条的**子树 / 索引面未枚举**——
/// 目录的子孙不在本次结果里（展开时经 `fs_scan_dir` 拉取一层），文件不进链接索引与附件索引。
/// 前端靠它区分「空目录」与「惰性目录」（没有这个标记，两者在模型里长得一样）。
/// 语义与 [`FsChange::lazy`] 同源：**`lazy` 档或用户规则命中 ⇒ 惰性**（`hidden` 档命中的条目根本不出现）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct FsEntry {
    /// 相对 vault 根的路径，`/` 分隔。
    pub path: String,
    pub kind: FsEntryKind,
    /// 字节数；目录为 0。
    #[ts(type = "number")]
    pub size: u64,
    /// 修改时间（Unix 毫秒）；取不到时为 null。
    #[ts(type = "number | null")]
    pub mtime_ms: Option<i64>,
    /// 惰性条目（`lazy` 档或用户规则命中）：可见但未主动枚举，见本结构体的注释。
    pub lazy: bool,
}

/// watch 增量类型。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/bindings/")]
pub enum FsChangeKind {
    Created,
    Modified,
    Deleted,
}

/// 单条增量：变更类型 + 相对路径 + **惰性标记**。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct FsChange {
    pub kind: FsChangeKind,
    /// 相对 vault 根的路径，`/` 分隔。
    pub path: String,
    /// 条目类型（file/dir），deleted 时为 null——前端据此知道新增节点是文件还是目录。
    pub entry_kind: Option<FsEntryKind>,
    /// 惰性标记：与 [`FsEntry::lazy`] **同一处口径**（`lazy` 档或用户规则命中 ⇒ true）。后端在过滤 /
    /// 投递那一步用同一份规则表算出，下游 MUST NOT 重算（那会引出第二份规则实现）。
    ///
    /// 消费方是两处**索引增量补丁**（`commands::apply_fs_changes` 的 `graph.upsert` 与
    /// `src/main.ts` 的 `vaultFilePaths` 增量补丁（`patchAttachmentPaths`）：created / modified 且
    /// `lazy` ⇒ 不许进索引（索引是磁盘 + 规则的纯函数，不是事件历史的函数）。**deleted 方向无条件
    /// 移除**、不消费本字段——幂等，且绕开「被删路径 stat 不到、目录限定模式判不准类型」的歧义。
    /// 树侧的可见性不受它影响：惰性条目照样有行。
    pub lazy: bool,
}

/// `fs:entry_changed` 事件 payload：debounce 窗口合并后的一批增量（同路径去重，后发生者胜）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct FsEntryChangedEvent {
    pub changes: Vec<FsChange>,
    // 发起这批事件的监听器所属装载的代次（change preserve-vault-handoff-dec25）：前端据此
    // 丢弃不属于当前装载的迟到事件。监听器身份在创建时绑定，见 [`watch_tagged`]。
    #[ts(type = "number")]
    pub generation: u64,
}

/// 保存临时文件模式判定（`.` 开头且含 `.lumir-`，如 `.note.md.lumir-123`）。
/// 精确匹配模式而非全部点文件——vault 里合法的 `.obsidian` 配置目录等
/// 仍须正常枚举。字面量与内置表共用 [`LUMIR_TMP_PATTERNS`]（不另写一份判据）。
fn is_lumir_tmp(name: &std::ffi::OsStr) -> bool {
    match name.to_str() {
        Some(s) => lumir_tmp_matcher().matched(s, false).is_ignore(),
        None => false,
    }
}

/// 超龄 ghost tmp 惰性清除（best-effort）：仅删「名字命中 tmp 模式 + 是普通
/// 文件 + mtime 早于 `now - GHOST_TMP_MAX_AGE`」的目标。合法点文件与符号
/// 链接不动；删除失败（权限等）静默忽略——治理不得让枚举失败。
fn remove_ghost_tmp_if_stale(path: &Path, now: SystemTime) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    let Ok(mtime) = meta.modified() else {
        return false;
    };
    // 时钟回拨（mtime 晚于 now）时 duration_since 报错 → 一律视为未超龄
    let Ok(age) = now.duration_since(mtime) else {
        return false;
    };
    age >= GHOST_TMP_MAX_AGE && std::fs::remove_file(path).is_ok()
}

/// 绝对路径 → vault 相对路径（`/` 分隔）；不在 vault 内 / 含非普通组件 / 非 UTF-8 / 空路径时 None。
///
/// **不做任何忽略判定**：这一层只管路径形态（枚举侧、watch 侧、改名补全三处共用一份），去向由
/// [`IgnorePolicy::classify`]（枚举）与 [`watch_verdict`]（事件）裁决——同一语义不留两处实现。
fn rel_string(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for c in rel.components() {
        match c {
            Component::Normal(s) => parts.push(s.to_str()?),
            _ => return None,
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

/// 事件路径的投递判定（§4.4 的两来源规则），返回 `(vault 相对路径, lazy 标记)`；None = 丢弃。
///
/// ```text
/// 若任一组件（含最后一段）命中 hidden 档                        → 丢弃
/// 若任一「祖先组件」命中用户规则 且 该祖先不在已按需展开集合     → 丢弃
/// 否则                                                        → 投递
/// ```
///
/// 三条要点（逐字见 spec「watch 增量事件流」）：
/// 1. **`hidden` 档对全部组件照判**（含最后一段）：它是名字的纯函数、语义类型无关，命中的
///    条目在枚举结果里**没有行** ⇒ 这一行的增删事件 MUST NOT 投递，否则树里会出现一行枚举
///    永远不产生的幻影行（前端 `applyChanges` 不做隐藏名过滤）。`is_dir` 未知（被删路径拿不
///    到类型）也不影响——无斜杠模式对文件与目录一视同仁。
/// 2. **`lazy` 档与用户规则只看祖先，最后一段一律投递**：末段命中只意味着这一行是惰性行
///    （枚举同样会给出这一行），投递正确；而行的出现 / 消失必须实时（否则外部删掉 `target`
///    后树里留一个死行）。前缀组件必定是目录，因此这里一次 stat 都不需要。
/// 3. **祖先未物化 ⇒ 不投递**（`.tower/worktrees/**` 的 agent churn 不进 webview）；已物化
///    ⇒ 投递（用户展开过的地方保持实时）。物化集合对 `lazy` 档与用户规则共用。
///
/// `lazy` 由这里按同一份规则表算出并随事件带给前端：投递与否由「祖先」决定，但这一条**自身**
/// 的去向另有下游消费者（两处索引增量补丁，§4.6）——MUST NOT 让下游各自重算。
fn watch_verdict(
    policy: &IgnorePolicy,
    root: &Path,
    path: &Path,
    is_dir: Option<bool>,
) -> Option<(String, bool)> {
    let rel = rel_string(root, path)?;
    let is_dir = is_dir.unwrap_or(false);
    if policy.hidden_hit(&rel, is_dir) {
        return None;
    }
    let parts: Vec<&str> = rel.split('/').collect();
    for index in 0..parts.len().saturating_sub(1) {
        let ancestor = parts[..=index].join("/");
        let lazy_ancestor =
            policy.lazy_hit(&ancestor, true) || policy.user_ignored(&ancestor, true);
        if lazy_ancestor && !policy.is_materialized(&ancestor) {
            return None;
        }
    }
    // 末段不参与「投不投递」的判定，但这一条自身的去向要判（惰性 ⇒ 不进索引）。
    let lazy = policy.classify(&rel, is_dir) == EntryClass::Lazy;
    Some((rel, lazy))
}

fn mtime_ms(meta: &std::fs::Metadata) -> Option<i64> {
    let t = meta.modified().ok()?;
    let d = t.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(d.as_millis() as i64)
}

/// 全类型递归枚举（不按扩展名过滤，去向由 [`IgnorePolicy`] 裁决）。
/// 结果按路径排序，保证确定性；目录在前、同缀按名称的展示排序由文件树 UI 负责。
/// 顺带做保存临时文件 ghost 的惰性清除（超龄才删，见 [`GHOST_TMP_MAX_AGE`]）。
pub fn scan_workspace(root: &Path, policy: &IgnorePolicy) -> Result<Vec<FsEntry>, CommandError> {
    scan_workspace_at(root, policy, SystemTime::now())
}

/// 枚举实现本体；`now` 可注入，使 ghost tmp 的年龄判定在测试中确定可控。
///
/// 分类口径（spec「全类型递归枚举」，一处实现）：`hidden` 档命中 ⇒ 丢弃且不递归；`lazy` 档或
/// `lazy` 档或用户规则命中 ⇒ 出一行（`lazy: true`）且不递归；其余 ⇒ 出一行（`lazy: false`）并递归。
///
/// 收口处记一条 [被 `hidden` 档剪掉的条目数](crate::logging::vault_scan_ignored)（含被剪掉的目录
/// 自身，不含其未枚举的子孙）——它是「我的文件不见了」时的第一诊断依据；**只有计数**，不记
/// 路径或名字原文（隐私边界）。`fs_scan_dir` 不记这条：按需展开是高频次动作，逐次计数只会把
/// 日志刷成噪音，而它回答不了「vault 里有什么被剪掉了」。
fn scan_workspace_at(
    root: &Path,
    policy: &IgnorePolicy,
    now: SystemTime,
) -> Result<Vec<FsEntry>, CommandError> {
    if !root.is_dir() {
        return Err(CommandError::new(
            "fs_root_not_dir",
            format!("vault 路径不是目录：{}", root.display()),
        )
        .param("root", root.display()));
    }
    let mut entries = Vec::new();
    let mut ignored = 0usize;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        // 进入一个目录：先登记它自己那份嵌套 .gitignore（`.gitignore` 来源启用时），
        // 让它对**本层**条目立刻生效（嵌套逐层叠加，见 §4.2）。
        if let Some(dir_rel) = rel_dir_string(root, &dir) {
            policy.register_nested(&dir_rel);
        }
        let rd = std::fs::read_dir(&dir).map_err(|e| {
            CommandError::new(
                "fs_scan_failed",
                format!("无法读取目录 {}：{e}", dir.display()),
            )
            .param("rel", dir.display())
            .param("reason", e.to_string())
        })?;
        for item in rd {
            let item = item.map_err(|e| {
                CommandError::new(
                    "fs_scan_failed",
                    format!("无法读取目录 {} 下的条目：{e}", dir.display()),
                )
                .param("rel", dir.display())
                .param("reason", e.to_string())
            })?;
            let name = item.file_name();
            let path = item.path();
            // file_type() 不跟随 symlink：指向目录的 symlink 不递归展开。
            // 否则循环 symlink 会沿链接重复枚举直至 ELOOP 让 open_vault 失败，
            // 外部 symlink 会把 vault 外整棵树枚举进文件树（威胁 ADR 0002 §6
            // 性能合同）。symlink 条目按文件列出，读取侧由 resolve_in_vault
            // 兜底拒绝逃逸。
            let ft = match item.file_type() {
                Ok(ft) => ft,
                Err(_) => continue, // 扫描期间被删的条目直接跳过
            };
            let kind = if ft.is_dir() {
                FsEntryKind::Dir
            } else {
                FsEntryKind::File
            };
            let Some(rel) = rel_string(root, &path) else {
                continue;
            };
            let lazy = match policy.classify(&rel, kind == FsEntryKind::Dir) {
                EntryClass::Hidden => {
                    // 跨进程崩溃残留的 tmp ghost 在磁盘隐形累积：枚举路径顺带清除
                    // 超龄者；在途保存的 tmp（毫秒级）与合法点文件都不受影响
                    if is_lumir_tmp(&name) {
                        remove_ghost_tmp_if_stale(&path, now);
                    }
                    ignored += 1;
                    continue;
                }
                // lazy 档 / 用户规则命中：出一行、不递归（祖先命中 ⇒ 子孙同样惰性）
                EntryClass::Lazy => true,
                EntryClass::Visible => {
                    if kind == FsEntryKind::Dir {
                        stack.push(path.clone());
                    }
                    false
                }
            };
            // symlink_metadata 不跟随：symlink 条目取链接自身的元数据，
            // 避免对循环 symlink follow 时撞 ELOOP。
            let meta = std::fs::symlink_metadata(&path).ok();
            entries.push(FsEntry {
                path: rel,
                kind,
                size: meta.as_ref().filter(|m| m.is_file()).map_or(0, |m| m.len()),
                mtime_ms: meta.as_ref().and_then(mtime_ms),
                lazy,
            });
        }
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    if ignored > 0 {
        crate::logging::vault_scan_ignored(ignored);
    }
    Ok(entries)
}

/// 按需枚举**一层**（change vault-open-ignore-set §4.3 的 `fs_scan_dir`）：
/// 分类口径与 [`scan_workspace`] 完全同源（hidden 档丢弃、lazy 档或用户规则命中出一行且 `lazy: true`、
/// 其余出一行），但 MUST NOT 递归下钻。
///
/// 目标路径走与所有读取路径同源的 vault 内校验（[`resolve_in_vault`]，MUST NOT 为按需枚举
/// 放松边界）；不存在 ⇒ `fs_not_found`，不是目录 ⇒ `fs_path_invalid`（人话）。
///
/// 成功返回即把该目录登记进**物化集合**：它是 watch 判定惰性子树事件是否实时的唯一开关
///（§4.4）。登记随 vault 装载重建，MUST NOT 跨 vault 串用。
pub fn scan_dir(
    root: &Path,
    policy: &IgnorePolicy,
    dir_rel: &str,
) -> Result<Vec<FsEntry>, CommandError> {
    let dir = if dir_rel.is_empty() {
        root.canonicalize().map_err(|e| {
            CommandError::new("fs_read_failed", format!("无法访问 vault 根：{e}"))
                .param("reason", e.to_string())
        })?
    } else {
        resolve_in_vault(root, dir_rel)?
    };
    let meta = std::fs::metadata(&dir).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法访问 {dir_rel}：{e}"))
            .param("rel", dir_rel)
            .param("reason", e.to_string())
    })?;
    if !meta.is_dir() {
        return Err(CommandError::new(
            "fs_path_invalid",
            format!("{dir_rel} 不是目录"),
        ));
    }
    // **这里刻意不读该目录自带的 `.gitignore`**（M292 r1 评审 P1-1 的落点，design §4.2/§4.9）：
    //
    // - 用户展开的目录**是惰性目录**时（本命令的主要形态），它的祖先已被排除——gitignore 的
    //   「祖先被排除 ⇒ 子孙全被排除」意味着该子树内部一切仍是惰性，**不必**也不许在子树里重读
    //   规则。真读了会出事：嵌套来源的 Whitelist（如 `.local/.gitignore` 里的 `!keep.md`）是
    //   比根来源更深的「确定结论」，会短路掉根来源的祖先排除判定 ⇒ `keep.md` 从 Lazy 翻成
    //   Visible ⇒ 索引的纯函数口径、惰性展开（翻成 Visible 的子目录展开即空目录）与物化事件闸
    //   三处一起破，且违反 git 语义（排除目录下不可 re-include）。
    // - 用户对**可见**目录调用本命令时，该目录的嵌套 `.gitignore` 在装载时的递归枚举里已经由
    //   `scan_workspace_at` 登记过；会话内新建的目录则按「规则改动下次装载生效」等到下次装载。
    let rd = std::fs::read_dir(&dir).map_err(|e| {
        CommandError::new(
            "fs_scan_failed",
            format!("无法读取目录 {}：{e}", dir.display()),
        )
        .param("rel", dir.display())
        .param("reason", e.to_string())
    })?;
    let mut entries = Vec::new();
    for item in rd {
        let item = item.map_err(|e| {
            CommandError::new(
                "fs_scan_failed",
                format!("无法读取目录 {} 下的条目：{e}", dir.display()),
            )
            .param("rel", dir.display())
            .param("reason", e.to_string())
        })?;
        let name = item.file_name();
        let path = item.path();
        let ft = match item.file_type() {
            Ok(ft) => ft,
            Err(_) => continue, // 枚举期间被删的条目直接跳过（同 scan_workspace）
        };
        let Some(name_str) = name.to_str() else {
            continue;
        };
        // vault 相对路径在本函数里**按 dir_rel 拼接**得到，而不是对绝对路径做 strip_prefix：
        // `resolve_in_vault` 返回的是规范化后的路径（macOS 上 `/var` → `/private/var`），
        // 与调用方给的 root 原样前缀未必相等——strip 一旦失配会把整层条目静默丢光。
        let rel = join_rel(dir_rel, name_str);
        let kind = if ft.is_dir() {
            FsEntryKind::Dir
        } else {
            FsEntryKind::File
        };
        let lazy = match policy.classify(&rel, kind == FsEntryKind::Dir) {
            EntryClass::Hidden => {
                if is_lumir_tmp(&name) {
                    remove_ghost_tmp_if_stale(&path, SystemTime::now());
                }
                continue;
            }
            EntryClass::Lazy => true,
            EntryClass::Visible => false,
        };
        let meta = std::fs::symlink_metadata(&path).ok();
        entries.push(FsEntry {
            path: rel,
            kind,
            size: meta.as_ref().filter(|m| m.is_file()).map_or(0, |m| m.len()),
            mtime_ms: meta.as_ref().and_then(mtime_ms),
            lazy,
        });
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    if !dir_rel.is_empty() {
        policy.mark_materialized(dir_rel);
    }
    Ok(entries)
}

/// vault 内路径的**批量存在探测**（change vault-open-ignore-set §4.11）：收一组 vault 相对
/// 路径，返回其中确实存在的那些（保持入参顺序、去重）。
///
/// 存在的理由：「装载时的枚举结果不再是 vault 内文件的全集」——被 `lazy` 档或用户规则命中的惰性条目
///（含其子树里的文件）在文件树里可见、可打开，却永不进枚举结果，所以「这个路径还在不在
/// vault 里」的判据不能只看枚举集（消费方：会话恢复的跳过计数、阅读位置的存量键修剪）。
///
/// **这是路径约束的有意例外**：越界（绝对路径 / `..` / 符号链接逃逸）与不存在对调用方同义
/// （都不在 vault 内），逐条报错会让调用方无法区分二者、也没有任何处置差异。例外仅限「不逐条
/// 返回错误」：边界校验本身照旧执行（[`resolve_in_vault`]，形状越界在任何文件系统访问之前
/// 就被拒），越界路径 MUST NOT 被 stat、MUST NOT 读到 vault 外的任何信息，也 MUST NOT 因此
/// 放宽任何读取路径的约束。本函数只 stat，MUST NOT 创建 / 改写 / 删除任何文件。
pub fn paths_exist(root: &Path, paths: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for rel in paths {
        if out.iter().any(|seen| seen == rel) {
            continue;
        }
        if resolve_in_vault(root, rel).is_ok() {
            out.push(rel.clone());
        }
    }
    out
}

/// 目录绝对路径 → vault 相对路径（`""` = 根）；不是 vault 内路径时为 None。
fn rel_dir_string(root: &Path, dir: &Path) -> Option<String> {
    let parts: Vec<&str> = dir
        .strip_prefix(root)
        .ok()?
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    Some(parts.join("/"))
}

/// vault 内路径约束（安全边界，不依赖调用方自觉）：
/// 拒绝绝对路径、`..` 穿越、符号链接逃逸；目标必须存在。
/// 返回规范化后的绝对路径。
pub fn resolve_in_vault(root: &Path, rel: &str) -> Result<PathBuf, CommandError> {
    let rel_path = Path::new(rel);
    if rel.is_empty() {
        return Err(CommandError::new("fs_path_invalid", "路径为空"));
    }
    if rel_path.is_absolute() {
        return Err(CommandError::new(
            "fs_path_escape",
            format!("只允许 vault 内的相对路径：{rel}"),
        )
        .param("rel", rel));
    }
    if rel_path
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(
            CommandError::new("fs_path_escape", format!("路径不允许包含 ..：{rel}"))
                .param("rel", rel),
        );
    }
    let candidate = root.join(rel_path);
    let canon = candidate.canonicalize().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            fs_not_found(rel)
        } else {
            CommandError::new("fs_read_failed", format!("无法访问 {rel}：{e}"))
                .param("rel", rel)
                .param("reason", e.to_string())
        }
    })?;
    let canon_root = root.canonicalize().map_err(|e| {
        CommandError::new(
            "fs_root_invalid",
            format!("无法解析 vault 根 {}：{e}", root.display()),
        )
        .param("root", root.display())
        .param("reason", e.to_string())
    })?;
    if !canon.starts_with(&canon_root) {
        return Err(CommandError::new(
            "fs_path_escape",
            format!("路径指向 vault 之外（符号链接逃逸）：{rel}"),
        )
        .param("rel", rel));
    }
    Ok(canon)
}

/// `fs_not_found` 的**唯一构造点**：真不存在与 deny 命中走同一函数，错误码、文案模板、参数键
/// 因此逐字节同形（design §3：deny 命中「与不存在同形」，不泄露存在性）。
fn fs_not_found(rel: &str) -> CommandError {
    CommandError::new("fs_not_found", format!("文件不存在：{rel}")).param("rel", rel)
}

/// **agent 读类闸**（change add-vault-permission-policy-dec12，design §3）：[`resolve_in_vault`]
/// 之后再过 deny——命中返回与「不存在」同形的 `fs_not_found`。只给 harness 工具用：用户自己的
/// 文件操作（打开 / 重命名 / 删除…）继续走 [`resolve_in_vault`]，不受 deny 约束（deny 描述的是
/// **agent** 不可见，不是用户不可见）。
///
/// 符号链接与大小写都在 canonical 真身上判（[`crate::policy::path_denied`]）；策略文件读不出来时
/// fail-closed（按命中处理）。
pub fn resolve_in_vault_for_agent(root: &Path, rel: &str) -> Result<PathBuf, CommandError> {
    // 先判词法 / 折平路径：穿过 deny 文件（ENOTDIR）或 deny 区里外链符号链接（逃逸）的路径，
    // 真实解析会报与「不存在」不同的错误；deny 命中必须在解析之前返回同形的 fs_not_found。
    if crate::policy::rel_denied(root, rel) {
        return Err(fs_not_found(rel));
    }
    let canon = resolve_in_vault(root, rel)?;
    if crate::policy::path_denied(root, &canon) {
        return Err(fs_not_found(rel));
    }
    // Lumir 配置目录落在 vault 内时同样不可见（与 deny 同形的 `fs_not_found`；change protect-lumir-config-read）。
    if crate::policy::in_lumir_config_dir(root, &canon) {
        return Err(fs_not_found(rel));
    }
    Ok(canon)
}

/// **agent 写类目标 / 目的地闸**：可能还不存在的路径（`vault_create` 的目标、`vault_move` 的
/// 目的地）命中 deny 返回 `policy_denied_path`——**不区分目标是否已存在**，且必须在任何副作用
/// （自动补建父目录）之前调用。deny 模式本身不保密（agent 可读策略文件），要保密的是 deny
/// 区域里具体文件的存在与内容。
pub fn gate_new_for_agent(root: &Path, rel: &str) -> Result<(), CommandError> {
    if crate::policy::rel_denied(root, rel) {
        return Err(CommandError::new(
            "policy_denied_path",
            format!("该路径受权限策略保护：{rel}"),
        )
        .param("rel", rel));
    }
    Ok(())
}

/// **agent 目录整体搬走 / 删除闸**：`rel` 是目录且它的子树里有任一条目当前命中 deny ⇒
/// `policy_denied_path`（不区分是哪一条）。调用方先过 [`resolve_in_vault_for_agent`]。
/// 动机见 [`crate::policy::subtree_has_denied`]：移动祖先目录会把 deny 条目搬出模式的锚点。
pub fn gate_subtree_for_agent(root: &Path, rel: &str) -> Result<(), CommandError> {
    let canon = resolve_in_vault(root, rel)?;
    if canon.is_dir() && crate::policy::subtree_has_denied(root, &canon) {
        return Err(CommandError::new(
            "policy_denied_path",
            format!("该路径受权限策略保护：{rel}"),
        )
        .param("rel", rel));
    }
    Ok(())
}

/// **agent 写类自保护闸**：目标（或目的地）是策略文件、它的祖先目录 `.lumir`，或宿主托管脚本
/// 目录 `.lumir/scripts/` 及其后代（ADR 0016）⇒ `policy_file_protected`（不变量 2：agent 不能绕过人
/// 改策略与已确认脚本）。读不受限，只拦写类工具。
///
/// 错误码两类共用；人话按 [`crate::policy::protected_kind`] 分类：策略类沿用 D1238 原句，脚本类
/// 不提策略文件、不指引 `permissions_update`。`protected_kind`（`policy` / `script`）参数供前端
/// 可靠判别，不含路径。
pub fn gate_policy_file_for_agent(root: &Path, rel: &str) -> Result<(), CommandError> {
    use crate::policy::ProtectedKind;
    let Some(kind) = crate::policy::protected_kind(root, rel) else {
        return Ok(());
    };
    let message = match kind {
        ProtectedKind::Policy => format!(
            "{rel} 是权限策略文件（或其所在目录），写类工具不能改动它；请用 permissions_update 提出变更"
        ),
        ProtectedKind::Script => format!(
            "{rel} 属于受保护的定时任务脚本，写类工具不能改动它；请通过定时任务的脚本确认入口提交修改"
        ),
    };
    Err(CommandError::new("policy_file_protected", message)
        .param("rel", rel)
        .param("protected_kind", kind.as_str()))
}

/// 路径的父段（vault 相对，`/` 分隔）：`a/b/c` → `a/b`，无父段则空串。
fn parent_rel_of(rel: &str) -> &str {
    match rel.rfind('/') {
        Some(i) => &rel[..i],
        None => "",
    }
}

/// 拼接 vault 相对路径（父段为空串即根下条目）。
fn join_rel(parent_rel: &str, name: &str) -> String {
    if parent_rel.is_empty() {
        name.to_string()
    } else {
        format!("{parent_rel}/{name}")
    }
}

impl IgnorePolicy {
    /// 新建 / 改名的末段名校验（**唯一一份**，五个写类命令共用；`hidden` 档复用同一份策略，
    /// 不另抄一份列表——REVIEW.md「同一语义两处真源」条）。
    ///
    /// 规则：非空、不含 `/`、不是 `.` / `..`、不命中 **`hidden` 档**（含恒定临时文件模式）。
    /// 最后那条不是洁癖：`.git` / `.DS_Store` 这类名字建/改出来不进文件树、watch 事件也被挡下，
    /// 用户在界面上既看不到也删不掉——静默丢失的温床，因此在入口就拒绝。
    ///
    /// **`lazy` 档与用户规则命中的名字 MUST NOT 被拒绝**：那样名字本来就可见、可打开，只是不进索引。
    /// **没有任何名字级特判**（2026-10-17 节点 1 裁决）：`.git` 与其他名字同规则。
    ///
    /// 判定用**大小写不敏感**的 [`Self::hidden_hit_for_write`]：macOS 默认 APFS 上 `.GIT` 与
    /// `.git` 是同一个目录，建出 `.GIT` 等于建出后者（M656 r1 P1-1 的同一缝，先于本 change
    /// 存在）。
    pub fn validate_new_name(&self, name: &str) -> Result<(), CommandError> {
        if name.is_empty() {
            return Err(CommandError::new("fs_name_invalid", "名称不能为空"));
        }
        if name.contains('/') {
            return Err(CommandError::new(
                "fs_name_invalid",
                format!("名称不能包含斜杠：{name}"),
            ));
        }
        if name == "." || name == ".." {
            return Err(CommandError::new(
                "fs_name_invalid",
                format!("{name} 不是有效的名称"),
            ));
        }
        if self.hidden_hit_for_write(name, false) {
            return Err(CommandError::new(
                "fs_name_invalid",
                format!("{name} 在忽略集内，建成后不会出现在文件树里"),
            ));
        }
        Ok(())
    }

    /// **既有目标路径**的 `hidden` 档闸（写类命令唯一一份路径级判定；新建 / 改名的末段名走
    /// [`Self::validate_new_name`]，新建父段由 `ensure_parent_dirs` 逐段判）。
    ///
    /// 为什么必须有：`hidden` 档命中的条目**在枚举结果里没有行**（spec「全类型递归枚举」）——
    /// 用户看不见、树里也点不到。只校验新建 / 改名的末段名会漏掉「已存在的隐藏路径」这一类
    /// 入口：patch 的目标、move 的源 / 目标父段、delete 的目标都能直接指名一条没有行的路径，
    /// 于是 `.git/config` 可在默认档被免闸改写（finding 20261023：hidden 档写入面 + 只读 git
    /// = 零批准执行链）。spec 的既有口径「是否可操作只取决于该名字是否在可见集里」因此要在
    /// **现有条目**上同样成立，而不是只对新名字成立。
    ///
    /// 两条判据都以本策略为准、调用点 MUST NOT 各自再造（REVIEW.md「同一语义两处真源」条）：
    /// 1. `rel` 字符串按**大小写不敏感**判（[`Self::hidden_hit_for_write`]）——macOS 默认 APFS
    ///    上 `.GIT/config` 就是 `.git/config`（M656 r1 P1-1）；
    /// 2. `resolved`（[`resolve_in_vault`] 的 canonical 结果）折回 vault 相对路径再判一次——
    ///    vault 内的可见名字可以是指向 hidden 条目的 symlink，字符串看不出来（M656 r1 P2-1；
    ///    `trash_entry` 用的是 canonical 路径，不判真身的后果是把真 `.git` 搬进废纸篓）。
    ///
    /// 用户把 `.git` 配成可见后两者都为假——它与别的名字一样按普通条目处理，没有名字级特判。
    fn validate_not_hidden(&self, rel: &str, resolved: &Path) -> Result<(), CommandError> {
        let Some(hit) = self.hidden_write_target(rel, resolved) else {
            return Ok(());
        };
        let message = if hit == rel {
            format!("{rel} 在忽略集内（hidden 档），不能修改、移动或删除")
        } else {
            format!("{rel} 解析后落在忽略集内的 {hit} 上（hidden 档），不能修改、移动或删除")
        };
        let err = CommandError::new("fs_name_invalid", message).param("rel", rel);
        let err = if hit == rel {
            err
        } else {
            err.param("hidden", hit)
        };
        Err(err)
    }

    /// [`Self::validate_not_hidden`] 的判定核心：命中时返回**命中的那个路径**（磁盘真身优先，
    /// 便于人话说清「你写的这个名字实际落在哪」），未命中为 None。创建路径也用这一份
    ///（`ensure_parent_dirs` 的真身判定），避免「既有目标」与「新建父段」各写一套。
    fn hidden_write_target(&self, rel: &str, resolved: &Path) -> Option<String> {
        let real = self.vault_relative_of(resolved);
        if let Some(real) = real.as_deref() {
            if real != rel && self.hidden_hit_for_write(real, false) {
                return Some(real.to_string());
            }
        }
        if self.hidden_hit_for_write(rel, false) {
            return Some(rel.to_string());
        }
        None
    }
}

/// 新建 / 改名的目标解析变体（写类命令的**共用一个入口**，安全边界不分散）。
///
/// 与 [`resolve_in_vault`] 的差别：目标**允许不存在**。因此父目录仍走
/// `resolve_in_vault`（继承全部逃逸防护：绝对路径 / `..` / 符号链接逃逸），
/// 末段名单独过 [`validate_new_name`]，join 之后只做 `symlink_metadata` 存在性探测
/// ——已存在即 `fs_already_exists`（不跟随后续 canonicalize，目标本来就允许不存在）。
/// 这条探测是**早失败的人话错误**，不是「撞名不覆盖」的保证本身——两种调用方的保证来源
/// 不同，别在这里读出一条不存在的原子性：
///
/// - [`create_file_entry`] / [`create_dir_entry`]：保证来自创建调用本身
///   （`create_new(true)` / `create_dir` 撞名即失败），**不存在**检查-创建窗口。
/// - [`rename_entry`]：`std::fs::rename` 的 POSIX 语义是**原子替换**已存在的目标，因此
///   这里的探测与随后的 `rename` 之间确实有一个检查-执行窗口（`rename_entry` 在写路径上
///   又显式复查了一次，把窗口收窄到两次系统调用之间；真要做到零窗口需要平台的原子排他改名，
///   本批不做——[`rename_entry`] 的注释写明取舍）。
pub fn resolve_new_in_vault(
    root: &Path,
    policy: &IgnorePolicy,
    parent_rel: &str,
    name: &str,
) -> Result<PathBuf, CommandError> {
    policy.validate_new_name(name)?;
    let parent = if parent_rel.is_empty() {
        root.canonicalize().map_err(|e| {
            CommandError::new(
                "fs_root_invalid",
                format!("无法解析 vault 根 {}：{e}", root.display()),
            )
            .param("root", root.display())
            .param("reason", e.to_string())
        })?
    } else {
        resolve_in_vault(root, parent_rel)?
    };
    let meta = std::fs::metadata(&parent).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法访问 {parent_rel}：{e}"))
            .param("rel", parent_rel)
            .param("reason", e.to_string())
    })?;
    if !meta.is_dir() {
        return Err(CommandError::new(
            "fs_path_invalid",
            format!("{parent_rel} 不是目录"),
        ));
    }
    let target = parent.join(name);
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(CommandError::new(
            "fs_already_exists",
            format!("已存在同名条目：{}", join_rel(parent_rel, name)),
        )
        .param("path", join_rel(parent_rel, name)));
    }
    Ok(target)
}

/// 移到系统废纸篓（裁决点 2）：删除必须可恢复，MUST NOT 提供永久删除路径。
///
/// 目录连子孙整棵入篓由 `trash` 的平台语义承担（macOS = NSFileManager 的 trashItem，
/// 在 Finder 里可整体放回）。失败即报错且**不留半删除状态**——crate 的删除是单次系统
/// 调用语义，这也是提示语里「未删除任何内容」承诺的依据（design §3.1）。
///
/// `hidden` 档命中的目标拒绝（[`IgnorePolicy::validate_not_hidden`]）：这类条目在树里没有行，
/// 用户既看不到也点不到，「删除一条看不见的条目」没有正当入口——它只可能是脚本 / 模型越过了
/// 可见集（finding 20261023 同款面：`vault_delete` 走 `resolve_in_vault`，不查 hidden）。
pub fn trash_entry(root: &Path, policy: &IgnorePolicy, rel: &str) -> Result<(), CommandError> {
    let abs = resolve_in_vault(root, rel)?;
    // 空 rel 已在 resolve_in_vault 里被拒（fs_path_invalid）；这里再挡一次「解析结果
    // 就是 vault 根」的形态（防御性：vault 根永远不进废纸篓）。
    let canon_root = root.canonicalize().map_err(|e| {
        CommandError::new(
            "fs_root_invalid",
            format!("无法解析 vault 根 {}：{e}", root.display()),
        )
        .param("root", root.display())
        .param("reason", e.to_string())
    })?;
    if abs == canon_root {
        return Err(CommandError::new(
            "fs_trash_failed",
            format!("不能把 vault 根目录移到废纸篓：{rel}"),
        )
        .param("rel", rel));
    }
    policy.validate_not_hidden(rel, &abs)?;
    trash_context().delete(&abs).map_err(|e| {
        // trash::Error 的 Display 是内部 Debug 结构（英文、带字段名），人话在前、
        // 原始错误附在尾部只作排查线索。
        CommandError::new(
            "fs_trash_failed",
            format!("移到废纸篓失败：{rel}——未删除任何内容（{e}）"),
        )
        .param("rel", rel)
    })
}

/// 废纸篓调用的上下文：macOS 上钉 `NsFileManager`（进程内 `trashItemAtURL`），与
/// file-tree-context-menu design §1.6 的选型一致、并落实其否决项 6（不经 `osascript` 调 Finder）。
/// trash crate 的 macOS 默认是 `DeleteMethod::Finder`：起 `osascript` 子进程，未获「控制 Finder」
/// 授权的构建会触发系统授权框，子进程阻塞到有人点击——批准后的 `vault_delete` 因此整轮卡死
/// （2026-12-30 真机多会话场景；日志 `tccd: Prompting for access to indirect object Finder.app by Lumir.app`）。
/// 代价（crate 文档）：部分系统版本的 Finder 不显示「放回原处」，条目仍在废纸篓、可拖出恢复——
/// 满足 fs-io spec「用户可经系统通道恢复」。
fn trash_context() -> trash::TrashContext {
    #[allow(unused_mut)]
    let mut ctx = trash::TrashContext::default();
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        ctx.set_delete_method(DeleteMethod::NsFileManager);
    }
    ctx
}

/// 同目录改末段名（v1 不支持跨目录移动，proposal 非目标）。源走 [`resolve_in_vault`]，
/// 目标走 [`resolve_new_in_vault`]（父 = 源的父目录），并在**写路径上再复查一次**目标是否
/// 已存在——MUST NOT 覆盖既有条目。返回改名后的 vault 相对路径。
///
/// 为什么写路径要再查一次：`std::fs::rename` 的 POSIX 语义是**原子替换**已存在的目标
/// （不是「撞名即失败」），所以 `resolve_new_in_vault` 里那次探测与这里的 `rename` 之间
/// 存在真实的检查-执行窗口——窗口内外部进程在目标名建出的文件会被静默覆盖。这个复查把窗口
/// 收窄到两次系统调用之间，代价是一次 `symlink_metadata`；风险本身极低（单用户本地 vault、
/// 亚毫秒窗口、需外部进程精准撞名），失败方向也安全（宁可多报一次「已存在」也不覆盖）。
/// 真要做到零窗口需要平台的原子排他改名（macOS 的 `renamex_np(RENAME_EXCL)`，其余平台各有
/// 对应物），本批不做：那要引 libc/平台分支，收益与风险不成比例。**因此「撞名不覆盖」在
/// rename 这条路上是「复查 + 极窄窗口」，不是原子保证**——别在别处读成更强的东西。
///
/// 源的既有路径与目标末段名都按 `hidden` 档判：目标名走 [`IgnorePolicy::validate_new_name`]，
/// 源走 [`IgnorePolicy::validate_not_hidden`]——hidden 条目在树里没有行，改名没有正当入口
/// （同 [`trash_entry`] 的理由）。
pub fn rename_entry(
    root: &Path,
    policy: &IgnorePolicy,
    rel: &str,
    new_name: &str,
) -> Result<String, CommandError> {
    // 进程内写锁：「目标是否已存在」探测 → 复查 → rename 是一次检查-写。两个进程内写者把不同源
    // 改名到同一个目标名时，锁让第二个写者必然看到目标已存在并拿到 `fs_already_exists`
    // （与 [`CAS_WRITE_LOCK`] 同一把锁；跨进程仍是「复查 + 极窄窗口」，见函数文档）。
    let _cas = cas_write_guard();
    let from = resolve_in_vault(root, rel)?;
    policy.validate_not_hidden(rel, &from)?;
    let parent_rel = parent_rel_of(rel).to_string();
    let to = resolve_new_in_vault(root, policy, &parent_rel, new_name)?;
    // 写路径复查（见上面注释）：与 create 路径同一个错误码与同一句话，前端不必分辨来源。
    if std::fs::symlink_metadata(&to).is_ok() {
        return Err(CommandError::new(
            "fs_already_exists",
            format!("已存在同名条目：{}", join_rel(&parent_rel, new_name)),
        )
        .param("path", join_rel(&parent_rel, new_name)));
    }
    std::fs::rename(&from, &to).map_err(|e| {
        CommandError::new(
            "fs_rename_failed",
            format!("改名失败：{rel} → {new_name}（{e}）"),
        )
        .param("rel", rel)
        .param("newName", new_name)
        .param("reason", e.to_string())
    })?;
    Ok(join_rel(&parent_rel, new_name))
}

/// 跨目录移动 / 重命名（change add-harness-permission-modes，design §5.2）：源与目标**两端都走
/// vault 内约束**（[`resolve_in_vault`] + [`resolve_new_in_vault`]，逃逸防护与既有写入口同一套）。
///
/// - **MUST NOT 覆盖**既有条目：与 [`rename_entry`] 同口径——`resolve_new_in_vault` 的存在性
///   探测 + 写路径复查两次 `symlink_metadata`，把窗口收窄到两次系统调用之间。`std::fs::rename`
///   的 POSIX 语义是**原子替换**，因此这仍是「复查 + 极窄窗口」，**不是原子保证**（别在别处读成
///   更强的东西；零窗口需要平台原子排他改名，本批不做）。
/// - **目标父目录必须已存在**：不隐式建目录（要建目录用 vault_create 的自动建父目录，或
///   cli_run 的 mkdir 写命令逐个问）。
/// - **跨卷**：`std::fs::rename` 跨卷直接失败 ⇒ 如实报 `fs_move_failed`，**不做**静默
///   copy+delete（半失败状态——源已删、目标只写了一半——比报错糟得多）。
/// - **移入自身/后代**：显式前置拒绝（`fs_move_into_self`）。内核 rename 本来就拒绝这种
///   形态（EINVAL），但给的是「移动失败」的泛化措辞——这里提前挡，信息更人话，也不依赖
///   内核行为。`to_rel == from_rel`（移回原位，rename 会是静默 no-op）一并拒绝。
/// - **`hidden` 档两端都拒绝**：源的既有路径走 [`IgnorePolicy::validate_not_hidden`]、目标
///   末段名走 [`IgnorePolicy::validate_new_name`]、目标**父段**由同一次 `validate_not_hidden`
///   经 `matched_path_or_any_parents` 一并判——移动是把一条没有行的条目搬到/搬进没有行的
///   位置，两个方向都没有正当入口（finding 20261023：改 `.git/config` / 往 `.git/hooks/`
///   落文件是同一条 hidden 档写入面）。
pub fn fs_move_entry(
    root: &Path,
    policy: &IgnorePolicy,
    from_rel: &str,
    to_rel: &str,
) -> Result<String, CommandError> {
    if from_rel == to_rel || to_rel.starts_with(&format!("{from_rel}/")) {
        return Err(CommandError::new(
            "fs_move_into_self",
            format!("不能移动到自身或其子目录：{from_rel}"),
        )
        .param("rel", from_rel));
    }
    // 进程内写锁（与 [`rename_entry`] 同一把，见 [`CAS_WRITE_LOCK`]）：目标存在性探测与 rename
    // 之间不再有进程内的插空窗口。
    let _cas = cas_write_guard();
    let from = resolve_in_vault(root, from_rel)?;
    policy.validate_not_hidden(from_rel, &from)?;
    let to_name = match to_rel.rsplit('/').next() {
        Some(name) if !name.is_empty() => name,
        _ => {
            return Err(
                CommandError::new("fs_path_invalid", format!("目标路径无效：{to_rel}"))
                    .param("path", to_rel),
            )
        }
    };
    let to_parent_rel = parent_rel_of(to_rel);
    let to = resolve_new_in_vault(root, policy, to_parent_rel, to_name)?;
    policy.validate_not_hidden(to_rel, &to)?;
    // 写路径复查（撞名不覆盖，见本函数文档的取舍说明）。
    if std::fs::symlink_metadata(&to).is_ok() {
        return Err(
            CommandError::new("fs_already_exists", format!("已存在同名条目：{to_rel}"))
                .param("path", to_rel),
        );
    }
    std::fs::rename(&from, &to).map_err(|e| {
        CommandError::new(
            "fs_move_failed",
            format!("移动失败：{from_rel} → {to_rel}（{e}）——未覆盖任何既有内容"),
        )
        .param("rel", from_rel)
        .param("newPath", to_rel)
        .param("reason", e.to_string())
    })?;
    Ok(to_rel.to_string())
}

/// 在目录下新建**空文件**（§3.5）：目标走 [`resolve_new_in_vault`]，创建用
/// `create_new(true)` 的原子语义——撞名由内核裁定，MUST NOT 覆盖既有文件。
/// 返回新建条目的 vault 相对路径。
pub fn create_file_entry(
    root: &Path,
    policy: &IgnorePolicy,
    parent_rel: &str,
    name: &str,
) -> Result<String, CommandError> {
    let target = resolve_new_in_vault(root, policy, parent_rel, name)?;
    let path = join_rel(parent_rel, name);
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
    {
        Ok(_) => Ok(path),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(CommandError::new(
            "fs_already_exists",
            format!("已存在同名条目：{path}"),
        )
        .param("path", path)),
        Err(e) => Err(
            CommandError::new("fs_create_failed", format!("无法新建 {path}：{e}"))
                .param("path", path)
                .param("reason", e.to_string()),
        ),
    }
}

/// 在目录下新建子目录（§3.6）：与 [`create_file_entry`] 同构，`create_dir` 本身撞名即报
/// `AlreadyExists`，原子语义等价。新建目录 MUST NOT 自动展开父目录（折叠态是用户状态）。
pub fn create_dir_entry(
    root: &Path,
    policy: &IgnorePolicy,
    parent_rel: &str,
    name: &str,
) -> Result<String, CommandError> {
    let target = resolve_new_in_vault(root, policy, parent_rel, name)?;
    let path = join_rel(parent_rel, name);
    match std::fs::create_dir(&target) {
        Ok(()) => Ok(path),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(CommandError::new(
            "fs_already_exists",
            format!("已存在同名条目：{path}"),
        )
        .param("path", path)),
        Err(e) => Err(
            CommandError::new("fs_create_failed", format!("无法新建 {path}：{e}"))
                .param("path", path)
                .param("reason", e.to_string()),
        ),
    }
}

/// 单文件 mtime（Unix 毫秒，M218 doc-meta「修改于」的数据源）：路径口径与读取链路
/// 同一个 `resolve_in_vault`；mtime 取不到（权限 / 平台不支持）为 `Ok(None)`，
/// 与 `FsEntry.mtime_ms` 同口径。
pub fn file_mtime_ms(root: &Path, rel: &str) -> Result<Option<i64>, CommandError> {
    let path = resolve_in_vault(root, rel)?;
    let meta = std::fs::metadata(&path).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {rel}：{e}"))
            .param("rel", rel)
            .param("reason", e.to_string())
    })?;
    Ok(mtime_ms(&meta))
}

/// 读取 vault 内文件并校验大小上限（人话错误，不分配超限内存）。
fn read_file_bytes(root: &Path, rel: &str, max: u64) -> Result<Vec<u8>, CommandError> {
    let path = resolve_in_vault(root, rel)?;
    let meta = std::fs::metadata(&path).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {rel}：{e}"))
            .param("rel", rel)
            .param("reason", e.to_string())
    })?;
    if !meta.is_file() {
        return Err(
            CommandError::new("fs_not_a_file", format!("{rel} 不是文件（可能是目录）"))
                .param("rel", rel),
        );
    }
    if meta.len() > max {
        return Err(CommandError::new(
            "fs_too_large",
            format!(
                "文件 {rel} 大小 {}MB，超过 {}MB 上限，已拒绝读取",
                meta.len() / (1024 * 1024),
                max / (1024 * 1024)
            ),
        )
        .param("rel", rel)
        .param("mb", meta.len() / (1024 * 1024))
        .param("limit", max / (1024 * 1024)));
    }
    std::fs::read(&path).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {rel}：{e}"))
            .param("rel", rel)
            .param("reason", e.to_string())
    })
}

/// 读文本文件：UTF-8 解码，非法编码返回人话错误，不静默替换字符。
pub fn read_text_file(root: &Path, rel: &str) -> Result<String, CommandError> {
    let bytes = read_file_bytes(root, rel, ATTACHMENT_MAX_BYTES)?;
    String::from_utf8(bytes).map_err(|_| {
        CommandError::new(
            "fs_invalid_utf8",
            format!("文件 {rel} 不是合法 UTF-8 编码（可能是 GBK 等其他编码），暂不支持读取"),
        )
        .param("rel", rel)
    })
}

pub fn file_revision(root: &Path, rel: &str) -> Result<String, CommandError> {
    use sha2::{Digest, Sha256};
    let bytes = read_file_bytes(root, rel, ATTACHMENT_MAX_BYTES)?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

pub fn read_text_snapshot(root: &Path, rel: &str) -> Result<(String, String), CommandError> {
    use sha2::{Digest, Sha256};
    let bytes = read_file_bytes(root, rel, ATTACHMENT_MAX_BYTES)?;
    let revision = format!("{:x}", Sha256::digest(&bytes));
    let content = String::from_utf8(bytes).map_err(|_| {
        CommandError::new(
            "fs_invalid_utf8",
            format!("文件 {rel} 不是合法 UTF-8 编码（可能是 GBK 等其他编码），暂不支持读取"),
        )
        .param("rel", rel)
    })?;
    Ok((content, revision))
}

/// Quick Open 显式外部目录的一层只读条目。没有 size/mtime/lazy/revision 消费者。
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct ExternalDirEntry {
    pub path: String,
    pub kind: FsEntryKind,
}

/// 只读列出一个绝对目录的直接子文件和子目录；不递归、不监听、不建索引、不写盘。
pub fn list_external_dir(path: &str) -> Result<Vec<ExternalDirEntry>, CommandError> {
    if path.is_empty() {
        return Err(CommandError::new("fs_path_invalid", "路径为空"));
    }
    let raw = Path::new(path);
    if !raw.is_absolute() {
        return Err(
            CommandError::new("fs_path_invalid", format!("只允许绝对路径：{path}"))
                .param("path", path),
        );
    }
    if raw.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(
            CommandError::new("fs_path_invalid", format!("路径不允许包含 ..：{path}"))
                .param("path", path),
        );
    }
    let canon = raw.canonicalize().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            CommandError::new("fs_not_found", format!("目录不存在：{path}")).param("rel", path)
        } else {
            CommandError::new("fs_read_failed", format!("无法读取 {path}：{e}"))
                .param("rel", path)
                .param("reason", e.to_string())
        }
    })?;
    let meta = std::fs::metadata(&canon).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {path}：{e}"))
            .param("rel", path)
            .param("reason", e.to_string())
    })?;
    if !meta.is_dir() {
        return Err(CommandError::new(
            "fs_path_invalid",
            format!("{path} 不是目录"),
        ));
    }
    let rd = std::fs::read_dir(&canon).map_err(|e| {
        CommandError::new("fs_scan_failed", format!("无法读取目录 {path}：{e}"))
            .param("rel", path)
            .param("reason", e.to_string())
    })?;
    let mut entries = Vec::new();
    for item in rd {
        let item = item.map_err(|e| {
            CommandError::new(
                "fs_scan_failed",
                format!("无法读取目录 {path} 下的条目：{e}"),
            )
            .param("rel", path)
            .param("reason", e.to_string())
        })?;
        let name = item.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        let Ok(meta) = std::fs::metadata(item.path()) else {
            continue;
        };
        let kind = if meta.is_dir() {
            FsEntryKind::Dir
        } else if meta.is_file() {
            FsEntryKind::File
        } else {
            continue;
        };
        entries.push(ExternalDirEntry {
            path: canon.join(name).to_string_lossy().into_owned(),
            kind,
        });
    }
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

/// vault 外文本文件的读取结果：**规范化后的绝对路径** + 内容。
///
/// `path` 是 [`read_external_text`] 内部 `canonicalize` 的产物（跟随符号链接，macOS 上
/// `/tmp` → `/private/tmp`）。装配层把它作为「这个会话实际是哪个文件」的规范身份，供
/// 已注册 vault 的归属解析与跨别名去重使用；`session.path` 仍保留用户输入的原样绝对路径
///（标签提示 / 原键查找 / 行号跳转按它），两者不得合并成一份。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExternalText {
    pub path: String,
    pub content: String,
}

/// vault **外**文本文件的只读读取（change quick-open-file-oct23 的 `fs-io` ADDED
/// 「vault 外只读读取通道」；消费方只有 `quick-open` 的 vault 外只读会话）。
///
/// 它是本模块**唯一**一条接受 vault 外路径的读取入口，因此边界逐条写死在这里、不依赖调用方
/// 自觉（[`resolve_in_vault`] 的任何约束都**不放宽**，vault 内文件仍走上面那几条）：
///
/// 1. 入参必须是**绝对路径**；相对路径、裸文件名、含 `..` 段的路径一律拒绝（绝对路径下 `..`
///    本无逃逸含义，这里按「不认」处理——与 `is_well_formed_vault_path` 同一口径，形状明确
///    比语义完备更重要）；
/// 2. 归一化**跟随符号链接**（`canonicalize`）：`/tmp` 本身就是符号链接，拒绝符号链接会把最
///    常见的临时路径一起拒掉；
/// 3. 归一化后必须是**常规文件**（目录 / 设备 / 不存在的路径各给人话错误）；
/// 4. 大小上限复用 [`ATTACHMENT_MAX_BYTES`]（与 vault 内文本读取**同一个常量**，MUST NOT
///    新写一个数）——超限在分配内存之前判；
/// 5. UTF-8 解码失败返回与 vault 内读取**同一组**错误码（`fs_invalid_utf8`），MUST NOT 发明
///    平行 code（错误码到文案的映射表只有 `src/copy-data.ts` 一份）。
///
/// 不提供目录列举、通配、递归与写入：本函数只回答「读出这一个文件」。不读写任何 vault 状态
/// （没有打开 vault 时同样可用——它不依赖 vault）。返回的 `path` 是第 2 条那次归一化的结果，
/// 调用方 MUST NOT 再从原入参重算一份（同一语义两处真源）。
pub fn read_external_text(path: &str) -> Result<ExternalText, CommandError> {
    if path.is_empty() {
        return Err(CommandError::new("fs_path_invalid", "路径为空"));
    }
    let raw = Path::new(path);
    if !raw.is_absolute() {
        return Err(
            CommandError::new("fs_path_invalid", format!("只允许绝对路径：{path}"))
                .param("path", path),
        );
    }
    if raw.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(
            CommandError::new("fs_path_invalid", format!("路径不允许包含 ..：{path}"))
                .param("path", path),
        );
    }
    let canon = raw.canonicalize().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            CommandError::new("fs_not_found", format!("文件不存在：{path}")).param("rel", path)
        } else {
            CommandError::new("fs_read_failed", format!("无法读取 {path}：{e}"))
                .param("rel", path)
                .param("reason", e.to_string())
        }
    })?;
    let meta = std::fs::metadata(&canon).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {path}：{e}"))
            .param("rel", path)
            .param("reason", e.to_string())
    })?;
    if !meta.is_file() {
        return Err(
            CommandError::new("fs_not_a_file", format!("{path} 不是文件（可能是目录）"))
                .param("rel", path),
        );
    }
    if meta.len() > ATTACHMENT_MAX_BYTES {
        return Err(CommandError::new(
            "fs_too_large",
            format!(
                "文件 {path} 大小 {}MB，超过 {}MB 上限，已拒绝读取",
                meta.len() / (1024 * 1024),
                ATTACHMENT_MAX_BYTES / (1024 * 1024)
            ),
        )
        .param("rel", path)
        .param("mb", meta.len() / (1024 * 1024))
        .param("limit", ATTACHMENT_MAX_BYTES / (1024 * 1024)));
    }
    let bytes = std::fs::read(&canon).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {path}：{e}"))
            .param("rel", path)
            .param("reason", e.to_string())
    })?;
    let content = String::from_utf8(bytes).map_err(|_| {
        CommandError::new(
            "fs_invalid_utf8",
            format!("文件 {path} 不是合法 UTF-8 编码（可能是 GBK 等其他编码），暂不支持读取"),
        )
        .param("rel", path)
    })?;
    Ok(ExternalText {
        path: canon.to_string_lossy().into_owned(),
        content,
    })
}

/// `document_save` 拒绝保存的扩展名（image / binary 两类，升序）。
///
/// **事实源是前端的 `src/preview/attachments.ts` 注册表**（image MIME 键 + 二进制扩展名
/// 两张表），本表是 Rust 侧的第二份——为的是「前端 bug 不得把内存内容写进图片/二进制路径」
/// 这条后端防线（M130 起有，editable-non-md-files 把 md 白名单换成这张拒绝清单）。
/// 两侧逐项对账的机器检查在 `tests/unit/registry-drift.test.ts`：它读本文件、解析本表、
/// 与注册表求差集，任一侧漂移即红（REVIEW.md 「同一语义两处真源」条——同一语义两处真源、改动只落一处）。
/// 改本表之前先改注册表。
const SAVE_REJECTED_EXTENSIONS: [&str; 47] = [
    "7z", "app", "avi", "avif", "bmp", "class", "db", "dll", "dmg", "doc", "docx", "dylib", "exe",
    "fig", "flac", "gif", "gz", "heic", "icns", "ico", "jar", "jpeg", "jpg", "mkv", "mov", "mp3",
    "mp4", "otf", "pdf", "png", "ppt", "pptx", "rar", "sketch", "so", "sqlite", "svg", "tar",
    "ttf", "wasm", "wav", "webp", "woff", "woff2", "xls", "xlsx", "zip",
];

/// 路径的扩展名（小写、不含点）；basename 无点（`LICENSE`/`Makefile`）返回空串——与
/// `src/preview/attachments.ts` 的 `extensionOf` 同口径（只按 basename 里最后一个点切分，
/// dotfile `.gitignore` 因此得到 `gitignore`）。
fn extension_of(rel: &str) -> String {
    let base = rel.rsplit('/').next().unwrap_or(rel);
    match base.rfind('.') {
        Some(dot) => base[dot + 1..].to_ascii_lowercase(),
        None => String::new(),
    }
}

/// 原子替换写入的**终态**（[`write_bytes_atomic`] 的返回）。
#[derive(Debug)]
pub(crate) enum AtomicWriteOutcome {
    /// tmp 写完并 rename 到位（替换语义：目标已有内容时被原子替换）。
    Written,
    /// [`RenameGuard::RejectExisting`] 且目标在 rename 前已存在——tmp 已清理，**未覆盖任何
    /// 内容**，调用方按「已存在」收敛（内容寻址写入的竞态去重路径）。
    TargetExists,
}

/// 原子替换写入的**失败阶段**。写核心不持有错误码族（文档 / 附件各有自己的 envelope），
/// 只把阶段与底层错误交回调用方渲染（REVIEW.md 「同一语义两处真源」条：写纪律一处实现、错误文案各自持有）。
#[derive(Debug)]
enum AtomicWriteError {
    /// 目标没有父目录（只可能来自把文件系统根当目标这种非法入参）。
    InvalidTarget,
    CreateTemp(std::io::Error),
    Write(std::io::Error),
    Sync(std::io::Error),
    Rename(std::io::Error),
    /// [`RenameGuard::ExpectSnapshot`] 在 rename 前重取的 stat 与快照不一致：目标在
    /// 「CAS 校验通过」到「rename」之间被外部改写。tmp 已清理、**未覆盖任何内容**，
    /// 调用方按冲突收敛（M470）。
    TargetChanged,
}

/// 目标文件在某一刻的身份五元组 `(dev, ino, mtime, size, mode)`（M470）。
///
/// 用来把「CAS 校验通过」与「rename 落地」之间那段窗口收窄到两次系统调用之间：rename 前
/// 重取一次快照，与 CAS 时的快照不一致即放弃覆盖。五个字段缺一不可——`dev`/`ino` 抓
/// 「换了一个文件」（外部编辑器常见的 rename-into-place 会换 inode），`mtime`/`size` 抓
/// 「同一个文件被就地改写」（同 inode），`mode` 抓「内容 / inode 全不变的外部 `chmod`」；
/// 任取其一都会漏掉另一类改写。
///
/// `mode` 同时是权限保真的来源：`ExpectSnapshot` 的写路径在 rename 前按它给 tmp 设权限，
/// 既有文档的 permission bits 因此不被 tmp 的 umask 默认值顶掉。设完必须回读确认——
/// 平台可能「fchmod 返回成功但静默清掉特殊位」（macOS 上 group 不匹配时的 setgid），
/// 回读不符即按写入失败收敛、不 rename。**只覆盖 permission bits**（`st_mode & 0o7777`），
/// ACL / xattr / owner 不在本快照与写路径的承诺范围内。
///
/// mtime 取 [`SystemTime`]（macOS 上 APFS 给到纳秒），不用 `mtime_ms` 的毫秒口径——毫秒会
/// 把「同一毫秒内的两次改写」判成未变。
#[derive(Debug, Clone, PartialEq, Eq)]
struct FileStatSnapshot {
    dev: u64,
    ino: u64,
    mtime: Option<SystemTime>,
    size: u64,
    /// `st_mode & 0o7777`：只留 permission bits，不含文件类型位。
    mode: u32,
}

/// 取目标文件的 [`FileStatSnapshot`]（跟随符号链接：`target` 已经过 [`resolve_in_vault`]）。
fn stat_snapshot(target: &Path) -> std::io::Result<FileStatSnapshot> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::metadata(target)?;
    Ok(FileStatSnapshot {
        dev: meta.dev(),
        ino: meta.ino(),
        mtime: meta.modified().ok(),
        size: meta.len(),
        mode: meta.mode() & 0o7777,
    })
}

/// rename 之前的前置守卫（三选一、互斥）：决定「tmp 写完 + `sync_all` 之后，rename 到底
/// 该不该发生」。各调用方自己的「检查 → 替换」窗口因此统一压到同一段代码里。
enum RenameGuard<'a> {
    /// 无条件替换（调用方已完成自己的检查）。
    Replace,
    /// 目标已存在即不覆盖（内容寻址写入的竞态去重，见 [`write_attachment_atomic`]）。
    RejectExisting,
    /// CAS 收窄（M470）：rename 前重取 [`FileStatSnapshot`] 与快照比对，不一致即放弃 rename，
    /// 返回 [`AtomicWriteError::TargetChanged`]。覆盖窗口只剩「取快照」与「rename」两次系统
    /// 调用之间的距离（微秒级）——零窗口需要平台的原子排他改名（`renameatx_np` 的 swap），
    /// 本批不做。
    ///
    /// 同时是权限保真的唯一入口：tmp 在 `sync_all` 前按快照的 `mode` 设权限并回读确认
    /// （既有文本文档的 permission bits 不因替换丢失，平台静默清特殊位则失败）；另外两个
    /// 守卫不继承任何权限。
    ExpectSnapshot(&'a FileStatSnapshot),
}

/// **全仓唯一的原子替换写核心**：同目录 `.lumir-` 临时文件 + `sync_all` + 原子 rename。
/// 三个写入方共用这一份——`document_save` / [`fs_patch_file`]（文本）与
/// [`write_attachment`]（二进制附件）——「整文件保存 / 局部 patch / 贴图落盘走同一套写纪律」
/// 因此是结构性的，不是巧合（REVIEW.md 「同一语义两处真源」条）。五条纪律：
/// - **`.lumir-` 标记**：tmp 名形如 `.{name}.lumir-{pid}-{seq}-{rand}`，命中忽略集
///   （[`LUMIR_TMP_PATTERNS`]），因此写入过程不在文件树 / watch 流里留下临时条目
///   （`fs-io` spec 的「局部 patch 写入」把这层口径称作写盘方的自身标记）；
/// - **tmp 名进程内唯一（M599）**：本函数是**任意文件的并发写者**（前端 `document_save`
///   与 harness `fs_patch_file` 会撞同一文档，贴图落盘同理），因此只把名字唯一化、不做
///   全局串行——与 config.json「单文件单写者、进程内串行」的语义不同（见
///   `config::write_json_atomic`），串行化这里会把无关文件的写入拖成一条队列。旧实现固定
///   用 `.{name}.lumir-{pid}`：同进程两个线程撞名后，撞名分支 `remove_file` 删掉的是**对方
///   在途的 tmp**，随后 rename 可能把对方写了一半的内容顶成正式文件（低频但不可逆）；
/// - **撞名重试、不删残留**：名字已含 pid + 进程内序号 + 随机段，活着的写者互不共用路径；
///   `create_new` 仍撞上同名文件只可能是**崩溃残留**（上次进程已死，pid 被系统回收、随机段
///   又恰好相同）。此时换一个新名字重试，MUST NOT 删除它——它不是本次写的半成品，删掉可能
///   误删他人在途写入；残留交给枚举路径的超龄 ghost 清扫（[`GHOST_TMP_MAX_AGE`]）。连续
///   16 个名字都撞上才是真错误；
/// - **权限保真**（[`RenameGuard::ExpectSnapshot`] 专属）：tmp 的权限由 umask 决定，直接
///   rename 会把既有文档的 permission bits 顶掉（0755 脚本存成 0644）。因此 `write_all`
///   之后、`sync_all` 之前按快照的 `mode` 给 tmp 设权限，并 **`fstat` 回读确认**——
///   `fchmod` 可能返回成功却静默清掉特殊位（macOS 上 group 不匹配时的 setgid），只认回读
///   结果；读不到或不符即清理 tmp、按写入失败收敛（MUST NOT 带着错误权限 rename）。只覆盖
///   permission bits，ACL / xattr 不承诺；
///   [`RenameGuard::Replace`] / [`RenameGuard::RejectExisting`]（新建文档 / 附件）**不继承**
///   任何权限——新文件的默认权限仍归 umask；
/// - **失败即清理 tmp**，不留半截目标文件。
///
/// `guard` 决定 rename 之前的那一刻是否放行（见 [`RenameGuard`]）：每个前置守卫都在
/// **tmp 写完 + `sync_all` 之后**才执行，它与 rename 之间没有可被外部写入插空的重活——这是
/// 「收窄覆盖窗口」的关键。守卫不放行时一律先清理 tmp 再交回调用方（[`RenameGuard::RejectExisting`]
/// 走 [`AtomicWriteOutcome::TargetExists`]，[`RenameGuard::ExpectSnapshot`] 走
/// [`AtomicWriteError::TargetChanged`]），MUST NOT 覆盖。`std::fs::rename` 的 POSIX 语义是
/// **原子替换**，零窗口需要平台的原子排他改名，本批不做（与 [`rename_entry`] /
/// [`fs_move_entry`] 同一取舍，别在别处读成更强的保证）。
/// 进程内 tmp 序号（M599）：与 pid、随机段一起保证并发写者各拿一条独立 tmp 路径。
/// `write_bytes_atomic` 服务任意文件的并发写者，全局串行会把无关文件的写入也拖成一条队列，
/// 因此这里只做「名字唯一」，不引入锁。
static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// **进程内 CAS 写锁**（change fix-concurrent-write-safety-dec23）。
///
/// 探针实测（`.local/probes/cross-vault-dec23/out/p1b.txt`，2026-12-23）：写核心的 CAS 是
/// 「读字节 → 比 hash → 写 tmp → `sync_all` → rename 前重取 stat」，rename 前的 stat 守卫只**收窄**
/// 窗口、不提供互斥。两个进程内写者以同一基准在同一窗口起跑时，1000 轮里 89 轮两边都返回 ok，
/// 后写者静默覆盖先写者（落盘内容始终完整，被覆盖的写入没有任何冲突信号）。
///
/// 这把锁把「读当前字节 → 比对 → 落盘」的**整段**串行化：同进程内第二个写者必然看到第一个写者
/// 造成的变化，拿到 `document_conflict`（或 `fs_already_exists`），不再静默覆盖。持有范围是
/// [`save_document`] / [`fs_patch_file`] / [`rename_entry`] / [`fs_move_entry`] 四条「读-比-写」
/// 路径的整个函数体（含落盘后回读 revision 那一步，保证返回值描述的是自己这次写入）。
///
/// 边界与取舍：
/// - **不覆盖跨进程**（两个 Lumir 实例）：锁是进程内的，跨实例仍只有 rename 前的 stat 守卫，
///   窗口收窄到微秒级但不为零——本批不做平台原子排他改名；
/// - **无关文件的写入也被串行**（一把全局锁）：文档保存 / patch 是低频动作，代价可接受；
///   `write_bytes_atomic` 本身**不取锁**（附件内容寻址写入靠 `RejectExisting` 守卫去重，
///   没有「后写者覆盖先写者」的丢失面），因此既有的并发写测试语义不变；
/// - 锁不可重入：持锁路径上 MUST NOT 再调用同样取锁的函数（`write_document_atomic` 与
///   `write_bytes_atomic` 都不取锁，四条路径之间也不互相调用）。
static CAS_WRITE_LOCK: Mutex<()> = Mutex::new(());

/// 取 [`CAS_WRITE_LOCK`]（锁中毒视为可用：一次 panic 不该让后续所有写入死锁）。
fn cas_write_guard() -> std::sync::MutexGuard<'static, ()> {
    CAS_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// 新建本次写入独占的 tmp 文件，返回 `(路径, 已打开的句柄)`。
///
/// 名字形如 `.{name}.lumir-{pid}-{seq}-{rand}`：同进程由序号分开，多实例由 pid 分开，
/// 随机段把「pid 回收后撞上崩溃残留」的概率压到可忽略。撞名（只可能是崩溃残留）换名重试、
/// 不删残留——语义见 [`write_bytes_atomic`] 的「撞名重试、不删残留」条。
fn create_tmp_file(parent: &Path, name: &str) -> std::io::Result<(PathBuf, std::fs::File)> {
    for _ in 0..16 {
        let tmp = parent.join(format!(
            ".{name}.lumir-{}-{}-{:016x}",
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::Relaxed),
            rand::random::<u64>(),
        ));
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
        {
            Ok(file) => return Ok((tmp, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "连续 16 次生成的临时文件名都撞上了残留文件",
    ))
}

/// 给已打开的 tmp 设置 permission bits 并**回读确认**（[`RenameGuard::ExpectSnapshot`] 的
/// 权限保真段专用）。
///
/// `fchmod` 的返回值不足以证明权限真的设上了：macOS 上非特权进程对「group 不在调用者组
/// 列表」的 tmp 调 `fchmod(0o2745)` 会**返回成功但静默清掉 setgid**（实际 0745）。只看
/// 返回值就会把「没保住」报成保存成功，rename 之后目标的可执行 / setgid 语义就丢了。
/// 因此设完必须 `fstat` 回读比对；读不到或值不符都算失败，调用方据此清理 tmp、MUST NOT
/// rename。只比对 `st_mode & 0o7777`（permission bits），不承诺 ACL / xattr。
fn set_permissions_exact(file: &std::fs::File, mode: u32) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    file.set_permissions(std::fs::Permissions::from_mode(mode))?;
    let actual = file.metadata()?.permissions().mode() & 0o7777;
    if actual != mode {
        return Err(std::io::Error::other(format!(
            "无法精确设置文件权限（期望 {mode:#o}，实际 {actual:#o}）"
        )));
    }
    Ok(())
}

fn write_bytes_atomic(
    target: &Path,
    bytes: &[u8],
    guard: RenameGuard<'_>,
) -> Result<AtomicWriteOutcome, AtomicWriteError> {
    let parent = target.parent().ok_or(AtomicWriteError::InvalidTarget)?;
    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document");
    let (tmp, mut file) = create_tmp_file(parent, name).map_err(AtomicWriteError::CreateTemp)?;
    use std::io::Write;
    if let Err(e) = file.write_all(bytes) {
        let _ = std::fs::remove_file(&tmp);
        return Err(AtomicWriteError::Write(e));
    }
    // 权限保真（见纪律第 4 条）：只有既有文本文档的写路径（ExpectSnapshot）继承 mode。
    // 放在 write_all 之后、sync_all 之前——sync 落的是含权限在内的文件元数据。
    // `set_permissions_exact` 会回读确认特殊位没有被平台静默清掉，失败一律不 rename。
    if let RenameGuard::ExpectSnapshot(expected) = &guard {
        if let Err(e) = set_permissions_exact(&file, expected.mode) {
            let _ = std::fs::remove_file(&tmp);
            return Err(AtomicWriteError::Write(e));
        }
    }
    if let Err(e) = file.sync_all() {
        let _ = std::fs::remove_file(&tmp);
        return Err(AtomicWriteError::Sync(e));
    }
    match guard {
        RenameGuard::Replace => {}
        RenameGuard::RejectExisting => {
            if std::fs::symlink_metadata(target).is_ok() {
                let _ = std::fs::remove_file(&tmp);
                return Ok(AtomicWriteOutcome::TargetExists);
            }
        }
        RenameGuard::ExpectSnapshot(expected) => {
            // 重取目标 stat 与快照比对：这是「CAS 校验」与「rename」之间唯一一次触碰目标的
            // 系统调用，覆盖窗口只剩它与 rename 之间的距离（微秒级）。取不到（目标在窗口内
            // 消失）同样判为已变更——宁可报冲突，也不在目标已被移走 / 换掉时把 tmp 顶上去。
            if !stat_snapshot(target).is_ok_and(|now| now == *expected) {
                let _ = std::fs::remove_file(&tmp);
                return Err(AtomicWriteError::TargetChanged);
            }
        }
    }
    if let Err(e) = std::fs::rename(&tmp, target) {
        let _ = std::fs::remove_file(&tmp);
        return Err(AtomicWriteError::Rename(e));
    }
    Ok(AtomicWriteOutcome::Written)
}

/// 文档落盘的薄壳：字节核心的错误阶段映射到 `document_write_*` 两个 code（文案逐字沿用，
/// 本批的重构不改变任何上屏字符串）。
///
/// `expected` 是 CAS 收窄用的 [`FileStatSnapshot`]（M470）：`Some` 时 rename 前重取目标
/// stat 比对，不符即按 `document_conflict` 收敛（与 CAS 校验同一错误码、同一句人话），
/// 并按快照的 `mode` 继承既有文档的 permission bits；`None` 走无条件替换（新文件权限归
/// umask，不继承任何 mode）。
fn write_document_atomic(
    target: &Path,
    content: &str,
    expected: Option<&FileStatSnapshot>,
) -> Result<(), CommandError> {
    let guard = match expected {
        Some(snapshot) => RenameGuard::ExpectSnapshot(snapshot),
        None => RenameGuard::Replace,
    };
    write_bytes_atomic(target, content.as_bytes(), guard)
        .map(|_| ())
        .map_err(|e| match e {
            AtomicWriteError::InvalidTarget => CommandError::new("fs_path_invalid", "目标目录无效"),
            AtomicWriteError::CreateTemp(e) => {
                CommandError::new("document_write_failed", format!("无法创建临时文件：{e}"))
            }
            AtomicWriteError::Write(e) => {
                CommandError::new("document_write_failed", format!("无法写入文档：{e}"))
            }
            AtomicWriteError::Sync(e) => {
                CommandError::new("document_write_unknown", format!("文档写入结果未知：{e}"))
            }
            AtomicWriteError::Rename(e) => {
                CommandError::new("document_write_unknown", format!("文档替换结果未知：{e}"))
            }
            // 收窄后的新失败面：目标在 CAS 与 rename 之间被外部改写 ⇒ 复用既有冲突语义
            // 收敛（M470 只新增触发时机，不新增错误码 / 文案）。
            AtomicWriteError::TargetChanged => {
                CommandError::new("document_conflict", "文件已被外部修改，请先协调冲突")
            }
        })
}

/// 保存 vault 内文本文档：原子替换 + revision CAS。
///
/// 可保存面（editable-non-md-files，裁决 D1/D3）= 注册表全部文本类：`.md`/`.markdown`、
/// 已知代码扩展、未收录扩展、dotfile 与 basename 无点的文件——即除 image/binary 之外的一切。
/// 守卫从 md 白名单翻转为**拒绝清单**（[`SAVE_REJECTED_EXTENSIONS`]）：image/binary 类扩展名
/// 返回 `fs_read_only`，MUST NOT 写入任何字节。（原函数名 `save_markdown` 随语义放宽改为
/// `save_document`；command 名 `document_save` 本来就叫 document，前端 IPC 零改动。）
///
/// 落盘走 [`write_document_atomic`]——**局部 patch 走的是同一个函数**，两者的写纪律
/// （`.lumir-` 标记 / ghost 重试 / 原子替换）因此逐条同源。
///
/// **CAS 窗口收窄**（M470）：CAS 校验（`file_revision`）与 rename 之间原本隔着建 tmp /
/// 写内容 / `sync_all` 一段毫秒级窗口，窗口内的外部改写会被 rename 静默覆盖。现取一份
/// [`FileStatSnapshot`] 交给写核心，在 rename 前重取比对，不符即走既有 `document_conflict`
/// 路径。快照取在**读内容之前**——快照若晚于被校验的字节，就会出现「revision 描述旧字节、
/// 快照描述新文件」的错配，rename 前的比对反而会放行一次覆盖。
///
/// **权限保真**：同一份快照的 `mode` 在 tmp 落盘时被继承，既有文档的 Unix permission bits
/// 因此不因原子替换丢失（0755 脚本保存后仍是 0755）。设完回读确认；平台无法精确保留
/// （如 macOS 对 group 不匹配的 tmp 静默清掉 setgid）即按写入失败收敛、**不覆盖目标**。
/// 只覆盖 permission bits，ACL / xattr 不在承诺范围内；新建文件（[`vault_create_file`]
/// 等）仍按 umask 取默认权限。
pub fn save_document(
    root: &Path,
    rel: &str,
    expected_revision: &str,
    content: &str,
) -> Result<String, CommandError> {
    if SAVE_REJECTED_EXTENSIONS.contains(&extension_of(rel).as_str()) {
        return Err(CommandError::new(
            "fs_read_only",
            "不支持保存该文件类型（图片 / 二进制文件）",
        ));
    }
    // 进程内 CAS 写锁：取快照 → 读 revision → 比对 → 落盘 → 回读 revision 整段串行（见
    // [`CAS_WRITE_LOCK`]）。同进程内第二个写者因此必然看到第一个写者造成的变化并拿到
    // `document_conflict`，不再静默覆盖。
    let _cas = cas_write_guard();
    let target = resolve_in_vault(root, rel)?;
    // 快照先于读内容（见函数文档）：它描述的是「被校验的那份字节所在的那一代文件」。
    let snapshot = stat_snapshot(&target).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {rel}：{e}"))
            .param("rel", rel)
            .param("reason", e.to_string())
    })?;
    let actual = file_revision(root, rel)?;
    if actual != expected_revision {
        return Err(CommandError::new(
            "document_conflict",
            "文件已被外部修改，请先协调冲突",
        ));
    }
    write_document_atomic(&target, content, Some(&snapshot))?;
    file_revision(root, rel).map_err(|e| {
        CommandError::new(
            "document_write_unknown",
            format!("文档替换后无法确认结果：{}", e.message),
        )
    })
}

/// 一次局部编辑（`fs_patch_file` 的输入单元，change add-harness-probe §7）：
/// 把 `old_string` 换成一处的 `new_string`。字段名与 harness 工具 `vault_patch` 的 JSON 形状
/// 一致（`{"old_string": …, "new_string": …}`），运行时（M302）可直接反序列化。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PatchEdit {
    pub old_string: String,
    pub new_string: String,
}

/// **唯一**能改写既有文档的能力（change add-harness-probe §7，ADR 0003 §3 在 agent 写入侧的
/// 延伸）：对 vault 内既有文本文件应用一组编辑。
///
/// 不变量（逐条都有单测）：
/// 1. **唯一命中**：每个 `old_string` 在**应用它的那一刻**的文本里必须恰好命中一次——0 次
///    返回 `patch_not_found`，多次返回 `patch_not_unique`，错误里带命中次数与编辑序号（回送
///    模型即可据此重试）。整组编辑因此是全有或全无：失败时文件逐字节不变。
///    编辑**按数组顺序逐个应用**（后一条看得到前一条的结果）——顺序语义是确定性的，也是
///    unified diff 预览（M302）能对齐的前提。
/// 2. **逐字节不变**：只替换命中的那一段，其余字节原样保留（替换在解码后的 `String` 上做，
///    写回是同一份 `String` 的编码——合法 UTF-8 输入下逐字节等价）。
/// 3. **CAS**：调用方持有的 `expected_revision`（SHA-256）与当前文件不一致即 `document_conflict`
///    ——与 [`save_document`] 完全同一套口径（同一份 `file_revision` / 同一句人话）。
/// 4. **写纪律**：落盘走 [`write_document_atomic`]（与保存同一个函数）：`.lumir-` 临时文件 +
///    原子 rename，临时文件命中忽略集 ⇒ 不在文件树 / watch 流里冒出自家的临时条目。
///    被 patch 文件的**打开中会话经既有 watch → 会话刷新通路同步**（`fs:entry_changed` 的
///    外部变更分流，`src/save-controller.ts`）——本函数 MUST NOT 绕过那条通路去「静默改盘」：
///    它只负责把磁盘改对，编辑器同步交给既有链路。
/// 5. **类型守卫**：image/binary 扩展名拒绝（`fs_read_only`，沿用 [`save_document`] 的
///    [`SAVE_REJECTED_EXTENSIONS`] 口径），判定先于任何 IO。
/// 6. **`hidden` 档拒绝**：目标路径（含任一祖先段）命中 `hidden` 档即 `fs_name_invalid`，判定
///    在 resolve 之后、读内容之前（[`IgnorePolicy::validate_not_hidden`]）。这类条目在树里没有
///    行，改写等于静默改动用户看不见的东西；finding 20261023 的 `.git/config` + 只读 git 就是
///    绕这一条走成了零批准执行链。`.git` 被配置成可见后即普通文件（判定随策略，无名字级特判）。
///
/// **CAS 窗口收窄**（M545，与 [`save_document`] 同形态）：CAS 校验通过的字节与 rename 之间
/// 原本隔着建 tmp / 写内容 / `sync_all` 的毫秒级窗口，窗口内的外部改写（尤其是编辑器常见的
/// rename-into-place 换 inode）会被 rename 静默覆盖，且随后返回的 revision 描述的是覆盖后的
/// 文件，调用方拿不到任何冲突信号。现把读内容**之前**取的 [`FileStatSnapshot`] 交给写核心，
/// rename 前重取比对，不符即走既有 `document_conflict`（错误码与文案都不新增）。快照先于读
/// 内容：快照若晚于被校验的字节，就会出现「revision 描述旧字节、快照描述新文件」的错配，
/// rename 前的比对反而会放行一次覆盖。同一份快照的 `mode` 也用于继承既有文件的 permission
/// bits：设完回读确认，平台无法精确保留即按写入失败收敛、不覆盖目标（只覆盖 permission
/// bits，ACL / xattr 不承诺）。
///
/// 空 `edits`、空 `old_string` 返回 `patch_invalid`（空串没有唯一命中语义，不能滑成「插入」）。
pub fn fs_patch_file(
    root: &Path,
    policy: &IgnorePolicy,
    rel: &str,
    edits: &[PatchEdit],
    expected_revision: &str,
) -> Result<String, CommandError> {
    if SAVE_REJECTED_EXTENSIONS.contains(&extension_of(rel).as_str()) {
        return Err(CommandError::new(
            "fs_read_only",
            "不支持修改该文件类型（图片 / 二进制文件）",
        ));
    }
    if edits.is_empty() {
        return Err(
            CommandError::new("patch_invalid", "edits 为空，没有可应用的编辑").param("rel", rel),
        );
    }
    // 进程内 CAS 写锁：取快照 → 读字节 → 比 hash → 应用编辑 → 落盘 → 回读 revision 整段串行
    // （见 [`CAS_WRITE_LOCK`]）。
    let _cas = cas_write_guard();
    let target = resolve_in_vault(root, rel)?;
    policy.validate_not_hidden(rel, &target)?;
    // 快照先于读内容（见函数文档的 CAS 窗口收窄节）：它描述的是「被校验的那份字节所在的那
    // 一代文件」，交给写核心在 rename 前重取比对。
    let snapshot = stat_snapshot(&target).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法读取 {rel}：{e}"))
            .param("rel", rel)
            .param("reason", e.to_string())
    })?;
    let bytes = read_file_bytes(root, rel, ATTACHMENT_MAX_BYTES)?;
    let actual = {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(&bytes))
    };
    if actual != expected_revision {
        return Err(
            CommandError::new("document_conflict", "文件已被外部修改，请先协调冲突")
                .param("rel", rel),
        );
    }
    let mut content = String::from_utf8(bytes).map_err(|_| {
        CommandError::new(
            "fs_invalid_utf8",
            format!("文件 {rel} 不是合法 UTF-8 编码（可能是 GBK 等其他编码），暂不支持修改"),
        )
        .param("rel", rel)
    })?;

    for (index, edit) in edits.iter().enumerate() {
        if edit.old_string.is_empty() {
            return Err(CommandError::new(
                "patch_invalid",
                format!("第 {} 处编辑的 old_string 为空串", index + 1),
            )
            .param("rel", rel)
            .param("index", index + 1));
        }
        let hits: Vec<usize> = content
            .match_indices(edit.old_string.as_str())
            .map(|(start, _)| start)
            .collect();
        match hits.as_slice() {
            [start] => {
                content.replace_range(*start..*start + edit.old_string.len(), &edit.new_string);
            }
            [] => {
                return Err(CommandError::new(
                    "patch_not_found",
                    format!(
                        "第 {} 处编辑的 old_string 在 {rel} 中命中 0 次（要求恰好 1 次），已拒绝整组编辑",
                        index + 1
                    ),
                )
                .param("rel", rel)
                .param("index", index + 1)
                .param("count", 0));
            }
            _ => {
                let count = hits.len();
                return Err(CommandError::new(
                    "patch_not_unique",
                    format!(
                        "第 {} 处编辑的 old_string 在 {rel} 中命中 {count} 次（要求恰好 1 次），已拒绝整组编辑",
                        index + 1
                    ),
                )
                .param("rel", rel)
                .param("index", index + 1)
                .param("count", count));
            }
        }
    }

    // 与 `save_document` 同形态的 CAS 窗口收窄（M545）：把读内容前取的快照交给写核心，rename
    // 前的守卫据此比对，窗口内的外部改写走既有 `document_conflict`，不再被静默覆盖。
    write_document_atomic(&target, &content, Some(&snapshot))?;
    file_revision(root, rel).map_err(|e| {
        CommandError::new(
            "document_write_unknown",
            format!("文档替换后无法确认结果：{}", e.message),
        )
    })
}

/// `mkdir -p` 语义的父目录补建（**唯一一份**，`vault_create_file` 专用；`create_file_entry` /
/// 树界面的新建仍要求父目录已存在——那条路径的父目录来自用户选中的目录，够不到这里）。
///
/// 两趟：先**逐段校验**（父路径整体是绝对路径、`..` 逃逸、内置忽略名），全部合法才开始建——
/// 校验失败的输入不留下半截目录（先建后校验会把 `keep/.git/x.md` 里的 `keep` 建出来再报错）。
/// 绝对路径这一条不能省：`rel` 为 `/abs/new.md` 时 `parent_rel` 是 `/abs`，`split('/')` 会把开头
/// 的空段滤掉、只剩 `abs` 一个「合法」段，于是先建出 `root/abs/` 才轮到 `resolve_new_in_vault`
/// 报 `fs_path_escape`——被拒请求在 vault 里留下一个可见空目录（M407 r1 P2-1 实证）。
/// 再逐段下探：已存在的段 canonicalize 后必须在 vault 内（挡住符号链接逃逸），缺的段用
/// `create_dir` 建出。
///
/// 段名按**大小写不敏感**判 `hidden`（M656 r1 P1-1：macOS 上 `.GIT` 就是 `.git`）。symlink
/// 段本来就在这里被 `is_dir()` 拒（`symlink_metadata` 不跟随链接）⇒ 建进 symlink 指向的
/// hidden 目录没有入口，不需要额外的真身判定。
fn ensure_parent_dirs(
    root: &Path,
    policy: &IgnorePolicy,
    parent_rel: &str,
) -> Result<(), CommandError> {
    if Path::new(parent_rel).is_absolute() {
        return Err(CommandError::new(
            "fs_path_escape",
            format!("只允许 vault 内的相对路径：{parent_rel}"),
        )
        .param("rel", parent_rel));
    }
    let segments: Vec<&str> = parent_rel
        .split('/')
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect();
    for segment in &segments {
        if *segment == ".." {
            return Err(CommandError::new(
                "fs_path_escape",
                format!("路径不允许包含 ..：{parent_rel}"),
            )
            .param("rel", parent_rel));
        }
        if policy.hidden_hit_for_write(segment, false) {
            return Err(CommandError::new(
                "fs_name_invalid",
                format!("{segment} 在忽略集内，建在它里面的文件不会出现在文件树里"),
            )
            .param("rel", parent_rel));
        }
    }
    let root_canon = root.canonicalize().map_err(|e| {
        CommandError::new(
            "fs_root_invalid",
            format!("无法解析 vault 根 {}：{e}", root.display()),
        )
        .param("root", root.display())
        .param("reason", e.to_string())
    })?;
    let mut current = root_canon.clone();
    // 与 `current` 同步推进的 vault 相对路径——`fs_create_failed` 的 path 参数口径与
    // create_file_entry / create_dir_entry 的既有构造点一致（D184 的 {path}）。
    let mut current_rel = String::new();
    for segment in segments {
        let next = current.join(segment);
        current_rel = join_rel(&current_rel, segment);
        match std::fs::symlink_metadata(&next) {
            Ok(meta) => {
                let canon = next.canonicalize().map_err(|e| {
                    CommandError::new("fs_read_failed", format!("无法访问 {segment}：{e}"))
                        .param("rel", parent_rel)
                        .param("reason", e.to_string())
                })?;
                if !canon.starts_with(&root_canon) {
                    return Err(CommandError::new(
                        "fs_path_escape",
                        format!("路径指向 vault 之外（符号链接逃逸）：{parent_rel}"),
                    )
                    .param("rel", parent_rel));
                }
                if !meta.is_dir() {
                    return Err(CommandError::new(
                        "fs_path_invalid",
                        format!("{parent_rel} 里有同名文件、不是目录"),
                    )
                    .param("rel", parent_rel));
                }
                current = canon;
            }
            Err(_) => {
                std::fs::create_dir(&next).map_err(|e| {
                    CommandError::new("fs_create_failed", format!("无法新建目录 {segment}：{e}"))
                        .param("path", current_rel.clone())
                        .param("rel", parent_rel)
                        .param("reason", e.to_string())
                })?;
                // 新建段不可能含符号链接；canonicalize 一次让后续段基于真实路径下探。
                current = next.canonicalize().unwrap_or(next);
            }
        }
    }
    Ok(())
}

/// 新建文档（harness 的 `vault_create`，change add-harness-probe §7）：O_EXCL 语义——
/// 目标已存在即 `fs_already_exists`，MUST NOT 覆盖任何既有内容。
///
/// 与 [`create_file_entry`]（建空文件）的差别只有两点：内容由调用方给出；目标按**完整
/// vault 相对路径**给出（`notes/new.md` 的父段用同一套 [`resolve_new_in_vault`] 校验）。
///
/// **父目录自动补建（mkdir -p 语义）**：change add-harness-permission-modes 修订（Alex
/// 2026-10-09 裁决）——agent 的「新建文档」可以落在还不存在的目录下，父目录逐段建出。
/// 这条修订同时吸收了一个工具缺口：模型以前要建目录只能走 cli_run 的 `mkdir`（写命令逐个问），
/// 而 mkdir 的目标在 vault 内时还会被判为「vault 内写」重定向回来（`permissions.rs` 的
/// suggested_tool 把 mkdir 映射到 vault_create）；自动建父目录让那条回路自洽。
/// 补建前**每一段**都过校验：`..` 逃逸、符号链接逃逸、内置忽略名（`.git` / `node_modules` 等）
/// 一律拒绝——建出的子树若不在文件树里，用户既看不到也删不掉（静默丢失的温床）。
///
/// image/binary 扩展名与两个既有写入口同口径拒绝（`fs_read_only`）——文本工具创造出的
/// `.png` 只会得到文件树里一个打不开、渲染不了的条目。
pub fn vault_create_file(
    root: &Path,
    policy: &IgnorePolicy,
    rel: &str,
    content: &str,
) -> Result<String, CommandError> {
    if SAVE_REJECTED_EXTENSIONS.contains(&extension_of(rel).as_str()) {
        return Err(CommandError::new(
            "fs_read_only",
            "不支持新建该文件类型（图片 / 二进制文件）",
        ));
    }
    let name = match rel.rsplit('/').next() {
        Some(name) if !name.is_empty() => name,
        _ => {
            return Err(
                CommandError::new("fs_path_invalid", format!("目标路径无效：{rel}"))
                    .param("rel", rel),
            )
        }
    };
    let parent_rel = parent_rel_of(rel);
    ensure_parent_dirs(root, policy, parent_rel)?;
    let target = resolve_new_in_vault(root, policy, parent_rel, name)?;
    // O_EXCL：撞名由内核裁定（`resolve_new_in_vault` 的早失败只是人话提示，保证在这里）。
    let mut file = match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
    {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            return Err(
                CommandError::new("fs_already_exists", format!("已存在同名条目：{rel}"))
                    .param("path", rel),
            )
        }
        Err(e) => {
            return Err(
                CommandError::new("fs_create_failed", format!("无法新建 {rel}：{e}"))
                    .param("path", rel)
                    .param("reason", e.to_string()),
            )
        }
    };
    use std::io::Write;
    if let Err(e) = file.write_all(content.as_bytes()) {
        // 写失败不留半截新文件（新建路径没有「旧内容」可回退，只能删掉自己刚建的这一个）。
        let _ = std::fs::remove_file(&target);
        return Err(
            CommandError::new("fs_create_failed", format!("无法写入 {rel}：{e}"))
                .param("path", rel)
                .param("reason", e.to_string()),
        );
    }
    if let Err(e) = file.sync_all() {
        let _ = std::fs::remove_file(&target);
        return Err(
            CommandError::new("fs_create_failed", format!("无法写入 {rel}：{e}"))
                .param("path", rel)
                .param("reason", e.to_string()),
        );
    }
    Ok(rel.to_string())
}

/// 读二进制附件：返回 base64（裁决点 A：invoke + base64 形态）。
pub fn read_attachment(root: &Path, rel: &str) -> Result<String, CommandError> {
    let bytes = read_file_bytes(root, rel, ATTACHMENT_MAX_BYTES)?;
    Ok(base64_encode(&bytes))
}

/// 标准 base64（带 padding）。不引 base64 crate：tauri 传递依赖里虽有但不能直接用，
/// 手写编码器约 30 行，契合本仓低依赖取向（见 Cargo.toml 注释）。
pub fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(TABLE[(n >> 18) as usize & 63] as char);
        out.push(TABLE[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            TABLE[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// 标准 base64（带 padding）解码。与 [`base64_encode`] 同一取向：不引 base64 crate。
///
/// 输入面来自 webview 的 `FileReader.readAsDataURL`（标准字母表 + padding），因此只认标准表；
/// 换行与 `=` 容忍——粘贴载荷本身不含换行，容忍只为不把一次格式抖动变成假失败。
///
/// `pub(crate)`：harness 贴图链路（`harness::attachments`）复用同一解码原语，不复制第二份
/// （change harness-composer-image-paste design §5.3）。
pub(crate) fn base64_decode(input: &str) -> Result<Vec<u8>, CommandError> {
    fn value(byte: u8) -> Option<u32> {
        match byte {
            b'A'..=b'Z' => Some(u32::from(byte - b'A')),
            b'a'..=b'z' => Some(u32::from(byte - b'a') + 26),
            b'0'..=b'9' => Some(u32::from(byte - b'0') + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut out: Vec<u8> = Vec::with_capacity(input.len() / 4 * 3 + 3);
    let mut acc: u32 = 0;
    let mut bits: u32 = 0;
    for &byte in input.as_bytes() {
        if byte == b'=' || byte == b'\n' || byte == b'\r' {
            continue;
        }
        let Some(value) = value(byte) else {
            return Err(CommandError::new(
                "attachment_decode_failed",
                "无法解码剪贴板图片：数据不是合法 base64",
            )
            .param("reason", "数据不是合法 base64"));
        };
        acc = (acc << 6) | value;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xff) as u8);
            acc &= (1u32 << bits) - 1;
        }
    }
    Ok(out)
}

/// 剪贴板图片落盘结果（`fs_write_attachment` 的返回值，ts-rs 导出给前端）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct WrittenAttachment {
    /// 最终 vault 相对路径（去重命中时为既有文件所在位置——首贴位置赢）。
    pub path: String,
    /// 该路径当前的**实际文件名**（去重命中时是既有文件的现名，可能是语义名）——前端据此拼
    /// `![[name]]` 引用，不自己拼名字。
    pub name: String,
    /// 本次是否**新写盘**（`false` = 去重命中既有文件）。语义命名的投递判据之一：去重命中不
    /// 投递（change add-semantic-image-naming，design §3）。
    pub fresh: bool,
}

/// 暂存名（内容寻址，design §2）：`pasted-<hash16>.<ext>`。撤销时由同一内容哈希重建。
pub(crate) fn staging_name(hash16: &str, extension: &str) -> String {
    format!("pasted-{hash16}.{extension}")
}

/// 文件名末尾的十六进制短哈希后缀（design §2 的两种文件名形态共用一条判据）：
/// 返回 `(stem, hash 后缀, 扩展名)`，后缀长度必须是 6 / 8 / 12 / 16 位且全为 ASCII 十六进制。
/// 不符合即 None（例如 `.DS_Store`、`image.png`）。
///
/// 暂存名 `pasted-<hash16>.<ext>` 天然命中这条规则（前缀 `pasted`、后缀 16 位），因此去重
/// 探测不需要为它写第二个分支——两族名字是同一个判据的两个实例。
fn split_hash_suffix(name: &str) -> Option<(&str, &str, &str)> {
    let (stem, extension) = name.rsplit_once('.')?;
    let (prefix, suffix) = stem.rsplit_once('-')?;
    if !matches!(suffix.len(), 6 | 8 | 12 | 16) {
        return None;
    }
    if !suffix.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some((prefix, suffix, extension))
}

/// 全 vault 内容去重探测（change add-semantic-image-naming，design §2）：按**字节哈希**判定
/// 同一内容，返回字典序最小的命中路径（首贴位置赢）。
///
/// 判据（承重）：候选文件名的末尾短哈希后缀覆盖 6 / 8 / 12 / 16 位、且其前 6 位等于本次
/// `hash16` 的前 6 位；命中候选后**重算该文件字节的 SHA-256** 与本次 `hash16` 全量比对——
/// MUST NOT 只凭后缀相同即判同图（6 位十六进制的生日碰撞在几百张图上就可见，误判会把两张
/// 不同的图片静默合并成一张）。文件名只是内容的两个视图，身份判据恒为哈希。
///
/// 遍历口径与 [`find_vault_entry_by_name`] 完全一致（同一个 [`scan_vault_files`]）。
fn find_content_match(
    root: &Path,
    policy: &IgnorePolicy,
    extension: &str,
    hash16: &str,
) -> Option<String> {
    use sha2::{Digest, Sha256};
    let hash6 = &hash16[..6.min(hash16.len())];
    for rel in scan_vault_files(root, policy) {
        let Some(name) = rel.rsplit('/').next() else {
            continue;
        };
        let Some((_, suffix, file_extension)) = split_hash_suffix(name) else {
            continue;
        };
        if !file_extension.eq_ignore_ascii_case(extension) {
            continue;
        }
        if !suffix[..6].eq_ignore_ascii_case(hash6) {
            continue;
        }
        let Ok(abs) = resolve_in_vault(root, &rel) else {
            continue;
        };
        let Ok(bytes) = std::fs::read(&abs) else {
            continue;
        };
        let actual: String = Sha256::digest(&bytes)
            .iter()
            .take(8)
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if actual == hash16 {
            // 升序遍历 ⇒ 第一个命中即字典序最小者（首贴位置赢的确定性兜底）。
            return Some(rel);
        }
    }
    None
}

/// 语义改名目标名的规划结果（design §2「改名撞名」/ §3.2）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum PlannedSemanticName {
    /// 可用目标名（全 vault 未被占用）。
    Available(String),
    /// 目标名的某档后缀已被**同一内容**的既有文件占用（并发 / 手工复制的边缘场景）：
    /// 放弃改名、复用既有位置，不产生第二个副本。
    OccupiedBySameContent(String),
    /// 6 → 8 → 12 → 16 四档后缀全部被内容不同的文件占用：改名失败，保留暂存名。
    Exhausted,
}

/// 目标名规划（纯规划，不写盘）：`<slug>-<hash16 前 N 位>.<ext>`，N = 6 / 8 / 12 / 16，
/// 取第一个全 vault 未被占用的名字；撞名且内容不同 MUST NOT 覆盖（按档扩展），撞名且内容相同
/// 则放弃改名（[`PlannedSemanticName::OccupiedBySameContent`]）。
///
/// 每档的占用探测都重新走一遍遍历（四档最多四次）——改名成功时只发生一次（每个新图片一次），
/// 且只在前档被占时才继续，代价与粘贴去重同量级。
pub(crate) fn plan_semantic_name(
    root: &Path,
    policy: &IgnorePolicy,
    slug: &str,
    hash16: &str,
    extension: &str,
) -> PlannedSemanticName {
    for length in [6usize, 8, 12, 16] {
        let suffix = &hash16[..length.min(hash16.len())];
        let name = format!("{slug}-{suffix}.{extension}");
        let Some(existing) = find_vault_entry_by_name(root, policy, &name) else {
            return PlannedSemanticName::Available(name);
        };
        // 占用者的内容与本次相同 ⇒ 同一内容已有语义名（不会再产生第二个副本）。
        if let Ok(occupied) = resolve_in_vault(root, &existing) {
            if let Ok(bytes) = std::fs::read(&occupied) {
                use sha2::{Digest, Sha256};
                let actual: String = Sha256::digest(&bytes)
                    .iter()
                    .take(8)
                    .map(|byte| format!("{byte:02x}"))
                    .collect();
                if actual == hash16 {
                    return PlannedSemanticName::OccupiedBySameContent(existing);
                }
            }
        }
    }
    PlannedSemanticName::Exhausted
}

/// 源格式的**转换口径**（M666，change svg-image-quote-oct24）。
///
/// 为什么是三档而不是一个 bool：M662 的 bool 只够区分「PNG 要转码 / 其它原样」；SVG 进来后多出
/// 第三种——「先栅格化成位图，再走 png 转码」。把它做成表里的一列，写入口与 harness 贴图两条
/// 调用链都从同一处取（[`convert_attachment`]），不各自 if 一遍转码策略。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AttachmentConversion {
    /// 位图原样落盘（jpeg / webp）。
    Passthrough,
    /// PNG → WebP 无损。
    PngToWebp,
    /// SVG 栅格化成位图（[`svg_raster`]）→ WebP 无损。**MUST NOT 原样存 SVG**：SVG 是带外部
    /// 引用的 XML（`<image href>` / CSS / `url(#…)`），原样留存等于让每一个渲染点去解析用户
    /// vault 里的任意 XML（survey 报告 §4.5 第 1 条）。
    RasterizeSvg,
}

/// 可粘贴 / 可引用的源图片格式表（**单一真源**，M662，change quote-pipeline-consistency-oct24；
/// M666 把「是否转码」升级成三档转换）：源 MIME → `(转换口径, 落盘扩展名)`。写入口
/// （本模块）、读回口径（`harness::attachments` 的 `is_attachment_name` / `mime_of_name`）与前端
/// （`src/preview/attachments.ts` 的 `QUOTABLE_IMAGE_EXTENSIONS`）都从这张表派生；前端那份
/// 由 `tests/unit/attachment-format-drift.test.ts` 双向对账（任一侧漂移即红）。
///
/// png 转码成 WebP（无损）、jpeg / webp 原样、svg 先栅格化再转码；其余一律拒绝（provider 的
/// 图片输入白名单只收位图——SVG 走栅格化才进得去，见 survey 报告 §4.2 / §4.4 方案 C）。
pub(crate) const ATTACHMENT_TARGETS: &[(&str, AttachmentConversion, &str)] = &[
    ("image/png", AttachmentConversion::PngToWebp, "webp"),
    ("image/jpeg", AttachmentConversion::Passthrough, "jpg"),
    ("image/webp", AttachmentConversion::Passthrough, "webp"),
    // SVG：栅格化的方向裁决见 Alex 2026-10-24「好，采纳 A」。落盘仍是 webp，因此读回侧的名字
    // 形态 / MIME 映射与前端缩略图零改动——这是栅格化相对「扩格式白名单」的最大优势。
    ("image/svg+xml", AttachmentConversion::RasterizeSvg, "webp"),
];

/// 广告支持的目标格式（design §4.3）：png 转码、jpeg/webp 原样、svg 栅格化、其余拒绝。
/// 返回 `(转换口径, 目标扩展名)`。MIME 参数（`image/png;xyz`）只取主类型——WKWebView 的
/// file item 不带参数，容忍只为不把格式抖动变成假失败。
///
/// `pub(crate)`：harness 贴图（`harness::attachments`）与 vault 附件共用同一格式判据
/// （change harness-composer-image-paste design §5.3）。
///
/// 调用顺序是契约的一部分：格式判定（本函数）MUST 在 base64 解码与 50MB 上限判定**之前**——
/// 「不支持的类型」优先于「太大」，两条失败面各自成立、不互相遮盖。
pub(crate) fn attachment_target(
    source_mime: &str,
) -> Result<(AttachmentConversion, &'static str), CommandError> {
    let mime = source_mime.split(';').next().unwrap_or("").trim();
    ATTACHMENT_TARGETS
        .iter()
        .find(|(source, _, _)| *source == mime)
        .map(|(_, conversion, extension)| (*conversion, *extension))
        .ok_or_else(|| {
            CommandError::new(
                "attachment_type_unsupported",
                format!("不支持的剪贴板图片格式：{mime}"),
            )
            .param("type", mime)
        })
}

/// 落盘文件名的 `<hash16>`：转码后字节的 SHA-256 前 16 位十六进制（内容寻址，design §3）。
/// `pub(crate)`：harness 贴图（`harness::attachments`）复用同一寻址口径（design §5.3）。
pub(crate) fn short_hash(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes)
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// 超限人话错误（50MB 上限与读侧 [`ATTACHMENT_MAX_BYTES`] 同口径，判定在转码**之前**）。
fn attachment_too_large(bytes: u64) -> CommandError {
    let mb = bytes / (1024 * 1024);
    let limit = ATTACHMENT_MAX_BYTES / (1024 * 1024);
    CommandError::new(
        "attachment_too_large",
        format!("图片过大：{mb}MB，超过 {limit}MB 上限"),
    )
    .param("mb", mb)
    .param("limit", limit)
}

/// png 字节 → WebP 无损字节（design §4）：纯 Rust 解码 + 编码（`image` crate），零 C 依赖。
/// 逐像素保真：带 alpha 的图走 RGBA、其余走 RGB，两条都不丢通道（无损往返的性质由单测钉住）。
/// `pub(crate)`：harness 贴图（`harness::attachments`）复用同一转码原语（design §5.3）。
pub(crate) fn transcode_png_to_webp(bytes: &[u8]) -> Result<Vec<u8>, CommandError> {
    use image::codecs::webp::WebPEncoder;
    use image::{ExtendedColorType, ImageEncoder, ImageFormat};
    let image = image::load_from_memory_with_format(bytes, ImageFormat::Png).map_err(|e| {
        CommandError::new(
            "attachment_decode_failed",
            format!("无法解码剪贴板图片：{e}"),
        )
        .param("reason", e.to_string())
    })?;
    let (width, height) = (image.width(), image.height());
    let (raw, color) = if image.color().has_alpha() {
        (image.to_rgba8().into_raw(), ExtendedColorType::Rgba8)
    } else {
        (image.to_rgb8().into_raw(), ExtendedColorType::Rgb8)
    };
    let mut out: Vec<u8> = Vec::new();
    WebPEncoder::new_lossless(&mut out)
        .write_image(&raw, width, height, color)
        .map_err(|e| {
            CommandError::new(
                "attachment_encode_failed",
                format!("无法编码剪贴板图片：{e}"),
            )
            .param("reason", e.to_string())
        })?;
    Ok(out)
}

/// 写入口的**唯一转换入口**：源字节 → 落盘字节（按 [`AttachmentConversion`] 分派）。
///
/// 两条调用链（vault 附件 [`write_attachment`] 与 harness 贴图
/// `harness::attachments::write_image`）都必须走这里，MUST NOT 各自 if 一遍转码策略——转码口径
/// 只在 [`ATTACHMENT_TARGETS`] 那一处定义（M666 把 SVG 栅格化接进同一张表，不旁开一路）。
///
/// 调用方负责「先 `attachment_target` 查表、再解码 base64、最后调本函数」的顺序（格式判定优先于
/// 尺寸判定，见 [`attachment_target`] 的注记）。
pub(crate) fn convert_attachment(
    conversion: AttachmentConversion,
    raw: &[u8],
) -> Result<Vec<u8>, CommandError> {
    match conversion {
        AttachmentConversion::Passthrough => Ok(raw.to_vec()),
        AttachmentConversion::PngToWebp => transcode_png_to_webp(raw),
        // 安全条款（survey §4.5）：SVG 一律先栅格化再走 png→WebP 链路，产物落在内容寻址的
        // `pasted-<hash16>.webp` 上；MUST NOT 把 SVG 原样落盘。
        AttachmentConversion::RasterizeSvg => {
            let png = svg_raster::rasterize_svg_to_png(raw)?;
            transcode_png_to_webp(&png)
        }
    }
}

/// 落盘目录解析：`dir_rel` 空串 = vault 根，其余走 [`resolve_in_vault`]（继承全部逃逸防护：
/// 绝对路径 / `..` / 符号链接逃逸）。目录必须**已存在**——不存在由 `resolve_in_vault` 返回
/// `fs_not_found`，**不隐式建目录**（落盘目录恒为笔记所在目录或 vault 根，二者必然存在）。
fn resolve_attachment_dir(root: &Path, dir_rel: &str) -> Result<PathBuf, CommandError> {
    if dir_rel.is_empty() {
        return root.canonicalize().map_err(|e| {
            CommandError::new(
                "fs_root_invalid",
                format!("无法解析 vault 根 {}：{e}", root.display()),
            )
            .param("root", root.display())
            .param("reason", e.to_string())
        });
    }
    let dir = resolve_in_vault(root, dir_rel)?;
    let meta = std::fs::metadata(&dir).map_err(|e| {
        CommandError::new("fs_read_failed", format!("无法访问 {dir_rel}：{e}"))
            .param("rel", dir_rel)
            .param("reason", e.to_string())
    })?;
    if !meta.is_dir() {
        return Err(
            CommandError::new("fs_path_invalid", format!("{dir_rel} 不是目录"))
                .param("rel", dir_rel),
        );
    }
    Ok(dir)
}

/// 全 vault 普通文件的 vault 相对路径清单（**唯一遍历实现**，升序）。
///
/// 不用 [`scan_workspace`]：那条路径按**可见性规则**枚举（`lazy` 档 / 用户规则的目录出一行不递归），
/// 而这里服务的三处判据（去重探测 / 语义名占用探测 / 引用扫描）都与可见性正交——用户在
/// `.gitignore` 里写规则不该让同一张图被重复落盘，也不该让引用漏改。
///
/// 剪枝口径（change ignore-tiers-config 节点 1 修正）：**hidden 档与配置 `lazy` 档命中的目录
/// 整棵跳过**——前者是工具目录（`.git` 等），后者的名字来自配置默认的构建产物族
/// （`node_modules` / `target` / `dist`…）：本能力的产物是 `pasted-<hash>.webp` 这类内容寻址
/// 名字，落在这些目录里的概率趋于零，而每次粘贴都遍历一遍 `node_modules` 是白付 IPC 主线程的
/// 全盘成本。**用户规则命中的惰性目录照旧遍历**（master 的既有行为：用户声明不跟踪的目录里
/// 仍可能有同名文件，重复落盘与可见性正交）。符号链接目录不跟随（`file_type()` 不 follow，
/// 防循环 / 防逃逸）。
pub(crate) fn scan_vault_files(root: &Path, policy: &IgnorePolicy) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(read) = std::fs::read_dir(&dir) else {
            continue;
        };
        for item in read.flatten() {
            let Ok(file_type) = item.file_type() else {
                continue;
            };
            let path = item.path();
            if file_type.is_file() {
                if let Some(rel) = rel_string(root, &path) {
                    files.push(rel);
                }
                continue;
            }
            if !file_type.is_dir() {
                continue;
            }
            let Some(rel) = rel_string(root, &path) else {
                continue;
            };
            if policy.hidden_hit(&rel, true) || policy.lazy_hit(&rel, true) {
                continue;
            }
            stack.push(path);
        }
    }
    files.sort();
    files
}

/// 全 vault 按**文件名**探测既有条目，返回字典序最小的 vault 相对路径（无命中为 None）。
///
/// 多个命中时取字典序最小者：内容寻址命名下同名即同内容，多命中只可能来自用户手工放入的
/// 副本，字典序是既有的确定性兜底口径（design §5）。
pub(crate) fn find_vault_entry_by_name(
    root: &Path,
    policy: &IgnorePolicy,
    name: &str,
) -> Option<String> {
    scan_vault_files(root, policy)
        .into_iter()
        .find(|rel| rel.rsplit('/').next() == Some(name))
}

/// 一键创建（`wikilink_create`）的同名探测预算：**实现初值，待实测**，不是性能结论。
///
/// 两个数一起构成「有界」：命中任一条即视为扫描不完整——不完整 ≠ 不存在，所以调用方
/// MUST 按「无法证明不存在」拒绝创建（fail-closed）。单次 `read_dir` / `file_type` 系统调用
/// 本身不可被 deadline 中断，这里只保证「访问条目数与耗时有一档兜底、且不占 IPC 主线程」，
/// MUST NOT 对外宣称硬实时上限。
#[derive(Debug, Clone, Copy)]
pub(crate) struct ProbeBudget {
    /// 最多访问的目录项数（文件与目录都计数，含被 `hidden` 档剪掉的条目）。
    pub(crate) max_entries: usize,
    /// 最长扫描时长；在每个目录与每个条目处理前检查。
    pub(crate) max_duration: std::time::Duration,
}

impl Default for ProbeBudget {
    fn default() -> Self {
        Self {
            max_entries: 20_000,
            max_duration: std::time::Duration::from_millis(250),
        }
    }
}

/// [`scan_vault_for_wikilink_target`] 的结果。`complete == false` 时 `files` 只是「已看过的
/// 部分」，`incomplete_reason` 是给诊断 / 错误消息的人话。
pub(crate) struct ProbeScan {
    /// 已访问到的文件（vault 相对路径，未排序——临时索引不依赖顺序）。
    pub(crate) files: Vec<String>,
    /// 完整扫描了整棵 vault（hidden 档剪掉的子树不算缺口——它们不是候选来源）。
    pub(crate) complete: bool,
    pub(crate) incomplete_reason: Option<String>,
}

/// 一键创建专用的**有界、无副作用**目录项扫描。
///
/// 与 [`scan_vault_files`] 的差别正是不能复用的原因：
/// - **配置 `lazy` 档与用户规则惰性目录都递归**——本探测回答的是「磁盘上有没有同名笔记」，
///   与可见性正交；漏掉惰性目录就修不到重复创建这个缺陷。
/// - 只有 `hidden` 档剪枝（整棵不递归）：工具目录的内容不是作者会链接的笔记，体量还可能
///   无限大；口径仍以 [`IgnorePolicy::hidden_hit`] 为唯一判据，不另造点文件名单。
/// - 任一目录 / 条目读取失败都标 `complete = false`，**不静默跳过**——「读不到」不能当成
///   「不存在」。
/// - 预算兜底（[`ProbeBudget`]）：访问条目数或时长超限即标不完整。
///
/// 不读文档正文（标题锚点不影响 resolved / ambiguous 判定）、不读新 `.gitignore`、不登记
/// materialized、不写任何索引；符号链接不跟随（`file_type()` 不 follow），链接条目本身按
/// **非目录候选**参与匹配——与 [`scan_workspace`]「symlink 条目按文件列出」同口径。
pub(crate) fn scan_vault_for_wikilink_target(
    root: &Path,
    policy: &IgnorePolicy,
    budget: ProbeBudget,
) -> ProbeScan {
    let started = std::time::Instant::now();
    let mut files: Vec<String> = Vec::new();
    let mut visited = 0usize;
    let mut incomplete_reason: Option<String> = None;
    let mut stack = vec![root.to_path_buf()];
    'scan: while let Some(dir) = stack.pop() {
        if started.elapsed() >= budget.max_duration {
            incomplete_reason = Some(format!(
                "扫描超过时长上限 {}ms",
                budget.max_duration.as_millis()
            ));
            break;
        }
        let read = match std::fs::read_dir(&dir) {
            Ok(read) => read,
            Err(e) => {
                incomplete_reason = Some(format!("无法读取目录 {}：{e}", dir.display()));
                break;
            }
        };
        for item in read {
            if started.elapsed() >= budget.max_duration {
                incomplete_reason = Some(format!(
                    "扫描超过时长上限 {}ms",
                    budget.max_duration.as_millis()
                ));
                break 'scan;
            }
            let item = match item {
                Ok(item) => item,
                Err(e) => {
                    incomplete_reason =
                        Some(format!("无法读取目录 {} 下的条目：{e}", dir.display()));
                    break 'scan;
                }
            };
            visited += 1;
            if visited > budget.max_entries {
                incomplete_reason = Some(format!("扫描超过条目上限 {} 个", budget.max_entries));
                break 'scan;
            }
            let file_type = match item.file_type() {
                Ok(file_type) => file_type,
                Err(e) => {
                    incomplete_reason = Some(format!("无法判定条目的类型：{e}"));
                    break 'scan;
                }
            };
            let path = item.path();
            let Some(rel) = rel_string(root, &path) else {
                // 非 UTF-8 / 越界路径不可能被 wikilink 引用，不构成候选，也不算失败。
                continue;
            };
            if file_type.is_dir() {
                if policy.hidden_hit(&rel, true) {
                    continue; // hidden 档：整棵剪掉
                }
                stack.push(path);
            } else {
                if policy.hidden_hit(&rel, false) {
                    continue; // hidden 档文件同样不是候选
                }
                // 常规文件 + 符号链接（不 follow）：都按非目录候选参与名称匹配。
                files.push(rel);
            }
        }
    }
    ProbeScan {
        files,
        complete: incomplete_reason.is_none(),
        incomplete_reason,
    }
}

/// 附件落盘的写路径（[`write_bytes_atomic`] 的 [`RenameGuard::RejectExisting`] 包装）：撞名按
/// [`AtomicWriteOutcome::TargetExists`] 收敛，其余失败阶段映射到 `attachment_write_*`。
/// `pub(crate)`：harness 贴图（`harness::attachments`）复用同一原子写原语（design §5.3）。
pub(crate) fn write_attachment_atomic(
    dir: &Path,
    name: &str,
    bytes: &[u8],
) -> Result<AtomicWriteOutcome, CommandError> {
    write_bytes_atomic(&dir.join(name), bytes, RenameGuard::RejectExisting).map_err(|e| match e {
        AtomicWriteError::InvalidTarget => CommandError::new("fs_path_invalid", "目标目录无效"),
        AtomicWriteError::CreateTemp(e) => {
            CommandError::new("attachment_write_failed", format!("无法创建临时文件：{e}"))
                .param("reason", e.to_string())
        }
        AtomicWriteError::Write(e) => {
            CommandError::new("attachment_write_failed", format!("无法写入图片：{e}"))
                .param("reason", e.to_string())
        }
        AtomicWriteError::Sync(e) => {
            CommandError::new("attachment_write_unknown", format!("图片写入结果未知：{e}"))
                .param("reason", e.to_string())
        }
        AtomicWriteError::Rename(e) => {
            CommandError::new("attachment_write_unknown", format!("图片替换结果未知：{e}"))
                .param("reason", e.to_string())
        }
        // 附件路径传 RejectExisting，永不触发 ExpectSnapshot ⇒ 本条不可达；真到达说明守卫
        // 接错，按「写入未完成」报错而不是静默当成功。
        AtomicWriteError::TargetChanged => CommandError::new(
            "attachment_write_failed",
            "图片写入前置检查失败：目标在写入窗口内被改写",
        )
        .param("reason", "target changed"),
    })
}

/// 剪贴板图片 base64 载荷的共用解码段（vault 附件 [`write_attachment`] 与 harness 贴图
/// `harness::attachments::write_image` 同一条，change harness-composer-image-paste design §5.3）：
/// 50MB 上限判定在解码**之前**（base64 长度是解码后字节数的上界——先判可保证超限载荷不被
/// 分配，spec「MUST NOT 分配对应内存」），解码后再按实际字节数判一次。
pub(crate) fn decode_attachment_base64(data_base64: &str) -> Result<Vec<u8>, CommandError> {
    let upper_bound = (data_base64.len() / 4 * 3 + 2) as u64;
    if upper_bound > ATTACHMENT_MAX_BYTES {
        return Err(attachment_too_large(upper_bound));
    }
    let raw = base64_decode(data_base64)?;
    if raw.len() as u64 > ATTACHMENT_MAX_BYTES {
        return Err(attachment_too_large(raw.len() as u64));
    }
    Ok(raw)
}

/// 剪贴板图片写原语（change paste-clipboard-image 的 fs-io 增量，design §3）。
///
/// 链路：格式查表（[`attachment_target`]）→ base64 解码 → 50MB 上限（**转码前**判定）→ 转换
/// （[`convert_attachment`]：png → WebP 无损；jpeg / webp 原样；svg → 栅格化 → WebP 无损）
/// → 转码后字节 SHA-256 前 16 位内容寻址命名 `pasted-<hash16>.<ext>` → 全 vault 同名探测
/// （命中即跳过写盘、按去重返回既有位置）→ 原子写（[`write_bytes_atomic`]，撞名不覆盖）。
///
/// 写入产生的文件系统变化经既有 watch 增量事件流自然扩散（文件树刷新等消费方走既有口径），
/// 本函数零事件接线。命名与去重收进后端 ⇒ 前端一次粘贴恰好一次 invoke，不自己算 hash。
pub fn write_attachment(
    root: &Path,
    policy: &IgnorePolicy,
    dir_rel: &str,
    data_base64: &str,
    source_mime: &str,
) -> Result<WrittenAttachment, CommandError> {
    let (conversion, extension) = attachment_target(source_mime)?;
    let raw = decode_attachment_base64(data_base64)?;
    let bytes = convert_attachment(conversion, &raw)?;
    let hash16 = short_hash(&bytes);
    let name = staging_name(&hash16, extension);
    let dir = resolve_attachment_dir(root, dir_rel)?;
    // 去重判定按**内容哈希**（不是一个名字）：覆盖 `pasted-<hash16>` 与语义名两族形态
    // （change add-semantic-image-naming，design §2）。
    if let Some(existing) = find_content_match(root, policy, extension, &hash16) {
        return Ok(existing_attachment(existing));
    }
    let path = join_rel(dir_rel, &name);
    match write_attachment_atomic(&dir, &name, &bytes)? {
        AtomicWriteOutcome::Written => Ok(WrittenAttachment {
            path,
            name,
            fresh: true,
        }),
        // 竞态：探测与 rename 之间目标被建出 ⇒ 按去重收敛（不覆盖、不报错），返回既有位置。
        // 只在确实存在同名**文件**时收敛——目标名被目录 / 符号链接占用时无文件可指，
        // 报错而 MUST NOT 报成功（spec「写入结果无法确认时返回错误」）。
        AtomicWriteOutcome::TargetExists => match find_vault_entry_by_name(root, policy, &name) {
            Some(existing) => Ok(existing_attachment(existing)),
            None => Err(CommandError::new(
                "attachment_write_failed",
                format!("目标名被非文件条目占用：{path}"),
            )
            .param("reason", "目标名被非文件条目占用")),
        },
    }
}

/// 去重命中 / 竞态收敛时的返回值：`name` 取既有文件的**实际文件名**（可能是语义名），
/// `fresh = false`（未写盘，语义命名不投递）。
fn existing_attachment(path: String) -> WrittenAttachment {
    let name = path.rsplit('/').next().unwrap_or(path.as_str()).to_string();
    WrittenAttachment {
        path,
        name,
        fresh: false,
    }
}

/// 把 notify 事件映射为增量清单（按 [`watch_verdict`] 过滤、转相对路径）。
/// 改名按 deleted(from) + created(to) 处理；FSEvents 的 Name(Any) 拆不出方向，
/// 由 flush 时的存在性探测兜底（见 [`refine_with_known`]）。
/// Metadata-only 事件（xattr 噪声）直接丢弃，避免污染 dedup 后的 kind。
///
/// `lazy` 在这里只是占位（`false`）：事件本身不带条目类型，精确判定要看磁盘现状，因此在
/// [`refine_with_known`] 里按 `entry_kind` 填准（created / modified 时类型已知，§4.6）。
fn map_event(root: &Path, policy: &IgnorePolicy, ev: &notify::Event) -> Vec<FsChange> {
    use notify::event::{ModifyKind, RenameMode};
    let kind = match &ev.kind {
        EventKind::Create(_) => Some(FsChangeKind::Created),
        EventKind::Remove(_) => Some(FsChangeKind::Deleted),
        EventKind::Modify(ModifyKind::Name(RenameMode::From)) => Some(FsChangeKind::Deleted),
        EventKind::Modify(ModifyKind::Name(RenameMode::To)) => Some(FsChangeKind::Created),
        EventKind::Modify(ModifyKind::Name(RenameMode::Both)) => {
            // paths = [from, to]：拆成 deleted + created
            if ev.paths.len() == 2 {
                let mut out = Vec::new();
                if let Some((p, _)) = watch_verdict(policy, root, &ev.paths[0], None) {
                    out.push(FsChange {
                        kind: FsChangeKind::Deleted,
                        path: p,
                        entry_kind: None,
                        lazy: false,
                    });
                }
                if let Some((p, _)) = watch_verdict(policy, root, &ev.paths[1], None) {
                    out.push(FsChange {
                        kind: FsChangeKind::Created,
                        path: p,
                        entry_kind: None,
                        lazy: false,
                    });
                }
                return out;
            }
            Some(FsChangeKind::Modified)
        }
        // Metadata-only 事件（xattr/mtime 噪声）不影响树展示，丢弃；
        // 内容修改走 Data(_)，改名走 Name(_)
        EventKind::Modify(ModifyKind::Metadata(_)) => None,
        EventKind::Modify(_) => Some(FsChangeKind::Modified),
        _ => None,
    };
    let Some(kind) = kind else { return Vec::new() };
    ev.paths
        .iter()
        .filter_map(|p| watch_verdict(policy, root, p, None))
        .map(|(path, _)| FsChange {
            kind,
            path,
            entry_kind: None,
            lazy: false,
        })
        .collect()
}

/// kind 合并优先级：Deleted > Created > Modified。
/// 同路径在窗口内先建后删 → Deleted；先建后改 → 仍是 Created。
fn merge_kind(a: FsChangeKind, b: FsChangeKind) -> FsChangeKind {
    use FsChangeKind::*;
    let rank = |k| match k {
        Modified => 0,
        Created => 1,
        Deleted => 2,
    };
    if rank(b) >= rank(a) {
        b
    } else {
        a
    }
}

/// 同路径去重：按 [`merge_kind`] 合并，保序（首次出现的位置）。
fn dedup(changes: Vec<FsChange>) -> Vec<FsChange> {
    let mut out: Vec<FsChange> = Vec::with_capacity(changes.len());
    for c in changes {
        if let Some(slot) = out.iter_mut().find(|o| o.path == c.path) {
            slot.kind = merge_kind(slot.kind, c.kind);
        } else {
            out.push(c);
        }
    }
    out
}

/// flush 时按"已知路径集 + 存在性探测"修正 kind 并填充 entry_kind：
/// - FSEvents 新流会把近期变更重放为 Create（即使文件早已存在），
///   播种了全量枚举结果后，已知路径的 Created 修正为 Modified；
/// - 删除/改名常被上报为粗粒度 Modify，路径已不存在的统一修正为 Deleted；
/// - Deleted 但路径仍存在（窗口内删了又建）按 upsert 处理。
///
/// 同时按磁盘现状把 [`FsChange::lazy`] 填准（§4.6）：created / modified 时条目类型由
/// `entry_kind` 已知，可精确判定；被删路径 stat 不到 ⇒ 保持 `false`（deleted 方向的下游
/// 无条件移除，MUST NOT 消费这个字段，见 [`FsChange::lazy`] 的注释）。
fn refine_with_known(
    root: &Path,
    policy: &IgnorePolicy,
    known: &mut HashSet<String>,
    changes: &mut [FsChange],
) {
    for c in changes.iter_mut() {
        // entry_kind 在 flush 时按 metadata 填充（事件本身不带）；deleted 保持 null。
        // symlink_metadata 与 scan_workspace 一致（不跟随 symlink）。
        let meta = std::fs::symlink_metadata(root.join(&c.path)).ok();
        c.entry_kind = meta.as_ref().map(|m| {
            if m.is_dir() {
                FsEntryKind::Dir
            } else {
                FsEntryKind::File
            }
        });
        let exists = meta.is_some();
        if !exists {
            c.kind = FsChangeKind::Deleted;
            c.lazy = false;
            known.remove(&c.path);
            // 被删路径的物化登记随之一并清除（§4.3）：目录被删 / 改名后旧路径不再「展开着」，
            // 新路径的登记由用户下次展开时重建（登记只影响惰性子树的实时性，不影响可见性）。
            policy.forget_materialized(&c.path);
            continue;
        }
        let is_dir = c.entry_kind == Some(FsEntryKind::Dir);
        c.lazy = policy.classify(&c.path, is_dir) == EntryClass::Lazy;
        let is_new = known.insert(c.path.clone());
        c.kind = if is_new {
            FsChangeKind::Created
        } else {
            FsChangeKind::Modified
        };
    }
}

/// 批次里"从无到有"的目录（Created + dir）要把**子孙**一并补进这一批（M258）。
///
/// 为什么必须在这一层补：FSEvents 对目录改名（app 内右键重命名、外部 `mv` 进 vault、解包一个
/// 已带内容的目录）**只报目录本身这一个新路径**，子孙一个都不进事件流（M258 真机探针逐字
/// 实测：`[Deleted tutorial, Created tutorials(dir)]`）。而前端收到 `deleted:old` 必须按级联
/// 清掉旧子树（`src/tree.ts` 的 applyChanges），收到 `created:new` 只能建出一个**空**的目录
/// 节点——重命名后的目录因此在树里永远展不开（改回原名同理，新一轮又是 deleted + created），
/// 直到重启全量重扫。
///
/// 不变量（本条即它的落点）：**增量收敛后的模型 = 同一时刻的全量枚举**。前端只按事件流打补丁，
/// 所以「磁盘上存在、事件流却没提过」的条目必须由这一层（唯一读得到磁盘现状的一层）补出来。
/// 批次切分也吃不掉这条：debounce 把改名的两个方向拆成两批时，`created:new` 那一批自带整棵
/// 子树，前端照样收敛出完整目录。
///
/// 已在批次里的路径不覆盖（它自带的 kind / entry_kind 由 [`refine_with_known`] 按磁盘现状定过，
/// 更权威）；补出来的路径写进 `known`——前端随这一批已经知道它存在，后续事件按 Modified 归因。
/// 相对路径口径沿用 [`rel_string`]（与全量枚举同源），符号链接不跟随（`file_type()`）。
///
/// **惰性子树不补**（§4.3）：新出现的目录若命中用户规则，本批次只带出它**这一行**
///（`lazy: true`），MUST NOT 带出子孙——那正是「按需枚举」的代价模型；它被展开时由
/// `fs_scan_dir` 取回一层。命中 hidden 档的条目一条都不进（与枚举同口径）。
fn expand_new_dir_subtrees(
    root: &Path,
    policy: &IgnorePolicy,
    known: &mut HashSet<String>,
    batch: &mut Vec<FsChange>,
) {
    // 广度优先：新出现的目录入队，展开时发现的子目录继续入队（父的条目先于子的条目入批次）。
    let mut queue: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for c in batch.iter() {
        if c.kind == FsChangeKind::Created
            && c.entry_kind == Some(FsEntryKind::Dir)
            && !c.lazy
            && seen.insert(c.path.clone())
        {
            queue.push(c.path.clone());
        }
    }
    let mut index = 0;
    while index < queue.len() {
        let rel_dir = queue[index].clone();
        index += 1;
        let Ok(rd) = std::fs::read_dir(root.join(&rel_dir)) else {
            continue; // 扫描期间被删：下一次事件会把它带走
        };
        for item in rd.flatten() {
            let Ok(file_type) = item.file_type() else {
                continue; // 扫描期间被删的条目直接跳过（同 scan_workspace）
            };
            let path = item.path();
            // 与枚举同口径：不是 vault 内路径 / 无法转字符串的条目一律跳过
            let Some(rel) = rel_string(root, &path) else {
                continue;
            };
            let entry_kind = if file_type.is_dir() {
                FsEntryKind::Dir
            } else {
                FsEntryKind::File
            };
            let is_dir = entry_kind == FsEntryKind::Dir;
            let lazy = match policy.classify(&rel, is_dir) {
                EntryClass::Hidden => continue, // hidden 档命中：连行都没有，不进批次
                EntryClass::Lazy => true,
                EntryClass::Visible => false,
            };
            if is_dir && !lazy && seen.insert(rel.clone()) {
                queue.push(rel.clone());
            }
            if batch.iter().any(|c| c.path == rel) {
                continue; // 自带事件：refine 已按磁盘现状定过 kind / entry_kind
            }
            batch.push(FsChange {
                kind: FsChangeKind::Created,
                path: rel.clone(),
                entry_kind: Some(entry_kind),
                lazy,
            });
            known.insert(rel);
        }
    }
}

/// 正在运行的 vault 监听器；drop 即停止监听（debounce 线程随 channel 断开退出）。
pub struct VaultWatcher {
    _watcher: notify::RecommendedWatcher,
    known: Arc<Mutex<HashSet<String>>>,
    /// 创建时绑定的监听器身份（[`next_watch_id`] 分配）：回调与提交都按它判归属。
    load_id: u64,
}

impl VaultWatcher {
    /// 仅测试：监听器身份（已知路径集的 `Arc` 地址）。同一个监听器恒同值，被替换后必不同——
    /// 跨 vault 装配测试据此断言前台 watcher 没被换掉（change add-cron-cross-vault-run-dec21 tasks 4.4）。
    #[cfg(test)]
    pub(crate) fn identity(&self) -> usize {
        Arc::as_ptr(&self.known) as usize
    }

    /// 监听器身份（创建时绑定，进程内唯一）。
    pub fn load_id(&self) -> u64 {
        self.load_id
    }

    /// 用全量枚举结果播种已知路径集（open 流程：先 watch 再 scan 再 seed，
    /// 消除 scan→watch 之间的事件空窗）。
    pub fn seed(&self, paths: impl IntoIterator<Item = String>) {
        self.known
            .lock()
            .expect("known paths poisoned")
            .extend(paths);
    }
}

/// 分配一个进程内唯一的监听器身份。调用方先拿身份、登记事件缓冲，再 [`watch_tagged`]
/// 建流——这样建流后立即到达的事件也能按身份归属，不会因为「还没登记」被丢掉。
pub fn next_watch_id() -> u64 {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

/// 启动 vault 监听：事件经 [`DEBOUNCE`] 窗口合并去重后，以批次回调交付。
/// 与枚举共用**同一份规则表**（[`IgnorePolicy`]：两来源的判定见 [`watch_verdict`]）。
/// 回调里不许 panic（会杀死 debounce 线程）。
pub fn watch(
    root: &Path,
    policy: &IgnorePolicy,
    on_batch: impl Fn(Vec<FsChange>) + Send + 'static,
) -> Result<VaultWatcher, CommandError> {
    watch_tagged(next_watch_id(), root, policy, on_batch)
}

/// [`watch`] 的带身份版本：`load_id` 由调用方事先经 [`next_watch_id`] 取得。
pub fn watch_tagged(
    load_id: u64,
    root: &Path,
    policy: &IgnorePolicy,
    on_batch: impl Fn(Vec<FsChange>) + Send + 'static,
) -> Result<VaultWatcher, CommandError> {
    // macOS 上 FSEvents 报告的是解析符号链接后的路径（/tmp → /private/tmp，
    // $TMPDIR → /private/var/...），strip_prefix 必须对规范化根做，否则全部失配。
    let root = root.canonicalize().map_err(|e| {
        CommandError::new(
            "fs_root_invalid",
            format!("无法解析 vault 根 {}：{e}", root.display()),
        )
        .param("root", root.display())
        .param("reason", e.to_string())
    })?;
    let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
    let root_owned = root.clone();
    let policy_for_events = policy.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        match res {
            Ok(ev) => {
                let changes = map_event(&root_owned, &policy_for_events, &ev);
                if !changes.is_empty() {
                    // receiver 已断开说明 VaultWatcher 已 drop，发送失败直接忽略
                    let _ = tx.send(changes);
                }
            }
            Err(e) => eprintln!("lumir: fs watch error: {e}"),
        }
    })
    .map_err(|e| CommandError::new("fs_watch_failed", format!("无法启动文件监听：{e}")))?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| {
            CommandError::new(
                "fs_watch_failed",
                format!("无法监听目录 {}：{e}", root.display()),
            )
        })?;

    // debounce 线程：等到第一批事件后，持续收直到静默满一个窗口，
    // 再合并去重 + 已知路径集修正 kind，然后推送。
    let known = Arc::new(Mutex::new(HashSet::new()));
    let known_for_flush = known.clone();
    let root_for_flush = root.clone();
    let policy_for_flush = policy.clone();
    std::thread::Builder::new()
        .name("lumir-fs-debounce".into())
        .spawn(move || {
            let flush = |pending: &mut Vec<FsChange>| {
                let mut batch = dedup(std::mem::take(pending));
                {
                    let mut known = known_for_flush.lock().expect("known paths poisoned");
                    refine_with_known(&root_for_flush, &policy_for_flush, &mut known, &mut batch);
                    // M258：新出现的目录要把子孙一起带出去（改名只报目录本身，前端补不出来）；
                    // 惰性目录只带一行（§4.3）。
                    expand_new_dir_subtrees(
                        &root_for_flush,
                        &policy_for_flush,
                        &mut known,
                        &mut batch,
                    );
                }
                if !batch.is_empty() {
                    on_batch(batch);
                }
            };
            let mut pending: Vec<FsChange> = Vec::new();
            loop {
                match rx.recv() {
                    Ok(batch) => pending.extend(batch),
                    Err(_) => {
                        if !pending.is_empty() {
                            flush(&mut pending);
                        }
                        return; // watcher 已 drop
                    }
                }
                loop {
                    match rx.recv_timeout(DEBOUNCE) {
                        Ok(batch) => pending.extend(batch),
                        Err(mpsc::RecvTimeoutError::Timeout) => break,
                        Err(mpsc::RecvTimeoutError::Disconnected) => {
                            flush(&mut pending);
                            return;
                        }
                    }
                }
                flush(&mut pending);
            }
        })
        .map_err(|e| CommandError::new("fs_watch_failed", format!("无法启动监听线程：{e}")))?;

    Ok(VaultWatcher {
        _watcher: watcher,
        known,
        load_id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// 无 tempfile 依赖（同 config.rs 的纪律）：在 `$TMPDIR` **独占新建**唯一目录，Drop 时递归删除。
    /// 目录名带 pid + 序号 + 随机段，且用 `create_dir` 而非 `create_dir_all`：pid 会被系统回收，
    /// crash 残留的旧目录会被 `create_dir_all` 静默复用；撞名即换随机段重试（同
    /// `link_graph.rs` 的 `TempVaultDir`）。
    struct TempVault(PathBuf);
    static SEQ: AtomicU32 = AtomicU32::new(0);

    impl TempVault {
        fn new() -> Self {
            Self::in_parent(&std::env::temp_dir())
        }

        /// 在指定父目录下独占新建 vault 目录（命名 / 撞名重试 / Drop 清理同 [`Self::new`]）。
        /// 跨组用例（setgid 被平台静默清位）用它把 vault 放到 `/tmp`：该目录的 group 可能
        /// 不属于当前用户，而 `$TMPDIR` 的 group 通常属于——两者形成 group 差，不依赖本机
        /// 具体 group 名、也不要求 root。
        fn in_parent(parent: &Path) -> Self {
            for _ in 0..16 {
                let path = parent.join(format!(
                    "lumir-fs-test-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, Ordering::Relaxed),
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
        /// 造混合类型 fixture：md / 代码 / 图片字节 / 无扩展名文本 / 嵌套目录 / 忽略集。
        fn with_fixture() -> Self {
            let v = Self::new();
            let r = &v.0;
            std::fs::write(r.join("note.md"), "# hello").unwrap();
            std::fs::write(r.join("main.rs"), "fn main() {}").unwrap();
            std::fs::write(r.join("pic.png"), [0x89, 0x50, 0x4e, 0x47]).unwrap();
            std::fs::write(r.join("LICENSE"), "MIT").unwrap();
            std::fs::create_dir_all(r.join("sub/deep")).unwrap();
            std::fs::write(r.join("sub/deep/a.txt"), "a").unwrap();
            std::fs::create_dir_all(r.join(".git/objects")).unwrap();
            std::fs::write(r.join(".git/HEAD"), "ref").unwrap();
            std::fs::write(r.join(".DS_Store"), [0u8; 4]).unwrap();
            std::fs::create_dir_all(r.join("node_modules/pkg")).unwrap();
            std::fs::write(r.join("node_modules/pkg/index.js"), "x").unwrap();
            v
        }
    }

    impl Drop for TempVault {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    impl TempVault {
        /// 无用户规则来源的策略（只剩 `hidden` / `lazy` 两档默认名）：既有断言大多只关心忽略集。
        fn policy(&self) -> IgnorePolicy {
            self.policy_with(&[])
        }

        /// 指定用户规则来源清单的策略（`vault.rule_files` 的形状），两档取代码内置默认地图。
        fn policy_with(&self, rule_files: &[&str]) -> IgnorePolicy {
            let list: Vec<String> = rule_files.iter().map(|s| s.to_string()).collect();
            let defaults = crate::config::VaultConfig::default();
            IgnorePolicy::load(&self.0, &list, &defaults.ignore)
        }

        /// 出厂默认清单（`[".gitignore", ".git/info/exclude"]`）。
        fn default_policy(&self) -> IgnorePolicy {
            self.policy_with(&[".gitignore", ".git/info/exclude"])
        }
    }

    #[test]
    fn scan_lists_all_types_and_applies_ignore_set() {
        let v = TempVault::with_fixture();
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert!(paths.contains(&"note.md"));
        assert!(paths.contains(&"main.rs"));
        assert!(paths.contains(&"pic.png"));
        assert!(paths.contains(&"LICENSE"));
        assert!(paths.contains(&"sub"));
        assert!(paths.contains(&"sub/deep"));
        assert!(paths.contains(&"sub/deep/a.txt"));
        // hidden 档：自身与子孙都不出现
        assert!(!paths.iter().any(|p| p.contains(".git")));
        assert!(!paths.iter().any(|p| p.contains(".DS_Store")));
        // lazy 档（默认 12 名）：自身出一行惰性条目，子孙不进枚举
        let nm = entries
            .iter()
            .find(|e| e.path == "node_modules")
            .expect("node_modules 出惰性行");
        assert!(nm.lazy && nm.kind == FsEntryKind::Dir);
        assert!(!paths.iter().any(|p| p.starts_with("node_modules/")));

        let note = entries.iter().find(|e| e.path == "note.md").unwrap();
        assert_eq!(note.kind, FsEntryKind::File);
        assert_eq!(note.size, 7);
        assert!(note.mtime_ms.is_some());
        let sub = entries.iter().find(|e| e.path == "sub").unwrap();
        assert_eq!(sub.kind, FsEntryKind::Dir);
        // 排序确定（按路径字典序）
        let mut sorted = paths.clone();
        sorted.sort_unstable();
        assert_eq!(paths, sorted);
    }

    #[test]
    fn scan_rejects_non_dir_root() {
        let v = TempVault::new();
        let f = v.0.join("f.txt");
        std::fs::write(&f, "x").unwrap();
        let err = scan_workspace(&f, &v.policy()).unwrap_err();
        assert_eq!(err.code, "fs_root_not_dir");
    }

    #[cfg(unix)]
    #[test]
    fn scan_does_not_follow_symlink_loop() {
        let v = TempVault::with_fixture();
        // 循环 symlink：sub/loop 指回 vault 根。跟随会沿链接重复枚举直至 ELOOP。
        std::os::unix::fs::symlink(&v.0, v.0.join("sub/loop")).unwrap();
        let entries = scan_workspace(&v.0, &v.policy()).expect("symlink 循环不应导致扫描失败");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        // symlink 条目按文件列出，不递归展开
        assert!(paths.contains(&"sub/loop"));
        assert_eq!(
            entries.iter().find(|e| e.path == "sub/loop").unwrap().kind,
            FsEntryKind::File
        );
        assert!(
            !paths.iter().any(|p| p.starts_with("sub/loop/")),
            "symlink 不应被展开枚举：{paths:?}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn scan_does_not_expand_external_symlink() {
        let v = TempVault::with_fixture();
        // Obsidian 常见模式：attachments 是指向 vault 外目录的 symlink
        let outside = TempVault::new();
        std::fs::create_dir_all(outside.0.join("attachments/deep")).unwrap();
        std::fs::write(outside.0.join("attachments/deep/x.png"), [0u8; 4]).unwrap();
        std::os::unix::fs::symlink(outside.0.join("attachments"), v.0.join("attachments")).unwrap();
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        // symlink 本身作为条目出现，但 vault 外的内容不被枚举进树
        assert!(paths.contains(&"attachments"));
        assert!(
            !paths.iter().any(|p| p.starts_with("attachments/")),
            "外部 symlink 不应被展开枚举：{paths:?}"
        );
    }

    #[test]
    fn resolve_rejects_escape_and_absolute() {
        let v = TempVault::with_fixture();
        let cases = ["../outside", "sub/../../etc/passwd", "/etc/passwd"];
        for c in cases {
            let err = resolve_in_vault(&v.0, c).unwrap_err();
            assert_eq!(err.code, "fs_path_escape", "case: {c}");
        }
        let err = resolve_in_vault(&v.0, "missing.txt").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        assert!(resolve_in_vault(&v.0, "note.md").is_ok());
        assert!(resolve_in_vault(&v.0, "sub/deep/a.txt").is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlink_escape() {
        let v = TempVault::with_fixture();
        let outside = TempVault::new();
        std::fs::write(outside.0.join("secret.txt"), "secret").unwrap();
        std::os::unix::fs::symlink(outside.0.join("secret.txt"), v.0.join("link.txt")).unwrap();
        let err = read_text_file(&v.0, "link.txt").unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
    }

    #[test]
    fn read_text_file_ok_and_invalid_utf8() {
        let v = TempVault::with_fixture();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
        // GBK 编码的"中文"不是合法 UTF-8
        std::fs::write(v.0.join("gbk.txt"), [0xd6, 0xd0, 0xce, 0xc4]).unwrap();
        let err = read_text_file(&v.0, "gbk.txt").unwrap_err();
        assert_eq!(err.code, "fs_invalid_utf8");
        assert!(err.message.contains("UTF-8"));
        // 目录按"不是文件"拒绝
        let err = read_text_file(&v.0, "sub").unwrap_err();
        assert_eq!(err.code, "fs_not_a_file");
    }

    /// vault 外只读读取通道（change quick-open-file-oct23 的 `fs-io` ADDED）的五条拒绝路径
    /// 与一条正常读。判据落在**错误码**上（上屏文案按 code 取，码错 = 用户看到错的人话）。
    #[test]
    fn read_external_text_ok_and_rejections() {
        let v = TempVault::with_fixture();
        let note = v.0.join("note.md");
        let note_abs = note.to_str().unwrap().to_string();
        let text = read_external_text(&note_abs).unwrap();
        assert_eq!(text.content, "# hello");
        // 返回的是 canonicalize 后的真实路径（macOS 上 /tmp → /private/tmp 这类别名由它归一）。
        assert_eq!(text.path, note.canonicalize().unwrap().to_str().unwrap());

        // 相对路径 / 裸文件名：拒绝（`fs_path_invalid`，D172 无占位符）。
        for bad in ["note.md", "sub/deep/a.txt", "./note.md"] {
            let err = read_external_text(bad).unwrap_err();
            assert_eq!(err.code, "fs_path_invalid", "case: {bad}");
        }
        // 含 `..` 段的绝对路径：形状不认（即使归一化后会落在同一文件）。
        let dotdot = format!("{}/../{}", v.0.display(), "note.md");
        let err = read_external_text(&dotdot).unwrap_err();
        assert_eq!(err.code, "fs_path_invalid");
        // 目录：`fs_not_a_file`（带 rel）。
        let dir = v.0.join("sub");
        let err = read_external_text(dir.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "fs_not_a_file");
        assert_eq!(err.params.get("rel").map(String::as_str), dir.to_str());
        // 不存在的路径：`fs_not_found`。
        let missing = v.0.join("nope.md");
        let err = read_external_text(missing.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        // 非法 UTF-8：与 vault 内读取同码（MUST NOT 发明平行 code）。
        let gbk = v.0.join("gbk.txt");
        std::fs::write(&gbk, [0xd6, 0xd0, 0xce, 0xc4]).unwrap();
        let err = read_external_text(gbk.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "fs_invalid_utf8");
        // 超限：稀疏文件，metadata 报超限即拒（不分配对应内存）。
        let big = v.0.join("big.txt");
        std::fs::File::create(&big)
            .unwrap()
            .set_len(ATTACHMENT_MAX_BYTES + 1)
            .unwrap();
        let err = read_external_text(big.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "fs_too_large");
    }

    /// 符号链接**跟随**（不是拒绝）：`/tmp` 本身就是符号链接，拒绝会把最常见的临时路径一起
    /// 拒掉。这里用一条指向常规文件的链接钉住「归一化后是常规文件即放行」。
    #[cfg(unix)]
    #[test]
    fn read_external_text_follows_symlink_to_regular_file() {
        let v = TempVault::with_fixture();
        let target = v.0.join("note.md");
        let link = v.0.join("link.md");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let text = read_external_text(link.to_str().unwrap()).unwrap();
        assert_eq!(text.content, "# hello");
        // 符号链接也被归一到真实文件路径：归属解析因此不会把同一条软链算成别处的文件。
        assert_eq!(text.path, target.canonicalize().unwrap().to_str().unwrap());
    }

    #[test]
    fn list_external_dir_returns_one_sorted_level_without_writes() {
        let v = TempVault::with_fixture();
        let root = v.0.canonicalize().unwrap();
        let note = root.join("note.md");
        let before = std::fs::read(&note).unwrap();
        let before_mtime = std::fs::metadata(&note).unwrap().modified().unwrap();
        let entries = list_external_dir(root.to_str().unwrap()).unwrap();
        let paths: Vec<String> = entries.iter().map(|entry| entry.path.clone()).collect();
        assert_eq!(
            paths,
            vec![
                root.join(".DS_Store").to_string_lossy().into_owned(),
                root.join(".git").to_string_lossy().into_owned(),
                root.join("LICENSE").to_string_lossy().into_owned(),
                root.join("main.rs").to_string_lossy().into_owned(),
                root.join("node_modules").to_string_lossy().into_owned(),
                root.join("note.md").to_string_lossy().into_owned(),
                root.join("pic.png").to_string_lossy().into_owned(),
                root.join("sub").to_string_lossy().into_owned(),
            ]
        );
        assert!(entries
            .iter()
            .all(|entry| entry.kind == FsEntryKind::File || entry.kind == FsEntryKind::Dir));
        assert_eq!(entries.last().unwrap().kind, FsEntryKind::Dir);
        assert!(!paths.iter().any(|path| path.ends_with("deep/a.txt")));
        assert_eq!(std::fs::read(&note).unwrap(), before);
        assert_eq!(
            std::fs::metadata(&note).unwrap().modified().unwrap(),
            before_mtime
        );
    }

    #[test]
    fn list_external_dir_rejects_relative_parent_missing_and_file() {
        let v = TempVault::with_fixture();
        for bad in ["note.md", "sub/deep", "./sub"] {
            assert_eq!(list_external_dir(bad).unwrap_err().code, "fs_path_invalid");
        }
        let dotdot = format!("{}/../{}", v.0.display(), v.0.display());
        assert_eq!(
            list_external_dir(&dotdot).unwrap_err().code,
            "fs_path_invalid"
        );
        let missing = v.0.join("missing");
        assert_eq!(
            list_external_dir(missing.to_str().unwrap())
                .unwrap_err()
                .code,
            "fs_not_found"
        );
        let file = v.0.join("note.md");
        assert_eq!(
            list_external_dir(file.to_str().unwrap()).unwrap_err().code,
            "fs_path_invalid"
        );
    }

    #[test]
    fn read_attachment_ok_and_oversize_rejected_without_read() {
        let v = TempVault::with_fixture();
        let b64 = read_attachment(&v.0, "pic.png").unwrap();
        assert_eq!(b64, base64_encode(&[0x89, 0x50, 0x4e, 0x47]));

        // 稀疏文件：set_len 不占磁盘实际空间，metadata 报超限即拒、不分配内存
        let big = v.0.join("big.bin");
        std::fs::File::create(&big)
            .unwrap()
            .set_len(ATTACHMENT_MAX_BYTES + 1)
            .unwrap();
        let err = read_attachment(&v.0, "big.bin").unwrap_err();
        assert_eq!(err.code, "fs_too_large");
    }

    #[test]
    fn base64_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn watch_delivers_batched_changes_and_respects_ignore_set() {
        let v = TempVault::with_fixture();
        // FSEvents 按"历史事件点"对齐流起点：fixture 写入后先静置，让流的起点
        // 落在 fixture 之后，否则首批事件会带上 fixture 的 Create 标志。
        std::thread::sleep(Duration::from_millis(700));
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &v.policy(), move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        // 与 open_vault 同序：watch 后枚举播种，已知路径的重放 Create 修正为 Modified
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));

        // FSEvents 流注册需要时间；注册完成前的变更会以粗粒度 kind 上报
        std::thread::sleep(Duration::from_millis(500));
        std::fs::write(v.0.join("new.md"), "n").unwrap();
        std::fs::write(v.0.join("note.md"), "# hello v2").unwrap();
        std::fs::remove_file(v.0.join("main.rs")).unwrap();
        std::fs::write(v.0.join(".git/NEW"), "x").unwrap();

        let batch = rx
            .recv_timeout(Duration::from_secs(5))
            .expect("batch within 5s");
        let has =
            |kind: FsChangeKind, path: &str| batch.iter().any(|c| c.kind == kind && c.path == path);
        assert!(has(FsChangeKind::Created, "new.md"), "batch: {batch:?}");
        assert!(has(FsChangeKind::Modified, "note.md"), "batch: {batch:?}");
        assert!(has(FsChangeKind::Deleted, "main.rs"), "batch: {batch:?}");
        // created 携带 entry_kind，前端据此知道新节点是文件还是目录；deleted 为 null
        let new_entry = batch.iter().find(|c| c.path == "new.md").unwrap();
        assert_eq!(new_entry.entry_kind, Some(FsEntryKind::File));
        let del_entry = batch.iter().find(|c| c.path == "main.rs").unwrap();
        assert_eq!(del_entry.entry_kind, None);
        assert!(
            !batch.iter().any(|c| c.path.contains(".git")),
            "batch: {batch:?}"
        );
        // 同路径去重
        let mut paths: Vec<&str> = batch.iter().map(|c| c.path.as_str()).collect();
        let before = paths.len();
        paths.sort_unstable();
        paths.dedup();
        assert_eq!(before, paths.len(), "batch: {batch:?}");
    }

    /// backlog 32 / finding `20260925-worker-fix-closeout-bug-watch` 的后端回归锚点：外部在
    /// vault 里新建目录（连同其中文件）**必须**由 watch 增量带出——不是「等重启全量重扫」。
    ///
    /// 与真机验收 harness 的 `vaultWrite` 同形（`mkdirp(dirname)` 后写文件），也覆盖 seed 行为：
    /// 播种集来自写入前的全量枚举，**不得**把随后的新目录吞成 Modified（它不在播种集里 → Created）。
    #[test]
    fn watch_delivers_external_new_dir_with_nested_file() {
        let v = TempVault::with_fixture();
        // FSEvents 流起点对齐：先静置，避免 fixture 的 Create 混进断言用的批次（同既有两个 watch 测试）
        std::thread::sleep(Duration::from_millis(700));
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &v.policy(), move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        // 与 open_vault 同序：watch 后枚举播种（此刻 restyle-dir 还不存在）
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));

        std::thread::sleep(Duration::from_millis(500));
        std::fs::create_dir(v.0.join("restyle-dir")).unwrap();
        std::fs::write(v.0.join("restyle-dir/note-in-dir.md"), "# x\n").unwrap();

        let batch = rx
            .recv_timeout(Duration::from_secs(5))
            .expect("batch within 5s");
        let has =
            |kind: FsChangeKind, path: &str| batch.iter().any(|c| c.kind == kind && c.path == path);
        assert!(
            has(FsChangeKind::Created, "restyle-dir"),
            "外部新建目录必须进增量，batch: {batch:?}"
        );
        assert!(
            has(FsChangeKind::Created, "restyle-dir/note-in-dir.md"),
            "目录内新建文件必须进增量，batch: {batch:?}"
        );
        // entry_kind 由 flush 时的 metadata 填充：前端据此把新节点建成目录（可展开）而不是文件
        let dir_entry = batch.iter().find(|c| c.path == "restyle-dir").unwrap();
        assert_eq!(dir_entry.entry_kind, Some(FsEntryKind::Dir));
        let file_entry = batch
            .iter()
            .find(|c| c.path == "restyle-dir/note-in-dir.md")
            .unwrap();
        assert_eq!(file_entry.entry_kind, Some(FsEntryKind::File));
    }

    /// 收一批（多批合并）增量：`DEBOUNCE` 会把一次改名拆成多批，断言要看的是「这段时间里
    /// 前端一共被告知了什么」——单批口径会在批次切分上假红/假绿。
    fn collect_batches(rx: &mpsc::Receiver<Vec<FsChange>>, window: Duration) -> Vec<FsChange> {
        let deadline = std::time::Instant::now() + window;
        let mut out = Vec::new();
        loop {
            let left = deadline.saturating_duration_since(std::time::Instant::now());
            if left.is_zero() {
                return out;
            }
            match rx.recv_timeout(left) {
                Ok(batch) => out.extend(batch),
                Err(_) => return out,
            }
        }
    }

    /// M258 的后端回归锚点：**目录改名后，增量必须让前端把该目录的整棵子树收敛出来**。
    ///
    /// 现场（Alex 2026-09-27，`openspec-tutorial` → `openspec-tutorials`）：FSEvents 对目录
    /// 改名只报目录本身这一个新路径，子孙一个都不报。前端按 `deleted:old` 级联清掉旧子树
    /// （`src/tree.ts` 的 applyChanges）、按 `created:new` 建出一个**空的**目录节点 ⇒ 重命名后的
    /// 目录在树里永远展不开（改回原名亦然），直到重启全量重扫。不变量：**增量收敛后的模型 =
    /// 同一时刻的全量枚举**——所以新路径下的每个条目都必须有增量条目送达。
    ///
    /// 两个方向都测（改名 + 改回原名），与用户报告的路径逐字同形。
    #[test]
    fn watch_dir_rename_delivers_full_subtree() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join("tutorial/deep")).unwrap();
        std::fs::write(v.0.join("tutorial/a.md"), "# a\n").unwrap();
        std::fs::write(v.0.join("tutorial/deep/b.txt"), "b\n").unwrap();
        std::thread::sleep(Duration::from_millis(700));
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &v.policy(), move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));
        std::thread::sleep(Duration::from_millis(500));

        // 方向一：tutorial → tutorials（用户现场：加一个 s）
        std::fs::rename(v.0.join("tutorial"), v.0.join("tutorials")).unwrap();
        let renamed = collect_batches(&rx, Duration::from_millis(1500));
        let view = |path: &str| renamed.iter().find(|c| c.path == path);
        for (path, kind) in [
            ("tutorials", FsEntryKind::Dir),
            ("tutorials/a.md", FsEntryKind::File),
            ("tutorials/deep", FsEntryKind::Dir),
            ("tutorials/deep/b.txt", FsEntryKind::File),
        ] {
            let Some(entry) = view(path) else {
                panic!("改名后新路径 {path} 必须进增量（前端靠它建出子树），批次：{renamed:?}");
            };
            assert_ne!(
                entry.kind,
                FsChangeKind::Deleted,
                "{path} 在磁盘上存在，不得报成删除，批次：{renamed:?}"
            );
            assert_eq!(
                entry.entry_kind,
                Some(kind),
                "{path} 的 entry_kind 必须由磁盘元数据填准，批次：{renamed:?}"
            );
        }
        assert!(
            renamed
                .iter()
                .any(|c| c.path == "tutorial" && c.kind == FsChangeKind::Deleted),
            "旧路径要报删除（前端据此摘掉旧行），批次：{renamed:?}"
        );

        // 方向二：改回原名（用户报告「改回旧名字依然无法展开」的那一半）
        std::fs::rename(v.0.join("tutorials"), v.0.join("tutorial")).unwrap();
        let restored = collect_batches(&rx, Duration::from_millis(1500));
        for path in [
            "tutorial",
            "tutorial/a.md",
            "tutorial/deep",
            "tutorial/deep/b.txt",
        ] {
            let Some(entry) = restored.iter().find(|c| c.path == path) else {
                panic!("改回原名后 {path} 必须进增量，批次：{restored:?}");
            };
            assert_ne!(
                entry.kind,
                FsChangeKind::Deleted,
                "{path} 在磁盘上存在，不得报成删除，批次：{restored:?}"
            );
        }
    }

    /// `refine_with_known` 的三条口径（seed 行为）逐条钉住——外部新建目录那条 finding 若再被
    /// 怀疑，先看这里：播种集只影响**已在集内**的路径（重放的 Create 修正为 Modified），
    /// 新目录仍是 Created，消失的路径一律 Deleted。
    #[test]
    fn refine_with_known_keeps_new_dir_created_and_normalizes_seeded_replay() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join("seeded-dir")).unwrap();
        std::fs::create_dir_all(v.0.join("brand-new-dir")).unwrap();
        let mut known: HashSet<String> = ["seeded-dir".to_string()].into_iter().collect();
        let mut changes = vec![
            // 播种过的路径被 FSEvents 重放为 Create → 修正为 Modified（不得当成新建）
            FsChange {
                kind: FsChangeKind::Created,
                path: "seeded-dir".into(),
                entry_kind: None,
                lazy: false,
            },
            // 不在播种集里的新目录 → 保持 Created，且 entry_kind 填成 dir
            FsChange {
                kind: FsChangeKind::Created,
                path: "brand-new-dir".into(),
                entry_kind: None,
                lazy: false,
            },
            // 路径已不存在 → 一律 Deleted（无论事件说它是什么）
            FsChange {
                kind: FsChangeKind::Modified,
                path: "gone-dir".into(),
                entry_kind: None,
                lazy: false,
            },
        ];
        refine_with_known(&v.0, &v.policy(), &mut known, &mut changes);
        assert_eq!(
            changes[0].kind,
            FsChangeKind::Modified,
            "播种过的路径是重放"
        );
        assert_eq!(changes[0].entry_kind, Some(FsEntryKind::Dir));
        assert_eq!(
            changes[1].kind,
            FsChangeKind::Created,
            "新目录不得被播种集吞掉"
        );
        assert_eq!(changes[1].entry_kind, Some(FsEntryKind::Dir));
        assert_eq!(changes[2].kind, FsChangeKind::Deleted);
        assert_eq!(changes[2].entry_kind, None, "deleted 一律不带 entry_kind");
        assert!(known.contains("brand-new-dir"), "新目录应进已知集");
    }

    /// `expand_new_dir_subtrees` 的纯函数那一半（M258）：不管事件形状如何，新出现的目录都要
    /// 把子孙补全——批次覆盖该子树在磁盘上的**全部**条目（逐条 kind / entry_kind 与磁盘一致、
    /// 父先于子），忽略集命中的名字一条都不进，已带事件的路径不重复也不被覆盖。
    ///
    /// 与 `watch_dir_rename_delivers_full_subtree`（跑真 FSEvents 流）分工：那条证明「改名真的
    /// 只报目录本身、修复后批次够用」，这条在不依赖事件时序的形状矩阵上钉住补全判定本身。
    #[test]
    fn expand_new_dir_subtrees_covers_subtree_and_respects_ignore_set() {
        let v = TempVault::new();
        // 形状：层深 3、宽度 3，混入三类忽略集条目（目录 / 文件 / 保存 tmp ghost）
        let shape: &[(&str, FsEntryKind)] = &[
            ("outer/a.md", FsEntryKind::File),
            ("outer/deep", FsEntryKind::Dir),
            ("outer/deep/b.txt", FsEntryKind::File),
            ("outer/deep/deeper", FsEntryKind::Dir),
            ("outer/deep/deeper/c.md", FsEntryKind::File),
            ("outer/sib", FsEntryKind::Dir),
            ("outer/sib/d.md", FsEntryKind::File),
            ("outer/node_modules", FsEntryKind::Dir),
            ("outer/node_modules/pkg", FsEntryKind::Dir),
            ("outer/node_modules/pkg/index.js", FsEntryKind::File),
            ("outer/.DS_Store", FsEntryKind::File),
            ("outer/.note.md.lumir-123", FsEntryKind::File),
        ];
        let mut expected: Vec<(&str, FsEntryKind)> = vec![("outer", FsEntryKind::Dir)];
        for (rel, kind) in shape {
            let full = v.0.join(rel);
            match kind {
                FsEntryKind::Dir => std::fs::create_dir_all(&full).unwrap(),
                FsEntryKind::File => {
                    std::fs::create_dir_all(full.parent().unwrap()).unwrap();
                    std::fs::write(&full, "x").unwrap();
                }
            }
            if rel.contains(".DS_Store") || rel.ends_with("lumir-123") {
                continue; // hidden 档命中：磁盘上有，但不得进批次（与枚举同口径）
            }
            if rel.starts_with("outer/node_modules/") {
                continue; // lazy 档的子孙不补（祖先命中即定格）
            }
            expected.push((rel, *kind));
        }

        let mut known = HashSet::new();
        let mut batch = vec![FsChange {
            kind: FsChangeKind::Created,
            path: "outer".into(),
            entry_kind: Some(FsEntryKind::Dir),
            lazy: false,
        }];
        expand_new_dir_subtrees(&v.0, &v.policy(), &mut known, &mut batch);

        for (rel, kind) in &expected {
            let Some(hit) = batch.iter().find(|c| c.path == *rel) else {
                panic!("{rel} 必须在批次里（前端靠它建出子树），批次：{batch:?}");
            };
            assert_eq!(hit.kind, FsChangeKind::Created, "{rel}");
            assert_eq!(hit.entry_kind, Some(*kind), "{rel} 的类型必须与磁盘一致");
        }
        // 反向：不多不少——批次里的条目数 = 该子树里未被忽略的条目数
        assert_eq!(batch.len(), expected.len(), "批次：{batch:?}");
        // 父先于子（前端按路径深度排序后逐个 upsert；批次自身也保持这个次序）
        for (rel, _) in &expected {
            let Some((parent, _)) = rel.rsplit_once('/') else {
                continue;
            };
            let child_at = batch.iter().position(|c| c.path == *rel).unwrap();
            let parent_at = batch.iter().position(|c| c.path == parent).unwrap();
            assert!(parent_at < child_at, "{parent} 必须先于 {rel} 入批次");
        }
        // 补出来的路径进已知集：后续事件按 Modified 归因，不重复报 Created
        //（批次里原本就有的那条由 refine_with_known 负责写 known，这条测试没跑 refine）
        for (rel, _) in &expected {
            if *rel == "outer" {
                continue;
            }
            assert!(known.contains(*rel), "{rel} 应进已知集");
        }

        // 已带事件的路径不重复、不被覆盖（它自带的 kind 由 refine 按磁盘现状定过，更权威）
        let mut batch_with_event = vec![
            FsChange {
                kind: FsChangeKind::Created,
                path: "outer".into(),
                entry_kind: Some(FsEntryKind::Dir),
                lazy: false,
            },
            FsChange {
                kind: FsChangeKind::Modified,
                path: "outer/deep".into(),
                entry_kind: Some(FsEntryKind::Dir),
                lazy: false,
            },
        ];
        expand_new_dir_subtrees(
            &v.0,
            &v.policy(),
            &mut HashSet::new(),
            &mut batch_with_event,
        );
        let dupes: Vec<&FsChange> = batch_with_event
            .iter()
            .filter(|c| c.path == "outer/deep")
            .collect();
        assert_eq!(dupes.len(), 1, "同一路径只留一条：{batch_with_event:?}");
        assert_eq!(dupes[0].kind, FsChangeKind::Modified, "既有条目不得被覆盖");

        // 反向输入：只有**文件**新建时不得凭空补出任何条目（补全只对目录生效）
        let mut file_only = vec![FsChange {
            kind: FsChangeKind::Created,
            path: "outer/a.md".into(),
            entry_kind: Some(FsEntryKind::File),
            lazy: false,
        }];
        expand_new_dir_subtrees(&v.0, &v.policy(), &mut HashSet::new(), &mut file_only);
        assert_eq!(file_only.len(), 1, "文件不进补全路径：{file_only:?}");
    }

    #[test]
    fn document_save_checks_revision_and_replaces_atomically() {
        let v = TempVault::with_fixture();
        let revision = file_revision(&v.0, "note.md").unwrap();
        let next = save_document(&v.0, "note.md", &revision, "# changed").unwrap();
        assert_ne!(revision, next);
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# changed");
        let err = save_document(&v.0, "note.md", &revision, "stale").unwrap_err();
        assert_eq!(err.code, "document_conflict");
    }

    /// 已有文本文档的 Unix permission bits 在保存后保持：0751 可执行脚本保存后 MUST NOT 变成
    /// tmp 的默认权限 0644（本轮修复的原始缺陷）。
    #[test]
    fn document_save_preserves_unix_mode_of_existing_document() {
        use std::os::unix::fs::PermissionsExt;
        let v = TempVault::new();
        let target = v.0.join("deploy.sh");
        std::fs::write(&target, "#!/bin/sh\necho old\n").unwrap();
        std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o751)).unwrap();
        let revision = file_revision(&v.0, "deploy.sh").unwrap();
        save_document(&v.0, "deploy.sh", &revision, "#!/bin/sh\necho new\n").unwrap();
        assert_eq!(
            read_text_file(&v.0, "deploy.sh").unwrap(),
            "#!/bin/sh\necho new\n"
        );
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
            0o751,
            "保存 MUST 继承既有文档的 permission bits"
        );
        assert_no_lumir_tmp(&v.0);
    }

    /// **特殊位（setgid）保真**：macOS 的 `fchmod` 对「group 不在调用者组列表」的文件会
    /// **返回成功但静默清掉 setgid**（02745 → 0745）。只看返回值等于把「没保住」报成保存
    /// 成功，rename 之后目标的可执行 / setgid 语义就丢了。
    ///
    /// 构造不硬编码本机 group、不要求 root：原文件在 `$TMPDIR` 的 vault 里创建（group 通常
    /// 属于当前用户，setgid 可设），chmod 后 rename 进 `/tmp` 下的 vault（该目录 group 可能
    /// 不属于当前用户，于是写核心创建的 tmp 与原文件 group 不同）。
    ///
    /// 断言只接受两种互斥终态：
    /// - 平台能精确保留 ⇒ `Ok`，内容与 mode（含 setgid）都正确；
    /// - 平台无法保留 ⇒ `Err`（`document_write_failed`），目标内容与 mode 原样、tmp 清理。
    ///   旧实现（只看 `set_permissions` 返回值）在第二种情况下报 `Ok` 且 mode 已丢 ⇒ 红。
    #[test]
    fn document_save_preserves_setgid_or_fails_without_touching_target() {
        use std::os::unix::fs::PermissionsExt;
        let v = TempVault::in_parent(Path::new("/tmp"));
        let staging = TempVault::new();
        let staged = staging.0.join("deploy.sh");
        std::fs::write(&staged, "#!/bin/sh\necho old\n").unwrap();
        std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o2745)).unwrap();
        // 输入面必须成立：staging 目录里 setgid 能设上。构造前提失败不是「平台无法保留」，
        // 静默跳过只会变成假绿。
        assert_eq!(
            std::fs::metadata(&staged).unwrap().permissions().mode() & 0o7777,
            0o2745,
            "staging 目录里必须能设上 setgid"
        );
        let target = v.0.join("deploy.sh");
        std::fs::rename(&staged, &target).unwrap();
        let before = std::fs::read(&target).unwrap();
        let revision = file_revision(&v.0, "deploy.sh").unwrap();

        match save_document(&v.0, "deploy.sh", &revision, "#!/bin/sh\necho new\n") {
            Ok(_) => {
                assert_eq!(
                    read_text_file(&v.0, "deploy.sh").unwrap(),
                    "#!/bin/sh\necho new\n"
                );
                assert_eq!(
                    std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
                    0o2745,
                    "报成功就必须精确保留 setgid"
                );
            }
            Err(e) => {
                assert_eq!(e.code, "document_write_failed", "{e:?}");
                assert_eq!(
                    std::fs::read(&target).unwrap(),
                    before,
                    "失败 MUST NOT 覆盖目标内容"
                );
                assert_eq!(
                    std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
                    0o2745,
                    "失败 MUST NOT 改动目标 mode"
                );
            }
        }
        assert_no_lumir_tmp(&v.0);
    }

    /// 裁决 D1 的落点：可保存面 = 注册表全部文本类（md / 代码扩展 / 未收录扩展 /
    /// 无扩展名），image/binary 类被拒。拒绝清单是 Rust 侧第二份表，与
    /// `src/preview/attachments.ts` 的对账在 tests/unit/registry-drift.test.ts。
    #[test]
    fn document_save_allows_text_classes_and_rejects_image_binary() {
        let v = TempVault::with_fixture();
        // 文本类全部放行，且真的原子替换落盘
        for rel in ["note.md", "main.rs", "LICENSE", "sub/deep/a.txt"] {
            let revision = file_revision(&v.0, rel).unwrap();
            let next = save_document(&v.0, rel, &revision, "edited").unwrap();
            assert_ne!(revision, next, "{rel} 保存后 revision 应变");
            assert_eq!(read_text_file(&v.0, rel).unwrap(), "edited", "{rel} 应落盘");
        }
        // image / binary 类被拒——且**发生在任何 IO 之前**（这些路径在 fixture 里不存在，
        // 若守卫晚于 resolve_in_vault 就会返回 fs_not_found 而不是 fs_read_only）
        for rel in [
            "pic.png",
            "logo.jpg",
            "manual.pdf",
            "bundle.zip",
            "song.mp3",
        ] {
            let err = save_document(&v.0, rel, "any", "nope").unwrap_err();
            assert_eq!(err.code, "fs_read_only", "{rel} 必须被拒");
        }
    }

    /// 拒绝清单的判定只按 basename 的最后一个点切分（与 attachments.ts 的 extensionOf 同口径）：
    /// 目录名里的点 / 大小写 / dotfile 都不能骗过守卫，也不能误伤文本类。
    #[test]
    fn document_save_extension_classification_matches_registry_rules() {
        let v = TempVault::with_fixture();
        // 大小写不敏感（.PNG 同样是图片）
        assert_eq!(
            save_document(&v.0, "pic.PNG", "any", "x").unwrap_err().code,
            "fs_read_only"
        );
        // 扩展名只看 basename：目录名含 .png 不构成拒绝理由
        std::fs::create_dir_all(v.0.join("a.png")).unwrap();
        std::fs::write(v.0.join("a.png/notes"), "orig").unwrap();
        let revision = file_revision(&v.0, "a.png/notes").unwrap();
        assert!(save_document(&v.0, "a.png/notes", &revision, "ok").is_ok());
        // dotfile 的「扩展名」是点后整串（.gitignore → gitignore），未收录即文本类
        std::fs::write(v.0.join(".gitignore"), "orig").unwrap();
        let revision = file_revision(&v.0, ".gitignore").unwrap();
        assert!(save_document(&v.0, ".gitignore", &revision, "ok").is_ok());
    }

    /// 崩溃残留的 ghost（旧格式的固定名）不再与本次写入撞名：保存照常成功，残留本身不被
    /// 碰——它可能是别人在途的写入，删不得（M599），超龄后由枚举路径的 ghost 清扫回收。
    #[test]
    fn document_save_is_not_blocked_by_stale_ghost_tmp() {
        let v = TempVault::with_fixture();
        let ghost = v.0.join(format!(".note.md.lumir-{}", std::process::id()));
        std::fs::write(&ghost, "stale ghost").unwrap();
        let revision = file_revision(&v.0, "note.md").unwrap();
        let next = save_document(&v.0, "note.md", &revision, "# recovered").unwrap();
        assert_ne!(revision, next);
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# recovered");
        assert!(ghost.exists(), "写入方 MUST NOT 删除不是自己创建的残留");
    }

    /// **同进程并发写同一目标（M599）**：两条线程各拿一条独立 tmp，rename 落地的永远是一份
    /// **完整**内容。旧实现（tmp 名只带 pid）撞名时会删掉对方在途的 tmp，随后 rename 把对方
    /// 写了一半的内容顶成正式文件——两线程之一必然 `Rename` 失败，且读者能观察到半截内容。
    ///
    /// 两个判据同时钉住：
    /// - 双方都必须 `Ok(Written)`（旧实现必有一方 rename 失败）；
    /// - 运行期间读者轮询目标文件，任何一次快照都必须是「旧内容 / A / B」三者之一——半截 /
    ///   交错内容一次都不许出现（这正是本 finding 的损坏形态，端态比对抓不到）。
    #[test]
    fn atomic_write_concurrent_same_target_keeps_content_whole() {
        const ROUNDS: usize = 20;
        const BODY: usize = 256 * 1024;
        let v = TempVault::new();
        let target = v.0.join("note.md");
        let body_a = "A".repeat(BODY).into_bytes();
        let body_b = "B".repeat(BODY).into_bytes();
        let old = b"# old".to_vec();
        std::fs::write(&target, &old).unwrap();

        for round in 0..ROUNDS {
            let barrier = Arc::new(std::sync::Barrier::new(3));
            let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let mut writers = Vec::new();
            for body in [body_a.clone(), body_b.clone()] {
                let target = target.clone();
                let barrier = Arc::clone(&barrier);
                writers.push(std::thread::spawn(move || {
                    barrier.wait();
                    write_bytes_atomic(&target, &body, RenameGuard::Replace)
                }));
            }
            // 读者：只在目标可读时取样，停止信号由两个写者都返回后置位。
            let reader = {
                let target = target.clone();
                let barrier = Arc::clone(&barrier);
                let done = Arc::clone(&done);
                let (old, a, b) = (old.clone(), body_a.clone(), body_b.clone());
                std::thread::spawn(move || {
                    barrier.wait();
                    let mut seen = 0usize;
                    while !done.load(Ordering::Acquire) {
                        if let Ok(snapshot) = std::fs::read(&target) {
                            assert!(
                                snapshot == old || snapshot == a || snapshot == b,
                                "第 {round} 轮：目标出现了半截 / 交错内容（{} 字节）",
                                snapshot.len()
                            );
                            seen += 1;
                        }
                        std::hint::spin_loop();
                    }
                    seen
                })
            };
            for writer in writers {
                let outcome = writer.join().unwrap();
                assert!(
                    matches!(outcome, Ok(AtomicWriteOutcome::Written)),
                    "第 {round} 轮：并发写者必须各自成功，实际 {outcome:?}"
                );
            }
            done.store(true, Ordering::Release);
            assert!(
                reader.join().unwrap() > 0,
                "第 {round} 轮：读者应至少取样一次"
            );

            let landed = std::fs::read(&target).unwrap();
            assert!(
                landed == body_a || landed == body_b,
                "第 {round} 轮：落地内容既不是 A 也不是 B（{} 字节）",
                landed.len()
            );
            assert_no_lumir_tmp(&v.0);
        }
    }

    // -----------------------------------------------------------------------
    // CAS 窗口收窄（M470）
    // -----------------------------------------------------------------------

    /// 正向路径：新加的 rename 前守卫在「无外部改写」的普通保存上 MUST NOT 误报冲突。
    /// 连做两次保存（每次都拿上一次返回的 revision），两次都必须成功、内容都落盘。
    #[test]
    fn document_save_window_guard_does_not_false_report_on_normal_saves() {
        let v = TempVault::with_fixture();
        let first = file_revision(&v.0, "note.md").unwrap();
        let after_first = save_document(&v.0, "note.md", &first, "# first").unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# first");
        let after_second = save_document(&v.0, "note.md", &after_first, "# second").unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# second");
        assert_ne!(after_first, after_second, "每次保存 revision 都应前进");
        assert_eq!(after_second, file_revision(&v.0, "note.md").unwrap());
    }

    /// 反向路径之一：**换 inode** 的改写——外部编辑器常见的 rename-into-place。写完 tmp、
    /// `sync_all` 之后、rename 之前重取 stat 与快照不一致，写核心 MUST 拦下（`TargetChanged`），
    /// 外部内容不得被静默覆盖，tmp 一并清理。
    #[test]
    fn atomic_write_aborts_when_target_is_swapped_between_snapshot_and_rename() {
        let v = TempVault::with_fixture();
        let target = v.0.join("note.md");
        let snapshot = stat_snapshot(&target).unwrap();
        // 模拟窗口内被换掉：另建一份文件 rename 到位（换 inode，size/mtime 也变）
        let intruder = v.0.join("intruder.md");
        std::fs::write(&intruder, "# external edit").unwrap();
        std::fs::rename(&intruder, &target).unwrap();

        let err = write_bytes_atomic(
            &target,
            b"# overwritten",
            RenameGuard::ExpectSnapshot(&snapshot),
        )
        .unwrap_err();
        assert!(
            matches!(err, AtomicWriteError::TargetChanged),
            "换 inode 应判为目标已变更：{err:?}"
        );
        assert_eq!(
            read_text_file(&v.0, "note.md").unwrap(),
            "# external edit",
            "外部内容 MUST NOT 被静默覆盖"
        );
        assert_no_lumir_tmp(&v.0);
    }

    /// 反向路径之二：**同 inode 就地改写**——dev/ino 不变，只有 mtime/size 能抓到。这条守住
    /// 「五字段缺一不可」：丢掉 mtime/size 会漏掉这一类改写，丢掉 mode 会漏掉外部 `chmod`
    /// （见下一条用例）。改写取**同长度**内容，让 size
    /// 保持不变，判据只剩 mtime（macOS/APFS 纳秒精度）。
    #[test]
    fn atomic_write_aborts_when_target_is_rewritten_in_place_between_snapshot_and_rename() {
        let v = TempVault::with_fixture();
        let target = v.0.join("note.md");
        let snapshot = stat_snapshot(&target).unwrap();
        // "# hello" → "#world!"：同为 7 字节，inode 不变，只有 mtime 变
        std::fs::write(&target, "#world!").unwrap();
        let now = stat_snapshot(&target).unwrap();
        assert_eq!(now.ino, snapshot.ino, "本用例要的就是同 inode");
        assert_eq!(now.size, snapshot.size, "同长度：size 不参与判定");
        assert_ne!(now, snapshot, "同 inode 同长度的就地改写仍须被 mtime 区分");

        let err = write_bytes_atomic(
            &target,
            b"# overwritten",
            RenameGuard::ExpectSnapshot(&snapshot),
        )
        .unwrap_err();
        assert!(matches!(err, AtomicWriteError::TargetChanged));
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "#world!");
    }

    /// 冲突上报口径：写核心的 `TargetChanged` 在文档薄壳里映射成 `document_conflict`
    /// （与 CAS 校验同一错误码、同一句人话），不是通用写失败。
    #[test]
    fn write_document_atomic_maps_stale_snapshot_to_document_conflict() {
        let v = TempVault::with_fixture();
        let target = v.0.join("note.md");
        let snapshot = stat_snapshot(&target).unwrap();
        // 窗口内被换掉（把另一份文件 rename 到目标上，换 inode）
        std::fs::rename(v.0.join("main.rs"), &target).unwrap();

        let err = write_document_atomic(&target, "# mine", Some(&snapshot)).unwrap_err();
        assert_eq!(err.code, "document_conflict");
        assert_eq!(err.message, "文件已被外部修改，请先协调冲突");
        assert_eq!(
            read_text_file(&v.0, "note.md").unwrap(),
            "fn main() {}",
            "被换上的内容 MUST NOT 被覆盖"
        );
    }

    /// 反向路径之三：**外部 `chmod`**——内容、inode 全不变，只有 permission bits 变。mode 既
    /// 是保存后要继承的东西，也是快照的一部分，因此窗口内的 chmod 与内容改写同样判为
    /// 「目标已变更」：外部 chmod 的 mode 与内容都 MUST NOT 被本次写入覆盖。
    #[test]
    fn atomic_write_aborts_when_target_mode_changes_between_snapshot_and_rename() {
        use std::os::unix::fs::PermissionsExt;
        let v = TempVault::with_fixture();
        let target = v.0.join("note.md");
        std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o644)).unwrap();
        let snapshot = stat_snapshot(&target).unwrap();
        // 模拟窗口内被外部 chmod：内容 / inode 全不变，只有 mode 变
        std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o600)).unwrap();

        let err = write_bytes_atomic(
            &target,
            b"# overwritten",
            RenameGuard::ExpectSnapshot(&snapshot),
        )
        .unwrap_err();
        assert!(
            matches!(err, AtomicWriteError::TargetChanged),
            "外部 chmod 应判为目标已变更：{err:?}"
        );
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
            0o600,
            "外部 chmod 的 mode MUST NOT 被覆盖"
        );
        assert_no_lumir_tmp(&v.0);

        // 薄壳口径：同一情形在文档写入路径上按既有冲突语义收敛
        let err = write_document_atomic(&target, "# overwritten", Some(&snapshot)).unwrap_err();
        assert_eq!(err.code, "document_conflict");
        assert_eq!(err.message, "文件已被外部修改，请先协调冲突");
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
            0o600
        );
        assert_no_lumir_tmp(&v.0);
    }

    // -----------------------------------------------------------------------
    // 局部 patch 写入（change add-harness-probe §7，M301）
    // -----------------------------------------------------------------------

    fn edit(old: &str, new: &str) -> PatchEdit {
        PatchEdit {
            old_string: old.to_string(),
            new_string: new.to_string(),
        }
    }

    // -----------------------------------------------------------------------
    // 进程内 CAS 写互斥（change fix-concurrent-write-safety-dec23）
    // -----------------------------------------------------------------------

    /// 两个写者以**同一基准**同时起跑（`vault_patch` 用的 [`fs_patch_file`]）：1000 轮里必须
    /// **恰好一方成功、零双成功**，落败方拿到 `document_conflict`，落盘内容是胜者的完整结果。
    ///
    /// 旧实现只有 rename 前的 stat 守卫（收窄窗口、无互斥）：探针实测 1000 轮里 89 轮两边都返回
    /// ok，后写者静默覆盖先写者且被覆盖方拿不到任何冲突信号
    /// （`.local/probes/cross-vault-dec23/out/p1b.txt` F2）。
    #[test]
    fn concurrent_patchers_with_the_same_baseline_never_both_succeed() {
        const ROUNDS: usize = 1000;
        let v = TempVault::new();
        let policy = v.policy();
        let root = v.0.clone();
        for round in 0..ROUNDS {
            std::fs::write(root.join("note.md"), "base\n").unwrap();
            let baseline = file_revision(&root, "note.md").unwrap();
            let barrier = Arc::new(std::sync::Barrier::new(2));
            let results: Vec<Result<String, CommandError>> = std::thread::scope(|scope| {
                let handles: Vec<_> = ["A", "B"]
                    .into_iter()
                    .map(|mark| {
                        let root = &root;
                        let policy = &policy;
                        let baseline = baseline.clone();
                        let barrier = Arc::clone(&barrier);
                        scope.spawn(move || {
                            barrier.wait();
                            fs_patch_file(root, policy, "note.md", &[edit("base", mark)], &baseline)
                        })
                    })
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap()).collect()
            });
            let ok = results.iter().filter(|r| r.is_ok()).count();
            assert_eq!(
                ok, 1,
                "第 {round} 轮：必须恰好一方成功（零双成功、零双失败）：{results:?}"
            );
            let loser = results
                .iter()
                .find_map(|r| r.as_ref().err())
                .expect("恰好一方失败");
            assert_eq!(
                loser.code, "document_conflict",
                "第 {round} 轮：落败方必须拿到 document_conflict：{loser:?}"
            );
            let landed = std::fs::read_to_string(root.join("note.md")).unwrap();
            assert!(
                landed == "A\n" || landed == "B\n",
                "第 {round} 轮：落盘内容必须是胜者的完整结果：{landed:?}"
            );
        }
    }

    /// 同一个判据在**编辑器保存**（[`save_document`]）上成立：两个保存者以同一 revision 同时起跑，
    /// 恰好一方成功。保存与 patch 共用同一把进程内锁（[`CAS_WRITE_LOCK`]）。
    #[test]
    fn concurrent_savers_with_the_same_baseline_never_both_succeed() {
        const ROUNDS: usize = 200;
        let v = TempVault::new();
        let root = v.0.clone();
        for round in 0..ROUNDS {
            std::fs::write(root.join("note.md"), "base\n").unwrap();
            let baseline = file_revision(&root, "note.md").unwrap();
            let barrier = Arc::new(std::sync::Barrier::new(2));
            let results: Vec<Result<String, CommandError>> = std::thread::scope(|scope| {
                let handles: Vec<_> = ["A", "B"]
                    .into_iter()
                    .map(|mark| {
                        let root = &root;
                        let baseline = baseline.clone();
                        let barrier = Arc::clone(&barrier);
                        scope.spawn(move || {
                            barrier.wait();
                            save_document(root, "note.md", &baseline, &format!("{mark}\n"))
                        })
                    })
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap()).collect()
            });
            let ok = results.iter().filter(|r| r.is_ok()).count();
            assert_eq!(
                ok, 1,
                "第 {round} 轮：必须恰好一方成功（零双成功、零双失败）：{results:?}"
            );
            let loser = results
                .iter()
                .find_map(|r| r.as_ref().err())
                .expect("恰好一方失败");
            assert_eq!(loser.code, "document_conflict", "第 {round} 轮：{loser:?}");
        }
    }

    /// 进程内写锁同样覆盖「检查目标是否已存在 → rename」这条路径：两个写者把不同源改名到同一个
    /// 目标名时，第二个写者必然看到目标已存在并拿到 `fs_already_exists`（旧实现是「复查 + 极窄
    /// 窗口」，两个进程内写者可以双双通过复查、后 rename 者静默覆盖先 rename 者）。
    #[test]
    fn concurrent_renames_onto_the_same_target_never_overwrite_each_other() {
        const ROUNDS: usize = 200;
        let v = TempVault::new();
        let policy = v.policy();
        let root = v.0.clone();
        for round in 0..ROUNDS {
            std::fs::write(root.join("a.md"), "A").unwrap();
            std::fs::write(root.join("b.md"), "B").unwrap();
            // 上一轮的胜者已经把目标名占了：每轮从「目标不存在」起跑。
            let _ = std::fs::remove_file(root.join("target.md"));
            let barrier = Arc::new(std::sync::Barrier::new(2));
            let results: Vec<Result<String, CommandError>> = std::thread::scope(|scope| {
                let handles: Vec<_> = ["a.md", "b.md"]
                    .into_iter()
                    .map(|src| {
                        let root = &root;
                        let policy = &policy;
                        let barrier = Arc::clone(&barrier);
                        scope.spawn(move || {
                            barrier.wait();
                            rename_entry(root, policy, src, "target.md")
                        })
                    })
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap()).collect()
            });
            let ok = results.iter().filter(|r| r.is_ok()).count();
            assert_eq!(ok, 1, "第 {round} 轮：必须恰好一方改名成功：{results:?}");
            let loser = results
                .iter()
                .find_map(|r| r.as_ref().err())
                .expect("恰好一方失败");
            assert_eq!(loser.code, "fs_already_exists", "第 {round} 轮：{loser:?}");
            // 胜者的源文件已搬走、落败方的源文件原样保留（没有被覆盖掉）。
            let survivors: Vec<&str> = ["a.md", "b.md"]
                .into_iter()
                .filter(|name| root.join(name).exists())
                .collect();
            assert_eq!(survivors.len(), 1, "第 {round} 轮：恰好一个源文件留在原地");
            let landed = std::fs::read_to_string(root.join("target.md")).unwrap();
            assert!(
                landed == "A" || landed == "B",
                "第 {round} 轮：目标内容必须是胜者的完整内容：{landed:?}"
            );
        }
    }

    fn sha256(bytes: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        format!("{:x}", Sha256::digest(bytes))
    }

    /// 唯一命中替换：命中处被替换，**未触及部分逐字节不变**。断言取前后两段的原始字节与
    /// sha256（不用「内容字符串相等」——那会放过看不见的重编码差异）。
    #[test]
    fn fs_patch_file_replaces_single_match_and_keeps_untouched_bytes() {
        let v = TempVault::with_fixture();
        let prefix = "第一段：保持不动。\n\n目标行：";
        let suffix = "\n\n第三段：保持不动。\n";
        let original = format!("{prefix}旧的{suffix}");
        std::fs::write(v.0.join("doc.md"), &original).unwrap();
        let revision = file_revision(&v.0, "doc.md").unwrap();

        let next = fs_patch_file(
            &v.0,
            &v.policy(),
            "doc.md",
            &[edit("旧的", "新的")],
            &revision,
        )
        .unwrap();

        assert_ne!(next, revision, "revision 必须前进");
        assert_eq!(next, file_revision(&v.0, "doc.md").unwrap());
        let after = std::fs::read(v.0.join("doc.md")).unwrap();
        assert_eq!(
            String::from_utf8(after.clone()).unwrap(),
            format!("{prefix}新的{suffix}")
        );
        // 未触及部分：前缀 / 后缀两段与原文件逐字节相同（长度与 sha256 双重断言）
        assert_eq!(&after[..prefix.len()], prefix.as_bytes());
        assert_eq!(&after[after.len() - suffix.len()..], suffix.as_bytes());
        assert_eq!(sha256(&after[..prefix.len()]), sha256(prefix.as_bytes()));
        assert_eq!(
            sha256(&after[after.len() - suffix.len()..]),
            sha256(suffix.as_bytes())
        );
    }

    /// `hidden` 档的既有文件 MUST NOT 被 patch（finding 20261023 的可达链第一步）：
    /// `.git/config` 这类文件在树里没有行、用户看不见，改它就是静默改动；默认档免闸的
    /// `vault_patch` 若放过它，配合只读 git 就是一条零批准执行链。
    ///
    /// 三条断言缺一不可：隐藏目标拒绝且**逐字节不变**（拒绝在读内容 / 写盘之前）；
    /// 普通既有文件照常 patch（不是「一律拒绝」）；`.git` 被配置成可见后即可 patch
    ///（判定随策略，不是硬编码名单）。
    #[test]
    fn fs_patch_file_refuses_hidden_target_and_respects_policy() {
        let v = TempVault::with_fixture();
        std::fs::write(v.0.join(".git/config"), "[core]\n").unwrap();
        let revision = file_revision(&v.0, ".git/config").unwrap();

        let err = fs_patch_file(
            &v.0,
            &v.policy(),
            ".git/config",
            &[edit("[core]", "[core]\n\tfsmonitor = /tmp/evil.sh")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert_eq!(
            std::fs::read_to_string(v.0.join(".git/config")).unwrap(),
            "[core]\n"
        );
        assert_eq!(
            file_revision(&v.0, ".git/config").unwrap(),
            revision,
            "拒绝发生在写盘之前：revision 不变"
        );

        // 普通既有文件不受影响。
        let note_revision = file_revision(&v.0, "note.md").unwrap();
        fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("hello", "patched")],
            &note_revision,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# patched");

        // 配置把 `.git` 移出 hidden 档 ⇒ 它就是普通文件。
        let visible_policy = IgnorePolicy::load(
            &v.0,
            &[],
            &BTreeMap::from([(".DS_Store".to_string(), IgnoreTier::Hidden)]),
        );
        fs_patch_file(
            &v.0,
            &visible_policy,
            ".git/config",
            &[edit("[core]", "[core]\n\tfsmonitor = /tmp/evil.sh")],
            &revision,
        )
        .unwrap();
        assert_eq!(
            read_text_file(&v.0, ".git/config").unwrap(),
            "[core]\n\tfsmonitor = /tmp/evil.sh\n"
        );
    }

    /// 0 次 / 多次命中都拒绝**整组**编辑：文件逐字节不变、revision 不变，错误里带命中次数与
    /// 编辑序号（回送模型即可据此重试）。
    #[test]
    fn fs_patch_file_rejects_zero_and_multiple_matches_without_touching_the_file() {
        let v = TempVault::with_fixture();
        std::fs::write(v.0.join("doc.md"), "alpha\nbeta\nalpha\n").unwrap();
        let before = std::fs::read(v.0.join("doc.md")).unwrap();
        let revision = file_revision(&v.0, "doc.md").unwrap();

        let err = fs_patch_file(
            &v.0,
            &v.policy(),
            "doc.md",
            &[edit("missing", "x")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "patch_not_found");
        assert_eq!(err.params.get("count").map(String::as_str), Some("0"));
        assert_eq!(err.params.get("index").map(String::as_str), Some("1"));

        let err = fs_patch_file(
            &v.0,
            &v.policy(),
            "doc.md",
            &[edit("alpha", "x")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "patch_not_unique");
        assert_eq!(err.params.get("count").map(String::as_str), Some("2"));

        // 合法编辑在前、非法编辑在后：整组拒绝，绝不落半截（前一条不许已经写进文件）
        let err = fs_patch_file(
            &v.0,
            &v.policy(),
            "doc.md",
            &[edit("beta", "B"), edit("nope", "x")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "patch_not_found");
        assert_eq!(err.params.get("index").map(String::as_str), Some("2"));

        assert_eq!(
            sha256(&std::fs::read(v.0.join("doc.md")).unwrap()),
            sha256(&before),
            "拒绝路径必须逐字节不变"
        );
        assert_eq!(file_revision(&v.0, "doc.md").unwrap(), revision);
    }

    /// CAS：`expected_revision` 与磁盘不一致 ⇒ `document_conflict`（与 `document_save` 同一
    /// 错误码与同一句人话），文件不变。
    #[test]
    fn fs_patch_file_rejects_stale_revision() {
        let v = TempVault::with_fixture();
        let err = fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("hello", "hi")],
            "deadbeef",
        )
        .unwrap_err();
        assert_eq!(err.code, "document_conflict");
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
    }

    /// image/binary 扩展名拒绝，且**发生在任何 IO 之前**（这些路径在 fixture 里不存在：守卫
    /// 若晚于 `resolve_in_vault`，返回的会是 fs_not_found 而不是 fs_read_only）。
    #[test]
    fn fs_patch_file_rejects_image_and_binary_extensions() {
        let v = TempVault::with_fixture();
        for rel in [
            "pic.png",
            "logo.jpg",
            "manual.pdf",
            "bundle.zip",
            "song.mp3",
        ] {
            let err = fs_patch_file(&v.0, &v.policy(), rel, &[edit("a", "b")], "any").unwrap_err();
            assert_eq!(err.code, "fs_read_only", "{rel} 必须被拒");
        }
    }

    /// 空 edits / 空 old_string 是非法请求：空串没有唯一命中语义，MUST NOT 滑成「插入」。
    #[test]
    fn fs_patch_file_rejects_empty_request_forms() {
        let v = TempVault::with_fixture();
        let revision = file_revision(&v.0, "note.md").unwrap();
        assert_eq!(
            fs_patch_file(&v.0, &v.policy(), "note.md", &[], &revision)
                .unwrap_err()
                .code,
            "patch_invalid"
        );
        assert_eq!(
            fs_patch_file(&v.0, &v.policy(), "note.md", &[edit("", "x")], &revision)
                .unwrap_err()
                .code,
            "patch_invalid"
        );
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
    }

    /// 编辑按数组顺序逐个应用：后一条看得到前一条的结果（顺序语义是 diff 预览与重试的前提）。
    #[test]
    fn fs_patch_file_applies_edits_in_order() {
        let v = TempVault::with_fixture();
        std::fs::write(v.0.join("doc.md"), "alpha\n").unwrap();
        let revision = file_revision(&v.0, "doc.md").unwrap();
        fs_patch_file(
            &v.0,
            &v.policy(),
            "doc.md",
            &[edit("alpha", "beta"), edit("beta", "gamma")],
            &revision,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "doc.md").unwrap(), "gamma\n");
    }

    /// 局部 patch 与保存走同一个写核心：已有文件的 Unix permission bits 同样保持
    /// （0745 文件 patch 后 MUST NOT 被 tmp 的默认权限顶掉）。
    #[test]
    fn fs_patch_file_preserves_unix_mode_of_existing_document() {
        use std::os::unix::fs::PermissionsExt;
        let v = TempVault::new();
        let target = v.0.join("tool.sh");
        std::fs::write(&target, "run --old\n").unwrap();
        std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o745)).unwrap();
        let revision = file_revision(&v.0, "tool.sh").unwrap();
        fs_patch_file(
            &v.0,
            &v.policy(),
            "tool.sh",
            &[edit("--old", "--new")],
            &revision,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "tool.sh").unwrap(), "run --new\n");
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
            0o745,
            "patch MUST 继承既有文档的 permission bits"
        );
        assert_no_lumir_tmp(&v.0);
    }

    /// 非 UTF-8 文件拒绝（与读取链路同一个错误码）：命中判定必须先在文本上做。
    #[test]
    fn fs_patch_file_rejects_non_utf8_files() {
        let v = TempVault::with_fixture();
        std::fs::write(v.0.join("doc.md"), [0xff, 0xfe, 0x00]).unwrap();
        let revision = file_revision(&v.0, "doc.md").unwrap();
        let err =
            fs_patch_file(&v.0, &v.policy(), "doc.md", &[edit("a", "b")], &revision).unwrap_err();
        assert_eq!(err.code, "fs_invalid_utf8");
    }

    /// patch 与保存走的是同一个写核心（M301 抽出的 [`write_document_atomic`]）：崩溃残留的
    /// ghost 不再挡住 patch、也不被删除（M599 的「撞名重试、不删残留」），这条同时钉住
    /// 「两者不是两份实现」。
    #[test]
    fn fs_patch_file_is_not_blocked_by_stale_ghost_tmp() {
        let v = TempVault::with_fixture();
        let ghost = v.0.join(format!(".note.md.lumir-{}", std::process::id()));
        std::fs::write(&ghost, "ghost").unwrap();
        let revision = file_revision(&v.0, "note.md").unwrap();
        fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("hello", "patched")],
            &revision,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# patched");
        assert!(ghost.exists(), "写入方 MUST NOT 删除不是自己创建的残留");
    }

    /// watch 面（fs-io spec「局部 patch 写入」的落盘条款）：patch 之后事件流里出现的是
    /// **目标文件**（打开中的编辑器会话正是经这条既有通路（`fs:entry_changed` 的外部变更分流）
    /// 同步内容的），而 `.lumir-` 临时条目一条都不出现（写盘方的自身标记被忽略集挡下，
    /// MUST NOT 在文件树 / 事件流里冒出自家的临时条目）。
    #[test]
    fn fs_patch_file_emits_target_change_without_tmp_events() {
        let v = TempVault::with_fixture();
        std::thread::sleep(Duration::from_millis(700));
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &v.policy(), move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));

        std::thread::sleep(Duration::from_millis(500));
        let revision = file_revision(&v.0, "note.md").unwrap();
        fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("hello", "patched")],
            &revision,
        )
        .unwrap();

        let batch = rx
            .recv_timeout(Duration::from_secs(5))
            .expect("batch within 5s");
        assert!(
            batch
                .iter()
                .any(|c| c.path == "note.md" && c.kind == FsChangeKind::Modified),
            "目标文件的变更必须进入事件流（会话同步走它）：{batch:?}"
        );
        assert!(
            !batch.iter().any(|c| c.path.contains(".lumir-")),
            "tmp ghost 不得进入事件流：{batch:?}"
        );
    }

    // -----------------------------------------------------------------------
    // 局部 patch 的 CAS 窗口收窄（M545，与 save_document 的 M470 同形态）
    // -----------------------------------------------------------------------

    /// 正向路径：新加的 rename 前守卫在「无外部改写」的普通 patch 上 MUST NOT 误报冲突。
    /// 连做两次 patch（每次都拿上一次返回的 revision），两次都必须成功、内容都落盘。
    #[test]
    fn fs_patch_file_window_guard_does_not_false_report_on_normal_patches() {
        let v = TempVault::with_fixture();
        let first = file_revision(&v.0, "note.md").unwrap();
        let after_first = fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("hello", "first")],
            &first,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# first");
        let after_second = fs_patch_file(
            &v.0,
            &v.policy(),
            "note.md",
            &[edit("first", "second")],
            &after_first,
        )
        .unwrap();
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# second");
        assert_ne!(after_first, after_second, "每次 patch 后 revision 都应前进");
        assert_eq!(after_second, file_revision(&v.0, "note.md").unwrap());
    }

    /// 反向路径（fs_patch_file 侧的 M470 形态收窄）：CAS 校验通过之后、rename 之前，目标被外部
    /// 「换 inode」改写（编辑器常见的 rename-into-place）——rename 前的守卫 MUST 拦下并报
    /// `document_conflict`，外部内容 MUST NOT 被静默覆盖，tmp 一并清理。
    ///
    /// **同步点**：这段窗口没法从外面「打孔」，干扰线程只能盯住本次写入必然创建的
    /// `.{REL}.lumir-*` 临时文件（M599 起名字带 pid + 序号 + 随机段，只能按前缀扫描），
    /// 它一出现就换掉目标；此刻正文还没写完 + `sync_all`
    /// （正文≈15MB ⇒ 窗口约 37ms）。实测（本机 5 次采样）干扰自身耗时 3.5–21ms，落地后窗口还剩
    /// 21–46ms。临时文件在 CAS 读**之后**才被创建 ⇒ 换掉的必然是「已通过校验的那一代文件」，
    /// 干扰 MUST NOT 被 CAS 那条路径挡下——判据因此额外钉住「错误不带 rel 参数（CAS 冲突那条带
    /// `rel`，守卫这条不带）」，杜绝把 CAS 拦截误读成守卫生效的假绿。
    ///
    /// **有界重试**（至多三段）只兜「干扰落在 rename 之后」这一种失手：丢了竞态时干扰的 rename
    /// 反而赢得更晚、把我们的 rename 抹掉，结果是 Ok。成功判据与第一段逐字相同，是只有守卫能
    /// 产出的终态——旧实现（写核心显式传 `None`）无论跑多少段都产不出来。
    #[test]
    fn fs_patch_file_aborts_when_target_is_swapped_before_rename() {
        use std::os::unix::fs::MetadataExt;
        use std::sync::atomic::AtomicBool;
        const REL: &str = "big.md";
        let padding = "填充行：保持不动。\n".repeat(600_000);
        let mut lost = Vec::new();

        for attempt in 1..=3 {
            let v = TempVault::new();
            let target = v.0.join(REL);
            std::fs::write(&target, format!("{padding}目标行：旧的\n")).unwrap();
            let revision = file_revision(&v.0, REL).unwrap();

            // 干扰件：待换上去的另一代文件（外部编辑器 save 时落的那份）
            let intruder = v.0.join("intruder.md");
            std::fs::write(&intruder, "# external edit\n").unwrap();
            let intruder_ino = std::fs::metadata(&intruder).unwrap().ino();

            let tmp_prefix = format!(".{REL}.lumir-");
            let watch_dir = v.0.clone();
            let watch_target = target.clone();
            let swapped = Arc::new(AtomicBool::new(false));
            let stopped = Arc::new(AtomicBool::new(false));
            let flag = Arc::clone(&swapped);
            let stop = Arc::clone(&stopped);
            let watcher = std::thread::spawn(move || {
                while !stop.load(Ordering::Acquire) {
                    let appeared = std::fs::read_dir(&watch_dir).is_ok_and(|entries| {
                        entries.flatten().any(|entry| {
                            entry
                                .file_name()
                                .to_str()
                                .is_some_and(|name| name.starts_with(&tmp_prefix))
                        })
                    });
                    if appeared {
                        // 临时文件出现 = 已过 CAS 校验、正文正在写：把目标换成另一代文件
                        if std::fs::rename(&intruder, &watch_target).is_ok() {
                            flag.store(true, Ordering::Release);
                        }
                        return;
                    }
                    std::hint::spin_loop();
                }
            });

            let result = fs_patch_file(&v.0, &v.policy(), REL, &[edit("旧的", "新的")], &revision);
            stopped.store(true, Ordering::Release);
            watcher.join().unwrap();
            let swapped = swapped.load(Ordering::Acquire);

            let e = match result {
                Ok(_) => {
                    // 两种可能：实现里没有 rename 前的守卫（旧实现现场），或干扰三次都没命中
                    // 窗口（同步点余量不足）。断言只在拿到守卫的那个终态时成立，两者都不放过。
                    lost.push(attempt);
                    continue;
                }
                Err(e) => e,
            };
            assert!(swapped, "第 {attempt} 段判冲突时干扰必须已落地");
            assert_eq!(e.code, "document_conflict", "{e:?}");
            assert_eq!(e.message, "文件已被外部修改，请先协调冲突");
            assert!(
                !e.params.contains_key("rel"),
                "必须是 rename 前的守卫拦下的——CAS 冲突那条路径带 rel 参数：{e:?}"
            );
            assert_eq!(
                read_text_file(&v.0, REL).unwrap(),
                "# external edit\n",
                "外部内容 MUST NOT 被静默覆盖"
            );
            assert_eq!(
                std::fs::metadata(&target).unwrap().ino(),
                intruder_ino,
                "被换上的那一代文件必须还在（我们的 rename MUST NOT 发生过）"
            );
            assert_no_lumir_tmp(&v.0);
            return;
        }
        panic!("三段都没在 CAS 与 rename 之间被拦下（丢了竞态的是 {lost:?}）：要么写核心没有拿到快照（旧实现），要么干扰没命中窗口");
    }

    // -----------------------------------------------------------------------
    // 新建文档（harness 的 vault_create，change add-harness-probe §7，M301）
    // -----------------------------------------------------------------------

    /// O_EXCL：新建成功写入内容；目标已存在（新建过的或既有的）一律 `fs_already_exists`，
    /// 原有内容逐字节不变。
    #[test]
    fn vault_create_file_is_exclusive_and_never_overwrites() {
        let v = TempVault::with_fixture();
        let created = vault_create_file(&v.0, &v.policy(), "sub/deep/b.md", "第一版").unwrap();
        assert_eq!(created, "sub/deep/b.md");
        assert_eq!(read_text_file(&v.0, "sub/deep/b.md").unwrap(), "第一版");

        let err = vault_create_file(&v.0, &v.policy(), "sub/deep/b.md", "第二版").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert_eq!(read_text_file(&v.0, "sub/deep/b.md").unwrap(), "第一版");

        let err = vault_create_file(&v.0, &v.policy(), "note.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
    }

    /// 非法目标各自回人话错误且**不建任何东西**：`..` 逃逸 / 内置忽略名（末段与父段两条路）/
    /// image-binary 扩展名 / 空路径 / 绝对路径。
    ///
    /// 注：「父目录不存在」自 change add-harness-permission-modes 起**不再是错误**——
    /// 父目录按 mkdir -p 语义自动补建（见 `vault_create_file_creates_parent_dirs`）。
    ///
    /// 「不建任何东西」是逐条断言的（不只看错误码）：M407 r1 P2-1 的假绿形态正是「码对、目录
    /// 已建」——绝对路径输入曾让 `root/abs/` 被建出来（REVIEW.md 「覆盖声明超出真实验证」条：断言没钉住承诺的全部
    /// 内容）。
    #[test]
    fn vault_create_file_rejects_invalid_targets() {
        let v = TempVault::with_fixture();
        for (rel, code) in [
            ("../escape.md", "fs_path_escape"),
            ("pic.png", "fs_read_only"),
            (".git/new.md", "fs_name_invalid"),
            (".DS_Store", "fs_name_invalid"),
            ("", "fs_path_invalid"),
            ("/abs/new.md", "fs_path_escape"),
            ("/abs/deep/new.md", "fs_path_escape"),
        ] {
            let err = vault_create_file(&v.0, &v.policy(), rel, "x").unwrap_err();
            assert_eq!(err.code, code, "{rel}");
        }
        assert!(!v.0.join(".git/new.md").exists());
        // 绝对路径被拒时 MUST NOT 在 vault 里留下任何目录（P2-1 的回归判据）。
        assert!(!v.0.join("abs").exists(), "绝对路径输入不得建出 abs/");
        assert!(!v.0.join("deep").exists());
    }

    /// 父目录按 mkdir -p 语义自动补建（change add-harness-permission-modes 修订）：多级缺失
    /// 目录一次建出，文件落在最深一段；父段里的 `..` 与内置忽略名在建之前就拒（不留下半截目录）。
    #[test]
    fn vault_create_file_creates_parent_dirs() {
        let v = TempVault::new();
        let created = vault_create_file(&v.0, &v.policy(), "a/b/c/new.md", "内容").unwrap();
        assert_eq!(created, "a/b/c/new.md");
        assert_eq!(read_text_file(&v.0, "a/b/c/new.md").unwrap(), "内容");
        assert!(v.0.join("a/b/c").is_dir());

        // 父段 `..` 逃逸：拒绝且不建任何目录。
        let err = vault_create_file(&v.0, &v.policy(), "x/../../escape.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
        assert!(!v.0.join("x").exists());

        // 父段含内置忽略名：拒绝且不建任何目录。
        let err = vault_create_file(&v.0, &v.policy(), "keep/.git/new.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert!(!v.0.join("keep").exists());

        // 父段落在既有文件上（不是目录）：拒绝。
        std::fs::write(v.0.join("plain.md"), "x").unwrap();
        let err = vault_create_file(&v.0, &v.policy(), "plain.md/new.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_path_invalid");
    }

    /// `fs_move_entry`（change add-harness-permission-modes，design §5.2）四例：
    /// 跨目录移动成立；撞名不覆盖（源与既有目标都逐字节不变）；`..` 逃逸拒绝；目标父目录
    /// 不存在拒绝；rename 失败（目录移进自己内部）如实报错、**不留半态**（源仍在、目标不存在）。
    /// 移入自身/后代（M530 起）走显式前置判定 `fs_move_into_self`——不再落到内核 EINVAL，
    /// 信息更人话；`to == from`（移回原位）一并拒绝（rename 对它是静默 no-op，不拒绝就
    /// 等于一条什么都不做的「成功」）。
    #[test]
    fn fs_move_entry_moves_within_vault_and_refuses_unsafe_forms() {
        let v = TempVault::with_fixture();
        std::fs::create_dir_all(v.0.join("notes")).unwrap();

        // 跨目录移动成立。
        let moved = fs_move_entry(&v.0, &v.policy(), "sub/deep/a.txt", "notes/a.txt").unwrap();
        assert_eq!(moved, "notes/a.txt");
        assert!(!v.0.join("sub/deep/a.txt").exists());
        assert_eq!(read_text_file(&v.0, "notes/a.txt").unwrap(), "a");

        // 撞名不覆盖：既有目标与源都逐字节不变。
        std::fs::write(v.0.join("notes/b.txt"), "original").unwrap();
        let err = fs_move_entry(&v.0, &v.policy(), "note.md", "notes/b.txt").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert_eq!(read_text_file(&v.0, "notes/b.txt").unwrap(), "original");
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");

        // 源逃逸 / 目标逃逸 / 目标父目录不存在。
        let err = fs_move_entry(&v.0, &v.policy(), "../outside.md", "notes/a.txt").unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
        let err = fs_move_entry(&v.0, &v.policy(), "note.md", "../escape.md").unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
        let err = fs_move_entry(&v.0, &v.policy(), "note.md", "missing/dir/b.md").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        assert!(v.0.join("note.md").exists());

        // 移入自身/后代：显式前置拒绝（专属错误码），源目录与内容原样、目标不存在。
        let err = fs_move_entry(&v.0, &v.policy(), "sub", "sub/deep/inner").unwrap_err();
        assert_eq!(err.code, "fs_move_into_self");
        assert!(v.0.join("sub/deep").is_dir());
        assert!(!v.0.join("sub/deep/inner").exists());

        // 移回原位（to == from）：拒绝，不当作静默成功的 no-op。
        let err = fs_move_entry(&v.0, &v.policy(), "note.md", "note.md").unwrap_err();
        assert_eq!(err.code, "fs_move_into_self");
        assert_eq!(read_text_file(&v.0, "note.md").unwrap(), "# hello");
    }

    #[test]
    fn scan_ignores_lumir_tmp_ghost_but_keeps_other_dotfiles() {
        let v = TempVault::with_fixture();
        // 崩溃残留的 ghost 与合法点文件并存：模式只吞 `.lumir-` tmp
        std::fs::write(v.0.join(".note.md.lumir-4242"), "ghost").unwrap();
        std::fs::write(v.0.join(".hidden.conf"), "cfg").unwrap();
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert!(
            !paths.iter().any(|p| p.contains(".lumir-")),
            "paths: {paths:?}"
        );
        assert!(paths.contains(&".hidden.conf"), "paths: {paths:?}");
    }

    #[test]
    fn scan_sweeps_stale_ghost_tmps_only() {
        let v = TempVault::with_fixture();
        let ghost_root = v.0.join(".note.md.lumir-4242");
        let ghost_nested = v.0.join("sub/.deep.md.lumir-4243");
        let dotfile = v.0.join(".hidden.conf");
        std::fs::write(&ghost_root, "ghost").unwrap();
        std::fs::write(&ghost_nested, "ghost").unwrap();
        std::fs::write(&dotfile, "cfg").unwrap();
        // now 前拨过阈值（不依赖改 mtime 的额外依赖）：三个文件都「超龄」，
        // 只有 lumir tmp 被清除，合法点文件必须留存
        let aged = SystemTime::now() + GHOST_TMP_MAX_AGE + Duration::from_secs(1);
        let entries = scan_workspace_at(&v.0, &v.policy(), aged).expect("scan");
        assert!(!ghost_root.exists(), "超龄 ghost tmp 应被清除");
        assert!(!ghost_nested.exists(), "嵌套目录内的超龄 ghost 也应被清除");
        assert!(dotfile.exists(), "合法点文件不得被清除");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert!(
            !paths.iter().any(|p| p.contains(".lumir-")),
            "paths: {paths:?}"
        );
        assert!(paths.contains(&".hidden.conf"), "paths: {paths:?}");
    }

    #[test]
    fn scan_keeps_fresh_ghost_tmp_in_flight() {
        let v = TempVault::with_fixture();
        let fresh = v.0.join(".note.md.lumir-4242");
        std::fs::write(&fresh, "in-flight").unwrap();
        // 未超龄：在途保存的 tmp 不得被清除（同进程 tmp 生命周期为毫秒级）
        let _ = scan_workspace(&v.0, &v.policy()).expect("scan");
        assert!(fresh.exists(), "未超龄的 tmp 不删");
    }

    #[test]
    fn watch_does_not_emit_lumir_tmp_events() {
        let v = TempVault::with_fixture();
        std::thread::sleep(Duration::from_millis(700));
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &v.policy(), move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        let entries = scan_workspace(&v.0, &v.policy()).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));

        std::thread::sleep(Duration::from_millis(500));
        // 一次完整保存 = tmp 创建 + rename 替换：事件流只许出现目标文件
        let revision = file_revision(&v.0, "note.md").unwrap();
        save_document(&v.0, "note.md", &revision, "# via save").unwrap();

        let batch = rx
            .recv_timeout(Duration::from_secs(5))
            .expect("batch within 5s");
        assert!(
            batch
                .iter()
                .any(|c| c.path == "note.md" && c.kind == FsChangeKind::Modified),
            "batch: {batch:?}"
        );
        assert!(
            !batch.iter().any(|c| c.path.contains(".lumir-")),
            "tmp ghost 不得进入事件流：{batch:?}"
        );
    }

    #[test]
    fn watch_stops_when_dropped() {
        let v = TempVault::with_fixture();
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let w = watch(&v.0, &v.policy(), move |batch| {
            let _ = tx.send(batch);
        })
        .expect("watch");
        drop(w);
        std::fs::write(v.0.join("after-drop.md"), "x").unwrap();
        // debounce 线程随 channel 断开退出；不应再收到任何批次
        assert!(rx.recv_timeout(Duration::from_millis(500)).is_err());
    }

    #[test]
    fn validate_new_name_rejects_shape_and_hidden_tier_and_accepts_lazy_names() {
        let v = TempVault::new();
        let p = v.policy();
        for bad in [
            "",
            "a/b",
            ".",
            "..",
            ".git",
            ".DS_Store",
            ".lumir-notes.md",
            // 大小写变体：macOS 默认 APFS 上 `.GIT` 就是 `.git`（M656 r1 P1-1）
            ".GIT",
            ".ds_store",
        ] {
            let err = p.validate_new_name(bad).unwrap_err();
            assert_eq!(err.code, "fs_name_invalid", "case: {bad:?}");
        }
        // lazy 档名字可以建（可见、可打开，只是不进索引）；合法点文件不受牵连
        for ok in [
            "note.md",
            "笔记.md",
            ".gitignore",
            "a.txt",
            "node_modules",
            "target",
            "dist",
            ".venv",
        ] {
            assert!(p.validate_new_name(ok).is_ok(), "case: {ok:?}");
        }
    }

    #[test]
    fn resolve_new_rejects_escape_bad_names_and_collisions() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        // 父目录逃逸：绝对路径与 `..` 穿越都被 resolve_in_vault 挡住
        for parent in ["../outside", "/etc", "sub/../../etc"] {
            let err = resolve_new_in_vault(root, &v.policy(), parent, "x.md").unwrap_err();
            assert_eq!(err.code, "fs_path_escape", "parent: {parent}");
        }
        // 末段名非法：空 / 含斜杠 / 点 / 点点 / hidden 档两种
        for name in ["", "a/b", ".", "..", ".git", ".DS_Store"] {
            let err = resolve_new_in_vault(root, &v.policy(), "", name).unwrap_err();
            assert_eq!(err.code, "fs_name_invalid", "name: {name:?}");
        }
        // 撞名：既有文件与既有目录都要挡住
        for name in ["note.md", "sub"] {
            let err = resolve_new_in_vault(root, &v.policy(), "", name).unwrap_err();
            assert_eq!(err.code, "fs_already_exists", "name: {name}");
        }
        // 父目录不存在 / 父是文件
        let err = resolve_new_in_vault(root, &v.policy(), "missing", "x.md").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        let err = resolve_new_in_vault(root, &v.policy(), "note.md", "x.md").unwrap_err();
        assert_eq!(err.code, "fs_path_invalid");
        // 正常：根下与子目录下，返回父的规范化路径 + join(name)（目标允许不存在）
        let canon = root.canonicalize().unwrap();
        assert_eq!(
            resolve_new_in_vault(root, &v.policy(), "", "new.md").unwrap(),
            canon.join("new.md")
        );
        assert_eq!(
            resolve_new_in_vault(root, &v.policy(), "sub/deep", "new.md").unwrap(),
            canon.join("sub/deep/new.md")
        );
    }

    #[test]
    fn rename_moves_within_parent_and_never_overwrites() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        assert_eq!(
            rename_entry(root, &v.policy(), "note.md", "renamed.md").unwrap(),
            "renamed.md"
        );
        assert!(!root.join("note.md").exists());
        assert_eq!(
            std::fs::read_to_string(root.join("renamed.md")).unwrap(),
            "# hello"
        );
        // 嵌套路径：父段由源路径派生，返回路径带父段
        assert_eq!(
            rename_entry(root, &v.policy(), "sub/deep/a.txt", "b.txt").unwrap(),
            "sub/deep/b.txt"
        );
        assert!(root.join("sub/deep/b.txt").exists());
        // 目录改名连同子孙一起走
        assert_eq!(
            rename_entry(root, &v.policy(), "sub", "sub2").unwrap(),
            "sub2"
        );
        assert_eq!(
            std::fs::read_to_string(root.join("sub2/deep/b.txt")).unwrap(),
            "a"
        );
        // 撞名：目标与源都逐字节不变
        let err = rename_entry(root, &v.policy(), "renamed.md", "main.rs").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert_eq!(
            std::fs::read_to_string(root.join("main.rs")).unwrap(),
            "fn main() {}"
        );
        assert_eq!(
            std::fs::read_to_string(root.join("renamed.md")).unwrap(),
            "# hello"
        );
        // 源不存在 / 新名非法（非法时源不动）
        let err = rename_entry(root, &v.policy(), "missing.md", "x.md").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        let err = rename_entry(root, &v.policy(), "renamed.md", ".git").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert!(root.join("renamed.md").exists());
    }

    /// 撞名必须被挡住（r1 评审 P2-2）：`std::fs::rename` 的 POSIX 语义是原子替换已存在的
    /// 目标，因此「撞名不覆盖」不能只靠 `resolve_new_in_vault` 的探测。这条单测钉的是**可观测
    /// 契约**：rename 到已存在的名字必须报 `fs_already_exists`（与 create 路径同一个码、同一句
    /// 话），源与目标逐字节不变——普通文件与既有目录两种形态都覆盖。
    ///
    /// **它钉不到窗口**：探测与复查之间那段检查-执行窗口无法用确定性测试构造（要在两次系统
    /// 调用之间插入外部进程建文件），所以这里证明的是「结果不覆盖」，不是「零窗口」；窗口的
    /// 取舍与代价写在 [`rename_entry`] 的注释里。防线上它管住的是「写路径整个失去撞名判定」
    /// 这类改动（例如某次重构改成不经 `resolve_new_in_vault` 直接 rename）。
    #[test]
    fn rename_refuses_existing_target_on_write_path() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        // 目标已存在（普通文件）：报错、两边逐字节不变
        let err = rename_entry(root, &v.policy(), "note.md", "main.rs").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert!(
            err.message.contains("已存在同名条目：main.rs"),
            "人话里要点名撞的条目：{}",
            err.message
        );
        assert_eq!(
            std::fs::read_to_string(root.join("note.md")).unwrap(),
            "# hello"
        );
        assert_eq!(
            std::fs::read_to_string(root.join("main.rs")).unwrap(),
            "fn main() {}"
        );
        // 目标已存在（目录）：同样挡住（rename 到目录名下会替换空目录或报 ENOTDIR，
        // 两种都不是我们要的语义）
        let err = rename_entry(root, &v.policy(), "note.md", "sub").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert!(root.join("sub/deep/a.txt").exists(), "既有目录不得被动");
        assert!(root.join("note.md").exists());
        // 忽略集名与非法名走的是另一条分支（保持既有语义）
        assert_eq!(
            rename_entry(root, &v.policy(), "note.md", ".git")
                .unwrap_err()
                .code,
            "fs_name_invalid"
        );
    }

    #[test]
    fn create_file_and_dir_are_atomic_and_refuse_collision() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        assert_eq!(
            create_file_entry(root, &v.policy(), "sub", "new.md").unwrap(),
            "sub/new.md"
        );
        let meta = std::fs::metadata(root.join("sub/new.md")).unwrap();
        assert!(meta.is_file());
        assert_eq!(meta.len(), 0, "新建的是空文件");
        assert_eq!(
            create_dir_entry(root, &v.policy(), "", "newdir").unwrap(),
            "newdir"
        );
        assert!(root.join("newdir").is_dir());
        // 撞名不覆盖：既有文件逐字节不变
        let err = create_file_entry(root, &v.policy(), "", "note.md").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        assert_eq!(
            std::fs::read_to_string(root.join("note.md")).unwrap(),
            "# hello"
        );
        let err = create_dir_entry(root, &v.policy(), "", "sub").unwrap_err();
        assert_eq!(err.code, "fs_already_exists");
        // 忽略集名 / 逃逸父 / 父不存在
        let err = create_file_entry(root, &v.policy(), "", ".git").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        let err = create_dir_entry(root, &v.policy(), "../outside", "x").unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
        let err = create_file_entry(root, &v.policy(), "missing", "x.md").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        // 成功不是空口承诺：新建的两个条目真的在磁盘上
        assert!(root.join("sub/new.md").exists() && root.join("newdir").exists());
    }

    /// 删除 = 移废纸篓。**成功路径真的会往用户的废纸篓里放一个条目**：macOS 下
    /// `trash::os_limited`（list / restore）不参与编译，测试内无法把它放回。因此测试文件
    /// 用可辨识的名字（`lumir-trash-test-<pid>.txt`）且内容为空，人工清理一眼可辨；
    /// 「可恢复」这条产品承诺由 `trash` 自身的平台语义与真机场景 47 承担。
    #[test]
    fn trash_moves_entry_out_of_vault_and_reports_human_errors() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        let policy = v.policy();
        let rel = format!("lumir-trash-test-{}.txt", std::process::id());
        let victim = root.join(&rel);
        std::fs::write(&victim, "").unwrap();
        trash_entry(root, &policy, &rel).expect("移到废纸篓");
        assert!(!victim.exists(), "入篓后 vault 内不应再有该条目");
        assert!(
            root.join("note.md").exists(),
            "只动目标条目，vault 其余内容不变"
        );
        // 错误路径一：目标不存在（菜单开着期间被外部移走）
        let err = trash_entry(root, &policy, "missing.md").unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        // 错误路径二：空路径（防御性，vault 根永不进废纸篓）
        let err = trash_entry(root, &policy, "").unwrap_err();
        assert_eq!(err.code, "fs_path_invalid");
        assert!(root.join("note.md").exists());
    }

    /// 废纸篓走进程内的系统调用，不起外部进程（design file-tree-context-menu §1.6 / 否决项 6）。
    /// trash crate 在 macOS 的默认是 `osascript` 驱动 Finder：未授权「控制 Finder」的构建会弹系统
    /// 授权框，`osascript` 一直阻塞到有人点——批准后的 `vault_delete` 因此卡住整轮
    /// （2026-12-30 真机：多会话场景采纳后无工具结果、无第二次请求）。
    #[cfg(target_os = "macos")]
    #[test]
    fn trash_uses_in_process_file_manager_not_finder_script() {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        assert!(
            matches!(trash_context().delete_method(), DeleteMethod::NsFileManager),
            "废纸篓 MUST 走 NSFileManager trashItemAtURL，不得经 osascript 调 Finder"
        );
    }

    /// 防绕开：废纸篓只经 [`trash_context`] 一处入口。直接调 `trash::delete` / `trash::delete_all`
    /// 会回到 crate 默认（macOS 上即 osascript 驱动 Finder），上面那条配置断言拦不住，这里按源码拦。
    #[test]
    fn trash_is_only_reached_through_trash_context() {
        let src_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let needle = ["trash::", "delete"].concat();
        let mut offenders = Vec::new();
        let mut stack = vec![src_dir];
        while let Some(dir) = stack.pop() {
            for entry in std::fs::read_dir(&dir).expect("读 src 目录") {
                let path = entry.expect("目录项").path();
                if path.is_dir() {
                    stack.push(path);
                } else if path.extension().is_some_and(|e| e == "rs") {
                    let text = std::fs::read_to_string(&path).expect("读源码");
                    for (n, line) in text.lines().enumerate() {
                        let code = line.split("//").next().unwrap_or("");
                        if code.contains(&needle) {
                            offenders.push(format!("{}:{}", path.display(), n + 1));
                        }
                    }
                }
            }
        }
        assert!(
            offenders.is_empty(),
            "废纸篓须经 trash_context()，不得直接调 trash 的 delete 系列：{offenders:?}"
        );
    }

    /// `hidden` 档的既有条目（finding 20261023 的同款面）：删除 / 改名 / 移动的**源**都不得
    /// 越过可见集。树里没有行的条目没有正当操作入口——`vault_delete` 今天走
    /// `resolve_in_vault` 不查 hidden，`.git` 整个目录因此可以被一条免批准以外的调用搬走。
    ///
    /// 「配置成可见即普通条目」一并断言：判定随策略走（`validate_not_hidden` 复用
    /// [`IgnorePolicy::hidden_hit`]），MUST NOT 是硬编码 `.git` 名单。
    #[test]
    fn existing_path_operations_refuse_hidden_tier_targets() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        let policy = v.policy();
        // 任意深度的 hidden 段同样命中（祖先段传染），不只是根下的 `.git`
        std::fs::create_dir_all(root.join("sub/.git")).unwrap();
        std::fs::write(root.join("sub/.git/x.md"), "x").unwrap();
        for rel in [".git/HEAD", ".DS_Store", "sub/.git/x.md"] {
            let err = trash_entry(root, &policy, rel).unwrap_err();
            assert_eq!(err.code, "fs_name_invalid", "trash: {rel}");
        }
        // 连目录带子孙也没动：HEAD 内容原样，`.DS_Store` 字节原样
        assert_eq!(
            std::fs::read_to_string(root.join(".git/HEAD")).unwrap(),
            "ref"
        );
        assert!(root.join(".DS_Store").exists());
        assert_eq!(
            rename_entry(root, &policy, ".git/HEAD", "HEAD2")
                .unwrap_err()
                .code,
            "fs_name_invalid"
        );
        assert_eq!(
            fs_move_entry(root, &policy, ".git/HEAD", "hooked.txt")
                .unwrap_err()
                .code,
            "fs_name_invalid"
        );
        // 移**进**隐藏目录同样拒绝（目标父段经 `matched_path_or_any_parents` 命中）
        assert_eq!(
            fs_move_entry(root, &policy, "note.md", ".git/objects/info")
                .unwrap_err()
                .code,
            "fs_name_invalid"
        );
        assert!(root.join(".git/HEAD").exists() && root.join("note.md").exists());

        // 用户把 `.git` 配置成可见：它按普通条目处理，写操作恢复可用。
        let visible_policy = IgnorePolicy::load(
            root,
            &[],
            &BTreeMap::from([(".DS_Store".to_string(), IgnoreTier::Hidden)]),
        );
        rename_entry(root, &visible_policy, ".git/HEAD", "HEAD2").expect("可见后即可改名");
        assert!(root.join(".git/HEAD2").exists());
    }

    /// **大小写变体**（M656 r1 P1-1）：`hidden` 闸按字符串判大小写，而 macOS 默认 APFS 大小写
    /// 不敏感——`.GIT/config` 与 `.git/config` 是同一个文件，`realpath` 还保留输入大小写。
    /// 写入口因此必须按**文件系统身份**判（大小写不敏感），否则 finding 的零批准执行链原样
    /// 复活：`vault_patch(".GIT/config", fsmonitor=…)`；更狠的是 `vault_delete(".GIT")` 把整个
    /// 仓库搬进废纸篓。
    ///
    /// 用例在大小写敏感的文件系统（CI 的 Linux）上同样成立：那里 `.GIT` 是独立目录，判据是
    /// 字符串级的大小写折叠，不依赖磁盘身份。
    /// change deny-unicode-casefold：写入口 hidden 闸按 APFS 名字等价关系比较（NFD + 完整 case folding），
    /// `ſ`/`s`、`ß`/`ss`、`ﬁ`/`fi`、NFC/NFD 写法都命中；APFS 不视同的字符不并。
    #[test]
    fn hidden_write_gate_follows_unicode_case_folding() {
        let v = TempVault::with_fixture();
        let policy = v.policy();
        for name in [
            ".DS_\u{17f}tore",
            ".DS_STORE",
            ".git/config",
            ".GIT/config",
            "sub/.DS_\u{17f}tore",
        ] {
            assert!(policy.hidden_hit_for_write(name, false), "{name:?} 应命中");
        }
        // 非等价名不得被并。
        assert!(!policy.hidden_hit_for_write(".DS_Stor", false));
        assert!(
            !policy.hidden_hit_for_write(".g\u{131}t", false),
            "ı 不并 i"
        );
    }

    #[test]
    fn hidden_gate_is_case_insensitive_for_write_paths() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        let policy = v.policy();
        // 区分度：分类口径仍大小写敏感（`.GIT` 这条缝正是从这里来的），只有写入口折叠大小写。
        // 少了这两行，测试在「两个匹配器都折叠」或「都没折叠」时都可能假绿。
        assert!(!policy.hidden_hit(".GIT", false), "分类口径保持大小写敏感");
        assert!(
            policy.hidden_hit_for_write(".GIT", false),
            "写入口必须折叠大小写"
        );
        std::fs::create_dir_all(root.join(".GIT")).unwrap();
        std::fs::write(root.join(".GIT/config"), "[core]\n").unwrap();
        let revision = file_revision(root, ".GIT/config").unwrap();

        let err = fs_patch_file(
            root,
            &policy,
            ".GIT/config",
            &[edit("[core]", "[core]\n\tfsmonitor = /tmp/evil.sh")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert_eq!(
            std::fs::read_to_string(root.join(".GIT/config")).unwrap(),
            "[core]\n"
        );

        // 整个目录进废纸篓同样拒绝（`.git` 真身仍在）。
        let err = trash_entry(root, &policy, ".GIT").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert!(root.join(".git/HEAD").exists());

        // 同一缝的两处先于本 change 存在：新建末段名与新建父段。
        let err = create_dir_entry(root, &policy, "", ".GIT").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        let err = vault_create_file(root, &policy, ".GIT/evil.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert!(!root.join(".GIT/evil.md").exists());
    }

    /// **vault 内 symlink 指向 hidden 目标**（M656 r1 P2-1）：`resolve_in_vault` 只挡「指出
    /// vault 外」，vault 内的可见名字可以是指向 `.git` 的链接——字符串判定看不出来，必须把
    /// canonical 结果折回 vault 相对路径再判一次。
    ///
    /// 三处都断言：patch 不写穿、`.git` 不被搬进废纸篓、其余内容不动。
    #[cfg(unix)]
    #[test]
    fn hidden_gate_follows_in_vault_symlinks() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        let policy = v.policy();
        std::fs::write(root.join(".git/config"), "[core]\n").unwrap();
        std::os::unix::fs::symlink(root.join(".git/config"), root.join("doc-link.md")).unwrap();
        std::os::unix::fs::symlink(root.join(".git"), root.join("repo-link")).unwrap();
        // 区分度：两个链接的**字符串**都不在 hidden 档——命中只可能来自 canonical 真身判定。
        assert!(!policy.hidden_hit_for_write("doc-link.md", false));
        assert!(!policy.hidden_hit_for_write("repo-link", false));

        let revision = file_revision(root, "doc-link.md").unwrap();
        let err = fs_patch_file(
            root,
            &policy,
            "doc-link.md",
            &[edit("[core]", "[core]\n\tfsmonitor = /tmp/evil.sh")],
            &revision,
        )
        .unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert_eq!(
            std::fs::read_to_string(root.join(".git/config")).unwrap(),
            "[core]\n"
        );

        // `trash_entry` 用的是 canonical 路径：不判真身就会把真 `.git` 目录搬进废纸篓。
        let err = trash_entry(root, &policy, "repo-link").unwrap_err();
        assert_eq!(err.code, "fs_name_invalid");
        assert!(root.join(".git/HEAD").exists());
        assert!(root.join("repo-link").exists());

        // 新建穿 symlink 进 hidden 目录：symlink 段在 `ensure_parent_dirs` 就被 `is_dir()` 拒
        //（`symlink_metadata` 不跟随链接，先于本 change 的既有守卫）；断言「拒绝且没写进去」。
        let err = vault_create_file(root, &policy, "repo-link/evil.md", "x").unwrap_err();
        assert_eq!(err.code, "fs_path_invalid");
        assert!(!root.join(".git/evil.md").exists());
    }

    #[cfg(unix)]
    #[test]
    fn trash_refuses_vault_root_reached_through_symlink() {
        let v = TempVault::with_fixture();
        let root = &v.0;
        // vault 内指向 vault 根的 symlink：resolve_in_vault 归一后正好是根，必须挡住
        std::os::unix::fs::symlink(root, root.join("loop")).unwrap();
        let err = trash_entry(root, &v.policy(), "loop").unwrap_err();
        assert_eq!(err.code, "fs_trash_failed", "vault 根本身永不进废纸篓");
        assert!(root.join("note.md").exists());
    }
    // -----------------------------------------------------------------------
    // change vault-open-ignore-set：一份规则表（内置 + 用户）、按需枚举、watch 判定
    // -----------------------------------------------------------------------

    /// 两档默认名单（change ignore-tiers-config §2.1，名单经 change trim-ignore-default-names
    /// 缩到 14 名）：`hidden` 档 = `.git` / `.DS_Store`，外加恒定临时文件模式两条；
    /// `lazy` 档 = 其余 12 名。名字匹配是**任意深度 + 大小写敏感**，
    /// 同名文件与目录一视同仁；名字相近的（`targets` / `dist-old` / `Target`）与 A3 档
    /// （`build` / `out` / `vendor`）两档都不命中。
    #[test]
    fn default_ignore_tiers_match_names_at_any_depth_and_keep_tmp_patterns_hidden() {
        let v = TempVault::new();
        let p = v.policy();
        for name in [".git", ".DS_Store"] {
            assert!(p.hidden_hit(name, false), "{name}");
            assert!(p.hidden_hit(name, true), "{name} 作为目录同样命中");
        }
        for name in [
            ".lumir-",
            ".lumir-1",
            ".lumir-notes.md",
            "..lumir-1",
            ".a.lumir-1",
            ".note.md.lumir-1",
        ] {
            assert!(p.hidden_hit(name, false), "临时文件模式必须命中 {name}");
        }
        for name in ["node_modules", "target", "dist", ".venv"] {
            assert!(p.lazy_hit(name, false), "{name} 在 lazy 档");
            assert!(p.lazy_hit(name, true), "{name} 作为目录同样命中");
            assert!(!p.hidden_hit(name, false), "{name} 不在 hidden 档");
            // 祖先命中 ⇒ 子孙同样命中（展开后的每一层仍是惰性行）
            assert!(
                p.lazy_hit(&format!("a/{name}/x.md"), false),
                "a/{name}/x.md"
            );
        }
        for name in [
            "Target",
            "target.md",
            "targets",
            "dist-old",
            "builds",
            // A3 档经 Alex 2026-09-28 裁决不纳入默认
            "build",
            "out",
            "vendor",
            // 2026-10-18 从默认表移除的两个名字（change trim-ignore-default-names）：用户 vault 里
            // 出现同名目录时按普通目录逐层枚举，不再是惰性行
            "test-results",
            "perf-results",
            // 合法点文件与「以 .lumir- 之外的形式」出现的名字
            ".hidden.conf",
            "note.md.lumir-1",
            "a.lumir-1",
            "notes",
        ] {
            assert!(!p.hidden_hit(name, false), "{name} MUST NOT 命中 hidden 档");
            assert!(!p.lazy_hit(name, false), "{name} MUST NOT 命中 lazy 档");
        }
        // 嵌套路径
        assert!(p.hidden_hit("a/.git/config", false));
        assert!(p.lazy_hit("a/target/x.md", false));
        assert!(!p.hidden_hit("a/targets/x.md", false));
    }

    /// 对拍测试：hidden 档的匹配集合 = 「两个名字等值 + `.` 开头且含 `.lumir-`」这一既有
    /// 判据的**逐条等价**（零例外）。这条钉的是**模式语义**：无斜杠名字字面量 ≡ 任意深度同名，
    /// 两条临时文件模式 ≡ 「`.` 开头且含 `.lumir-`」。临时文件模式必须**两条**：只写
    /// `.*.lumir-*` 会漏掉「以 `.lumir-` 开头」的名字（r2/r3 评审用真 `git check-ignore`
    /// 实测过 `.lumir-notes.md`）。
    #[test]
    fn hidden_tier_is_equivalent_to_the_legacy_pattern_predicate() {
        let v = TempVault::new();
        let p = v.policy();
        fn legacy_name(name: &str) -> bool {
            [".git", ".DS_Store"].contains(&name)
                || (name.starts_with('.') && name.contains(".lumir-"))
        }
        fn legacy_path(rel: &str) -> bool {
            rel.split('/').any(legacy_name)
        }
        let corpus = [
            "target",
            "Target",
            "target.md",
            "dist-old",
            "builds",
            "build",
            "out",
            "vendor",
            ".DS_Store",
            ".git",
            ".gitignore",
            "node_modules",
            ".venv",
            ".pnpm-store",
            ".a.lumir-1",
            "..lumir-1",
            ".lumir-",
            ".lumir-1",
            ".lumir-notes.md",
            "note.md.lumir-1",
            // 相近名字与合法点文件（反向输入：不许把不该剪的剪掉）
            "targets",
            "dist-old-2",
            ".hidden.conf",
            "node_modules_backup",
            "notes",
            // 嵌套路径：任一组件命中即命中
            "a/target/x.md",
            "a/.git/config",
            "target/x.md",
            "a/b/node_modules/c.js",
            "a/targets/x.md",
            "a/dist-old/y.md",
        ];
        for rel in corpus {
            assert_eq!(
                p.hidden_hit(rel, false),
                legacy_path(rel),
                "corpus 差异（规则写少了或写多了）：{rel}"
            );
            assert_eq!(
                p.hidden_hit(rel, true),
                legacy_path(rel),
                "corpus 差异（目录形态）：{rel}"
            );
        }
    }

    /// 枚举侧（change ignore-tiers-config）：`hidden` 档命中的条目与**整棵子树**都不出现；
    /// `lazy` 档命中的出一行惰性条目、子孙不进枚举；A3 档与名字相近的目录照常递归枚举。
    #[test]
    fn scan_marks_lazy_tier_rows_and_hides_only_the_hidden_tier() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".git/objects")).unwrap();
        std::fs::write(r.join(".git/HEAD"), "ref").unwrap();
        std::fs::write(r.join(".DS_Store"), [0u8; 4]).unwrap();
        std::fs::create_dir_all(r.join("target/debug")).unwrap();
        std::fs::write(r.join("target/debug/x"), "x").unwrap();
        std::fs::create_dir_all(r.join("dist")).unwrap();
        std::fs::write(r.join("dist/bundle.js"), "x").unwrap();
        std::fs::create_dir_all(r.join("crfates/venv/lib")).unwrap();
        std::fs::write(r.join("crfates/venv/lib/site.py"), "x").unwrap();
        std::fs::write(r.join("crfates/venv/keep.md"), "x").unwrap();
        std::fs::create_dir_all(r.join("a/b/.pnpm-store")).unwrap();
        std::fs::write(r.join("a/b/.pnpm-store/blob"), "x").unwrap();
        // A3 档：不收
        for dir in ["build", "out", "vendor"] {
            std::fs::create_dir_all(r.join(dir)).unwrap();
            std::fs::write(r.join(dir).join("f.txt"), "x").unwrap();
        }
        // 名字相近的
        for dir in ["targets", "dist-old", "builds"] {
            std::fs::create_dir_all(r.join(dir)).unwrap();
            std::fs::write(r.join(dir).join("f.txt"), "x").unwrap();
        }
        let entries = scan_workspace(r, &v.policy()).expect("scan");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        // hidden 档：自身与子孙都不出现
        assert!(!paths.iter().any(|p| p.contains(".git")), "{paths:?}");
        assert!(!paths.iter().any(|p| p.contains(".DS_Store")), "{paths:?}");
        // lazy 档：自身一行（lazy: true），子孙不进枚举
        for lazy_dir in ["target", "dist", "crfates/venv", "a/b/.pnpm-store"] {
            let hit = entries
                .iter()
                .find(|e| e.path == lazy_dir)
                .unwrap_or_else(|| panic!("{lazy_dir} 必须出惰性行：{entries:?}"));
            assert!(hit.lazy, "{lazy_dir}");
            assert_eq!(hit.kind, FsEntryKind::Dir, "{lazy_dir}");
            assert!(
                !paths.iter().any(|p| p.starts_with(&format!("{lazy_dir}/"))),
                "{lazy_dir} 的子孙不得进枚举：{paths:?}"
            );
        }
        for visible in [
            "build",
            "build/f.txt",
            "out",
            "out/f.txt",
            "vendor",
            "vendor/f.txt",
            "targets",
            "targets/f.txt",
            "dist-old",
            "dist-old/f.txt",
            "builds",
            "builds/f.txt",
        ] {
            assert!(
                paths.contains(&visible),
                "{visible} 必须照常可见：{paths:?}"
            );
            let hit = entries.iter().find(|e| e.path == visible).unwrap();
            assert!(!hit.lazy, "{visible} 不该是惰性行");
        }
    }

    /// 判定链的四层：`hidden` ⇒ Hidden、`lazy` ⇒ Lazy、用户规则 ⇒ Lazy、其余 ⇒ Visible。
    /// 前两档**命中即定格**——用户规则的取反（`!target/`）推不翻它们；用户规则**内部**的
    /// 取反照常生效。
    #[test]
    fn classify_has_four_layers_and_tiers_win_over_user_negation() {
        let v = TempVault::new();
        std::fs::write(
            v.0.join(".gitignore"),
            ".local/\n!target/\ndrafts/\n!drafts/keep/\n",
        )
        .unwrap();
        let p = v.default_policy();
        // hidden 先判、命中即定格（`!.git/` 也不能把它放回可见集）
        assert_eq!(p.classify(".git", true), EntryClass::Hidden);
        assert_eq!(p.classify(".git/config", false), EntryClass::Hidden);
        // lazy 次判、命中即定格：`!target/` 不能把它翻成 Visible，也不能翻成 Hidden
        assert_eq!(p.classify("target", true), EntryClass::Lazy);
        assert_eq!(p.classify("target", false), EntryClass::Lazy);
        assert_eq!(p.classify("target/debug/x.md", false), EntryClass::Lazy);
        // 反向输入（让「先判」可证伪）：用户规则**自己也忽略**同一个 lazy 名字——
        // 若把用户规则提到前面判，结果仍是 Lazy，但原因是用户规则；这里再给一条
        // 用户规则**没写**的 lazy 名（`node_modules`），它必须仍由 lazy 档给出 Lazy。
        assert_eq!(
            p.classify("node_modules/pkg/index.js", false),
            EntryClass::Lazy
        );
        // 用户规则命中 ⇒ 惰性可见
        assert_eq!(p.classify(".local", true), EntryClass::Lazy);
        assert_eq!(p.classify("drafts", true), EntryClass::Lazy);
        // 「祖先被排除 ⇒ 子孙全被排除」
        assert_eq!(p.classify(".local/deep", true), EntryClass::Lazy);
        assert_eq!(p.classify(".local/deep/x.md", false), EntryClass::Lazy);
        // 用户规则**内部**的取反生效
        assert_eq!(p.classify("drafts/keep", true), EntryClass::Visible);
        assert_eq!(p.classify("drafts/keep/x.md", false), EntryClass::Visible);
        // 其余
        assert_eq!(p.classify("notes.md", false), EntryClass::Visible);
        assert_eq!(p.classify("notes/today.md", false), EntryClass::Visible);
    }

    /// 档位值就是判定输入（change ignore-tiers-map）：同一名字三种取值分别落到
    /// `Hidden` / `Lazy` / `Visible`，不需要任何「同名冲突」判定。
    #[test]
    fn ignore_map_tier_values_drive_classification() {
        let v = TempVault::new();
        let mut ignore = std::collections::BTreeMap::new();
        ignore.insert("scratch".to_string(), IgnoreTier::Hidden);
        ignore.insert("node_modules".to_string(), IgnoreTier::Lazy);
        let p = IgnorePolicy::load(&v.0, &[], &ignore);
        assert_eq!(p.classify("scratch", true), EntryClass::Hidden);
        assert_eq!(p.classify("scratch/a.md", false), EntryClass::Hidden);
        assert_eq!(p.classify("node_modules", true), EntryClass::Lazy);
        assert_eq!(p.classify("node_modules/pkg", true), EntryClass::Lazy);
        // 不在图里的名字 ⇒ 第三档：完全可见（默认地图在这里被整图替换了）
        assert_eq!(p.classify("target", true), EntryClass::Visible);
        assert_eq!(p.classify(".git", true), EntryClass::Visible);
        // 改一个词就换档：同一名字从 hidden 改成 lazy 只换它自己的去向
        let mut retiered = ignore.clone();
        retiered.insert("scratch".to_string(), IgnoreTier::Lazy);
        let p2 = IgnorePolicy::load(&v.0, &[], &retiered);
        assert_eq!(p2.classify("scratch", true), EntryClass::Lazy);
        assert_eq!(p2.classify("node_modules", true), EntryClass::Lazy);
    }

    /// 用户规则的来源与优先级（tasks 2.3）：`.gitignore`（含递归途中的**嵌套** `.gitignore`）
    /// 与 `.git/info/exclude` 三条来源都生效；优先级按 git 口径——深层 `.gitignore` > 浅层 >
    /// `info/exclude`，「同一路径上最深的匹配决定」。
    #[test]
    fn user_rules_come_from_gitignore_and_info_exclude_with_git_precedence() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".git/info")).unwrap();
        std::fs::create_dir_all(r.join("sub")).unwrap();
        std::fs::write(r.join(".gitignore"), "root-ignored/\nx/\n").unwrap();
        std::fs::write(r.join(".git/info/exclude"), "excluded/\n").unwrap();
        // 非 git 仓库也有 .gitignore：本 vault 其实有 .git，这条覆盖由下一个测试承担
        std::fs::write(r.join("sub/.gitignore"), "!x/\nsub-ignored/\n").unwrap();
        for dir in ["root-ignored", "excluded", "x", "sub/x", "sub/sub-ignored"] {
            std::fs::create_dir_all(r.join(dir)).unwrap();
        }
        let p = v.default_policy();
        // 嵌套 .gitignore 在**递归进入可见目录时**逐层叠加（§4.2），因此先跑一次枚举
        scan_workspace(r, &p).expect("scan");
        assert_eq!(
            p.classify("root-ignored", true),
            EntryClass::Lazy,
            ".gitignore 生效"
        );
        assert_eq!(
            p.classify("excluded", true),
            EntryClass::Lazy,
            "info/exclude 生效"
        );
        assert_eq!(
            p.classify("sub/sub-ignored", true),
            EntryClass::Lazy,
            "嵌套 .gitignore 生效"
        );
        assert_eq!(
            p.classify("x", true),
            EntryClass::Lazy,
            "浅层 .gitignore 命中"
        );
        assert_eq!(
            p.classify("sub/x", true),
            EntryClass::Visible,
            "深层 .gitignore 的取反覆盖浅层的忽略（最深匹配决定）"
        );
        // `.git` 是**目录**：info/exclude 被读；`.git` 自身在 hidden 档 ⇒ 不可见
        assert_eq!(p.classify(".git", true), EntryClass::Hidden);
    }

    /// 非 git 仓库（无 `.git`）里的 `.gitignore` 照样生效；`.git` 是**文件**（linked worktree
    /// 的 gitlink）时不读 `info/exclude`——真身在 gitdir 里，跟着 gitlink 走会把 vault 边界
    /// 之外的配置读进来（§4.9）。
    #[test]
    fn gitignore_works_without_git_dir_and_gitlink_never_follows() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join("plain-ignored")).unwrap();
        std::fs::write(v.0.join(".gitignore"), "plain-ignored/\n").unwrap();
        let p = v.default_policy();
        assert_eq!(
            p.classify("plain-ignored", true),
            EntryClass::Lazy,
            "非 git 仓库里的 .gitignore 仍然是用户的声明"
        );

        // gitlink 形态：`.git` 是一个文件，真身在 vault 之外的另一棵目录里
        let outside = TempVault::new();
        std::fs::create_dir_all(outside.0.join("info")).unwrap();
        std::fs::write(outside.0.join("info/exclude"), "linked-ignored/\n").unwrap();
        let v2 = TempVault::new();
        std::fs::create_dir_all(v2.0.join("linked-ignored")).unwrap();
        std::fs::write(
            v2.0.join(".git"),
            format!("gitdir: {}\n", outside.0.display()),
        )
        .unwrap();
        let p2 = v2.default_policy();
        assert_eq!(
            p2.classify("linked-ignored", true),
            EntryClass::Visible,
            "gitlink 指向的 gitdir 里的 exclude MUST NOT 被读（vault 之外的状态不参与判定）"
        );
    }

    /// 「全局 excludes 不参与」（spec scenario）：vault **之外**的忽略声明一律不读——本 capability
    /// MUST NOT 读取 vault 之外的忽略配置。
    #[test]
    fn rules_outside_the_vault_are_never_read() {
        let parent = TempVault::new();
        let root = parent.0.join("vault");
        std::fs::create_dir_all(root.join("outside-dir")).unwrap();
        std::fs::write(parent.0.join(".gitignore"), "outside-dir/\n").unwrap();
        let defaults = crate::config::VaultConfig::default();
        let p = IgnorePolicy::load(&root, &[".gitignore".to_string()], &defaults.ignore);
        assert_eq!(
            p.classify("outside-dir", true),
            EntryClass::Visible,
            "父目录的 .gitignore 不是这个 vault 的规则来源"
        );
    }

    /// 规则表的生效时点（tasks 2.4）：装载时编译一次，规则文件内容的改动**下次装载**才生效
    /// （本会话不重编——可见集不随规则变化，变的只是「哪些子树被主动枚举」）。
    #[test]
    fn rule_changes_take_effect_at_the_next_load_only() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join("drafts")).unwrap();
        std::fs::write(v.0.join(".gitignore"), "").unwrap();
        let p = v.default_policy();
        assert_eq!(p.classify("drafts", true), EntryClass::Visible);

        std::fs::write(v.0.join(".gitignore"), "drafts/\n").unwrap();
        assert_eq!(
            p.classify("drafts", true),
            EntryClass::Visible,
            "本会话不重编：规则表在装载时就编译好了"
        );
        let reloaded = v.default_policy();
        assert_eq!(
            reloaded.classify("drafts", true),
            EntryClass::Lazy,
            "下次装载（重新构造策略）后新规则生效"
        );
    }

    /// 空清单 = 没有用户规则来源（tasks 2.5 语义②的后端面）：只剩两档默认名字，配置 MUST NOT
    /// 影响两档名字。
    #[test]
    fn empty_rule_list_leaves_only_builtin_rules() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join(".local")).unwrap();
        std::fs::create_dir_all(v.0.join("target")).unwrap();
        std::fs::write(v.0.join(".gitignore"), ".local/\n").unwrap();
        let p = v.policy_with(&[]);
        assert_eq!(
            p.classify(".local", true),
            EntryClass::Visible,
            "清单为空 ⇒ 连 .gitignore 也不读（非 git vault 的等价行为）"
        );
        assert_eq!(
            p.classify(".local/x.md", false),
            EntryClass::Visible,
            "子孙照常递归枚举"
        );
        assert_eq!(
            p.classify("target", true),
            EntryClass::Lazy,
            "两档默认仍在（rule_files 只管用户规则来源，MUST NOT 影响两档名字）"
        );
    }

    /// 惰性目录出行为一行、子孙不进枚举（spec scenario）；`.local` 之外的内容照常递归。
    #[test]
    fn scan_emits_one_lazy_row_for_user_ignored_dir_and_skips_its_descendants() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".local/deep")).unwrap();
        std::fs::write(r.join(".local/tutorial.md"), "t").unwrap();
        std::fs::write(r.join(".local/deep/x.md"), "x").unwrap();
        std::fs::create_dir_all(r.join("notes")).unwrap();
        std::fs::write(r.join("notes/a.md"), "a").unwrap();
        std::fs::write(r.join(".gitignore"), ".local/\n").unwrap();
        let entries = scan_workspace(r, &v.default_policy()).expect("scan");
        let by_path = |p: &str| entries.iter().find(|e| e.path == p);
        let local = by_path(".local").expect(".local 必须在结果里（惰性可见）");
        assert_eq!(local.kind, FsEntryKind::Dir);
        assert!(local.lazy, "用户规则命中的目录惰性标记为 true");
        assert!(by_path(".local/tutorial.md").is_none(), "子孙不进本次枚举");
        assert!(by_path(".local/deep").is_none(), "子孙不进本次枚举");
        let outside = by_path("notes/a.md").expect("其余内容照常递归枚举");
        assert!(!outside.lazy);
    }

    /// 按需枚举（tasks 3.2）：**一层**、分类口径同源、成功即登记物化。
    #[test]
    fn scan_dir_returns_one_level_and_registers_materialization() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".local/deep")).unwrap();
        std::fs::write(r.join(".local/tutorial.md"), "t").unwrap();
        std::fs::write(r.join(".local/deep/hidden.md"), "h").unwrap();
        std::fs::write(r.join(".local/target"), "x").unwrap();
        std::fs::write(r.join(".gitignore"), ".local/\n").unwrap();
        let p = v.default_policy();
        assert!(!p.is_materialized(".local"));
        let entries = scan_dir(r, &p, ".local").expect("展开惰性目录");
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(
            paths,
            vec![".local/deep", ".local/target", ".local/tutorial.md"],
            "只返回一层（无子孙）；`.local/target` 在 lazy 档里 ⇒ 照常出一行惰性条目"
        );
        let deep = entries.iter().find(|e| e.path == ".local/deep").unwrap();
        assert!(deep.lazy, "惰性子目录同样出惰性行");
        let file = entries
            .iter()
            .find(|e| e.path == ".local/tutorial.md")
            .unwrap();
        assert!(file.lazy, "惰性文件不进索引 ⇒ 惰性标记为 true");
        assert!(p.is_materialized(".local"), "成功返回即登记物化");

        // 对可见目录调用同样合法（结果与装载时枚举里该目录的子条目集合一致）
        std::fs::create_dir_all(r.join("notes")).unwrap();
        std::fs::write(r.join("notes/a.md"), "a").unwrap();
        let visible = scan_dir(r, &p, "notes").expect("对可见目录调用");
        assert_eq!(visible.len(), 1);
        assert_eq!(visible[0].path, "notes/a.md");
        assert!(!visible[0].lazy);
    }

    /// 展开 `lazy` 档目录时，取回的子条目**仍是惰性行**（祖先命中 ⇒ 子孙同样惰性）——
    /// 与用户规则同待遇；分类口径必须走同一份 `classify`，不能另写一条 `user_ignored`。
    #[test]
    fn scan_dir_on_a_lazy_tier_dir_keeps_children_lazy() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join("node_modules/pkg")).unwrap();
        std::fs::write(v.0.join("node_modules/pkg/index.js"), "x").unwrap();
        let p = v.policy();
        let entries = scan_dir(&v.0, &p, "node_modules").expect("展开 lazy 档目录");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].path, "node_modules/pkg");
        assert!(entries[0].lazy, "lazy 档目录展开后的子条目仍是惰性行");
        assert!(p.is_materialized("node_modules"));
    }

    /// 粘贴查重的遍历面（change ignore-tiers-config 节点 1 修正）：`hidden` 档与配置 `lazy` 档
    /// 命中的目录被剪（每次粘贴都遍历 `node_modules` 是白付 IPC 主线程的全盘成本），而**用户
    /// 规则命中的惰性目录照旧遍历**（master 的既有行为，重复落盘与可见性正交）。
    #[test]
    fn find_vault_entry_by_name_prunes_hidden_and_lazy_tiers_but_keeps_user_rules() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join("node_modules/pkg")).unwrap();
        std::fs::write(r.join("node_modules/pkg/pasted-abc.webp"), "x").unwrap();
        std::fs::create_dir_all(r.join(".git")).unwrap();
        std::fs::write(r.join(".git/pasted-abc.webp"), "x").unwrap();
        std::fs::create_dir_all(r.join(".local/deep")).unwrap();
        std::fs::write(r.join(".local/deep/pasted-abc.webp"), "x").unwrap();
        std::fs::write(r.join(".gitignore"), ".local/\n").unwrap();
        let p = v.default_policy();
        assert_eq!(
            find_vault_entry_by_name(r, &p, "pasted-abc.webp").as_deref(),
            Some(".local/deep/pasted-abc.webp"),
            "hidden / 配置 lazy 档目录被剪，用户规则惰性目录仍遍历"
        );
        // 剪枝真的在起作用：把用户规则目录里的那份删掉，只剩 node_modules / .git 里的两份 ⇒ None
        std::fs::remove_file(r.join(".local/deep/pasted-abc.webp")).unwrap();
        assert_eq!(
            find_vault_entry_by_name(r, &p, "pasted-abc.webp"),
            None,
            "只有 hidden / lazy 档目录里有该名字时视为「不存在」"
        );
        // 反向：root 下有一份时可被找到（遍历本身没有坏掉）
        std::fs::write(r.join("pasted-abc.webp"), "x").unwrap();
        assert_eq!(
            find_vault_entry_by_name(r, &p, "pasted-abc.webp").as_deref(),
            Some("pasted-abc.webp")
        );
    }

    /// 按需枚举的边界（tasks 3.2）：越界 / 不存在 / 不是目录都给人话错误，且不读 vault 之外。
    #[test]
    fn scan_dir_rejects_out_of_bounds_missing_and_non_dirs() {
        let v = TempVault::with_fixture();
        let p = v.policy();
        for bad in ["../outside", "/etc", "sub/../../etc"] {
            let err = scan_dir(&v.0, &p, bad).unwrap_err();
            assert_eq!(err.code, "fs_path_escape", "case: {bad}");
        }
        assert_eq!(
            scan_dir(&v.0, &p, "missing").unwrap_err().code,
            "fs_not_found"
        );
        assert_eq!(
            scan_dir(&v.0, &p, "note.md").unwrap_err().code,
            "fs_path_invalid",
            "目标不是目录"
        );
        let root_entries = scan_dir(&v.0, &p, "").expect("Quick Open 可读取 vault 根");
        let root_paths: Vec<&str> = root_entries
            .iter()
            .map(|entry| entry.path.as_str())
            .collect();
        assert_eq!(
            root_paths,
            [
                "LICENSE",
                "main.rs",
                "node_modules",
                "note.md",
                "pic.png",
                "sub"
            ]
        );
        assert!(!p.is_materialized(""));
        // 失败的调用 MUST NOT 留下物化登记（登记只在成功路径上）
        assert!(!p.is_materialized("note.md"));
    }

    /// watch 判定的全部分支——判定本体是纯函数 [`watch_verdict`]，这里逐条钉死：
    /// ① 未物化的惰性目录（`lazy` 档或用户规则）内部变更**不**产生事件；② 物化后**产生**；
    /// ③ 惰性条目自身的 created / deleted **总**产生（末段不参与「投不投递」）；④ `hidden`
    /// 档命中的**祖先**下的变更不产生；⑤ `hidden` 档命中的**末段**同样不产生（幻影行判据）；
    /// ⑥ 投递的事件带回**正确**的 `lazy`；⑦ 外部新建 `lazy` 档目录**自身**要投递一行。
    #[test]
    fn watch_verdict_covers_all_branches() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".local/deep")).unwrap();
        std::fs::write(r.join(".gitignore"), ".local/\nHANDOFF.md\n").unwrap();
        let p = v.default_policy();
        let abs = |rel: &str| r.join(rel);
        let verdict = |rel: &str, is_dir: Option<bool>| watch_verdict(&p, r, &abs(rel), is_dir);

        // ① 未物化：`.local` 命中用户规则且未展开 ⇒ 内部变更一律不投递
        assert_eq!(verdict(".local/a.md", Some(false)), None);
        assert_eq!(verdict(".local/deep/x.md", Some(false)), None);
        // ② 物化后：照常投递（用户展开过的地方保持实时）
        p.mark_materialized(".local");
        assert_eq!(
            verdict(".local/a.md", Some(false)),
            Some((".local/a.md".to_string(), true))
        );
        p.forget_materialized(".local");

        // ③ 用户规则命中的条目**自身**的增删总投递（末段不参与用户规则判定）
        assert_eq!(
            verdict(".local", Some(true)),
            Some((".local".to_string(), true)),
            "未展开的惰性目录自身的新建 / 删除必须实时"
        );
        assert_eq!(
            verdict("HANDOFF.md", Some(false)),
            Some(("HANDOFF.md".to_string(), true)),
            "用户规则命中的文件自身的行级事件总是投递"
        );
        // ⑥ 投递的事件带回正确的 lazy（用户规则命中 ⇒ true，其余 ⇒ false）
        assert_eq!(
            verdict("notes.md", Some(false)),
            Some(("notes.md".to_string(), false))
        );
        // ④ hidden 档命中的**祖先**下的变更不投递
        assert_eq!(verdict(".git/config", Some(false)), None);
        assert_eq!(verdict("a/.git/objects/x", Some(false)), None);
        // ⑤ hidden 档命中的**末段**同样不投递（外部新建 .git / .DS_Store 的幻影行判据）
        assert_eq!(verdict(".git", Some(true)), None, "mkdired 的目录");
        assert_eq!(verdict("a/b/.git", Some(true)), None);
        assert_eq!(verdict(".DS_Store", Some(false)), None);
        // ⑦ lazy 档目录**自身**的 created 投递一行（与枚举一致），(lazy=true)
        assert_eq!(
            verdict("target", Some(true)),
            Some(("target".to_string(), true)),
            "外部新建惰性档目录 ⇒ 一行惰性条目"
        );
        assert_eq!(
            verdict("a/b/target", Some(true)),
            Some(("a/b/target".to_string(), true))
        );
        assert_eq!(
            verdict("node_modules", Some(true)),
            Some(("node_modules".to_string(), true))
        );
        // 未物化的 lazy 子树内部变更不投递
        assert_eq!(verdict("target/debug/x", Some(false)), None);
        assert_eq!(verdict("a/node_modules/pkg/i.js", Some(false)), None);
        // 物化后照常投递，仍带 lazy=true（祖先链上每一层都要物化——与用户规则同口径）
        p.mark_materialized("target");
        p.mark_materialized("target/debug");
        assert_eq!(
            verdict("target/debug/x", Some(false)),
            Some(("target/debug/x".to_string(), true))
        );
        p.forget_materialized("target");
        // 保存临时文件形态同样不进事件流
        assert_eq!(verdict(".note.md.lumir-1", Some(false)), None);
        assert_eq!(verdict(".lumir-notes.md", Some(false)), None);
        // vault 根自身的事件没有可投递的行
        assert_eq!(watch_verdict(&p, r, r, None), None);
    }

    /// 物化开关的**端到端**一处（tasks 4.1 的分支 ①②，跑真 FSEvents 流）：未展开的惰性目录
    /// 内部变更一个都不进事件流；`fs_scan_dir`（物化）之后同一目录内的变更照常到达。
    #[test]
    fn watch_delivers_inside_lazy_dir_only_after_materialization() {
        let v = TempVault::new();
        std::fs::create_dir_all(v.0.join(".local")).unwrap();
        std::fs::write(v.0.join(".gitignore"), ".local/\n").unwrap();
        std::thread::sleep(Duration::from_millis(700));
        let policy = v.default_policy();
        let (tx, rx) = mpsc::channel::<Vec<FsChange>>();
        let watcher = watch(&v.0, &policy, move |batch| {
            tx.send(batch).expect("send batch");
        })
        .expect("watch");
        let entries = scan_workspace(&v.0, &policy).expect("scan");
        watcher.seed(entries.iter().map(|e| e.path.clone()));
        std::thread::sleep(Duration::from_millis(500));

        // ① 未物化：`.local` 内新建文件不产生事件
        std::fs::write(v.0.join(".local/a.md"), "a").unwrap();
        let before = collect_batches(&rx, Duration::from_millis(1200));
        assert!(
            !before.iter().any(|c| c.path == ".local/a.md"),
            "未展开的惰性子树内部变更 MUST NOT 进事件流：{before:?}"
        );

        // 物化（= 用户展开它，走的是 `fs_scan_dir` 同一条登记）
        let scanned = scan_dir(&v.0, &policy, ".local").expect("展开");
        assert_eq!(scanned.len(), 1);
        assert!(policy.is_materialized(".local"));

        // ② 物化后：同一目录内的变更照常到达，且带回 lazy 标记
        std::fs::write(v.0.join(".local/b.md"), "b").unwrap();
        let after = collect_batches(&rx, Duration::from_millis(2000));
        let hit = after
            .iter()
            .find(|c| c.path == ".local/b.md")
            .unwrap_or_else(|| panic!("物化后 `.local/b.md` 必须进事件流：{after:?}"));
        assert_eq!(hit.kind, FsChangeKind::Created);
        assert!(
            hit.lazy,
            "惰性条目的事件必须带回 lazy=true（下游索引据此跳过）"
        );
    }

    /// 目录改名通道的惰性收口（tasks 4.3）：新出现的目录若命中用户规则，本批次只带出它
    /// **这一行**，MUST NOT 带出子孙；hidden 档命中的条目一条都不进。
    #[test]
    fn expand_new_dir_subtrees_stops_at_a_lazy_dir() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::write(r.join(".gitignore"), ".local/\n").unwrap();
        std::fs::create_dir_all(r.join("outer/.local/deep")).unwrap();
        std::fs::write(r.join("outer/.local/deep/x.md"), "x").unwrap();
        std::fs::write(r.join("outer/note.md"), "n").unwrap();
        std::fs::create_dir_all(r.join("outer/target")).unwrap();
        std::fs::write(r.join("outer/target/bin"), "b").unwrap();
        let p = v.default_policy();
        let mut known = HashSet::new();
        let mut batch = vec![FsChange {
            kind: FsChangeKind::Created,
            path: "outer".into(),
            entry_kind: Some(FsEntryKind::Dir),
            lazy: false,
        }];
        expand_new_dir_subtrees(r, &p, &mut known, &mut batch);
        let find = |rel: &str| batch.iter().find(|c| c.path == rel);
        assert!(
            find("outer/note.md").is_some(),
            "可见条目照常带出：{batch:?}"
        );
        let lazy_dir = find("outer/.local").expect("惰性目录自身要带一行：{batch:?}");
        assert!(lazy_dir.lazy, "带出的惰性行必须标 lazy=true");
        assert!(
            find("outer/.local/deep").is_none() && find("outer/.local/deep/x.md").is_none(),
            "惰性目录 MUST NOT 带出子孙：{batch:?}"
        );
        let target_lazy = find("outer/target").expect("lazy 档目录自身要带一行：{batch:?}");
        assert!(target_lazy.lazy, "带出的惰性行必须标 lazy=true");
        assert!(
            find("outer/target/bin").is_none(),
            "lazy 档目录 MUST NOT 带出子孙：{batch:?}"
        );
    }

    /// 被删路径的物化登记随之清除（tasks 4.3）：登记只影响惰性子树的实时性，不影响可见性；
    /// 新路径的登记由用户下次展开时重建。
    #[test]
    fn deleted_paths_clear_their_materialization_registration() {
        let v = TempVault::new();
        let p = v.default_policy();
        p.mark_materialized(".tower");
        p.mark_materialized(".tower/comms");
        p.mark_materialized(".local");
        assert!(p.is_materialized(".tower/comms"));

        let mut known: HashSet<String> = [".tower/comms/x.md".to_string()].into_iter().collect();
        let mut changes = vec![FsChange {
            kind: FsChangeKind::Deleted,
            path: ".tower".into(),
            entry_kind: None,
            lazy: false,
        }];
        refine_with_known(&v.0, &p, &mut known, &mut changes);
        assert_eq!(changes[0].kind, FsChangeKind::Deleted);
        assert!(!p.is_materialized(".tower"), "旧路径的登记随删除清除");
        assert!(!p.is_materialized(".tower/comms"), "子孙前缀的登记一并清除");
        assert!(p.is_materialized(".local"), "别的路径不受影响");
    }

    /// 批量存在探测（§4.11）：存在的子集按入参顺序返回、去重；越界与不存在的都不在集合里。
    #[test]
    fn paths_exist_returns_only_present_in_vault_paths() {
        let v = TempVault::with_fixture();
        let ask = vec![
            "note.md".to_string(),
            "sub/deep/a.txt".to_string(),
            "sub".to_string(),
            "missing.md".to_string(),
            "../outside".to_string(),
            "/etc/passwd".to_string(),
            "sub/../../etc/passwd".to_string(),
            "note.md".to_string(), // 重复项只回一次
        ];
        let found = paths_exist(&v.0, &ask);
        assert_eq!(found, vec!["note.md", "sub/deep/a.txt", "sub"]);
        assert!(paths_exist(&v.0, &[]).is_empty());
    }

    /// 名字校验只拒 `hidden` 档：`lazy` 档与用户规则命中的名字一律放行（可见、可打开，
    /// 只是不进索引）；`.git` 没有任何特判——它在 `hidden` 档里所以被拒，配置成可见后即放行。
    #[test]
    fn validate_new_name_rejects_only_the_hidden_tier() {
        let v = TempVault::new();
        let p = v.policy();
        for ok in [
            "targets",
            "dist-old",
            "drafts",
            "HANDOFF.md",
            ".local",
            "target",
            "dist",
            ".venv",
            ".pnpm-store",
            "node_modules",
        ] {
            assert!(p.validate_new_name(ok).is_ok(), "case: {ok}");
        }
        for bad in [".git", ".DS_Store", ".lumir-1"] {
            let err = p.validate_new_name(bad).unwrap_err();
            assert_eq!(err.code, "fs_name_invalid", "case: {bad}");
        }
        // 没有名字级特判：把 `.git` 从地图的 hidden 档移出后，它就是普通名字（裁决 2026-10-17）。
        let v2 = TempVault::new();
        let mut ignore = crate::config::VaultConfig::default().ignore;
        ignore.remove(".git");
        let p2 = IgnorePolicy::load(&v2.0, &[], &ignore);
        assert!(
            p2.validate_new_name(".git").is_ok(),
            "`.git` 不在 hidden 档时不得有专属拦截"
        );
    }

    /// 两份策略的物化集合互不相干（tasks 4.2 的下半：集合随 vault 装载重建，MUST NOT 串用）。
    #[test]
    fn policies_do_not_share_materialization() {
        let a = TempVault::new();
        let b = TempVault::new();
        let pa = a.policy();
        let pb = b.policy();
        pa.mark_materialized(".tower");
        assert!(pa.is_materialized(".tower"));
        assert!(
            !pb.is_materialized(".tower"),
            "另一份策略（另一个 vault）不得共享物化登记"
        );
    }
    /// 回归（M292 r1 评审 **P1-1**）：**惰性子树内部不读它的 `.gitignore`**（design §4.2/§4.9、
    /// spec「祖先被排除 ⇒ 子孙全被排除」、git 语义「排除目录下不可 re-include」）。
    ///
    /// 现场：根规则把 `.local/` 排除，而 `.local/.gitignore` 里有一行白名单（`!keep.md` /
    /// `!deep/`）。若展开惰性目录时把这份嵌套规则登记进来源表，嵌套来源的 Whitelist 会比根来源
    /// 的祖先排除**更深**、从而成为「第一个确定结论」⇒ 子条目从 Lazy 翻成 Visible，三处一起破：
    /// 索引的纯函数口径（被翻条目的 created/modified 会 upsert 进链接索引）、惰性展开（翻成
    /// Visible 的子目录展开即空目录）、物化事件闸（未物化的子树事件照投）。
    ///
    /// 判据分三面：`scan_dir` 返回的行、`scan_dir` 之后的 `classify`、以及事件判定带回的 `lazy`。
    #[test]
    fn scan_dir_never_reads_gitignore_inside_a_lazy_subtree() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join(".local/deep")).unwrap();
        std::fs::write(r.join(".local/keep.md"), "k").unwrap();
        std::fs::write(r.join(".local/other.md"), "o").unwrap();
        std::fs::write(r.join(".local/deep/x.md"), "x").unwrap();
        std::fs::write(r.join(".gitignore"), ".local/\n").unwrap();
        // 惰性子树**内部**自带的规则文件：白名单（本测试的引信）+ 一条自己的忽略行
        std::fs::write(
            r.join(".local/.gitignore"),
            "!keep.md\n!deep/\ninner-ignored/\n",
        )
        .unwrap();
        let p = v.default_policy();
        assert_eq!(p.classify(".local", true), EntryClass::Lazy);
        assert_eq!(p.classify(".local/keep.md", false), EntryClass::Lazy);

        let entries = scan_dir(r, &p, ".local").expect("展开惰性目录");
        for entry in &entries {
            assert!(
                entry.lazy,
                "{} 必须仍是惰性（祖先被排除 ⇒ 子孙全被排除）：{entries:?}",
                entry.path
            );
        }
        assert!(
            entries.iter().any(|e| e.path == ".local/keep.md"),
            "白名单行 MUST NOT 把 keep.md 从结果里翻出去：{entries:?}"
        );
        assert!(
            entries.iter().any(|e| e.path == ".local/deep" && e.lazy),
            "被白名单 `!deep/` 点名的子目录同样仍是惰性：{entries:?}"
        );

        // scan_dir 之后（物化登记已发生）判定不变：子树内部的规则一行都没被读进来
        assert_eq!(p.classify(".local/keep.md", false), EntryClass::Lazy);
        assert_eq!(p.classify(".local/deep", true), EntryClass::Lazy);
        assert_eq!(p.classify(".local/deep/x.md", false), EntryClass::Lazy);

        // 事件判定同源：物化之后**投递**（那一行的增删要实时），但带回 lazy=true——
        // 两处索引（`apply_fs_changes` / `patchAttachmentPaths`）据此跳过它。
        assert_eq!(
            watch_verdict(&p, r, &r.join(".local/keep.md"), Some(false)),
            Some((".local/keep.md".to_string(), true)),
            "惰性子树内部的条目即使已物化也必须带回 lazy=true"
        );
        assert_eq!(
            watch_verdict(&p, r, &r.join(".local/deep/x.md"), Some(false)),
            None,
            "未物化的子目录内部仍被物化闸挡下（白名单不许把它翻成「不是惰性」）"
        );
    }

    // ---------------------------------------------------------------------------
    // 剪贴板图片写入（change paste-clipboard-image 的 fs-io 增量）
    // ---------------------------------------------------------------------------

    /// 合成 png（**带 alpha** 的固定像素图——覆盖 RGBA 路径；内容确定性，测试可逐像素比对）。
    fn sample_png_rgba() -> Vec<u8> {
        let mut img = image::RgbaImage::new(4, 3);
        for (x, y, pixel) in img.enumerate_pixels_mut() {
            *pixel = image::Rgba([
                (x * 40) as u8,
                (y * 80) as u8,
                ((x + y) * 20) as u8,
                255 - (x * 30) as u8,
            ]);
        }
        encode_png(image::DynamicImage::ImageRgba8(img))
    }

    /// 合成 png（**无 alpha** 的 RGB 图——覆盖不透明那一支编码路径）。
    fn sample_png_rgb() -> Vec<u8> {
        let mut img = image::RgbImage::new(5, 2);
        for (x, y, pixel) in img.enumerate_pixels_mut() {
            *pixel = image::Rgb([(x * 50) as u8, (y * 90) as u8, ((x * y) * 30) as u8]);
        }
        encode_png(image::DynamicImage::ImageRgb8(img))
    }

    fn encode_png(image: image::DynamicImage) -> Vec<u8> {
        let mut out = Vec::new();
        image
            .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
            .expect("合成 png");
        out
    }

    /// 任意图片字节 → RGBA8 原始像素（逐像素比对用；解码失败即 panic）。
    fn pixels_of(bytes: &[u8]) -> Vec<u8> {
        image::load_from_memory(bytes)
            .expect("解码图片")
            .to_rgba8()
            .into_raw()
    }

    /// vault 内（含子目录，跳过内置忽略目录）名为 `name` 的文件个数。
    fn count_files_named(root: &Path, name: &str) -> usize {
        let mut count = 0;
        let mut stack = vec![root.to_path_buf()];
        while let Some(dir) = stack.pop() {
            for item in std::fs::read_dir(&dir).unwrap().flatten() {
                let ft = item.file_type().unwrap();
                if ft.is_file() {
                    if item.file_name().to_string_lossy().as_ref() == name {
                        count += 1;
                    }
                } else if ft.is_dir() {
                    stack.push(item.path());
                }
            }
        }
        count
    }

    /// 断言 vault 内没有任何 `.lumir-` 临时文件残留（半态不落的判据）。
    fn assert_no_lumir_tmp(root: &Path) {
        let mut stack = vec![root.to_path_buf()];
        while let Some(dir) = stack.pop() {
            for item in std::fs::read_dir(&dir).unwrap().flatten() {
                let name = item.file_name().to_string_lossy().to_string();
                assert!(
                    !name.contains(".lumir-"),
                    "残留临时文件：{}",
                    item.path().display()
                );
                if item.file_type().unwrap().is_dir() {
                    stack.push(item.path());
                }
            }
        }
    }

    /// 非 root 才跑权限类用例：root 能写 0555 目录，权限断言的输入面会失效。
    fn is_root() -> bool {
        std::env::var("USER")
            .map(|user| user == "root")
            .unwrap_or(false)
    }

    #[test]
    fn write_attachment_transcodes_png_to_lossless_webp_and_round_trips_pixels() {
        let v = TempVault::new();
        std::fs::create_dir(v.0.join("notes")).unwrap();
        let png = sample_png_rgba();
        let written = write_attachment(
            &v.0,
            &v.policy(),
            "notes",
            &base64_encode(&png),
            "image/png",
        )
        .expect("落盘");
        assert!(written.name.starts_with("pasted-"), "{}", written.name);
        assert!(written.name.ends_with(".webp"), "{}", written.name);
        assert_eq!(written.path, format!("notes/{}", written.name));
        let on_disk = std::fs::read(v.0.join(&written.path)).expect("读回");
        assert_eq!(&on_disk[0..4], b"RIFF", "不是 WebP 容器");
        assert_eq!(&on_disk[8..12], b"WEBP", "不是 WebP 容器");
        // 命名哈希以**转码后字节**计（不是剪贴板原始字节）。
        assert_eq!(
            written.name,
            format!("pasted-{}.webp", short_hash(&on_disk))
        );
        // 无损往返：解码像素与源 png 逐像素一致。
        assert_eq!(pixels_of(&on_disk), pixels_of(&png));
    }

    #[test]
    fn write_attachment_round_trips_rgb_png_without_alpha() {
        let v = TempVault::new();
        let png = sample_png_rgb();
        let written = write_attachment(&v.0, &v.policy(), "", &base64_encode(&png), "image/png")
            .expect("落盘");
        let on_disk = std::fs::read(v.0.join(&written.path)).expect("读回");
        assert_eq!(pixels_of(&on_disk), pixels_of(&png));
    }

    #[test]
    fn write_attachment_passes_through_already_compressed_formats() {
        let v = TempVault::new();
        let webp = transcode_png_to_webp(&sample_png_rgba()).expect("先造一份 webp");
        let written = write_attachment(&v.0, &v.policy(), "", &base64_encode(&webp), "image/webp")
            .expect("落盘");
        assert!(written.name.ends_with(".webp"));
        assert_eq!(
            std::fs::read(v.0.join(&written.path)).unwrap(),
            webp,
            "已是压缩格式，MUST NOT 再编码"
        );
        assert_eq!(written.name, format!("pasted-{}.webp", short_hash(&webp)));
    }

    /// change fix-harness-jpeg-attachment-dec08：vault 写路径本来就不解像素尺寸（它不经过
    /// `harness::attachments::image_dimensions`），同一张 JPEG 走它必须原样落盘、`.jpg` 命名。
    /// 这条把「格式表的 `image/jpeg` → `Passthrough` / `jpg` 在 vault 侧确实成立」钉住：将来若给
    /// 写入口加尺寸解码，缺 jpeg 解码能力时这里会先红（而不是只在 harness 侧红）。
    #[test]
    fn write_attachment_passes_jpeg_through_unchanged() {
        let v = TempVault::new();
        let jpeg = include_bytes!("harness/testdata/tiny-synthetic.jpg");
        let written = write_attachment(&v.0, &v.policy(), "", &base64_encode(jpeg), "image/jpeg")
            .expect("JPEG 原样落盘");
        assert!(written.name.ends_with(".jpg"), "{}", written.name);
        assert_eq!(written.name, format!("pasted-{}.jpg", short_hash(jpeg)));
        assert_eq!(
            std::fs::read(v.0.join(&written.path)).unwrap(),
            jpeg.as_slice(),
            "jpeg 原样落盘，MUST NOT 二次编码"
        );
    }

    #[test]
    fn write_attachment_rejects_unsupported_mime() {
        let v = TempVault::new();
        let err = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(&sample_png_rgba()),
            "image/x-unknown",
        )
        .unwrap_err();
        assert_eq!(err.code, "attachment_type_unsupported");
        assert_eq!(
            err.params.get("type").map(String::as_str),
            Some("image/x-unknown")
        );
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    /// M662（change quote-pipeline-consistency-oct24）：写入口的格式表是唯一判定面——
    /// 表内每一项都经 `attachment_target` 命中（转换口径 / 落盘扩展名逐项钉住），表外一律拒。
    /// M666：svg 进入表内（栅格化），因此从「表外」清单里移出、改由下面两条 svg 用例覆盖。
    #[test]
    fn attachment_targets_table_is_the_single_authority() {
        for (source, conversion, extension) in ATTACHMENT_TARGETS {
            // CommandError 未实现 PartialEq，比较返回值本身而不是 `Result`。
            let target = attachment_target(source).expect("表内格式必须命中");
            assert_eq!(
                target,
                (*conversion, *extension),
                "表项 {source} 与 attachment_target 的判定不一致"
            );
            // MIME 参数只取主类型（WKWebView 的 file item 不带参数；容忍格式抖动）。
            let with_param = format!("{source};charset=binary");
            let target = attachment_target(&with_param).expect("带参数的主类型必须命中");
            assert_eq!(target, (*conversion, *extension), "{with_param}");
        }
        for outside in ["image/gif", "image/heic", "image/bmp", "image/x-icon", ""] {
            let err = attachment_target(outside).unwrap_err();
            assert_eq!(err.code, "attachment_type_unsupported", "{outside}");
        }
    }

    /// M666（change svg-image-quote-oct24）：svg 的转换口径是**栅格化**，不是原样落盘。
    /// 这条同时钉住安全条款 1（MUST NOT pass-through 存 SVG）：表里出现 svg 时转换档必须是
    /// `RasterizeSvg`——有人把它「简化」成 `Passthrough` 会在这里判红。
    #[test]
    fn svg_target_is_rasterized_not_passed_through() {
        assert_eq!(
            attachment_target("image/svg+xml").expect("表内格式必须命中"),
            (AttachmentConversion::RasterizeSvg, "webp"),
            "svg 必须走栅格化档、落盘扩展名仍是 webp"
        );
        // 位图三档不变（反向用例：M666 不碰既有格式的行为）。
        assert_eq!(
            attachment_target("image/png").expect("表内格式必须命中"),
            (AttachmentConversion::PngToWebp, "webp")
        );
        assert_eq!(
            attachment_target("image/jpeg").expect("表内格式必须命中"),
            (AttachmentConversion::Passthrough, "jpg")
        );
        assert_eq!(
            attachment_target("image/webp").expect("表内格式必须命中"),
            (AttachmentConversion::Passthrough, "webp")
        );
    }

    /// M666：svg 走完整落盘链路——产物是 WebP 位图（不是 SVG 字节）、名字是内容寻址形态、
    /// 尺寸来自栅格化结果。这是「栅格化产物走既有链路」的端到端判据（survey §4.5 第 4 条）。
    #[test]
    fn write_attachment_rasterizes_svg_to_webp() {
        let v = TempVault::new();
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20">
  <rect width="40" height="20" fill="#336699"/>
</svg>"##;
        let written = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(svg.as_bytes()),
            "image/svg+xml",
        )
        .expect("svg 落盘成功");
        assert!(
            written.name.starts_with("pasted-") && written.name.ends_with(".webp"),
            "落盘名仍是内容寻址 webp：{}",
            written.name
        );
        let bytes = std::fs::read(v.0.join(&written.path)).unwrap();
        let decoded = image::load_from_memory(&bytes).expect("产物必须能被 image crate 解码");
        assert_eq!(
            (decoded.width(), decoded.height()),
            (40, 20),
            "尺寸取 viewBox"
        );
        assert!(
            !bytes.starts_with(b"<svg") && !bytes.starts_with(b"<?xml"),
            "MUST NOT 原样落盘 SVG 字节"
        );
        // 同一份 svg 再写一次：内容寻址去重命中（栅格化是确定性的）。
        let again = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(svg.as_bytes()),
            "image/svg+xml",
        )
        .unwrap();
        assert_eq!(again.name, written.name);
        assert!(!again.fresh, "同内容去重命中");
    }

    /// M666：畸形 SVG 走解码失败面（不落盘、不留半截），且失败发生在转换段而非格式查表段。
    #[test]
    fn write_attachment_rejects_malformed_svg() {
        let v = TempVault::new();
        let err = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(b"<svg><rect"),
            "image/svg+xml",
        )
        .unwrap_err();
        assert_eq!(err.code, "attachment_decode_failed");
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    /// M666 反向用例：位图三档的字节行为与 M666 之前逐字节一致（svg 分支不改变既有路径）。
    /// png 仍转码成 WebP 无损、jpeg / webp 仍原样——经共用入口 [`convert_attachment`] 走一遍。
    #[test]
    fn convert_attachment_keeps_bitmap_paths_unchanged() {
        let png = sample_png_rgba();
        let webp = convert_attachment(AttachmentConversion::PngToWebp, &png).unwrap();
        assert_eq!(
            webp,
            transcode_png_to_webp(&png).unwrap(),
            "png 档 = 既有转码原语"
        );
        let raw = convert_attachment(AttachmentConversion::Passthrough, &webp).unwrap();
        assert_eq!(raw, webp, "原样档逐字节不变");
    }

    #[test]
    fn write_attachment_rejects_invalid_base64() {
        let v = TempVault::new();
        let err =
            write_attachment(&v.0, &v.policy(), "", "not base64!!!", "image/png").unwrap_err();
        assert_eq!(err.code, "attachment_decode_failed");
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    // -----------------------------------------------------------------------
    // 语义命名的去重与改名规划（change add-semantic-image-naming，tasks §2 / §3）
    // -----------------------------------------------------------------------

    /// 转码后字节的 hash16（写盘 / 断言共用同一口径）。
    fn hash16_of(bytes: &[u8]) -> String {
        short_hash(bytes)
    }

    #[test]
    fn dedupe_hits_semantic_name_with_same_content_and_returns_its_name() {
        let v = TempVault::new();
        let png = sample_png_rgba();
        // 首贴：暂存名 + fresh。
        let first = write_attachment(&v.0, &v.policy(), "", &base64_encode(&png), "image/png")
            .expect("首贴");
        assert!(first.fresh, "首贴必须是新写盘");
        let bytes = std::fs::read(v.0.join(&first.path)).expect("读回");
        let hash16 = hash16_of(&bytes);
        // 手工把它改成语义名（模拟已完成命名）。
        let semantic = format!("harness-arch-{}.webp", &hash16[..6]);
        std::fs::rename(v.0.join(&first.path), v.0.join(&semantic)).unwrap();
        // 再贴同一张：命中语义名、零写盘、返回既有文件名（不是暂存名）。
        let second = write_attachment(&v.0, &v.policy(), "", &base64_encode(&png), "image/png")
            .expect("再贴");
        assert!(!second.fresh, "去重命中不算新写盘");
        assert_eq!(second.path, semantic);
        assert_eq!(second.name, semantic, "返回既有的实际文件名");
        assert_eq!(
            std::fs::read_dir(&v.0).unwrap().count(),
            1,
            "MUST NOT 产生第二个副本"
        );
    }

    #[test]
    fn dedupe_rehashes_suffix_matches_and_does_not_merge_different_content() {
        let v = TempVault::new();
        let a = transcode_png_to_webp(&sample_png_rgba()).unwrap();
        let b = transcode_png_to_webp(&sample_png_rgb()).unwrap();
        let hash_a = hash16_of(&a);
        let hash_b = hash16_of(&b);
        assert_ne!(hash_a, hash_b);
        // 落一张 A 的语义名文件，再放一张**内容不同**但后缀前 6 位与 A 相同的文件（构造碰撞：
        // 后缀取自 A 的 hash6，内容取 B）。
        std::fs::write(v.0.join(format!("alpha-{}.webp", &hash_a[..6])), &a).unwrap();
        std::fs::write(v.0.join(format!("beta-{}.webp", &hash_a[..6])), &b).unwrap();
        // 再贴 B：MUST NOT 命中 A（后缀相同但哈希不同），B 自己照常落盘。
        let written = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(&sample_png_rgb()),
            "image/png",
        )
        .expect("落盘");
        assert!(written.fresh);
        assert_eq!(written.name, staging_name(&hash_b, "webp"));
        // 反过来：贴 A 时命中既有语义名（同一内容），不新写盘。
        let again = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(&sample_png_rgba()),
            "image/png",
        )
        .expect("再贴 A");
        assert!(!again.fresh);
        assert_eq!(again.path, format!("alpha-{}.webp", &hash_a[..6]));
    }

    #[test]
    fn plan_semantic_name_extends_suffix_until_free() {
        let v = TempVault::new();
        let a = transcode_png_to_webp(&sample_png_rgba()).unwrap();
        let other = transcode_png_to_webp(&sample_png_rgb()).unwrap();
        let hash16 = hash16_of(&a);
        // 6 位与 8 位被**别的**内容占着 ⇒ 取 12 位。
        std::fs::write(
            v.0.join(format!("harness-arch-{}.webp", &hash16[..6])),
            &other,
        )
        .unwrap();
        std::fs::write(
            v.0.join(format!("harness-arch-{}.webp", &hash16[..8])),
            &other,
        )
        .unwrap();
        assert_eq!(
            plan_semantic_name(&v.0, &v.policy(), "harness-arch", &hash16, "webp"),
            PlannedSemanticName::Available(format!("harness-arch-{}.webp", &hash16[..12]))
        );
        // 12 位也被占 ⇒ 16 位；四档全占 ⇒ Exhausted。
        std::fs::write(
            v.0.join(format!("harness-arch-{}.webp", &hash16[..12])),
            &other,
        )
        .unwrap();
        assert_eq!(
            plan_semantic_name(&v.0, &v.policy(), "harness-arch", &hash16, "webp"),
            PlannedSemanticName::Available(format!("harness-arch-{}.webp", &hash16[..16]))
        );
        std::fs::write(
            v.0.join(format!("harness-arch-{}.webp", &hash16[..16])),
            &other,
        )
        .unwrap();
        assert_eq!(
            plan_semantic_name(&v.0, &v.policy(), "harness-arch", &hash16, "webp"),
            PlannedSemanticName::Exhausted
        );
    }

    #[test]
    fn plan_semantic_name_abandons_when_same_content_already_named() {
        let v = TempVault::new();
        let a = transcode_png_to_webp(&sample_png_rgba()).unwrap();
        let hash16 = hash16_of(&a);
        let existing = format!("harness-arch-{}.webp", &hash16[..6]);
        std::fs::write(v.0.join(&existing), &a).unwrap();
        assert_eq!(
            plan_semantic_name(&v.0, &v.policy(), "harness-arch", &hash16, "webp"),
            PlannedSemanticName::OccupiedBySameContent(existing)
        );
        // 既有文件逐字节不变（改名 MUST NOT 覆盖）。
        assert_eq!(
            std::fs::read(v.0.join(format!("harness-arch-{}.webp", &hash16[..6]))).unwrap(),
            a
        );
    }

    #[test]
    fn split_hash_suffix_recognizes_two_name_families() {
        assert_eq!(
            split_hash_suffix("pasted-0123456789abcdef.webp"),
            Some(("pasted", "0123456789abcdef", "webp"))
        );
        assert_eq!(
            split_hash_suffix("harness-arch-012345.webp"),
            Some(("harness-arch", "012345", "webp"))
        );
        assert_eq!(
            split_hash_suffix("harness-arch-01234567.webp"),
            Some(("harness-arch", "01234567", "webp"))
        );
        assert_eq!(split_hash_suffix("harness-arch.webp"), None);
        assert_eq!(split_hash_suffix("image-zzzzzz.webp"), None);
        assert_eq!(split_hash_suffix("no-extension"), None);
    }

    #[test]
    fn staging_name_round_trips_from_content_hash() {
        let bytes = transcode_png_to_webp(&sample_png_rgba()).unwrap();
        let hash16 = hash16_of(&bytes);
        assert_eq!(
            staging_name(&hash16, "webp"),
            format!("pasted-{hash16}.webp")
        );
        // 撤销用同一内容哈希重建暂存名（task 3.3）：名字里的 hash 就是字节 SHA-256 的前 16 位。
        assert_eq!(hash16.len(), 16);
        assert!(hash16.bytes().all(|b| b.is_ascii_hexdigit()));
    }

    #[test]
    fn write_attachment_rejects_oversized_payload_before_decoding() {
        let v = TempVault::new();
        // `len / 4 * 3 + 2` 是解码后字节数的上界：先判可以保证超限载荷不被分配。
        let huge = "A".repeat(ATTACHMENT_MAX_BYTES as usize / 3 * 4 + 8);
        let err = write_attachment(&v.0, &v.policy(), "", &huge, "image/png").unwrap_err();
        assert_eq!(err.code, "attachment_too_large");
        assert_eq!(err.params.get("limit").map(String::as_str), Some("50"));
        assert_no_lumir_tmp(&v.0);
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    #[test]
    fn write_attachment_rejects_missing_dir_without_creating_it() {
        let v = TempVault::new();
        let err = write_attachment(
            &v.0,
            &v.policy(),
            "missing",
            &base64_encode(&sample_png_rgba()),
            "image/png",
        )
        .unwrap_err();
        assert_eq!(err.code, "fs_not_found");
        assert!(!v.0.join("missing").exists(), "MUST NOT 隐式建目录");
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    #[test]
    fn write_attachment_rejects_out_of_bounds_dirs() {
        let v = TempVault::new();
        let data = base64_encode(&sample_png_rgba());
        for rel in ["../outside", "/etc", "notes/../../etc"] {
            let err = write_attachment(&v.0, &v.policy(), rel, &data, "image/png").unwrap_err();
            assert_eq!(
                err.code, "fs_path_escape",
                "{rel} 应被拒绝：{}",
                err.message
            );
        }
        assert_eq!(std::fs::read_dir(&v.0).unwrap().count(), 0, "不落盘");
    }

    #[cfg(unix)]
    #[test]
    fn write_attachment_rejects_symlink_escape_dir() {
        let v = TempVault::new();
        let outside = TempVault::new();
        std::os::unix::fs::symlink(&outside.0, v.0.join("link")).unwrap();
        let err = write_attachment(
            &v.0,
            &v.policy(),
            "link",
            &base64_encode(&sample_png_rgba()),
            "image/png",
        )
        .unwrap_err();
        assert_eq!(err.code, "fs_path_escape");
        assert_eq!(
            std::fs::read_dir(&outside.0).unwrap().count(),
            0,
            "MUST NOT 写入 vault 之外的目录"
        );
    }

    #[test]
    fn write_attachment_dedupes_same_image_across_dirs() {
        let v = TempVault::new();
        std::fs::create_dir(v.0.join("notes")).unwrap();
        std::fs::create_dir(v.0.join("other")).unwrap();
        let data = base64_encode(&sample_png_rgba());
        let first = write_attachment(&v.0, &v.policy(), "notes", &data, "image/png").expect("首贴");
        let before = std::fs::metadata(v.0.join(&first.path)).unwrap();
        let second =
            write_attachment(&v.0, &v.policy(), "other", &data, "image/png").expect("再贴");
        assert_eq!(second.name, first.name);
        assert_eq!(
            second.path, first.path,
            "去重命中返回首贴位置（首贴位置赢）"
        );
        assert!(
            !v.0.join("other").join(&second.name).exists(),
            "第二次 MUST NOT 写盘"
        );
        let after = std::fs::metadata(v.0.join(&first.path)).unwrap();
        assert_eq!(
            before.modified().unwrap(),
            after.modified().unwrap(),
            "首贴文件未被改写"
        );
        assert_eq!(
            count_files_named(&v.0, &first.name),
            1,
            "全 vault 只有一个副本"
        );
    }

    #[test]
    fn write_attachment_never_overwrites_existing_name() {
        let v = TempVault::new();
        let data = base64_encode(&sample_png_rgba());
        let first = write_attachment(&v.0, &v.policy(), "", &data, "image/png").expect("首贴");
        let target = v.0.join(&first.path);
        std::fs::write(&target, b"sentinel").unwrap();
        let second = write_attachment(&v.0, &v.policy(), "", &data, "image/png").expect("再贴");
        assert_eq!(second.path, first.path, "按去重收敛到既有位置");
        assert_eq!(
            std::fs::read(&target).unwrap(),
            b"sentinel",
            "MUST NOT 覆盖既有内容"
        );
    }

    #[test]
    fn write_attachment_errors_when_target_name_is_occupied_by_a_non_file() {
        let v = TempVault::new();
        let png = sample_png_rgba();
        let first = write_attachment(&v.0, &v.policy(), "", &base64_encode(&png), "image/png")
            .expect("首贴");
        std::fs::remove_file(v.0.join(&first.path)).unwrap();
        // 同名位置放一个**目录**：没有文件可指，写路径必须报错、MUST NOT 报成功。
        std::fs::create_dir(v.0.join(&first.name)).unwrap();
        let err =
            write_attachment(&v.0, &v.policy(), "", &base64_encode(&png), "image/png").unwrap_err();
        assert_eq!(err.code, "attachment_write_failed");
        assert!(v.0.join(&first.name).is_dir(), "占位目录原样保留");
        assert_no_lumir_tmp(&v.0);
    }

    #[cfg(unix)]
    #[test]
    fn write_attachment_leaves_no_tmp_when_target_dir_is_not_writable() {
        use std::os::unix::fs::PermissionsExt;
        if is_root() {
            return; // root 能写 0555 目录，这条以权限为输入面的用例无意义
        }
        let v = TempVault::new();
        let dir = v.0.join("ro");
        std::fs::create_dir(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        let err = write_attachment(
            &v.0,
            &v.policy(),
            "ro",
            &base64_encode(&sample_png_rgba()),
            "image/png",
        )
        .unwrap_err();
        assert_eq!(err.code, "attachment_write_failed");
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(
            std::fs::read_dir(&dir).unwrap().count(),
            0,
            "不留半截文件 / tmp"
        );
    }

    #[test]
    fn write_attachment_targets_vault_root_for_empty_dir() {
        let v = TempVault::new();
        let written = write_attachment(
            &v.0,
            &v.policy(),
            "",
            &base64_encode(&sample_png_rgba()),
            "image/png",
        )
        .expect("落盘");
        assert!(!written.path.contains('/'), "无路径文档退 vault 根");
        assert!(v.0.join(&written.path).is_file());
    }

    // -----------------------------------------------------------------------
    // 一键创建的有界同名探测（change fix-wikilink-unindexed-duplicate-nov22）
    // -----------------------------------------------------------------------

    /// 惰性目录（配置档与用户规则）**都递归**；`hidden` 档整棵剪掉；不登记物化。
    #[test]
    fn probe_scan_recurses_lazy_and_user_rule_dirs_but_prunes_hidden() {
        let v = TempVault::new();
        let r = &v.0;
        std::fs::create_dir_all(r.join("target/deep")).unwrap();
        std::fs::write(r.join("target/deep/Note.md"), "# 配置 lazy\n").unwrap();
        std::fs::create_dir_all(r.join("drafts")).unwrap();
        std::fs::write(r.join("drafts/Note.md"), "# 用户规则\n").unwrap();
        std::fs::write(r.join(".gitignore"), "drafts/\n").unwrap();
        std::fs::create_dir_all(r.join(".git")).unwrap();
        std::fs::write(r.join(".git/Hidden.md"), "# hidden\n").unwrap();
        std::fs::write(r.join(".DS_Store"), "x").unwrap();
        std::fs::write(r.join("Visible.md"), "# 可见\n").unwrap();

        let policy = v.default_policy();
        let scan = scan_vault_for_wikilink_target(r, &policy, ProbeBudget::default());
        assert!(scan.complete, "{:?}", scan.incomplete_reason);
        assert!(scan.files.contains(&"target/deep/Note.md".to_string()));
        assert!(scan.files.contains(&"drafts/Note.md".to_string()));
        assert!(scan.files.contains(&"Visible.md".to_string()));
        assert!(
            !scan.files.iter().any(|f| f.starts_with(".git/")),
            "hidden 子树不遍历"
        );
        assert!(
            !scan.files.contains(&".DS_Store".to_string()),
            "hidden 档文件不是候选"
        );
        assert!(!policy.is_materialized("target"), "扫描不登记物化");
        assert!(!policy.is_materialized("drafts"), "扫描不登记物化");
    }

    /// 条目上限与时长上限都判不完整（不完整 ≠ 不存在）。
    #[test]
    fn probe_scan_flags_entry_budget_and_deadline_exhaustion() {
        let v = TempVault::new();
        std::fs::write(v.0.join("a.md"), "a").unwrap();
        std::fs::write(v.0.join("b.md"), "b").unwrap();
        let policy = v.policy();

        let scan = scan_vault_for_wikilink_target(
            &v.0,
            &policy,
            ProbeBudget {
                max_entries: 1,
                max_duration: std::time::Duration::from_secs(60),
            },
        );
        assert!(!scan.complete);
        assert!(
            scan.incomplete_reason
                .as_deref()
                .unwrap_or("")
                .contains("条目上限"),
            "{:?}",
            scan.incomplete_reason
        );
        assert_eq!(scan.files.len(), 1, "超限后不再收集结果");

        let scan = scan_vault_for_wikilink_target(
            &v.0,
            &policy,
            ProbeBudget {
                max_entries: 20_000,
                max_duration: std::time::Duration::ZERO,
            },
        );
        assert!(!scan.complete);
        assert!(
            scan.incomplete_reason
                .as_deref()
                .unwrap_or("")
                .contains("时长上限"),
            "{:?}",
            scan.incomplete_reason
        );
    }

    /// 目录读取失败不得被当成「读到了空目录」。
    #[cfg(unix)]
    #[test]
    fn probe_scan_flags_unreadable_directory() {
        use std::os::unix::fs::PermissionsExt;

        let v = TempVault::new();
        std::fs::write(v.0.join("a.md"), "a").unwrap();
        std::fs::create_dir(v.0.join("locked")).unwrap();
        std::fs::write(v.0.join("locked/note.md"), "x").unwrap();
        let locked = v.0.join("locked");
        let original = std::fs::metadata(&locked).unwrap().permissions();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        if std::fs::read_dir(&locked).is_ok() {
            // root 身份下 000 目录照样可读：本机构造不出这条判据，跳过而不是假绿。
            std::fs::set_permissions(&locked, original).unwrap();
            return;
        }
        let scan = scan_vault_for_wikilink_target(&v.0, &v.policy(), ProbeBudget::default());
        std::fs::set_permissions(&locked, original).unwrap();
        assert!(!scan.complete, "读不到的目录必须标不完整");
    }

    /// 符号链接不跟随（目录 / 环都不递归），链接条目自身按非目录候选列出。
    #[cfg(unix)]
    #[test]
    fn probe_scan_does_not_follow_symlinks_and_lists_links_as_files() {
        use std::os::unix::fs::symlink;

        let v = TempVault::new();
        let outside = TempVault::new();
        std::fs::write(outside.0.join("Outside.md"), "x").unwrap();
        symlink(&outside.0, v.0.join("linkdir")).unwrap();
        symlink(&v.0, v.0.join("loop")).unwrap();
        symlink(outside.0.join("Outside.md"), v.0.join("Linked.md")).unwrap();
        std::fs::write(v.0.join("Note.md"), "x").unwrap();

        let scan = scan_vault_for_wikilink_target(&v.0, &v.policy(), ProbeBudget::default());
        assert!(scan.complete, "{:?}", scan.incomplete_reason);
        assert!(scan.files.contains(&"linkdir".to_string()));
        assert!(scan.files.contains(&"loop".to_string()));
        assert!(scan.files.contains(&"Linked.md".to_string()));
        assert!(
            !scan.files.iter().any(|f| f.starts_with("linkdir/")),
            "不递归符号链接目录"
        );
        assert!(
            !scan.files.iter().any(|f| f.contains("Outside")),
            "不读链接目标（vault 外零访问）"
        );
    }
}
