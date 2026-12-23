mod browser;
#[cfg(target_os = "linux")]
mod drag_linux;
#[cfg(target_os = "macos")]
mod drag_mac;
#[cfg(target_os = "linux")]
use drag_linux as drag;
#[cfg(target_os = "macos")]
use drag_mac as drag;
mod files;
mod mcp;
mod pty;
#[cfg(target_os = "macos")]
mod web_mac;

pub use mcp::bridge;

use pty::{Open, Output, Pty, Ptys, Res};
use std::sync::{atomic::{AtomicU32, Ordering}, Arc};
use tauri::{
    ipc::{Channel, InvokeResponseBody, Response},
    AppHandle, Emitter, Manager, State,
};

static NEXT: AtomicU32 = AtomicU32::new(1);

#[tauri::command(async)]
fn pty_open(ptys: State<Ptys>, opts: Open, out: Channel<InvokeResponseBody>) -> Res<u32> {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let end = out.clone();
    let p = pty::open(
        opts,
        move |b| drop(out.send(InvokeResponseBody::Raw(b))),
        move |code| drop(end.send(InvokeResponseBody::Json(format!("{{\"exit\":{code}}}")))),
    )?;
    ptys.0.lock().unwrap().insert(id, Arc::new(p));
    Ok(id)
}
// Eşzamanlı (ana iş parçacığı) komut: tuş vuruşlarının sırası bozulmasın.
#[tauri::command]
fn pty_write(ptys: State<Ptys>, id: u32, data: String) -> Res<()> {
    ptys.get(id)?.write(data.into_bytes())
}
#[tauri::command]
fn pty_resize(ptys: State<Ptys>, id: u32, cols: u16, rows: u16) -> Res<()> {
    ptys.get(id)?.resize(cols, rows)
}
#[tauri::command]
fn pty_ack(ptys: State<Ptys>, id: u32, bytes: usize) -> Res<()> {
    ptys.get(id)?.ack(bytes);
    Ok(())
}
#[tauri::command(async)]
fn pty_close(ptys: State<Ptys>, watch: State<files::Watchers>, id: u32) {
    let _ = watch.set(id, None, || {});
    let gone = ptys.0.lock().unwrap().remove(&id);
    drop(gone);
}
/// Arayüz yeniden yüklendiğinde sahipsiz kalan kabukları kapatır.
#[tauri::command(async)]
fn pty_reset(app: AppHandle, ptys: State<Ptys>, watch: State<files::Watchers>) {
    watch.clear();
    let all = std::mem::take(&mut *ptys.0.lock().unwrap());
    drop(all);
    for (label, w) in app.webviews() {
        if label.starts_with("web-") {
            let _ = w.close();
        }
    }
}
#[tauri::command(async)]
fn pty_run(ptys: State<Ptys>, id: u32, cmd: String, widget: bool) -> Res<()> {
    ptys.get(id)?.run(&cmd, widget)
}
/// Entegrasyonu olmayan kabuklar için: işletim sisteminden klasör ve meşguliyet bilgisi.
#[tauri::command(async)]
fn pty_probe(ptys: State<Ptys>, id: u32) -> Res<(Option<String>, bool)> {
    let p = ptys.get(id)?;
    Ok((p.cwd(), p.idle()))
}

