//! Yapay zekâ araçları için MCP. İki parça:
//! - `vk-terminal mcp`: istemcinin başlattığı süreç; stdin/stdout'ta JSON-RPC konuşur.
//! - açık uygulama: ~/.vk-terminal/mcp.sock dinler; isteği arayüze iletir, yanıtı geri yollar.
//!
//! Ağ portu açılmaz; soket yalnız bu kullanıcının erişebildiği klasördedir.
use crate::pty::{e, Res};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{self, BufRead, BufReader, ErrorKind, Read, Write},
    net::Shutdown,
    os::unix::{fs::PermissionsExt, net::{UnixListener, UnixStream}},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, AtomicU32, Ordering}, Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};

const MAX: u64 = 32 * 1024 * 1024;

/// Uygulamanın özel klasörü (geçmiş ve soket); başka kullanıcılara kapalı.
pub fn dir() -> Res<PathBuf> {
    let d = PathBuf::from(std::env::var("HOME").map_err(e)?).join(".vk-terminal");
    fs::create_dir_all(&d).map_err(e)?;
    fs::set_permissions(&d, fs::Permissions::from_mode(0o700)).map_err(e)?;
    Ok(d)
}

#[derive(Default)]
pub struct Mcp {
    on: Mutex<Option<Arc<AtomicBool>>>,
    waiting: Arc<Waiting>,
}
type Waiting = Mutex<HashMap<u32, UnixStream>>;
static NEXT: AtomicU32 = AtomicU32::new(1);
enum Event {
    Asked(u32, String),
    Gone(u32),
}

#[tauri::command(async)]
pub fn mcp_serve(app: AppHandle, mcp: State<Mcp>, on: bool) -> Res<()> {
    let sock = dir()?.join("mcp.sock");
    let mut cur = mcp.on.lock().unwrap();
    if on && cur.is_none() {
        let stop = listen(&sock, mcp.waiting.clone(), move |x| {
            let _ = match x {
                Event::Asked(id, req) => app.emit_to("main", "mcp", (id, req)),
                Event::Gone(id) => app.emit_to("main", "mcp-gone", id),
            };
        })?;
        *cur = Some(stop);
    } else if !on {
        if let Some(stop) = cur.take() {
            stop.store(true, Ordering::SeqCst);
            let _ = UnixStream::connect(&sock); // accept'i uyandır
            let _ = fs::remove_file(&sock);
        }
        for (_, s) in mcp.waiting.lock().unwrap().drain() {
            let _ = s.shutdown(Shutdown::Both);
        }
    }
    Ok(())
}
fn listen(sock: &Path, waiting: Arc<Waiting>, tell: impl Fn(Event) + Clone + Send + 'static) -> Res<Arc<AtomicBool>> {
    if UnixStream::connect(sock).is_ok() {
        return Err("MCP'yi açık olan başka bir VK Terminal kullanıyor.".into());
    }
    let _ = fs::remove_file(sock);
    let l = UnixListener::bind(sock).map_err(e)?;
    fs::set_permissions(sock, fs::Permissions::from_mode(0o600)).map_err(e)?;
    let stop = Arc::new(AtomicBool::new(false));
    let stopped = stop.clone();
    thread::spawn(move || {
        for s in l.incoming().flatten() {
            if stopped.load(Ordering::SeqCst) {
                break;
            }
            // Numara geliş sırasını verir; arayüz isteği bu sırayla gösterir
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            let (waiting, tell) = (waiting.clone(), tell.clone());
            thread::spawn(move || drop(serve(id, &waiting, s, tell)));
        }
    });
    Ok(stop)
}
fn serve(id: u32, waiting: &Waiting, s: UnixStream, tell: impl Fn(Event)) -> io::Result<()> {
    let mut r = BufReader::new(s.try_clone()?.take(MAX));
    let mut line = String::new();
    r.read_line(&mut line)?;
    if line.trim().is_empty() {
        return Ok(());
    }
    waiting.lock().unwrap().insert(id, s);
    tell(Event::Asked(id, line));
    // İstemci vazgeçer ya da kapanırsa bağlantı biter: bekleyen onay kartı da kalksın.
    let mut rest = [0; 64];
    while matches!(r.read(&mut rest), Ok(n) if n > 0) {}
    if waiting.lock().unwrap().remove(&id).is_some() {
        tell(Event::Gone(id));
    }
    Ok(())
}
#[tauri::command(async)]
pub fn mcp_reply(mcp: State<Mcp>, id: u32, text: String, error: bool) -> Res<()> {
    let s = mcp.waiting.lock().unwrap().remove(&id);
    if let Some(mut s) = s {
        writeln!(s, "{}", json!({ "text": text, "error": error })).map_err(e)?;
        let _ = s.shutdown(Shutdown::Both);
    }
    Ok(())
}
/// İstemcinin ayarına yazılacak program yolu.
#[tauri::command]
pub fn mcp_exe() -> Res<String> {
    std::env::var("APPIMAGE").or_else(|_| std::env::current_exe().map(|p| p.display().to_string())).map_err(e)
}
#[tauri::command]
pub fn to_front(app: AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
#[tauri::command(async)]
pub fn notify(app: AppHandle, title: String, body: String) -> Res<()> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).show().map_err(e)
}
pub fn cleanup(app: &AppHandle) {
    let _ = mcp_serve(app.clone(), app.state::<Mcp>(), false);
}

