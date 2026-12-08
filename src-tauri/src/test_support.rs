//! 单测共享的进程环境隔离（仅 `cfg(test)`）。
//!
//! 背景（REVIEW.md「测试污染真实环境」同族）：`XDG_CONFIG_HOME` 是**进程全局**，cargo test
//! 并行跑。旧做法是每个测试模块各抄一份「取锁 + `XdgGuard` 复原」：锁是 guard、复原是另一个
//! guard，两者的释放次序只靠 struct 字段声明顺序 / 局部变量声明顺序保证。`withdraw_tests` /
//! `steer_tests` 的 Fixture 把 `_lock` 声明在 `_env` 之前，Rust 按声明顺序 drop 字段，于是锁先
//! 释放、env 后复原：别的测试在这个缝里取到锁并设好自己的 XDG，随后被前一个测试的复原改回
//! 「未设置」，整条用例的 `config_dir()` 落回 `~/.config/lumir`，合成会话写进了用户真实目录。
//!
//! 现在锁与复原合成**一个** guard（[`XdgLock`]，同时管 `XDG_CONFIG_HOME` 与 `HOME`——两者都会
//! 决定 `config_dir()` 的落点，也都是进程全局，必须由同一把锁串行、同一个 `Drop` 复原）：`Drop::drop` 先复原 env、字段随后才释放互斥
//! 锁，次序与调用方怎么摆字段无关。取锁时快照的原值在持锁期间读取，因此不会读到别的测试的残值。
//! 同时：
//! - `config::config_dir()` 在 `cfg(test)` 下经 [`assert_config_dir_isolated`] 校验，解析结果不在
//!   系统临时目录内就 panic（fail-closed：宁可红，不写真实目录）；
//! - 同线程重入取锁直接 panic（否则是死锁挂起）。

use std::cell::Cell;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

static XDG_LOCK: Mutex<()> = Mutex::new(());

thread_local! {
    static HOLDING: Cell<bool> = const { Cell::new(false) };
}

/// 进程级 XDG 互斥 + 复原。持有期间可调 [`XdgLock::set_config_home`]；drop 时先把
/// `XDG_CONFIG_HOME` 放回取锁时的原值，然后才释放互斥锁。
pub(crate) struct XdgLock {
    original: Option<OsString>,
    original_home: Option<OsString>,
    // 字段在 `Drop::drop` 之后才释放：复原 env 一定发生在仍持锁时。
    _guard: MutexGuard<'static, ()>,
}

/// 取进程级 XDG 锁（并发测试串行化；锁中毒视为可用，panic 的用例不能拖垮其余用例）。
pub(crate) fn xdg_test_lock() -> XdgLock {
    assert!(
        !HOLDING.with(Cell::get),
        "xdg_test_lock 同线程重入：夹具已经持有 XDG 锁，测试体不要再单独取一次（会死锁）"
    );
    let guard = XDG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    HOLDING.with(|h| h.set(true));
    XdgLock {
        original: std::env::var_os("XDG_CONFIG_HOME"),
        original_home: std::env::var_os("HOME"),
        _guard: guard,
    }
}

impl XdgLock {
    /// 把 `XDG_CONFIG_HOME` 指向 `dir`（必须在系统临时目录内，否则 panic）。
    pub(crate) fn set_config_home(&self, dir: impl AsRef<Path>) {
        let dir = dir.as_ref();
        assert!(
            is_under_temp_dir(dir),
            "拒绝把 XDG_CONFIG_HOME 指到系统临时目录之外：{}",
            dir.display()
        );
        std::env::set_var("XDG_CONFIG_HOME", dir);
    }

    /// 把 `HOME` 指向 `dir`（必须在系统临时目录内）。HOME 与 XDG 同属这一个 guard：
    /// 同一把锁串行、同一个 `Drop` 复原，不再有「两组测试各持各的锁改 HOME」的缝。
    pub(crate) fn set_home(&self, dir: impl AsRef<Path>) {
        let dir = dir.as_ref();
        assert!(
            is_under_temp_dir(dir),
            "拒绝把 HOME 指到系统临时目录之外：{}",
            dir.display()
        );
        std::env::set_var("HOME", dir);
    }
}

impl Drop for XdgLock {
    fn drop(&mut self) {
        match &self.original {
            Some(value) => std::env::set_var("XDG_CONFIG_HOME", value),
            None => std::env::remove_var("XDG_CONFIG_HOME"),
        }
        match &self.original_home {
            Some(value) => std::env::set_var("HOME", value),
            None => std::env::remove_var("HOME"),
        }
        HOLDING.with(|h| h.set(false));
    }
}

