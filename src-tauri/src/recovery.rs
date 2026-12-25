//! 崩溃备份（M127，change save-hardening；双份保全见 change preserve-vault-handoff-dec25）：
//! 编辑器 dirty 内容持久化到应用恢复目录，进程崩溃 / 强杀后下次启动据此给用户恢复入口。
//!
//! 与 fs_io 的职责边界：fs_io 只管 vault 内文件与 watch。备份落在配置目录下的
//! `recovery/`（不在 vault 内），故不进文件树、不进 watch 事件流；本模块自持读写。
//!
//! ## 定位规则
//!
//! `<config_dir>/recovery/<vault-key>/<path-key>`：
//! - `vault-key` = vault 根绝对路径字符串的 SHA-256 前 16 个十六进制字符；
//! - `path-key` = vault 相对路径的百分号编码（只保留 `[A-Za-z0-9_-]`，其余字节
//!   写成 `%XX`）——`/` 也在转义之列，故落盘恒为单层文件，`..` 与绝对路径都不可能
//!   越出 `vault-key` 目录。
//!
//! ## 存储格式（v2：同一文件内至多两条记录）
//!
//! `{"v":2,"records":[{token, owner, base_revision, content}, …]}`。两条记录放在**同一个**
//! 文件里、整文件 tmp + fsync + rename 原子替换，等价于原子双槽：任何中断点上盘面要么是
//! 上一次已确认的整组记录，要么是新的整组记录，不会出现「旧记录已删、新记录未落」。
//! - `token`：每次写入重新生成的随机串，标识一条**精确**记录；旧提示携带的 token 在记录被
//!   改写后即失配，故不能删掉后来的新内容。
//! - `owner`：`<进程随机前缀>:<装载代次>`。代次由 commands 维护、进程内单调；进程随机前缀
//!   防止重启后代次从头计数而把上次进程的记录误认成本次装载的工作备份（重启识别）。
//!   owner 与当前装载相同的记录是「工作备份」，其余都是「未处置的旧记录」。
//! - `base_revision`：备份写入时编辑器已知的磁盘 revision（恢复侧 CAS 基准）；未知为 null，
//!   恢复侧按必定冲突处理，MUST NOT 静默覆盖较新的磁盘版本。
//!
//! 向后读旧格式（用户磁盘上已有数据，消费者是升级前留下的真实备份）：单条信封
//! `{base_revision, content}` 与更早的裸文本都按一条「未处置旧记录」读出，token 由文件原文
//! 的哈希确定（跨重启稳定），裸文本基准未知。首次改写该路径时旧记录以 v2 形态原样保留。
//!
//! ## 保全规则
//!
//! - 普通备份只改写本装载的工作记录；未处置旧记录只在显式带 token 丢弃，或恢复后由
//!   `restored_token` 指名的新备份接手时退出。
//! - 每个路径至多两条记录：已有两条非本装载记录时拒绝写入并报 `recovery_slots_full`，
//!   两份原样保留，不做无上限副本。
//! - 所有读改写经进程内互斥锁串行化，避免并发的备份 / 丢弃交错丢记录。
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use ts_rs::TS;

use crate::commands::CommandError;
use crate::config;

/// 原子写入的临时文件名前缀。解码回来是含 NUL 的路径，`validate_rel` 必拒，
/// 故枚举不会把写残的临时文件当成残留备份。
const TMP_PREFIX: &str = "%00tmp%00";

/// 每个路径的记录上限：一份未处置旧记录 + 一份工作备份（或两份旧记录）。
const MAX_RECORDS: usize = 2;

/// 串行化全部读改写（备份 / 丢弃 / 枚举）。持锁只做单个小文件 IO。
static STORE_LOCK: Mutex<()> = Mutex::new(());

fn lock() -> std::sync::MutexGuard<'static, ()> {
    STORE_LOCK.lock().unwrap_or_else(|p| p.into_inner())
}

/// 进程随机前缀：每次启动不同，见模块注释「重启识别」。
fn process_nonce() -> &'static str {
    static NONCE: OnceLock<String> = OnceLock::new();
    NONCE.get_or_init(|| format!("{:016x}", rand::random::<u64>()))
}

fn owner_of(generation: u64) -> String {
    format!("{}:{generation}", process_nonce())
}