// ---- komut geçmişi: satır başına bir JSON
static FILE: Mutex<()> = Mutex::new(());
#[tauri::command(async)]
pub fn history_load() -> Res<String> {
    let _g = FILE.lock().unwrap();
    match fs::read(dir()?.join("history.jsonl")) {
        Ok(b) => Ok(String::from_utf8_lossy(&b).into_owned()),
        Err(x) if x.kind() == ErrorKind::NotFound => Ok(String::new()),
        Err(x) => Err(e(x)),
    }
}
/// `replace`: süresi dolanları atarken ya da temizlerken dosyanın tamamını yeniler.
#[tauri::command(async)]
pub fn history_save(text: String, replace: bool) -> Res<()> {
    use std::os::unix::fs::OpenOptionsExt;
    let _g = FILE.lock().unwrap();
    let path = dir()?.join("history.jsonl");
    let tmp = path.with_extension("tmp");
    let mut o = fs::OpenOptions::new();
    o.create(true).mode(0o600);
    if replace {
        o.write(true).truncate(true).open(&tmp).and_then(|mut f| f.write_all(text.as_bytes())).map_err(e)?;
        fs::rename(tmp, path).map_err(e)
    } else {
        o.append(true).open(path).and_then(|mut f| f.write_all(text.as_bytes())).map_err(e)
    }
}

// ---- istemcinin başlattığı köprü
fn tools() -> Value {
    let tab = json!({ "type": "integer", "description": "Tab id from list_tabs. Defaults to the tab the user is looking at." });
    let reason = json!({ "type": "string", "description": "One short sentence for the user: what this does and why. Write it in the user's language." });
    json!([
        { "name": "list_tabs", "description": "List the open terminal tabs: id, host (null = this computer), current folder, shell and whether a command is running.",
          "inputSchema": { "type": "object", "properties": {} }, "annotations": { "readOnlyHint": true } },
        { "name": "run_command", "description": "Run a shell command visibly in a terminal tab. By default the user reviews it first and may edit or reject it. Returns the command that actually ran, its exit code and output. Prefer propose_file_change for editing files. Send one simple command at a time so the user sees a purpose-built review screen (service, package, permission) instead of a raw command.",
          "inputSchema": { "type": "object", "required": ["command", "reason"], "properties": { "command": { "type": "string" }, "reason": reason, "tab": tab } },
          "annotations": { "destructiveHint": true } },
        { "name": "propose_file_change", "description": "Open a file for the user with your changes shown as a diff. The user can accept or reject each change, edit the text, and apply it. Works on remote machines and on files that need sudo. Give either the full new content or a list of exact replacements. Optionally suggest a follow-up command such as restarting the service; the user decides whether it runs.",
          "inputSchema": { "type": "object", "required": ["path", "reason"], "properties": {
              "path": { "type": "string", "description": "Absolute path, or relative to the tab's current folder." },
              "content": { "type": "string", "description": "Full new content of the file." },
              "edits": { "type": "array", "items": { "type": "object", "required": ["old_text", "new_text"], "properties": { "old_text": { "type": "string", "description": "Must occur exactly once." }, "new_text": { "type": "string" } } } },
              "then_command": { "type": "string", "description": "Command to offer after the change is applied, e.g. sudo systemctl restart nginx" },
              "reason": reason, "tab": tab } },
          "annotations": { "destructiveHint": true } },
        { "name": "read_file", "description": "Read a text file through a tab, including files on the remote machine it is connected to. The user approves first by default.",
          "inputSchema": { "type": "object", "required": ["path", "reason"], "properties": { "path": { "type": "string" }, "reason": reason, "tab": tab } }, "annotations": { "readOnlyHint": true } },
        { "name": "read_terminal", "description": "Read the last lines shown in a terminal tab. The user approves first by default.",
          "inputSchema": { "type": "object", "required": ["reason"], "properties": { "lines": { "type": "integer", "default": 100, "maximum": 1000 }, "reason": reason, "tab": tab } }, "annotations": { "readOnlyHint": true } }
    ])
}
fn say(v: Value) {
    let mut o = io::stdout().lock();
    let _ = writeln!(o, "{v}");
    let _ = o.flush();
}
type Calls = Arc<Mutex<HashMap<String, UnixStream>>>;

