// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// 验收构建专用开关只许 debug：release（生产安装版）带上它即编译失败（change fix-acceptance-bundle-main-binary-dec20）。
#[cfg(all(feature = "acceptance-bundle", not(debug_assertions)))]
compile_error!(
    "feature `acceptance-bundle` 只用于验收构建（debug），不得用于非 debug（release）构建"
);

// 同上口径：模拟 tap 探针只许出现在验收构建（debug）里。
#[cfg(all(feature = "acceptance-tap-probe", not(debug_assertions)))]
compile_error!(
    "feature `acceptance-tap-probe` 只用于验收构建（debug），不得用于非 debug（release）构建"
);

fn main() {
    // 验收构建：任何 Lumir 代码运行之前建立配置隔离（fail-closed，失败以 78 退出）。生产构建无此调用。
    #[cfg(feature = "acceptance-bundle")]
    lumir_lib::acceptance_isolation::enter();
    lumir_lib::run();
}
