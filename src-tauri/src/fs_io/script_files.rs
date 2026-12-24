//! 宿主托管脚本文件原语（change add-cron-script-executor-dec22 tasks 2.1 / 2.3 的独立文件层，
//! ADR 0016 第 1、2 节）。
//!
//! 只服务 **Lumir 宿主进程** 的脚本确认 / 删除通道：读取、新建、更新、删除
//! `<vault>/.lumir/scripts/<name>`。agent 写类工具对同一目录一律 `policy_file_protected`
//! （[`crate::policy::is_policy_file_or_ancestor`]），本模块不经那道闸，因此：
//!
//! - **调用者负责审批与配置写锁**：本模块不判定「这次写入是否已被人确认」，也不碰
//!   `cron-script-approvals.json` / 任务配置；调用方 MUST 只在批准被采纳后、持有既有配置写锁
//!   时调用，并自行把返回的 revision 写进授权记录。
//! - **本模块不提供任何用户可达入口**（无 Tauri command、无 harness 工具）。接入属于后续批次。
//!
//! 安全不变量（逐条有单测）：
//! 1. 目标只能是 `<vault>/.lumir/scripts/` 下的**扁平文件名**（[`validate_script_name`]）；
//!    `.lumir` 与 `.lumir/scripts` 必须是 vault 内的真实目录（不是符号链接），脚本本身必须是
//!    普通文件（不是符号链接、不是目录）——经链接把写入引到脚本目录之外的路径因此不可达。
//! 2. **新建不覆盖**：内容先落同目录 `.lumir-` tmp 并 `sync_all`，再用 `link(2)` 以排他方式
//!    挂到目标名（目标已存在由内核裁定 `EEXIST`，没有「检查后 rename」的覆盖窗口），最后删 tmp。
//! 3. **更新与删除带内容版本 CAS**：`expected_revision` 是 [`super::file_revision`] 同口径的
//!    sha256；不符即 `document_conflict`，文件逐字节不变。更新沿用全仓唯一的原子写核心
//!    （[`super::write_bytes_atomic`] + `ExpectSnapshot` 守卫，保权限位）；删除先把目标原子改名
//!    到 tmp 再复核内容，复核不符即排他地挂回原名——用户在窗口内改过的脚本不会被误删。
//! 4. 读-比-写整段持有进程内 CAS 写锁（[`super::cas_write_guard`]，与文档保存 / patch 同一把）。
//!    跨进程只有 stat 守卫收窄窗口，不为零（与 [`super::save_document`] 同一取舍）。
//! 5. 不新增隐藏 / 忽略规则：脚本目录照常出现在文件树与 `vault_list`（ADR 0016 裁决四）。

use std::path::{Path, PathBuf};

use super::{
    cas_write_guard, create_tmp_file, stat_snapshot, write_bytes_atomic, AtomicWriteError,
    AtomicWriteOutcome, RenameGuard, ATTACHMENT_MAX_BYTES,
};
use crate::commands::CommandError;
use crate::policy::SCRIPTS_DIR_REL;

/// 脚本文件名长度上限（字节）。APFS 单段上限 255；留出 tmp 名的前后缀余量。
const SCRIPT_NAME_MAX_BYTES: usize = 128;

/// 已确认脚本的一次快照：正文与内容版本（sha256 十六进制，与 [`super::file_revision`] 同口径）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScriptSnapshot {
    pub content: String,
    pub revision: String,
}

/// 脚本名形状校验。先按配置层定义（tasks 1.2：非空、不含 `/`、不含 `..`——任意位置的子串都算）
/// 收口；集成时改为共用配置层的同一函数。文件层额外保护：不含任何空白（含首尾与全角空格）、
/// 不含 `\\`、不以 `.` 开头（避开 dotfile 与写核心的 `.{name}.lumir-…` tmp 名空间）、不含控制字符、
/// 长度不超过上限。
pub fn validate_script_name(name: &str) -> Result<(), CommandError> {
    let config_layer_invalid = name.is_empty() || name.contains('/') || name.contains("..");
    let invalid = config_layer_invalid
        || name.len() > SCRIPT_NAME_MAX_BYTES
        || name.starts_with('.')
        || name.contains('\\')
        || name.chars().any(|c| c.is_control() || c.is_whitespace());
    if invalid {
        return Err(CommandError::new(
            "fs_name_invalid",
            format!("脚本文件名无效（只允许扁平文件名，不含路径分隔符、不以 . 开头）：{name}"),
        )
        .param("rel", rel_of(name)));
    }
    Ok(())
}

/// 脚本的 vault 相对路径（`.lumir/scripts/<name>`），给调用方写授权记录 / 运行 argv 用。
pub fn script_rel(name: &str) -> Result<String, CommandError> {
    validate_script_name(name)?;
    Ok(format!("{SCRIPTS_DIR_REL}/{name}"))
}