fn call(conn: io::Result<UnixStream>, id: Value, params: Value, client: String, calls: Calls) {
    let key = id.to_string();
    let fail = |m: &str| say(json!({ "jsonrpc": "2.0", "id": id, "result": { "isError": true, "content": [{ "type": "text", "text": m }] } }));
    let Ok(mut s) = conn else {
        return fail("VK Terminal is not running, or MCP access is turned off. Ask the user to open VK Terminal and turn on MCP access in Settings.");
    };
    let Ok(copy) = s.try_clone() else { return fail("Connection to VK Terminal failed.") };
    calls.lock().unwrap().insert(key.clone(), copy);
    let req = json!({ "tool": params["name"], "args": params["arguments"], "client": client });
    let mut buf = vec![];
    let sent = writeln!(s, "{req}").and_then(|_| s.set_read_timeout(Some(Duration::from_secs(10))));
    let token = &params["_meta"]["progressToken"];
    let mut ticks = 0;
    let mut part = [0; 65536];
    while sent.is_ok() {
        match s.read(&mut part) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&part[..n]),
            // Kullanıcı kararını verirken istemci zaman aşımına düşmesin
            Err(x) if matches!(x.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                ticks += 1;
                if !token.is_null() {
                    say(json!({ "jsonrpc": "2.0", "method": "notifications/progress", "params": { "progressToken": token, "progress": ticks, "message": "Waiting for VK Terminal" } }));
                }
            }
            Err(x) if x.kind() == ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
    // Haritada yoksa istemci iptal etmiştir; iptal edilen isteğe yanıt yazılmaz.
    if calls.lock().unwrap().remove(&key).is_none() {
        return;
    }
    match serde_json::from_slice::<Value>(&buf) {
        Ok(v) => say(json!({ "jsonrpc": "2.0", "id": id, "result": { "isError": v["error"], "content": [{ "type": "text", "text": v["text"] }] } })),
        Err(_) => fail("VK Terminal closed the request: MCP access was turned off or the app quit."),
    }
}

pub fn bridge() {
    let Ok(sock) = dir().map(|d| d.join("mcp.sock")) else { return };
    let calls = Calls::default();
    let mut client = String::from("MCP");
    for line in io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Ok(m) = serde_json::from_str::<Value>(&line) else {
            say(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } }));
            continue;
        };
        let (id, params) = (m["id"].clone(), m["params"].clone());
        let ok = |r: Value| say(json!({ "jsonrpc": "2.0", "id": id, "result": r }));
        match m["method"].as_str().unwrap_or("") {
            "initialize" => {
                if let Some(n) = params["clientInfo"]["title"].as_str().or(params["clientInfo"]["name"].as_str()) {
                    client = n.chars().filter(|c| !c.is_control()).take(40).collect();
                }
                let asked = params["protocolVersion"].as_str().unwrap_or("");
                let v = if ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"].contains(&asked) { asked } else { "2025-06-18" };
                ok(json!({ "protocolVersion": v, "capabilities": { "tools": {} }, "serverInfo": { "name": "vk-terminal", "title": "VK Terminal", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": "VK Terminal is the user's own terminal app. Requests open on the user's screen and usually wait for their approval, so a call can take minutes. A rejection is the user's decision: do not retry it another way." }))
            }
            "ping" => ok(json!({})),
            "tools/list" => ok(json!({ "tools": tools() })),
            "tools/call" => {
                // Bağlantı burada kurulur ki art arda gelen istekler sırasını korusun
                let (conn, client, calls) = (UnixStream::connect(&sock), client.clone(), calls.clone());
                thread::spawn(move || call(conn, id, params, client, calls));
            }
            "notifications/cancelled" => {
                if let Some(s) = calls.lock().unwrap().remove(&params["requestId"].to_string()) {
                    let _ = s.shutdown(Shutdown::Both);
                }
            }
            _ if id.is_null() => {}
            _ => say(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Method not found" } })),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    #[test]
    fn soket_istek_yanit_ve_iptal() {
        let sock = std::env::temp_dir().join(format!("vkm-{}", std::process::id()));
        let waiting = Arc::<Waiting>::default();
        let (tx, rx) = channel();
        let _stop = listen(&sock, waiting.clone(), move |x| drop(tx.send(x))).unwrap();
        assert_eq!(fs::metadata(&sock).unwrap().permissions().mode() & 0o777, 0o600);
        assert!(listen(&sock, waiting.clone(), |_| {}).is_err());
        assert!(rx.try_recv().is_err());
        let wait = || rx.recv_timeout(Duration::from_secs(5)).unwrap();

        let mut c = UnixStream::connect(&sock).unwrap();
        writeln!(c, "{{\"tool\":\"list_tabs\"}}").unwrap();
        let Event::Asked(id, req) = wait() else { panic!() };
        assert!(req.contains("list_tabs"));
        let mut s = waiting.lock().unwrap().remove(&id).unwrap();
        s.write_all(b"tamam").unwrap();
        s.shutdown(Shutdown::Both).unwrap();
        let mut got = String::new();
        c.read_to_string(&mut got).unwrap();
        assert_eq!(got, "tamam");

        let mut c = UnixStream::connect(&sock).unwrap();
        writeln!(c, "{{}}").unwrap();
        let Event::Asked(id, _) = wait() else { panic!() };
        drop(c);
        assert!(matches!(wait(), Event::Gone(x) if x == id));
        let _ = fs::remove_file(&sock);
    }
}