fn new_token() -> String {
    format!(
        "{:016x}{:016x}",
        rand::random::<u64>(),
        rand::random::<u64>()
    )
}

/// 一条待处置记录的引用（恢复提示据此指向一份具体记录，而不是一个文件名）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct RecoveryRef {
    pub path: String,
    pub token: String,
}

/// 单条记录的读取结果：正文与基准来自同一次读取。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "../../src/bindings/")]
pub struct BackupEntry {
    // 内存文档原文。
    pub content: String,
    // 备份写入时的磁盘 revision（恢复侧的 CAS 基准）；旧格式未知为 None。
    pub base_revision: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct Record {
    token: String,
    /// None = 旧格式迁入或来源未知：永远视为未处置旧记录。
    #[serde(default)]
    owner: Option<String>,
    #[serde(default)]
    base_revision: Option<String>,
    content: String,
}

#[derive(Serialize, Deserialize)]
struct FileV2 {
    v: u32,
    records: Vec<Record>,
}

/// 旧单条信封（v2 之前）。
#[derive(Deserialize)]
struct LegacyFile {
    #[serde(default)]
    base_revision: Option<String>,
    content: String,
}

/// 恢复目录根：`<config_dir>/recovery`。
pub fn backup_dir() -> Result<PathBuf, CommandError> {
    Ok(config::config_dir()?.join("recovery"))
}

/// 写本装载的工作备份。`restored_token` 指名一条已被用户明确恢复的记录：本次写入成功即
/// 视为新的可靠备份接手，该记录同时退出（同一次原子替换）。
pub fn backup_owned(
    root: &Path,
    rel: &str,
    content: &str,
    base_revision: &str,
    generation: u64,
    restored_token: Option<&str>,
) -> Result<(), CommandError> {
    backup_owned_in(
        &backup_dir()?,
        root,
        rel,
        content,
        base_revision,
        generation,
        restored_token,
    )
}

/// 列出该 vault 中不属于本装载的记录（路径字典序，同路径按落盘顺序）。
pub fn list_pending(root: &Path, generation: u64) -> Result<Vec<RecoveryRef>, CommandError> {
    list_pending_in(&backup_dir()?, root, generation)
}

/// 按 token 读一条精确记录；记录不在（已被丢弃、已被改写）返回 `Ok(None)`。
pub fn load_pending(
    root: &Path,
    rel: &str,
    token: &str,
) -> Result<Option<BackupEntry>, CommandError> {
    load_pending_in(&backup_dir()?, root, rel, token)
}

/// 丢弃：`token` 为 None 只清本装载的工作备份；Some 只清那条精确记录。不存在视为成功。
pub fn discard_owned(
    root: &Path,
    rel: &str,
    generation: u64,
    token: Option<&str>,
) -> Result<(), CommandError> {
    discard_owned_in(&backup_dir()?, root, rel, generation, token)
}

pub(crate) fn backup_owned_in(
    base: &Path,
    root: &Path,
    rel: &str,
    content: &str,
    base_revision: &str,
    generation: u64,
    restored_token: Option<&str>,
) -> Result<(), CommandError> {
    let path = entry_path(base, root, rel)?;
    let _guard = lock();
    let mut records = read_records(&path)?;
    let owner = owner_of(generation);
    if let Some(t) = restored_token {
        // 只接手非本装载的那条精确记录；token 失配（已被改写 / 丢弃）时什么也不删。
        records.retain(|r| !(r.token == t && r.owner.as_deref() != Some(owner.as_str())));
    }
    let record = Record {
        token: new_token(),
        owner: Some(owner.clone()),
        base_revision: Some(base_revision.to_string()),
        content: content.to_string(),
    };
    if let Some(slot) = records
        .iter_mut()
        .find(|r| r.owner.as_deref() == Some(owner.as_str()))
    {
        *slot = record;
    } else if records.len() >= MAX_RECORDS {
        return Err(CommandError::new(
            "recovery_slots_full",
            format!(
                "{rel} 已有 {} 份未处理的恢复内容，新备份未写入",
                records.len()
            ),
        )
        .param("path", rel));
    } else {
        records.push(record);
    }
    write_records(&path, &records)
}

pub(crate) fn load_pending_in(
    base: &Path,
    root: &Path,
    rel: &str,
    token: &str,
) -> Result<Option<BackupEntry>, CommandError> {
    let path = entry_path(base, root, rel)?;
    let _guard = lock();
    Ok(read_records(&path)?
        .into_iter()
        .find(|r| r.token == token)
        .map(|r| BackupEntry {
            content: r.content,
            base_revision: r.base_revision,
        }))
}

pub fn discard_owned_in(
    base: &Path,
    root: &Path,
    rel: &str,
    generation: u64,
    token: Option<&str>,
) -> Result<(), CommandError> {
    let path = entry_path(base, root, rel)?;
    let _guard = lock();
    // 删除必须先读出两份记录，任何一步失败都沿用清理失败的出口，不放行退出。
    let as_discard_failure = |mut e: CommandError| {
        e.code = "recovery_discard_failed".into();
        e
    };
    let records = read_records(&path).map_err(as_discard_failure)?;
    let owner = owner_of(generation);
    let kept: Vec<Record> = records
        .iter()
        .filter(|r| match token {
            Some(t) => r.token != t,
            None => r.owner.as_deref() != Some(owner.as_str()),
        })
        .cloned()
        .collect();
    if kept.len() == records.len() {
        return Ok(());
    }
    write_records(&path, &kept).map_err(as_discard_failure)
}

pub(crate) fn list_pending_in(
    base: &Path,
    root: &Path,
    generation: u64,
) -> Result<Vec<RecoveryRef>, CommandError> {
    let dir = base.join(vault_key(root));
    let _guard = lock();
    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => {
            return Err(CommandError::new(
                "recovery_list_failed",
                format!("无法枚举恢复目录 {}：{e}", dir.display()),
            )
            .param("reason", e.to_string()))
        }
    };
    let owner = owner_of(generation);
    let mut rels = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        // 只认本模块编码规则产出的备份；写残的临时文件与外来名字跳过而非报错。
        if let Some(rel) = decode_path(name) {
            if validate_rel(&rel).is_ok() {
                rels.push((rel, entry.path()));
            }
        }
    }
    rels.sort();
    let mut out = Vec::new();
    for (rel, path) in rels {
        for r in read_records(&path)? {
            if r.owner.as_deref() != Some(owner.as_str()) {
                out.push(RecoveryRef {
                    path: rel.clone(),
                    token: r.token,
                });
            }
        }
    }
    Ok(out)
}