/// 错误码一律复用既有码族（前端 ERROR_COPY 完整性门禁要求后端 code 与文案表一一对应，
/// 本分支不改前端文案表）；参数键按各码文案的占位名给全。
fn dir_invalid(detail: impl std::fmt::Display) -> CommandError {
    CommandError::new(
        "fs_path_escape",
        format!("脚本目录 {SCRIPTS_DIR_REL} 不可用：{detail}"),
    )
    .param("rel", SCRIPTS_DIR_REL)
}

fn not_found(name: &str) -> CommandError {
    CommandError::new("fs_not_found", format!("脚本不存在：{name}")).param("rel", rel_of(name))
}

fn conflict() -> CommandError {
    CommandError::new("document_conflict", "文件已被外部修改，请先协调冲突")
}

fn rel_of(name: &str) -> String {
    format!("{SCRIPTS_DIR_REL}/{name}")
}

/// 参数键按码：`fs_read_failed` 用 rel + reason，`fs_create_failed` 用 path + reason，
/// `document_write_*` 无占位参数。
fn io_failed(code: &str, name: &str, e: impl std::fmt::Display) -> CommandError {
    let error = CommandError::new(code, format!("脚本 {name} 操作失败：{e}"));
    match code {
        "fs_read_failed" => error
            .param("rel", rel_of(name))
            .param("reason", e.to_string()),
        "fs_create_failed" => error
            .param("path", rel_of(name))
            .param("reason", e.to_string()),
        _ => error,
    }
}

/// 逐段核对一个**必须是真实目录**的路径段：存在且是目录 ⇒ `Ok(true)`；不存在 ⇒ `Ok(false)`；
/// 是符号链接 / 文件 / 读不出 ⇒ 错误（fail-closed）。
fn real_dir(path: &Path) -> Result<bool, CommandError> {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => Err(dir_invalid("路径段是符号链接")),
        Ok(meta) if meta.is_dir() => Ok(true),
        Ok(_) => Err(dir_invalid("路径段不是目录")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(dir_invalid(e)),
    }
}

/// 解析脚本目录的绝对路径。`create` 为真时逐段补建缺失目录（`create_dir`，不跟随链接；
/// 并发补建撞上 `EEXIST` 后重新核对类型）。返回的路径在 canonical vault 根之下。
fn scripts_dir(root: &Path, create: bool) -> Result<Option<PathBuf>, CommandError> {
    let canon_root = root.canonicalize().map_err(|e| {
        CommandError::new("fs_root_invalid", format!("无法解析 vault 根：{e}"))
            .param("root", root.display())
            .param("reason", e.to_string())
    })?;
    let mut current = canon_root.clone();
    for segment in SCRIPTS_DIR_REL.split('/') {
        current = current.join(segment);
        if !real_dir(&current)? {
            if !create {
                return Ok(None);
            }
            match std::fs::create_dir(&current) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(dir_invalid(e)),
            }
            if !real_dir(&current)? {
                return Err(dir_invalid("补建后目录仍不存在"));
            }
        }
    }
    // 逐段 lstat 已排除链接；再用 canonicalize 复核一次落点（防大小写 / 挂载点类意外）。
    let canon = current.canonicalize().map_err(dir_invalid)?;
    if !canon.starts_with(&canon_root) {
        return Err(dir_invalid("目录落在 vault 之外"));
    }
    Ok(Some(canon))
}

/// 既有脚本的绝对路径：必须是普通文件（不是链接、不是目录）。不存在 ⇒ `fs_not_found`。
fn existing_script(root: &Path, name: &str) -> Result<PathBuf, CommandError> {
    validate_script_name(name)?;
    let dir = scripts_dir(root, false)?.ok_or_else(|| not_found(name))?;
    let target = dir.join(name);
    match std::fs::symlink_metadata(&target) {
        Ok(meta) if meta.file_type().is_file() => Ok(target),
        Ok(_) => Err(CommandError::new(
            "fs_path_escape",
            format!("脚本 {name} 不是普通文件（符号链接或目录），拒绝处理"),
        )
        .param("rel", rel_of(name))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(not_found(name)),
        Err(e) => Err(io_failed("fs_read_failed", name, e)),
    }
}

/// 读字节并算 sha256（上限同 [`super::file_revision`] 的 50 MB）。不跟随链接：调用方已确认
/// `path` 是普通文件；这里用 `O_NOFOLLOW` 再兜一次（检查与打开之间被换成链接 ⇒ 打开失败）。
fn read_bytes_nofollow(path: &Path, name: &str) -> Result<(Vec<u8>, String), CommandError> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                not_found(name)
            } else {
                io_failed("fs_read_failed", name, e)
            }
        })?;
    let mut bytes = Vec::new();
    file.take(ATTACHMENT_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| io_failed("fs_read_failed", name, e))?;
    if bytes.len() as u64 > ATTACHMENT_MAX_BYTES {
        return Err(CommandError::new(
            "fs_too_large",
            format!("脚本 {name} 超过 50 MB，按不可读处理"),
        )
        .param("rel", rel_of(name))
        .param("mb", bytes.len() as u64 / (1024 * 1024))
        .param("limit", ATTACHMENT_MAX_BYTES / (1024 * 1024)));
    }
    let revision = format!("{:x}", Sha256::digest(&bytes));
    Ok((bytes, revision))
}

