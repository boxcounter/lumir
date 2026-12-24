//! 脚本文件原语的单测：全部跑在 `$TMPDIR` 下独占新建的合成 vault，不触碰真实配置或 vault。

use super::*;
use std::os::unix::fs::PermissionsExt;
use std::sync::atomic::{AtomicU32, Ordering};

struct Vault(PathBuf);
static SEQ: AtomicU32 = AtomicU32::new(0);

impl Vault {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "lumir-script-files-{}-{}-{:016x}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::Relaxed),
            rand::random::<u64>(),
        ));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
    fn scripts(&self) -> PathBuf {
        self.0.join(".lumir/scripts")
    }
    /// 脚本目录里的全部条目名（含 dotfile），用来断言没有 tmp 残留。
    fn entries(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(self.scripts())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}

impl Drop for Vault {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn names_must_be_flat_visible_and_bounded() {
    for ok in ["fetch.sh", "daily-report.py", "a", "中文.sh", "x.y.z"] {
        assert!(validate_script_name(ok).is_ok(), "{ok}");
    }
    let long = "a".repeat(SCRIPT_NAME_MAX_BYTES + 1);
    for bad in [
        "",
        ".",
        "..",
        ".hidden.sh",
        "a/b.sh",
        "../x.sh",
        "a\\b",
        "x\0.sh",
        "x\n.sh",
        &long,
    ] {
        let err = validate_script_name(bad).unwrap_err();
        assert_eq!(err.code, "fs_name_invalid", "{bad:?}");
    }
    assert_eq!(script_rel("x.sh").unwrap(), ".lumir/scripts/x.sh");
}

#[test]
fn create_builds_the_directory_and_read_matches_file_revision() {
    let v = Vault::new();
    let rev = create_script(&v.0, "x.sh", "echo hi\n").unwrap();
    let snap = read_script(&v.0, "x.sh").unwrap();
    assert_eq!(snap.content, "echo hi\n");
    assert_eq!(snap.revision, rev);
    // 与运行前指纹比对用的既有口径同值。
    assert_eq!(
        rev,
        crate::fs_io::file_revision(&v.0, ".lumir/scripts/x.sh").unwrap()
    );
    assert_eq!(script_revision(&v.0, "x.sh").unwrap(), rev);
    assert_eq!(v.entries(), vec!["x.sh".to_string()], "不留 tmp");
}

#[test]
fn create_never_overwrites_an_existing_entry() {
    let v = Vault::new();
    std::fs::create_dir_all(v.scripts()).unwrap();
    std::fs::write(v.scripts().join("x.sh"), "USER EDIT\n").unwrap();
    let err = create_script(&v.0, "x.sh", "new\n").unwrap_err();
    assert_eq!(err.code, "fs_already_exists");
    assert_eq!(
        std::fs::read_to_string(v.scripts().join("x.sh")).unwrap(),
        "USER EDIT\n"
    );
    // 同名目录与同名（悬空）链接同样不被顶掉。
    std::fs::create_dir(v.scripts().join("d.sh")).unwrap();
    assert_eq!(
        create_script(&v.0, "d.sh", "x").unwrap_err().code,
        "fs_already_exists"
    );
    std::os::unix::fs::symlink(v.0.join("nowhere"), v.scripts().join("l.sh")).unwrap();
    assert_eq!(
        create_script(&v.0, "l.sh", "x").unwrap_err().code,
        "fs_already_exists"
    );
    assert!(!v.0.join("nowhere").exists(), "不得经悬空链接在别处落文件");
    let mut names = v.entries();
    names.retain(|n| n.starts_with('.'));
    assert!(names.is_empty(), "不留 tmp：{names:?}");
}

#[test]
fn concurrent_creates_have_exactly_one_winner() {
    let v = Vault::new();
    let root = v.0.clone();
    let handles: Vec<_> = (0..8)
        .map(|i| {
            let root = root.clone();
            std::thread::spawn(move || create_script(&root, "race.sh", &format!("writer {i}\n")))
        })
        .collect();
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    let winners: Vec<_> = results.iter().filter_map(|r| r.as_ref().ok()).collect();
    assert_eq!(winners.len(), 1, "{results:?}");
    assert_eq!(read_script(&root, "race.sh").unwrap().revision, *winners[0]);
}

#[test]
fn symlinked_directories_are_refused_and_outside_is_untouched() {
    let v = Vault::new();
    let outside = Vault::new();
    std::fs::create_dir(v.0.join(".lumir")).unwrap();
    std::os::unix::fs::symlink(&outside.0, v.scripts()).unwrap();
    assert_eq!(
        create_script(&v.0, "x.sh", "x").unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(
        read_script(&v.0, "x.sh").unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(std::fs::read_dir(&outside.0).unwrap().count(), 0);
    // `.lumir` 本身是链接同样拒绝。
    let w = Vault::new();
    std::fs::create_dir_all(outside.0.join("scripts")).unwrap();
    std::os::unix::fs::symlink(&outside.0, w.0.join(".lumir")).unwrap();
    assert_eq!(
        create_script(&w.0, "x.sh", "x").unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(
        std::fs::read_dir(outside.0.join("scripts"))
            .unwrap()
            .count(),
        0
    );
}

#[test]
fn script_symlinks_are_refused_for_every_operation() {
    let v = Vault::new();
    std::fs::create_dir_all(v.scripts()).unwrap();
    let victim = v.0.join("note.md");
    std::fs::write(&victim, "NOTE\n").unwrap();
    std::os::unix::fs::symlink(&victim, v.scripts().join("x.sh")).unwrap();
    let rev = crate::fs_io::file_revision(&v.0, "note.md").unwrap();
    assert_eq!(
        read_script(&v.0, "x.sh").unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(
        update_script(&v.0, "x.sh", &rev, "pwn").unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(
        delete_script(&v.0, "x.sh", &rev).unwrap_err().code,
        "fs_path_escape"
    );
    assert_eq!(std::fs::read_to_string(&victim).unwrap(), "NOTE\n");
    assert!(std::fs::symlink_metadata(v.scripts().join("x.sh")).is_ok());
}

#[test]
fn update_requires_the_current_revision_and_keeps_permission_bits() {
    let v = Vault::new();
    let rev1 = create_script(&v.0, "x.sh", "v1\n").unwrap();
    let path = v.scripts().join("x.sh");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    let rev2 = update_script(&v.0, "x.sh", &rev1, "v2\n").unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "v2\n");
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o7777,
        0o755
    );
    // 旧版本号 ⇒ 冲突、文件不变。
    let err = update_script(&v.0, "x.sh", &rev1, "v3\n").unwrap_err();
    assert_eq!(err.code, "document_conflict");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "v2\n");
    // 用户在编辑器里手改后，持旧版本号的宿主更新同样被拒。
    std::fs::write(&path, "USER\n").unwrap();
    assert_eq!(
        update_script(&v.0, "x.sh", &rev2, "v3\n").unwrap_err().code,
        "document_conflict"
    );
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "USER\n");
    assert_eq!(
        update_script(&v.0, "missing.sh", &rev2, "x")
            .unwrap_err()
            .code,
        "fs_not_found"
    );
    assert_eq!(v.entries(), vec!["x.sh".to_string()], "不留 tmp");
}

#[test]
fn delete_only_removes_the_confirmed_content() {
    let v = Vault::new();
    let rev = create_script(&v.0, "x.sh", "v1\n").unwrap();
    let path = v.scripts().join("x.sh");
    std::fs::write(&path, "USER EDIT\n").unwrap();
    assert_eq!(
        delete_script(&v.0, "x.sh", &rev).unwrap_err().code,
        "document_conflict"
    );
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "USER EDIT\n");
    assert_eq!(v.entries(), vec!["x.sh".to_string()], "冲突后不留 tmp");
    let current = read_script(&v.0, "x.sh").unwrap().revision;
    assert_eq!(
        delete_script(&v.0, "x.sh", &current).unwrap(),
        DeleteOutcome::Deleted
    );
    assert!(!path.exists());
    assert!(v.entries().is_empty(), "删除后不留 tmp：{:?}", v.entries());
    assert_eq!(
        delete_script(&v.0, "x.sh", &current).unwrap(),
        DeleteOutcome::AlreadyAbsent
    );
    // 目录不存在时同样幂等。
    let w = Vault::new();
    assert_eq!(
        delete_script(&w.0, "x.sh", &current).unwrap(),
        DeleteOutcome::AlreadyAbsent
    );
    // 不会动同目录的其他脚本。
    let a = create_script(&v.0, "a.sh", "A").unwrap();
    create_script(&v.0, "b.sh", "B").unwrap();
    assert_eq!(
        delete_script(&v.0, "a.sh", &a).unwrap(),
        DeleteOutcome::Deleted
    );
    assert_eq!(v.entries(), vec!["b.sh".to_string()]);
}

#[test]
fn script_directory_is_not_hidden_from_the_tree_scan() {
    let v = Vault::new();
    create_script(&v.0, "x.sh", "echo\n").unwrap();
    let defaults = crate::config::VaultConfig::default();
    let policy =
        crate::fs_io::IgnorePolicy::load(&v.0, &[".gitignore".to_string()], &defaults.ignore);
    assert!(!policy.hidden_hit(".lumir/scripts", true));
    assert!(!policy.hidden_hit(".lumir/scripts/x.sh", false));
}