/// 读一个路径的全部记录；文件不存在为空表。
fn read_records(path: &Path) -> Result<Vec<Record>, CommandError> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(parse_records(&text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(CommandError::new(
            "recovery_read_failed",
            format!("无法读取崩溃备份 {}：{e}", path.display()),
        )
        .param("path", path.display())
        .param("reason", e.to_string())),
    }
}

/// v2 → 原样；旧单条信封 / 裸文本 → 一条无 owner 的旧记录（token 取原文哈希，跨重启稳定）。
/// 任何解析失败都降级为裸文本：宁可让恢复侧必定冲突，也不丢内容。
fn parse_records(text: &str) -> Vec<Record> {
    if let Ok(file) = serde_json::from_str::<FileV2>(text) {
        if file.v == 2 {
            return file.records;
        }
    }
    let token = legacy_token(text);
    match serde_json::from_str::<LegacyFile>(text) {
        Ok(old) => vec![Record {
            token,
            owner: None,
            base_revision: old.base_revision,
            content: old.content,
        }],
        Err(_) => vec![Record {
            token,
            owner: None,
            base_revision: None,
            content: text.to_string(),
        }],
    }
}

fn legacy_token(text: &str) -> String {
    use sha2::{Digest, Sha256};
    let digest = format!("{:x}", Sha256::digest(text.as_bytes()));
    format!("legacy-{}", &digest[..32])
}