fn decode(bytes: Vec<u8>, name: &str) -> Result<String, CommandError> {
    String::from_utf8(bytes).map_err(|_| {
        CommandError::new(
            "fs_invalid_utf8",
            format!("脚本 {name} 不是合法 UTF-8 编码"),
        )
        .param("rel", rel_of(name))
    })
}

fn revision_of(content: &str) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(content.as_bytes()))
}

/// 读取已确认脚本的正文与内容版本。
pub fn read_script(root: &Path, name: &str) -> Result<ScriptSnapshot, CommandError> {
    let target = existing_script(root, name)?;
    let (bytes, revision) = read_bytes_nofollow(&target, name)?;
    Ok(ScriptSnapshot {
        content: decode(bytes, name)?,
        revision,
    })
}

/// 只取内容版本（运行前指纹比对用；与 [`super::file_revision`] 同值，但不跟随链接）。
pub fn script_revision(root: &Path, name: &str) -> Result<String, CommandError> {
    let target = existing_script(root, name)?;
    Ok(read_bytes_nofollow(&target, name)?.1)
}

/// 新建脚本，**不覆盖**任何既有条目（同名文件、目录或链接都按 `fs_already_exists` 拒绝）。
/// 目录不存在时补建。返回新内容的 revision，调用方据此写授权记录。
pub fn create_script(root: &Path, name: &str, content: &str) -> Result<String, CommandError> {
    validate_script_name(name)?;
    let _cas = cas_write_guard();
    let dir = scripts_dir(root, true)?.ok_or_else(|| dir_invalid("无法建立目录"))?;
    let target = dir.join(name);
    let (tmp, mut file) =
        create_tmp_file(&dir, name).map_err(|e| io_failed("fs_create_failed", name, e))?;
    let written = (|| {
        use std::io::Write;
        file.write_all(content.as_bytes())?;
        file.sync_all()
    })();
    drop(file);
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(io_failed("fs_create_failed", name, e));
    }
    // link(2) 排他：目标名已被任何条目占用即 EEXIST，内核裁定，无覆盖窗口。
    let linked = std::fs::hard_link(&tmp, &target);
    let _ = std::fs::remove_file(&tmp);
    match linked {
        Ok(()) => Ok(revision_of(content)),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(CommandError::new(
            "fs_already_exists",
            format!("已存在同名脚本：{name}"),
        )
        .param("path", rel_of(name))),
        Err(e) => Err(io_failed("fs_create_failed", name, e)),
    }
}

/// 以内容版本 CAS 原子替换既有脚本。`expected_revision` 不符 ⇒ `document_conflict`、文件不变。
/// 保留既有权限位（与文档保存同一写核心）。返回新 revision。
pub fn update_script(
    root: &Path,
    name: &str,
    expected_revision: &str,
    content: &str,
) -> Result<String, CommandError> {
    let _cas = cas_write_guard();
    let target = existing_script(root, name)?;
    // 快照先于读内容（同 save_document 的理由）。目标已确认是普通文件，stat 跟随与否等价。
    let snapshot = stat_snapshot(&target).map_err(|e| io_failed("fs_read_failed", name, e))?;
    let (_, actual) = read_bytes_nofollow(&target, name)?;
    if actual != expected_revision {
        return Err(conflict());
    }
    match write_bytes_atomic(
        &target,
        content.as_bytes(),
        RenameGuard::ExpectSnapshot(&snapshot),
    ) {
        Ok(AtomicWriteOutcome::Written) => Ok(revision_of(content)),
        Ok(AtomicWriteOutcome::TargetExists) => Err(conflict()),
        Err(AtomicWriteError::TargetChanged) => Err(conflict()),
        Err(AtomicWriteError::Sync(e)) | Err(AtomicWriteError::Rename(e)) => {
            Err(io_failed("document_write_unknown", name, e))
        }
        Err(AtomicWriteError::CreateTemp(e)) | Err(AtomicWriteError::Write(e)) => {
            Err(io_failed("document_write_failed", name, e))
        }
        Err(AtomicWriteError::InvalidTarget) => Err(dir_invalid("目标目录无效")),
    }
}

