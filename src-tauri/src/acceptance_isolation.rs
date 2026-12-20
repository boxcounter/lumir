//! 验收构建的配置隔离入口（change fix-acceptance-bundle-main-binary-dec20）。
//!
//! 只在 `--features acceptance-bundle` 的验收构建里由 `main()` 在 `run()` 之前调用：被系统
//! 重新拉起（例如 app 退出后点通知）的进程不继承验收套件的环境变量，隔离根只能从固定路径的
//! token 读取。验收 bundle 的主程序因此可以就是真二进制——usernoted 按「当初申请通知权限的
//! 进程」匹配应用，主程序是包装脚本时点击拉不起应用（2026-12-20 真机现场）。
//!
//! 生产构建不编译本模块（`lib.rs` 的 cfg 只放行 `test` 与该 feature）；token 路径字面量只出现在
//! feature 专属的 [`enter`] 里。判定 [`decide`] 是纯函数：不读环境、不写环境，单测直接注入。

use std::path::{Component, Path, PathBuf};

/** 产品 bundle id：验收构建无论如何不得以它的身份运行。 */
pub const PRODUCT_BUNDLE_ID: &str = "com.lumir.app";

/// 拒绝启动的退出码（EX_CONFIG），与原包装脚本同口径。
pub const REFUSAL_EXIT_CODE: i32 = 78;

/// 判定通过后要设置的两个变量值。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Isolation {
    /// `XDG_CONFIG_HOME` 的值：隔离根（`…/acceptance[/<run>]/env`）。
    pub xdg_config_home: PathBuf,
    /// `HOME` 的值：`<隔离根>/home`。
    pub home: PathBuf,
}

/// 拒绝启动的原因（stderr 一行）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal(pub String);

/// 隔离判定（fail-closed）：先核 bundle id，再读 token 并核布局。
///
/// `token` 为读 token 的结果：`None` 表示缺失或不可读。bundle id 不符时不看 token。
pub fn decide(
    token: Option<&str>,
    bundle_id: Option<&str>,
    expected_id: &str,
) -> Result<Isolation, Refusal> {
    let refuse = |m: String| Err(Refusal(format!("lumir-acceptance: {m}：拒绝启动")));
    match bundle_id {
        None => return refuse("读不到本进程的 bundle id".into()),
        Some(id) if id == PRODUCT_BUNDLE_ID => {
            return refuse(format!(
                "bundle id 是产品 id（{id}），验收构建不得以产品身份运行"
            ))
        }
        Some(id) if id != expected_id => {
            return refuse(format!(
                "bundle id「{id}」不是构建期写定的验收 id「{expected_id}」"
            ))
        }
        Some(_) => {}
    }
    let Some(raw) = token else {
        return refuse("隔离 token 缺失或不可读".into());
    };
    let raw = raw.trim();
    if raw.is_empty() {
        return refuse("隔离 token 为空".into());
    }
    let path = Path::new(raw);
    if !path.is_absolute() {
        return refuse(format!("隔离根「{raw}」不是绝对路径"));
    }
    let Some(root) = normalize(path) else {
        return refuse(format!("隔离根「{raw}」经 .. 逃出根目录"));
    };
    if !in_acceptance_layout(&root) {
        return refuse(format!(
            "隔离根「{}」不在验收目录内（要 …/acceptance/env 或 …/acceptance/<run>/env）",
            root.display()
        ));
    }
    Ok(Isolation {
        home: root.join("home"),
        xdg_config_home: root,
    })
}

/// 词法规范化：消掉 `.` 与 `..`（不碰文件系统，判定保持纯函数）。`..` 越过根返回 `None`。
fn normalize(path: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    return None;
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    Some(out)
}

/// `…/acceptance/env` 或 `…/acceptance/<run>/env`。
fn in_acceptance_layout(root: &Path) -> bool {
    let names: Vec<&str> = root
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    match names.as_slice() {
        [.., "acceptance", "env"] => true,
        [.., "acceptance", run, "env"] => !run.is_empty(),
        _ => false,
    }
}

/// 从 Info.plist（XML）文本里取 `CFBundleIdentifier`。
pub fn bundle_id_from_plist(text: &str) -> Option<String> {
    let after_key = text.split("<key>CFBundleIdentifier</key>").nth(1)?;
    let start = after_key.find("<string>")? + "<string>".len();
    let end = after_key[start..].find("</string>")? + start;
    // key 与 string 之间只允许空白：防止跨到别的 key 的值上。
    if !after_key[..start - "<string>".len()].trim().is_empty() {
        return None;
    }
    Some(after_key[start..end].trim().to_string())
}

