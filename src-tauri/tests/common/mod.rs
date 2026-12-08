//! 集成测试共享的进程环境隔离（`XDG_CONFIG_HOME` / `HOME`）。
//!
//! 与库内单测的 `test_support::XdgLock` 同形：锁 + 取锁时快照 + `Drop::drop` 先复原 env、字段随后
//! 才放锁，次序与调用方怎么摆字段 / 局部变量无关。集成测试链接的是**非 `cfg(test)`** 的库，
//! `config_dir()` 里的 fail-closed 校验不在，所以这里在进入沙箱后主动断言一次
//! （[`EnvSandbox::assert_config_dir_isolated`]）：解析出的配置目录必须落在系统临时目录内。
//!
//! 用法：`let sandbox = common::EnvSandbox::enter();` → `set_config_home` / `set_home` →
//! `assert_config_dir_isolated`；离开作用域（含 panic 展开）即复原并放锁。
#![allow(dead_code)]

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

static ENV_LOCK: Mutex<()> = Mutex::new(());

pub struct EnvSandbox {
    original_xdg: Option<OsString>,
    original_home: Option<OsString>,
    // 字段在 `Drop::drop` 之后才释放：复原 env 一定发生在仍持锁时。
    _guard: MutexGuard<'static, ()>,
}

impl EnvSandbox {
    /// 取进程级环境锁（中毒视为可用）并快照 XDG / HOME 原值。
    pub fn enter() -> Self {
        let guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        Self {
            original_xdg: std::env::var_os("XDG_CONFIG_HOME"),
            original_home: std::env::var_os("HOME"),
            _guard: guard,
        }
    }

    /// 原始 HOME（进入沙箱前的值），供「只读真实配置里的 key」这类显式需要的场景。
    pub fn original_home(&self) -> Option<&OsString> {
        self.original_home.as_ref()
    }

    pub fn set_config_home(&self, dir: impl AsRef<Path>) {
        let dir = dir.as_ref();
        assert!(
            under_temp(dir),
            "拒绝把 XDG_CONFIG_HOME 指到系统临时目录之外：{}",
            dir.display()
        );
        std::env::set_var("XDG_CONFIG_HOME", dir);
    }

    pub fn set_home(&self, dir: impl AsRef<Path>) {
        let dir = dir.as_ref();
        assert!(
            under_temp(dir),
            "拒绝把 HOME 指到系统临时目录之外：{}",
            dir.display()
        );
        std::env::set_var("HOME", dir);
    }

    /// 解析出的配置目录必须在系统临时目录内，否则 panic（不读写真实 `~/.config/lumir`）。
    pub fn assert_config_dir_isolated(&self) {
        let dir = lumir_lib::config::config_dir().expect("config_dir 可解析");
        assert!(
            under_temp(&dir),
            "配置目录 {} 不在系统临时目录内：拒绝读写真实配置目录",
            dir.display()
        );
    }
}

impl Drop for EnvSandbox {
    fn drop(&mut self) {
        match &self.original_xdg {
            Some(v) => std::env::set_var("XDG_CONFIG_HOME", v),
            None => std::env::remove_var("XDG_CONFIG_HOME"),
        }
        match &self.original_home {
            Some(v) => std::env::set_var("HOME", v),
            None => std::env::remove_var("HOME"),
        }
    }
}

/// 最近的已存在祖先 canonicalize（解 macOS `/var` → `/private/var`），尾段含 `..` 视为逃逸。
fn canonical_lenient(path: &Path) -> Option<PathBuf> {
    let mut existing = path.to_path_buf();
    let mut tail: Vec<OsString> = Vec::new();
    loop {
        if let Ok(canonical) = existing.canonicalize() {
            let mut out = canonical;
            for part in tail.iter().rev() {
                out.push(part);
            }
            return Some(out);
        }
        tail.push(existing.file_name()?.to_os_string());
        if !existing.pop() {
            return None;
        }
    }
}

fn under_temp(path: &Path) -> bool {
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return false;
    }
    let (Some(temp), Some(p)) = (
        canonical_lenient(&std::env::temp_dir()),
        canonical_lenient(path),
    ) else {
        return false;
    };
    p.starts_with(temp)
}