/// 整组记录原子替换；空表删除文件（幂等）。
fn write_records(path: &Path, records: &[Record]) -> Result<(), CommandError> {
    if records.is_empty() {
        return match std::fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(CommandError::new(
                "recovery_discard_failed",
                format!("无法删除崩溃备份 {}：{e}", path.display()),
            )
            .param("path", path.display())
            .param("reason", e.to_string())),
        };
    }
    let dir = path.parent().expect("备份路径必有父目录");
    let fail = |what: &str, p: &Path, e: std::io::Error| {
        CommandError::new(
            "recovery_write_failed",
            format!("{what} {}：{e}", p.display()),
        )
        .param("path", p.display())
        .param("reason", e.to_string())
    };
    std::fs::create_dir_all(dir).map_err(|e| fail("无法创建恢复目录", dir, e))?;
    let file = FileV2 {
        v: 2,
        records: records.to_vec(),
    };
    let bytes = serde_json::to_vec(&file).expect("备份信封可序列化");
    let name = path.file_name().expect("备份路径有文件名");
    let tmp = dir.join(format!("{TMP_PREFIX}{}", name.to_string_lossy()));
    {
        use std::io::Write;
        let mut f = std::fs::File::create(&tmp).map_err(|e| fail("无法写入崩溃备份", &tmp, e))?;
        f.write_all(&bytes)
            .map_err(|e| fail("无法写入崩溃备份", &tmp, e))?;
        f.sync_all()
            .map_err(|e| fail("无法落盘崩溃备份", &tmp, e))?;
    }
    std::fs::rename(&tmp, path).map_err(|e| fail("无法落盘崩溃备份", path, e))
}
/// 单个备份的绝对路径（vault-key 目录 + path-key 文件名）。
pub(crate) fn entry_path(base: &Path, root: &Path, rel: &str) -> Result<PathBuf, CommandError> {
    validate_rel(rel)?;
    Ok(base.join(vault_key(root)).join(encode_path(rel)))
}

/// vault 根 → 目录名：绝对路径字符串的 SHA-256 前 16 位十六进制。
fn vault_key(root: &Path) -> String {
    use sha2::{Digest, Sha256};
    let digest = format!(
        "{:x}",
        Sha256::digest(root.display().to_string().as_bytes())
    );
    digest[..16].to_string()
}

/// vault 相对路径的合法性：非空、非绝对、无 NUL、段不为空且不是 `.` / `..`。
/// 编码本身已堵死逃逸，这里拒绝的是「备份它没有意义」的输入，错误在人话层可见。
fn validate_rel(rel: &str) -> Result<&str, CommandError> {
    let ok = !rel.is_empty()
        && !rel.starts_with('/')
        && !rel.contains('\0')
        && !rel
            .split('/')
            .any(|s| s.is_empty() || s == "." || s == "..");
    if ok {
        Ok(rel)
    } else {
        Err(
            CommandError::new("recovery_invalid_path", format!("崩溃备份路径非法：{rel}"))
                .param("rel", rel),
        )
    }
}