#[tauri::command(async)]
fn shells() -> Vec<String> {
    let mut v = vec![pty::default_shell()];
    for l in std::fs::read_to_string("/etc/shells").unwrap_or_default().lines() {
        let name = |s: &str| s.rsplit('/').next().unwrap_or("").to_string();
        if l.starts_with('/') && std::path::Path::new(l).exists() && !v.iter().any(|x| name(x) == name(l)) {
            v.push(l.into());
        }
    }
    v
}
#[tauri::command]
fn home() -> String {
    std::env::var("HOME").unwrap_or_else(|_| "/".into())
}
#[tauri::command(async)]
fn list_dir(path: String) -> Res<Vec<files::Entry>> {
    files::list(&path)
}
fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}
#[tauri::command(async)]
fn read_file(ptys: State<Ptys>, id: u32, path: String) -> Res<Response> {
    let p = ptys.get(id)?;
    if p.link.is_none() {
        return files::read(&path).map(Response::new);
    }
    let q = quote(&path);
    let script = format!(
        "[ -f {q} ] || {{ echo 'Bu bir dosya değil' >&2; exit 1; }}; [ \"$(wc -c < {q})\" -le {} ] || {{ echo \"Dosya 20 MB'tan büyük\" >&2; exit 1; }}; cat {q}",
        files::MAX_FILE
    );
    let o = pty::pipe(p.command(&script), None)?;
    if o.status.success() { Ok(Response::new(o.stdout)) } else { Err(String::from_utf8_lossy(&o.stderr).into_owned()) }
}
/// Önce tamamını geçici dosyaya alır; bağlantı yarıda koparsa asıl dosya bozulmaz.
/// `staged` verilirse asıl dosyaya dokunmaz, geçici yolu döndürür (sudo ile kaydetmek için).
#[tauri::command(async)]
fn write_file(ptys: State<Ptys>, id: u32, path: String, text: String, staged: bool) -> Res<String> {
    let q = quote(&path);
    let finish = if staged { "echo \"$t\"".into() } else { format!("cat \"$t\" > {q}; r=$?; rm -f \"$t\"; exit $r") };
    let script = format!(
        "t=$(mktemp) && cat > \"$t\" && [ \"$(wc -c < \"$t\")\" -eq {} ] || {{ rm -f \"$t\"; exit 1; }}; {finish}",
        text.len()
    );
    let o = ptys.get(id)?.exec(&script, Some(text.as_bytes()))?;
    if o.code == 0 { Ok(o.stdout.trim().into()) } else { Err(o.stderr) }
}
#[tauri::command(async)]
fn exec(ptys: State<Ptys>, id: u32, script: String) -> Res<Output> {
    ptys.get(id)?.exec(&script, None)
}
#[tauri::command(async)]
fn trash_paths(paths: Vec<String>) -> Res<()> {
    files::trash(paths)
}
#[tauri::command(async)]
fn watch_dir(app: AppHandle, watch: State<files::Watchers>, id: u32, path: Option<String>) -> Res<()> {
    watch.set(id, path, move || drop(app.emit_to("main", "fs", id)))
}
fn remote_of(p: &Pty) -> Res<&pty::Link> {
    p.link.as_ref().ok_or_else(|| "Bu sekme uzak bir makineye bağlı değil".into())
}
#[tauri::command(async)]
fn transfer(ptys: State<Ptys>, id: u32, upload: bool, paths: Vec<String>, dest: String) -> Res<()> {
    let p = ptys.get(id)?;
    remote_of(&p)?.copy(upload, &paths, &dest)
}
/// İndirilenler klasörü. Yalın Linux'larda tanımlı olmayabilir; o zaman evde açılır.
#[tauri::command(async)]
fn downloads(app: AppHandle) -> Res<String> {
    let d = app.path().download_dir().or_else(|_| app.path().home_dir().map(|h| h.join("Downloads"))).map_err(pty::e)?;
    std::fs::create_dir_all(&d).map_err(pty::e)?;
    d.into_os_string().into_string().map_err(|_| "Klasör yok".into())
}
/// Bir uzak makineden öbürüne
#[tauri::command(async)]
fn relay(ptys: State<Ptys>, from: u32, to: u32, paths: Vec<String>, dest: String) -> Res<()> {
    let (a, b) = (ptys.get(from)?, ptys.get(to)?);
    remote_of(&a)?.relay(remote_of(&b)?, &paths, &dest)
}
/// Süren sürüklemeyi sisteme devreder: dosyalar Finder'a ya da başka uygulamaya bırakılabilir.
#[cfg(any(target_os = "macos", target_os = "linux"))]
#[tauri::command(async)]
fn drag_out(app: AppHandle, webview: tauri::Webview, ptys: State<Ptys>, id: Option<u32>, items: Vec<drag::Item>) -> Res<()> {
    let link = match id {
        Some(id) => Some(remote_of(&*ptys.get(id)?)?.clone()),
        None => None,
    };
    drag::start(app, &webview, link, items)
}
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
#[tauri::command]
fn drag_out() -> Res<()> {
    Err("Bu sistemde henüz yok".into())
}
/// Uzak makinenin localhost portunu buraya taşır, yerel portu döndürür.
#[tauri::command(async)]
fn forward(ptys: State<Ptys>, id: u32, port: u16) -> Res<u16> {
    let p = ptys.get(id)?;
    remote_of(&p)?.forward(port)
}
#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0)
}