/// 验收构建的真实入口：判定失败即 stderr 一行 + 退出码 78；通过则设置两个变量。
///
/// 只能在 `main()` 最前面（单线程、任何 Lumir 代码运行之前）调用——`set_var` 此时不与任何读
/// 环境的线程竞争。
#[cfg(feature = "acceptance-bundle")]
pub fn enter() {
    /// 隔离 token 的固定路径（套件每次拉起前写入本次 run 的 env）。
    const TOKEN_PATH: &str = "/tmp/lumir-acceptance-isolate";
    /// 构建期写定的验收 id（M752 的 opt-in 隔离 id 由 build-bundle.mjs 以同名环境变量传入）。
    const EXPECTED_ID: &str = match option_env!("LUMIR_ACCEPTANCE_BUNDLE_ID") {
        Some(id) => id,
        None => "com.lumir.app.acceptance",
    };
    let bundle_id = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent()?.parent().map(|c| c.join("Info.plist")))
        .and_then(|plist| std::fs::read_to_string(plist).ok())
        .and_then(|text| bundle_id_from_plist(&text));
    let token = std::fs::read_to_string(TOKEN_PATH).ok();
    match decide(token.as_deref(), bundle_id.as_deref(), EXPECTED_ID) {
        Ok(iso) => {
            if let Err(e) = std::fs::create_dir_all(&iso.home) {
                eprintln!(
                    "lumir-acceptance: 建不了隔离 HOME（{}）：{e}：拒绝启动",
                    iso.home.display()
                );
                std::process::exit(REFUSAL_EXIT_CODE);
            }
            // SAFETY 口径：main() 最前面，单线程。
            std::env::set_var("XDG_CONFIG_HOME", &iso.xdg_config_home);
            std::env::set_var("HOME", &iso.home);
        }
        Err(Refusal(reason)) => {
            eprintln!("{reason}");
            std::process::exit(REFUSAL_EXIT_CODE);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACC: &str = "com.lumir.app.acceptance";
    const OK_ROOT: &str = "/x/.local/acceptance/2026-12-20/env";

    fn refused(token: Option<&str>, id: Option<&str>) -> String {
        match decide(token, id, ACC) {
            Err(Refusal(m)) => m,
            Ok(iso) => panic!("应拒绝却放行：{iso:?}"),
        }
    }

    #[test]
    fn legal_layouts_set_only_the_two_values() {
        for root in [OK_ROOT, "/r/acceptance/env", "/r/acceptance/run-1/./env"] {
            let iso = decide(Some(&format!("{root}\n")), Some(ACC), ACC).expect(root);
            let norm = normalize(Path::new(root)).unwrap();
            assert_eq!(
                iso,
                Isolation {
                    home: norm.join("home"),
                    xdg_config_home: norm
                }
            );
        }
    }

    #[test]
    fn token_refusals() {
        assert!(refused(None, Some(ACC)).contains("缺失"));
        assert!(refused(Some("  \n"), Some(ACC)).contains("为空"));
        assert!(refused(Some("acceptance/env"), Some(ACC)).contains("绝对路径"));
        assert!(refused(Some("/r/acceptance/env/../../etc"), Some(ACC)).contains("不在验收目录内"));
        assert!(refused(
            Some("/r/acceptance/x/../../../home/u/.config/acceptance/x/../env/.."),
            Some(ACC)
        )
        .contains("不在验收目录内"));
        assert!(refused(Some("/../acceptance/env"), Some(ACC)).contains("逃出"));
        assert!(refused(Some("/home/u/.config"), Some(ACC)).contains("不在验收目录内"));
        assert!(refused(Some("/r/acceptance/a/b/env"), Some(ACC)).contains("不在验收目录内"));
        assert!(refused(Some("/r/acceptance/env/lumir"), Some(ACC)).contains("不在验收目录内"));
    }

    #[test]
    fn dotdot_cannot_fake_layout() {
        // 字面上以 acceptance/env 结尾，但规范化后在别处：必须按规范化结果判。
        assert!(refused(
            Some("/home/u/acceptance/env/../../.config/acceptance/env/.."),
            Some(ACC)
        )
        .contains("不在验收目录内"));
    }

    #[test]
    fn bundle_id_refusals_ignore_token() {
        assert!(refused(Some(OK_ROOT), Some(PRODUCT_BUNDLE_ID)).contains("产品 id"));
        assert!(refused(Some(OK_ROOT), Some("com.other.app")).contains("不是构建期写定的验收 id"));
        assert!(refused(Some(OK_ROOT), None).contains("bundle id"));
        // 期望 id 被误写成产品 id 时，产品 id 检查仍先拦住。
        assert!(decide(Some(OK_ROOT), Some(PRODUCT_BUNDLE_ID), PRODUCT_BUNDLE_ID).is_err());
        // bundle id 不符时 token 缺失也只报 id 原因：不读 token。
        assert!(refused(None, Some("com.other.app")).contains("验收 id"));
    }

    #[test]
    fn refusal_is_one_line() {
        for m in [refused(None, Some(ACC)), refused(Some("/a\nb"), Some(ACC))] {
            assert!(
                m.starts_with("lumir-acceptance: ") && m.ends_with("拒绝启动"),
                "{m}"
            );
        }
    }

    #[test]
    fn plist_parsing() {
        let plist = "<dict>\n\t<key>CFBundleExecutable</key>\n\t<string>lumir</string>\n\t<key>CFBundleIdentifier</key>\n\t<string>com.lumir.app.acceptance</string>\n</dict>";
        assert_eq!(bundle_id_from_plist(plist).as_deref(), Some(ACC));
        assert_eq!(
            bundle_id_from_plist(
                "<key>CFBundleIdentifier</key><integer>1</integer><string>x</string>"
            ),
            None
        );
        assert_eq!(
            bundle_id_from_plist("<key>Other</key><string>x</string>"),
            None
        );
    }
}