/// 路径 → 单层文件名：`[A-Za-z0-9_-]` 原样保留，其余字节 `%XX`（`.` 也转义，
/// 杜绝 `.` / `..` 这类特殊文件名）。
fn encode_path(rel: &str) -> String {
    let mut out = String::with_capacity(rel.len());
    for b in rel.as_bytes() {
        if b.is_ascii_alphanumeric() || *b == b'-' || *b == b'_' {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// 单层文件名 → 路径；非法编码返回 None（调用方跳过）。
fn decode_path(name: &str) -> Option<String> {
    let bytes = name.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// 无 tempfile 依赖（同 config.rs / fs_io.rs 的纪律）：在 $TMPDIR **独占新建**唯一目录，
    /// Drop 时递归删除。测试不碰真实配置目录——所有 *_in 函数显式接受 base。
    /// 目录名带 pid + 序号 + 随机段，且用 `create_dir` 而非 `create_dir_all`：pid 回收后
    /// crash 残留目录会被静默复用；撞名即换随机段重试（同 `link_graph.rs` 的 `TempVaultDir`）。
    struct TempBase(PathBuf);
    static SEQ: AtomicU32 = AtomicU32::new(0);

    impl TempBase {
        fn new() -> Self {
            let base = std::env::temp_dir();
            for _ in 0..16 {
                let path = base.join(format!(
                    "lumir-recovery-test-{}-{}-{:016x}",
                    std::process::id(),
                    SEQ.fetch_add(1, Ordering::Relaxed),
                    rand::random::<u64>(),
                ));
                match std::fs::create_dir(&path) {
                    Ok(()) => return Self(path),
                    Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
                    Err(err) => panic!("create temp base {}: {err}", path.display()),
                }
            }
            panic!("create temp base: 16 次随机目录名全部撞名");
        }
    }

    impl Drop for TempBase {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn vault(name: &str) -> PathBuf {
        PathBuf::from("/tmp").join(name)
    }

    const G1: u64 = 1;
    const G2: u64 = 2;

    fn refs(base: &Path, root: &Path, g: u64) -> Vec<RecoveryRef> {
        list_pending_in(base, root, g).unwrap()
    }

    fn raw(base: &Path, root: &Path, rel: &str) -> Vec<Record> {
        read_records(&entry_path(base, root, rel).unwrap()).unwrap()
    }

    /// 模拟上一次进程留下的记录（不同进程前缀）。
    fn seed_foreign(base: &Path, root: &Path, rel: &str, content: &str) -> String {
        let path = entry_path(base, root, rel).unwrap();
        let mut recs = read_records(&path).unwrap();
        let token = new_token();
        recs.push(Record {
            token: token.clone(),
            owner: Some("deadbeef:1".into()),
            base_revision: Some("rev-old".into()),
            content: content.into(),
        });
        write_records(&path, &recs).unwrap();
        token
    }

    #[test]
    fn encode_is_single_segment_and_roundtrips() {
        let encoded = encode_path("docs/guide.md");
        assert!(!encoded.contains('/'), "编码后必须是单层文件名：{encoded}");
        assert_eq!(decode_path(&encoded).as_deref(), Some("docs/guide.md"));
        // `.` / `..` 不落成特殊文件名
        assert_eq!(encode_path(".."), "%2E%2E");
        assert_eq!(decode_path(&encode_path("..")).as_deref(), Some(".."));
        assert_eq!(decode_path("%ZZ"), None);
        assert_eq!(decode_path("%2"), None);
    }

    #[test]
    fn own_work_backup_is_not_pending_and_overwrites_in_place() {
        let base = TempBase::new();
        let root = vault("vault-a");
        backup_owned_in(&base.0, &root, "a.md", "v1", "rev-1", G1, None).unwrap();
        backup_owned_in(&base.0, &root, "a.md", "v2", "rev-1", G1, None).unwrap();
        assert!(refs(&base.0, &root, G1).is_empty());
        let recs = raw(&base.0, &root, "a.md");
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].content, "v2");
        // 同库重开（新代次）：上一装载的工作备份成为待处置记录，可按 token 一次读出正文与基准
        let pending = refs(&base.0, &root, G2);
        assert_eq!(pending.len(), 1);
        let e = load_pending_in(&base.0, &root, "a.md", &pending[0].token)
            .unwrap()
            .unwrap();
        assert_eq!(
            e,
            BackupEntry {
                content: "v2".into(),
                base_revision: Some("rev-1".into())
            }
        );
        // 无 token 丢弃只清本代：G2 丢弃不动 G1 的记录
        discard_owned_in(&base.0, &root, "a.md", G2, None).unwrap();
        assert_eq!(raw(&base.0, &root, "a.md").len(), 1);
        discard_owned_in(&base.0, &root, "a.md", G1, None).unwrap();
        assert!(!entry_path(&base.0, &root, "a.md").unwrap().exists());
        discard_owned_in(&base.0, &root, "a.md", G1, None).unwrap();
    }

    #[test]
    fn restart_old_record_survives_new_saves_and_tokenless_discard() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let old = seed_foreign(&base.0, &root, "a.md", "旧内容");
        assert_eq!(
            refs(&base.0, &root, G1),
            vec![RecoveryRef {
                path: "a.md".into(),
                token: old.clone()
            }]
        );
        backup_owned_in(&base.0, &root, "a.md", "新稿", "rev-2", G1, None).unwrap();
        discard_owned_in(&base.0, &root, "a.md", G1, None).unwrap(); // 普通保存成功
        let e = load_pending_in(&base.0, &root, "a.md", &old)
            .unwrap()
            .unwrap();
        assert_eq!(e.content, "旧内容");
    }

    #[test]
    fn explicit_token_discard_only_hits_that_record() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let old = seed_foreign(&base.0, &root, "a.md", "旧");
        backup_owned_in(&base.0, &root, "a.md", "新", "rev-2", G1, None).unwrap();
        discard_owned_in(&base.0, &root, "a.md", G1, Some(&old)).unwrap();
        let recs = raw(&base.0, &root, "a.md");
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].content, "新");
        // 过期 token（旧提示）：不删任何东西
        discard_owned_in(&base.0, &root, "a.md", G1, Some(&old)).unwrap();
        discard_owned_in(&base.0, &root, "a.md", G1, Some("stale")).unwrap();
        assert_eq!(raw(&base.0, &root, "a.md").len(), 1);
    }

    #[test]
    fn rewritten_record_gets_new_token_so_stale_prompt_cannot_delete_it() {
        let base = TempBase::new();
        let root = vault("vault-a");
        backup_owned_in(&base.0, &root, "a.md", "v1", "r", G1, None).unwrap();
        let t1 = refs(&base.0, &root, G2)[0].token.clone();
        backup_owned_in(&base.0, &root, "a.md", "v2", "r", G1, None).unwrap();
        discard_owned_in(&base.0, &root, "a.md", G2, Some(&t1)).unwrap();
        assert_eq!(raw(&base.0, &root, "a.md")[0].content, "v2");
        assert!(load_pending_in(&base.0, &root, "a.md", &t1)
            .unwrap()
            .is_none());
    }

    #[test]
    fn two_pending_full_refuses_and_keeps_both() {
        let base = TempBase::new();
        let root = vault("vault-a");
        backup_owned_in(&base.0, &root, "a.md", "g1", "r1", G1, None).unwrap();
        backup_owned_in(&base.0, &root, "a.md", "g2", "r2", G2, None).unwrap();
        let before = raw(&base.0, &root, "a.md");
        let err = backup_owned_in(&base.0, &root, "a.md", "g3", "r3", 3, None).unwrap_err();
        assert_eq!(err.code, "recovery_slots_full");
        assert_eq!(raw(&base.0, &root, "a.md"), before);
        // 已占槽的装载仍可更新自己的工作备份
        backup_owned_in(&base.0, &root, "a.md", "g2b", "r2", G2, None).unwrap();
        assert_eq!(raw(&base.0, &root, "a.md").len(), 2);
    }

    #[test]
    fn restored_record_is_taken_over_by_new_backup() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let old = seed_foreign(&base.0, &root, "a.md", "旧");
        backup_owned_in(&base.0, &root, "a.md", "旧+续写", "rev-old", G1, Some(&old)).unwrap();
        let recs = raw(&base.0, &root, "a.md");
        assert_eq!(recs.len(), 1);
        assert_eq!(recs[0].content, "旧+续写");
        assert!(refs(&base.0, &root, G1).is_empty());
        // restored_token 不能删本装载自己的工作记录
        let own = recs[0].token.clone();
        backup_owned_in(&base.0, &root, "a.md", "x", "r", G1, Some(&own)).unwrap();
        assert_eq!(raw(&base.0, &root, "a.md").len(), 1);
    }

    #[test]
    fn failed_takeover_write_keeps_old_record() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let token = seed_foreign(&base.0, &root, "note.md", "上次异常退出");
        let path = entry_path(&base.0, &root, "note.md").unwrap();
        let before = std::fs::read(&path).unwrap();
        // 用目录挡住临时文件创建：接手决策已做出，但新内容实际写不进去。
        let temp = path.with_file_name(format!("{TMP_PREFIX}{}", encode_path("note.md")));
        std::fs::create_dir(temp).unwrap();
        let err =
            backup_owned_in(&base.0, &root, "note.md", "续写", "r1", G1, Some(&token)).unwrap_err();
        assert_eq!(err.code, "recovery_write_failed");
        assert_eq!(std::fs::read(&path).unwrap(), before);
        let pending = load_pending_in(&base.0, &root, "note.md", &token)
            .unwrap()
            .unwrap();
        assert_eq!(pending.content, "上次异常退出");
    }

    #[test]
    fn takeover_replaces_exactly_one_of_two_pending_records() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let old = seed_foreign(&base.0, &root, "a.md", "旧");
        seed_foreign(&base.0, &root, "a.md", "旧2");
        // 两份旧记录满槽：带 restored_token 时先接手其中一条，再写入，结果仍为两条
        backup_owned_in(&base.0, &root, "a.md", "新", "r", G1, Some(&old)).unwrap();
        let recs = raw(&base.0, &root, "a.md");
        assert_eq!(
            recs.iter().map(|r| r.content.as_str()).collect::<Vec<_>>(),
            vec!["旧2", "新"]
        );
        // 无效路径：错误先于任何改动
        assert_eq!(
            backup_owned_in(&base.0, &root, "../x", "y", "r", G1, Some(&old))
                .unwrap_err()
                .code,
            "recovery_invalid_path"
        );
    }

    #[test]
    fn legacy_formats_read_as_pending_with_stable_token() {
        let base = TempBase::new();
        let root = vault("vault-a");
        let p = entry_path(&base.0, &root, "note.md").unwrap();
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, "{\"base_revision\":\"rev-9\",\"content\":\"信封正文\"}").unwrap();
        let r = refs(&base.0, &root, G1);
        assert_eq!(r.len(), 1);
        assert_eq!(r, refs(&base.0, &root, G1), "旧格式 token 必须稳定");
        let e = load_pending_in(&base.0, &root, "note.md", &r[0].token)
            .unwrap()
            .unwrap();
        assert_eq!(
            e,
            BackupEntry {
                content: "信封正文".into(),
                base_revision: Some("rev-9".into())
            }
        );
        // 普通备份不吞旧记录；改写后旧 token 不变
        backup_owned_in(&base.0, &root, "note.md", "新", "rev-10", G1, None).unwrap();
        assert_eq!(refs(&base.0, &root, G1), r);
        // 裸文本：基准未知（恢复侧保守冲突）
        std::fs::write(&p, "裸文本\n").unwrap();
        let r = refs(&base.0, &root, G1);
        let e = load_pending_in(&base.0, &root, "note.md", &r[0].token)
            .unwrap()
            .unwrap();
        assert_eq!(
            e,
            BackupEntry {
                content: "裸文本\n".into(),
                base_revision: None
            }
        );
        // 缺 base_revision 的信封
        std::fs::write(&p, "{\"content\":\"只有正文\"}").unwrap();
        let r = refs(&base.0, &root, G1);
        assert_eq!(
            load_pending_in(&base.0, &root, "note.md", &r[0].token)
                .unwrap()
                .unwrap()
                .base_revision,
            None
        );
    }

    #[test]
    fn partial_write_and_foreign_names_are_skipped() {
        let base = TempBase::new();
        let root = vault("vault-a");
        backup_owned_in(&base.0, &root, "note.md", "x", "r", G1, None).unwrap();
        let dir = base.0.join(vault_key(&root));
        let name = entry_path(&base.0, &root, "note.md")
            .unwrap()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_string();
        std::fs::write(dir.join(format!("{TMP_PREFIX}{name}")), "{ 半个信封").unwrap();
        std::fs::write(dir.join("%ZZ"), "外来").unwrap();
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let r = refs(&base.0, &root, G2);
        assert_eq!(
            r.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(),
            vec!["note.md"]
        );
        // 中断的 tmp 不影响已确认记录
        assert_eq!(
            load_pending_in(&base.0, &root, "note.md", &r[0].token)
                .unwrap()
                .unwrap()
                .content,
            "x"
        );
    }

    #[test]
    fn vaults_are_isolated_and_list_is_sorted() {
        let base = TempBase::new();
        let a = vault("vault-a");
        let b = vault("vault-b");
        backup_owned_in(&base.0, &a, "z.md", "a", "r", G1, None).unwrap();
        backup_owned_in(&base.0, &a, "docs/b.md", "a", "r", G1, None).unwrap();
        backup_owned_in(&base.0, &b, "z.md", "b", "r", G1, None).unwrap();
        discard_owned_in(&base.0, &b, "z.md", G1, None).unwrap();
        let r = refs(&base.0, &a, G2);
        assert_eq!(
            r.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(),
            vec!["docs/b.md", "z.md"]
        );
    }

    #[test]
    fn invalid_relative_paths_rejected() {
        let base = TempBase::new();
        let root = vault("vault-a");
        for bad in ["", "/etc/passwd", "a/../b", "../escape.md", "a//b", "a/./b"] {
            let err = backup_owned_in(&base.0, &root, bad, "x", "r", G1, None).unwrap_err();
            assert_eq!(err.code, "recovery_invalid_path", "输入：{bad}");
        }
        backup_owned_in(&base.0, &root, "a..b.md", "x", "r", G1, None).unwrap();
        assert_eq!(refs(&base.0, &root, G2)[0].path, "a..b.md");
    }
}
