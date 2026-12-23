fn main() {
    // Komutlar ACL'e bağlı: tarayıcıda açılan siteler hiçbirini çağıramaz.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "pty_open", "pty_write", "pty_resize", "pty_ack", "pty_close", "pty_reset", "pty_run", "pty_probe",
            "shells", "home", "list_dir", "read_file", "write_file", "exec", "trash_paths", "watch_dir",
            "transfer", "relay", "downloads", "drag_out", "forward", "browser_open", "browser_bounds", "browser_visible", "browser_go", "browser_close",
            "browser_reply", "browser_trust", "browser_external",
            "set_menu", "quit", "mcp_serve", "mcp_reply", "mcp_exe", "to_front", "notify", "history_load", "history_save",
        ]),
    ))
    .expect("tauri build");
}