type Labels = std::collections::HashMap<String, String>;

/// macOS menü çubuğu. Metinler arayüzün seçili dilinden gelir.
#[cfg(target_os = "macos")]
fn menu(app: &AppHandle, labels: &Labels) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{MenuBuilder, MenuItem, SubmenuBuilder};
    let l = |id: &str| labels.get(id).cloned().unwrap_or_else(|| id.into());
    let item = |id: &str, key: &str| MenuItem::with_id(app, id, l(id), true, Some(key));
    let main = SubmenuBuilder::new(app, "VK Terminal")
        .about_with_text(l("about"), None).separator().hide_with_text(l("hide")).hide_others_with_text(l("others")).separator()
        .item(&item("quit", "Cmd+Q")?).build()?;
    let file = SubmenuBuilder::new(app, l("file"))
        .item(&item("new", "Cmd+T")?).item(&item("remote", "Cmd+Shift+K")?).separator()
        .item(&item("save", "Cmd+S")?).item(&item("close", "Cmd+W")?).build()?;
    let edit = SubmenuBuilder::new(app, l("edit"))
        .undo_with_text(l("undo")).redo_with_text(l("redo")).separator()
        .cut_with_text(l("cut")).copy_with_text(l("copy")).paste_with_text(l("paste")).select_all_with_text(l("all")).separator()
        .item(&item("find", "Cmd+F")?).item(&item("everything", "Cmd+K")?).build()?;
    let view = SubmenuBuilder::new(app, l("view"))
        .item(&item("view-desk", "Cmd+1")?).item(&item("view-split", "Cmd+2")?).item(&item("view-term", "Cmd+3")?).separator()
        .item(&item("path", "Cmd+L")?).item(&item("bigger", "Cmd+Plus")?).item(&item("smaller", "Cmd+-")?).separator()
        .item(&item("next", "Ctrl+Tab")?).item(&item("prev", "Ctrl+Shift+Tab")?).build()?;
    MenuBuilder::new(app).items(&[&main, &file, &edit, &view]).build()
}
#[tauri::command]
fn set_menu(app: AppHandle, labels: Labels) -> Res<()> {
    #[cfg(target_os = "macos")]
    app.set_menu(menu(&app, &labels).map_err(pty::e)?).map_err(pty::e)?;
    #[cfg(not(target_os = "macos"))]
    let _ = (app, labels);
    Ok(())
}

pub fn run() {
    let b = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(Ptys::default())
        .manage(files::Watchers::default())
        .manage(mcp::Mcp::default())
        .on_menu_event(|app, ev| drop(app.emit_to("main", "menu", ev.id().0.as_str())));
    #[cfg(target_os = "macos")]
    let b = b.menu(|app| menu(app, &Labels::new()));
    b.invoke_handler(tauri::generate_handler![
        pty_open, pty_write, pty_resize, pty_ack, pty_close, pty_reset, pty_run, pty_probe, shells, home, list_dir,
        read_file, write_file, exec, trash_paths, watch_dir, transfer, relay, downloads, drag_out, forward, set_menu, quit,
        browser::browser_open, browser::browser_bounds, browser::browser_visible, browser::browser_go, browser::browser_close,
        browser::browser_reply, browser::browser_trust, browser::browser_external,
        mcp::mcp_serve, mcp::mcp_reply, mcp::mcp_exe, mcp::to_front, mcp::notify, mcp::history_load, mcp::history_save
    ])
    .build(tauri::generate_context!())
    .expect("VK Terminal açılamadı")
    .run(|app, ev| {
        if let tauri::RunEvent::Exit = ev {
            app.state::<Ptys>().0.lock().unwrap().clear();
            mcp::cleanup(app);
            #[cfg(target_os = "linux")]
            drag::sweep(app, true);
        }
    });
}
