//! Sekme içindeki tarayıcı: ana pencerenin üstüne yerleşen, uygulamaya erişimi olmayan ayrı bir webview.
use crate::pty::{e, Ptys, Res};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
use tauri::{
    webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl,
};

#[derive(serde::Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

fn label(id: u32) -> String {
    format!("web-{id}")
}
fn find(app: &AppHandle, id: u32) -> Res<Webview> {
    app.get_webview(&label(id)).ok_or_else(|| "Tarayıcı kapalı".into())
}
fn web_url(s: &str) -> Res<Url> {
    let u = Url::parse(s).map_err(e)?;
    if matches!(u.scheme(), "http" | "https") {
        Ok(u)
    } else {
        Err("Yalnızca http ve https adresleri açılır".into())
    }
}

fn allowed(u: &Url) -> bool {
    matches!(u.scheme(), "http" | "https" | "about" | "blob" | "data")
}
/// Kamera ve mikrofon istemek burada çökme ya da sessiz izin demek olurdu.
fn permission(k: PermissionKind) -> PermissionResponse {
    match k {
        PermissionKind::Camera | PermissionKind::Microphone => PermissionResponse::Deny,
        _ => PermissionResponse::Default,
    }
}
fn downloads(app: AppHandle, id: u32) -> impl Fn(Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    let files: Mutex<HashMap<String, PathBuf>> = Mutex::default();
    move |_, ev| {
        let name = |p: &PathBuf| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        match ev {
            DownloadEvent::Requested { url, destination } => {
                let _ = app.emit_to("main", "web-file", (id, name(destination), "start"));
                files.lock().unwrap().insert(url.to_string(), destination.clone());
            }
            DownloadEvent::Finished { url, path, success } => {
                let p = files.lock().unwrap().remove(url.as_str()).or(path).unwrap_or_default();
                let _ = app.emit_to("main", "web-file", (id, name(&p), if success { "done" } else { "fail" }));
            }
            _ => {}
        }
        true
    }
}
/// wry'nin kendi açtığı pencere, uygulamanın iç adreslerini çağıran bir sayfada çöküyor; bu yüzden pencereyi Tauri açar.
/// Pencerenin hiçbir uygulama iznine erişimi yoktur.
#[cfg(target_os = "macos")]
fn popup(app: &AppHandle, id: u32, f: tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let w = tauri::WebviewWindowBuilder::new(app, format!("web-{id}-pop{n}"), WebviewUrl::External(Url::parse("about:blank").unwrap()))
        .window_features(f)
        .user_agent(&crate::web_mac::user_agent())
        .on_navigation(allowed)
        .on_permission_request(|_, k| permission(k))
        .on_download(downloads(app.clone(), id))
        .title("")
        .build();
    match w {
        Ok(window) => NewWindowResponse::Create { window },
        Err(_) => NewWindowResponse::Deny,
    }
}
#[cfg(not(target_os = "macos"))]
fn popup(_: &AppHandle, _: u32, _: tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    NewWindowResponse::Allow
}

#[tauri::command]
pub async fn browser_open(app: AppHandle, id: u32, url: String, rect: Rect) -> Res<()> {
    let url = web_url(&url)?;
    if let Ok(w) = find(&app, id) {
        return w.navigate(url).map_err(e);
    }
    // Uzak sekmede her istek ssh bağlantısından geçer; bağlantı yoksa yerel ağa düşmek yerine hata verir.
    let link = app.state::<Ptys>().get(id)?.link.clone();
    let proxy = link.map(|l| l.socks()).transpose()?;
    let window = app.get_window("main").ok_or("Pencere yok")?;
    let (a, b) = (app.clone(), app.clone());
    let mut builder = WebviewBuilder::new(label(id), WebviewUrl::External(url))
        .on_navigation(allowed)
        .on_page_load(move |_, p| {
            let done = matches!(p.event(), PageLoadEvent::Finished);
            let _ = a.emit_to("main", "web", (id, p.url().to_string(), done));
        })
        .on_permission_request(|_, k| permission(k))
        .on_download(downloads(app.clone(), id))
        .on_new_window(move |u, f| {
            // Ölçüsü verilen ya da boş açılan pencere betiğindir (ör. "Google ile giriş"): sayfayla bağı kopmasın.
            if f.size().is_some() || u.scheme() == "about" {
                return popup(&b, id, f);
            }
            // target=_blank ayrı pencere açmasın, aynı görünümde gezinsin.
            if web_url(u.as_str()).is_ok() {
                if let Ok(w) = find(&b, id) {
                    let _ = w.navigate(u);
                }
            }
            NewWindowResponse::Deny
        });
    #[cfg(target_os = "macos")]
    {
        builder = builder.user_agent(&crate::web_mac::user_agent());
    }
    if let Some(port) = proxy {
        // Vekil ayarı veri deposuna yazılır: ortak depoda kalsa yerel sekmeleri de sunucuya yollardı.
        builder = builder.incognito(true).proxy_url(Url::parse(&format!("socks5://127.0.0.1:{port}")).map_err(e)?);
    }
    let _view = window
        .add_child(builder, LogicalPosition::new(rect.x, rect.y), LogicalSize::new(rect.w, rect.h))
        .map_err(e)?;
    #[cfg(target_os = "macos")]
    crate::web_mac::install(&app, &_view, id).map_err(e)?;
    Ok(())
}

#[tauri::command]
pub async fn browser_bounds(app: AppHandle, id: u32, rect: Rect) -> Res<()> {
    let w = find(&app, id)?;
    w.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(e)?;
    w.set_size(LogicalSize::new(rect.w, rect.h)).map_err(e)
}

#[tauri::command]
pub async fn browser_visible(app: AppHandle, id: u32, visible: bool) -> Res<()> {
    let w = find(&app, id)?;
    if visible { w.show() } else { w.hide() }.map_err(e)
}

#[tauri::command]
pub async fn browser_go(app: AppHandle, id: u32, to: String) -> Res<()> {
    let w = find(&app, id)?;
    match to.as_str() {
        "back" => w.eval("history.back()"),
        "forward" => w.eval("history.forward()"),
        "reload" => w.reload(),
        url => w.navigate(web_url(url)?),
    }
    .map_err(e)
}

#[tauri::command]
pub async fn browser_close(app: AppHandle, id: u32) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(move || crate::web_mac::forget(id));
    if let Ok(w) = find(&app, id) {
        let _ = w.close();
    }
}

/// Sayfanın sorusuna yanıt; `value` yoksa vazgeçildi.
#[tauri::command]
pub async fn browser_reply(app: AppHandle, n: u32, value: Option<String>, secret: Option<String>) -> Res<()> {
    #[cfg(target_os = "macos")]
    return app.run_on_main_thread(move || crate::web_mac::reply(n, value.map(|v| (v, secret.unwrap_or_default())))).map_err(e);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, n, value, secret);
        Ok(())
    }
}
/// Sekmede en son geri çevrilen sertifikayı bu oturum için kabul eder.
#[tauri::command]
pub async fn browser_trust(app: AppHandle, id: u32) -> Res<()> {
    #[cfg(target_os = "macos")]
    return app.run_on_main_thread(move || crate::web_mac::trust(id)).map_err(e);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, id);
        Ok(())
    }
}
#[tauri::command(async)]
pub fn browser_external(url: String) -> Res<()> {
    let u = web_url(&url)?;
    let cmd = if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" };
    let ok = std::process::Command::new(cmd).arg(u.as_str()).status().map_err(e)?.success();
    if ok { Ok(()) } else { Err("Tarayıcı açılamadı".into()) }
}