/// 把路径规范化：最近的已存在祖先 canonicalize（解 macOS `/var` → `/private/var` 等软链），
/// 其后尚不存在的尾段原样拼回；尾段含 `..` 视为逃逸，返回 `None`。
fn canonical_lenient(path: &Path) -> Option<PathBuf> {
    let mut existing = path.to_path_buf();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(canonical) = existing.canonicalize() {
            let mut out = canonical;
            for part in tail.iter().rev() {
                out.push(part);
            }
            return Some(out);
        }
        let name = existing.file_name()?.to_os_string();
        if Path::new(&name)
            .components()
            .any(|c| matches!(c, Component::ParentDir))
        {
            return None;
        }
        tail.push(name);
        if !existing.pop() {
            return None;
        }
    }
}

fn is_under_temp_dir(path: &Path) -> bool {
    let Some(temp) = canonical_lenient(&std::env::temp_dir()) else {
        return false;
    };
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return false;
    }
    canonical_lenient(path).is_some_and(|p| p.starts_with(&temp))
}

/// `config::config_dir()` 在 `cfg(test)` 下的出口校验：解析出的配置目录必须落在系统临时目录内。
/// 命中失败（XDG 未设置而 HOME 指向真实目录、XDG 指到真实目录、忘了取锁 / 复原次序出错）
/// 一律 panic——这是测试专用的 fail-closed，生产构建没有这段。
pub(crate) fn assert_config_dir_isolated(dir: &Path) {
    assert!(
        is_under_temp_dir(dir),
        "测试解析到的配置目录 {} 不在系统临时目录内：拒绝读写真实配置目录。\
         用例必须经 test_support::xdg_test_lock() 取锁并 set_config_home(临时目录)；\
         XDG_CONFIG_HOME={:?}",
        dir.display(),
        std::env::var_os("XDG_CONFIG_HOME"),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_dir_outside_temp_is_refused() {
        // 固定的非临时绝对路径：不能取 $HOME/.config/lumir（HOME 在临时目录时样本本身就在临时目录内）。
        let real = PathBuf::from("/nonexistent-lumir-review/.config/lumir");
        let verdict = std::panic::catch_unwind(|| assert_config_dir_isolated(&real));
        assert!(verdict.is_err(), "真实配置目录必须被拒绝");
        let escaped = std::env::temp_dir().join("a/../../etc");
        assert!(!is_under_temp_dir(&escaped), "`..` 逃逸必须被拒绝");
    }

    #[test]
    fn config_dir_resolves_inside_sandbox_and_unset_env_fails_closed() {
        let lock = xdg_test_lock();
        let root = std::env::temp_dir().join(format!(
            "lumir-test-support-{}-{:016x}",
            std::process::id(),
            rand::random::<u64>()
        ));
        lock.set_config_home(root.join("xdg"));
        let dir = crate::config::config_dir().expect("sandboxed config dir");
        assert!(
            dir.starts_with(root.join("xdg")) || is_under_temp_dir(&dir),
            "{dir:?}"
        );

        // XDG 未设置时 config_dir() 会落回 HOME/.config/lumir：HOME 非临时目录就必须 panic，
        // 而不是返回真实路径。HOME 在锁内显式设成固定的非临时路径（`XdgLock::drop` 会复原），
        // 因此不依赖运行环境的 HOME（HOME 本身在临时目录时也照样被覆盖）。
        std::env::remove_var("XDG_CONFIG_HOME");
        std::env::set_var("HOME", "/nonexistent-lumir-review");
        let verdict = std::panic::catch_unwind(crate::config::config_dir);
        assert!(verdict.is_err(), "XDG 未设置 + 非临时 HOME 必须 panic");
    }

    #[test]
    fn lock_restores_env_before_releasing() {
        let (original, original_home) = {
            let lock = xdg_test_lock();
            let original = (lock.original.clone(), lock.original_home.clone());
            lock.set_config_home(std::env::temp_dir().join("lumir-restore-probe"));
            lock.set_home(std::env::temp_dir().join("lumir-restore-probe-home"));
            original
        };
        // 锁已释放：重新取锁快照到的原值必须等于第一次取锁时的原值（XDG 与 HOME 都复原了）。
        let lock = xdg_test_lock();
        assert_eq!(lock.original, original);
        assert_eq!(lock.original_home, original_home);
    }

    #[test]
    fn reentrant_lock_panics_instead_of_deadlocking() {
        let _lock = xdg_test_lock();
        let verdict = std::panic::catch_unwind(xdg_test_lock);
        assert!(verdict.is_err());
    }
}