/// 删除结果：`Deleted` 已删除；`AlreadyAbsent` 本来就不存在（撤销路径幂等用，调用方自行决定
/// 是否当作成功）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeleteOutcome {
    Deleted,
    AlreadyAbsent,
}

/// 以内容版本 CAS 删除已确认脚本；内容已被改动（含窗口内被改）⇒ `document_conflict`，
/// 脚本保留在原名下。不存在 ⇒ `Ok(AlreadyAbsent)`。
///
/// 步骤：持锁 → 核对普通文件与 revision → 原子改名到同目录 tmp（之后外部写者再写原名只会
/// 新建文件，不会落进被删对象）→ 复核 tmp 的内容 → 相符才 unlink；不符则 `link(2)` 排他挂回
/// 原名（原名已被别人新建则保留 tmp 并在错误里给出其文件名，绝不覆盖、不删除）。
pub fn delete_script(
    root: &Path,
    name: &str,
    expected_revision: &str,
) -> Result<DeleteOutcome, CommandError> {
    delete_script_inner(root, name, expected_revision, &|_, _| {})
}

/// [`delete_script`] 的本体。`after_park(parked, target)` 在「改名到 tmp」之后、「复核内容」之前
/// 调用：生产传空操作；单测借它在这个窗口里模拟外部改写 / 原名被新建。
fn delete_script_inner(
    root: &Path,
    name: &str,
    expected_revision: &str,
    after_park: &dyn Fn(&Path, &Path),
) -> Result<DeleteOutcome, CommandError> {
    let _cas = cas_write_guard();
    let target = match existing_script(root, name) {
        Ok(target) => target,
        Err(e) if e.code == "fs_not_found" => return Ok(DeleteOutcome::AlreadyAbsent),
        Err(e) => return Err(e),
    };
    let (_, actual) = read_bytes_nofollow(&target, name)?;
    if actual != expected_revision {
        return Err(conflict());
    }
    let dir = target.parent().ok_or_else(|| dir_invalid("目标目录无效"))?;
    // 只借 create_tmp_file 拿一个独占的空名字；随后 rename 会原子替换掉这个空文件。
    let (parked, placeholder) =
        create_tmp_file(dir, name).map_err(|e| io_failed("document_write_failed", name, e))?;
    drop(placeholder);
    if let Err(e) = std::fs::rename(&target, &parked) {
        let _ = std::fs::remove_file(&parked);
        if e.kind() == std::io::ErrorKind::NotFound {
            return Ok(DeleteOutcome::AlreadyAbsent);
        }
        return Err(io_failed("document_write_failed", name, e));
    }
    after_park(&parked, &target);
    let recheck = std::fs::symlink_metadata(&parked)
        .ok()
        .filter(|m| m.file_type().is_file())
        .and_then(|_| read_bytes_nofollow(&parked, name).ok())
        .map(|(_, rev)| rev);
    if recheck.as_deref() == Some(expected_revision) {
        std::fs::remove_file(&parked).map_err(|e| io_failed("document_write_failed", name, e))?;
        return Ok(DeleteOutcome::Deleted);
    }
    // 窗口内被改：挂回原名（排他），不删用户改动。
    match std::fs::hard_link(&parked, &target) {
        Ok(()) => {
            let _ = std::fs::remove_file(&parked);
            Err(conflict())
        }
        Err(_) => {
            // 原名已被别人新建：不覆盖它。改动后的内容不能留在隐藏 tmp 名下（tmp 命中忽略集、
            // 还会被超龄 ghost 清扫删掉），排他挂到同目录**可见**的恢复名上，再删 tmp。
            match park_visible(dir, name, &parked) {
                Some(recovered) => Err(CommandError::new(
                    "document_conflict",
                    format!(
                        "脚本 {name} 已被外部修改，且原名已被新文件占用；未删除任何内容，改动后的内容已保存为 {SCRIPTS_DIR_REL}/{recovered}"
                    ),
                )),
                None => Err(CommandError::new(
                    "document_conflict",
                    format!(
                        "脚本 {name} 已被外部修改，且原名已被新文件占用；未删除任何内容，但无法另存为可见文件，改动后的内容仍在脚本目录的临时文件中"
                    ),
                )),
            }
        }
    }
}

/// 把 `parked` 排他挂到 `<name>.recovered-<随机段>`（可见、不覆盖），成功后删除 `parked`，
/// 返回恢复文件名。全部尝试失败 ⇒ `None`，`parked` 原样保留。
fn park_visible(dir: &Path, name: &str, parked: &Path) -> Option<String> {
    for _ in 0..16 {
        let recovered = format!("{name}.recovered-{:08x}", rand::random::<u32>());
        match std::fs::hard_link(parked, dir.join(&recovered)) {
            Ok(()) => {
                let _ = std::fs::remove_file(parked);
                return Some(recovered);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests;
