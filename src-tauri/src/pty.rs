//! Sekmelerin arkasındaki kabuklar: yerel ya da SSH.
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Condvar, Mutex,
    },
    thread,
};

pub type Res<T> = Result<T, String>;
pub fn e(x: impl std::fmt::Display) -> String {
    x.to_string()
}

const ZSHENV: &str = include_str!("../shell/zshenv");
const ZSH: &str = include_str!("../shell/vk.zsh");
const BASH: &str = include_str!("../shell/vk.bash");
const FISH: &str = include_str!("../shell/vk.fish");
const SH: &str = include_str!("../shell/vk.sh");
const BOOTSTRAP: &str = include_str!("../shell/bootstrap.sh");
/// Kabuktaki `_vk_run` widget'ına bağlı tuş dizisi.
const RUN_KEY: &[u8] = b"\x1b[9977~";
/// Arayüz bu kadar baytı işleyemeden biriktirdiyse okumayı durdururuz.
const HIGH_WATER: usize = 256 * 1024;

#[derive(Clone, serde::Deserialize)]
pub struct Remote {
    pub host: String,
    pub port: Option<u16>,
}

/// Uzak tarafa, terminaldeki oturumun açtığı ssh bağlantısı üzerinden ulaşır.
#[derive(Clone)]
pub struct Link {
    pub remote: Remote,
    pub socket: PathBuf,
    /// Doğru olunca süren kopyalama kesilir.
    pub stop: Option<Arc<AtomicBool>>,
}

impl Link {
    pub fn options(&self) -> Vec<String> {
        // ProxyCommand=false: ana bağlantı koptuysa sessizce yenisini kurmaya çalışma.
        ["ControlMaster=no", "BatchMode=yes", "ProxyCommand=false"]
            .iter()
            .map(|s| s.to_string())
            .chain([format!("ControlPath={}", self.socket.display())])
            .flat_map(|o| ["-o".to_string(), o])
            .collect()
    }
    pub fn command(&self, script: &str) -> Command {
        let mut c = Command::new("ssh");
        c.args(self.options()).arg("-T").arg("--").arg(&self.remote.host).arg(wrap(script));
        c
    }
    /// `done` gibi, ama `stop` ile kesilebilir.
    fn done(&self, mut c: Command) -> Res<()> {
        let Some(stop) = &self.stop else { return done(c) };
        let mut p = c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(e)?;
        let mut err = p.stderr.take().unwrap();
        let why = thread::spawn(move || {
            let mut b = vec![];
            let _ = err.read_to_end(&mut b);
            String::from_utf8_lossy(&b).into_owned()
        });
        loop {
            if let Some(s) = p.try_wait().map_err(e)? {
                return if s.success() { Ok(()) } else { Err(why.join().unwrap_or_default()) };
            }
            if stop.load(Ordering::Relaxed) {
                let _ = p.kill();
                let _ = p.wait();
                return Err("Aktarım yarıda kaldı".into());
            }
            thread::sleep(std::time::Duration::from_millis(30));
        }
    }
    /// Dosyaları açık bağlantının üzerinden taşır.
    pub fn copy(&self, upload: bool, paths: &[String], dest: &str) -> Res<()> {
        if paths.iter().map(String::as_str).chain([dest]).any(|s| !s.starts_with('/')) {
            return Err("Tam yol gerekli".into());
        }
        // IPv6 adresi scp'de köşeli parantez ister.
        let (user, host) = self.remote.host.rsplit_once('@').map_or((String::new(), &*self.remote.host), |(u, h)| (format!("{u}@"), h));
        let host = if host.contains(':') { format!("{user}[{host}]") } else { format!("{user}{host}") };
        let run = |flag: &[&str], old: bool| {
            let far = |s: &str| format!("{host}:{}", if old { escape(s) } else { s.into() });
            let mut c = Command::new("scp");
            c.args(self.options()).args(flag).args(["-r", "-q", "--"]);
            c.args(paths.iter().map(|s| if upload { s.clone() } else { far(s) }));
            c.arg(if upload { far(dest) } else { dest.into() });
            self.done(c)
        };
        // Önce SFTP. 8.7'den eski scp bu seçeneği tanımaz; bazı sunucularda da SFTP yoktur.
        // İkisinde de eski yol kalır: orada uzak yolu karşıdaki kabuk açar.
        run(&["-s"], false).or_else(|x| {
            let l = x.to_lowercase();
            if l.contains("unknown option") || l.contains("illegal option") {
                run(&[], true)
            } else if l.contains("subsystem request failed") || l.contains("sftp-server") || l.trim().ends_with("scp: connection closed") {
                run(&["-O"], true).or_else(|x| if x.contains("not found") { self.tar(upload, paths, dest) } else { Err(x) })
            } else {
                Err(x)
            }
        })
    }
    /// SFTP'si de scp'si de olmayan yalın sunucular için.
    fn tar(&self, upload: bool, paths: &[String], dest: &str) -> Res<()> {
        let parts = || paths.iter().map(|p| split(p));
        if upload {
            let mut c = Command::new("tar");
            // macOS'un "._" dosyaları karşıya gitmesin
            c.env("COPYFILE_DISABLE", "1").args(["-cf", "-"]);
            for (d, n) in parts() {
                c.args(["-C", d, &format!("./{n}")]);
            }
            return flow(c, self.command(&format!("cd {} && tar -xof -", quote(dest))));
        }
        // Sunucunun yolladığı arşiv önce ayrı bir klasöre açılır, yalnız istenen adlar alınır.
        let tmp = std::env::temp_dir().join(format!("vk-{}", token()?));
        fs::DirBuilder::new().mode(0o700).create(&tmp).map_err(e)?;
        let list: String = parts().map(|(d, n)| format!(" -C {} {}", quote(d), quote(&format!("./{n}")))).collect();
        let r = (|| {
            let mut b = Command::new("tar");
            b.arg("-C").arg(&tmp).args(["-xof", "-"]);
            flow(self.command(&format!("tar -cf -{list}")), b)?;
            let mut c = Command::new("cp");
            c.arg("-Rf").args(parts().map(|(_, n)| tmp.join(n))).arg(dest);
            done(c)
        })();
        let _ = fs::remove_dir_all(&tmp);
        r
    }
    /// Dosyaları bu makineden başka bir uzak makineye akıtır; bu bilgisayarın diskine yazılmaz.
    /// İki sunucunun birbirini tanıması gerekmez.
    pub fn relay(&self, to: &Link, paths: &[String], dest: &str) -> Res<()> {
        if paths.iter().map(String::as_str).chain([dest]).any(|s| !s.starts_with('/')) {
            return Err("Tam yol gerekli".into());
        }
        if paths.iter().any(|p| matches!(split(p).1, "" | "." | "..")) {
            return Err("Kök klasör kopyalanamaz".into());
        }
        let list: String = paths.iter().map(|p| split(p)).map(|(d, n)| format!(" -C {} {}", quote(d), quote(&format!("./{n}")))).collect();
        // GNU tar, okurken değişen dosyada (günlükler) 1 döndürür; bu hata sayılmaz.
        let from = format!(
            "command -v tar >/dev/null || {{ echo tar-yok >&2; exit 1; }}; export COPYFILE_DISABLE=1; tar -cf -{list}; r=$?; [ $r != 1 ] || ! tar --version 2>/dev/null | grep -q GNU || r=0; exit $r"
        );
        // Gelen arşiv ayrı bir klasöre açılır, yalnız istenen adlar yerine konur; yarıda kesilirse hedef bozulmaz.
        let names: String = paths.iter().map(|p| format!(" {}", quote(split(p).1))).collect();
        let into = format!(
            "cd {} || exit 1; t=$(mktemp -d ./.vk-XXXXXX) || exit 1; trap 'rm -rf \"$t\"' EXIT; trap 'exit 1' HUP INT TERM; \
             tar -C \"$t\" -xof - || exit 1; for n in{names}; do if [ -e \"./$n\" ]; then cp -RPf \"$t/$n\" ./ || exit 1; else mv \"$t/$n\" \"./$n\" || exit 1; fi; done",
            quote(dest)
        );
        // Hedef önceden yoklanır: akış başladıktan sonra vazgeçmek gönderen bağlantıda takılı bir kanal bırakır.
        let ready = format!("cd {} && {{ [ -w . ] || {{ echo 'Permission denied' >&2; exit 1; }}; }} && {{ command -v tar >/dev/null || {{ echo tar-yok >&2; exit 1; }}; }}", quote(dest));
        done(to.command(&ready)).and_then(|_| flow(self.command(&from), to.command(&into))).or_else(|x| {
            if !x.contains("tar-yok") {
                return Err(x);
            }
            // tar'ı olmayan makine: bu bilgisayarın üstünden, iki adımda
            let tmp = std::env::temp_dir().join(format!("vk-{}", token()?));
            fs::DirBuilder::new().mode(0o700).create(&tmp).map_err(e)?;
            let r = self.copy(false, paths, &tmp.to_string_lossy()).and_then(|_| {
                let got: Vec<String> = paths.iter().map(|p| tmp.join(split(p).1).to_string_lossy().into_owned()).collect();
                to.copy(true, &got, dest)
            });
            let _ = fs::remove_dir_all(&tmp);
            r
        })
    }
    /// Uzak makinenin localhost'undaki portu buraya taşır.
    pub fn forward(&self, port: u16) -> Res<u16> {
        self.tunnel("-L", |local| format!("127.0.0.1:{local}:localhost:{port}"))
    }
    /// Uzak makinenin ağına çıkan SOCKS5 vekili; adları da uzak makine çözer.
    pub fn socks(&self) -> Res<u16> {
        self.tunnel("-D", |local| format!("127.0.0.1:{local}"))
    }
    fn tunnel(&self, kind: &str, spec: impl Fn(u16) -> String) -> Res<u16> {
        let local = std::net::TcpListener::bind("127.0.0.1:0").and_then(|s| s.local_addr()).map_err(e)?.port();
        let mut c = Command::new("ssh");
        c.args(self.options()).args(["-O", "forward", kind, &spec(local), "--", &self.remote.host]);
        done(c).map(|_| local)
    }
}

#[derive(Default)]
struct Flow {
    pending: Mutex<(usize, bool)>,
    cv: Condvar,
}

pub struct Pty {
    master: Mutex<Box<dyn MasterPty + Send>>,
    input: mpsc::Sender<Vec<u8>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    flow: Arc<Flow>,
    pid: u32,
    dir: PathBuf,
    token: String,
    pub link: Option<Link>,
}

impl Drop for Pty {
    fn drop(&mut self) {
        self.flow.pending.lock().unwrap().1 = true;
        self.flow.cv.notify_all();
        let _ = self.killer.get_mut().unwrap().kill();
        let _ = fs::remove_dir_all(&self.dir);
    }
}

#[derive(Default)]
pub struct Ptys(pub Mutex<HashMap<u32, Arc<Pty>>>);
impl Ptys {
    pub fn get(&self, id: u32) -> Res<Arc<Pty>> {
        self.0.lock().unwrap().get(&id).cloned().ok_or_else(|| "Oturum kapalı".into())
    }
}

#[derive(serde::Deserialize)]
pub struct Open {
    pub shell: Option<String>,
    pub cwd: Option<String>,
    pub cols: u16,
    pub rows: u16,
    pub remote: Option<Remote>,
}

pub fn token() -> Res<String> {
    let mut b = [0u8; 12];
    fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).map_err(e)?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

fn b64(data: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    data.chunks(3)
        .flat_map(|c| {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            (0..4).map(move |i| if i <= c.len() { A[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' })
        })
        .collect()
}

fn quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}
/// Tırnak yerine ters bölü: scp inen dosyanın adını istenen yolla karşılaştırır, tırnağı anlamaz.
fn escape(path: &str) -> String {
    path.chars().flat_map(|c| (c.is_ascii() && !c.is_ascii_alphanumeric() && !"/._-".contains(c)).then_some('\\').into_iter().chain([c])).collect()
}

/// Betiği uzak kabuk ne olursa olsun (fish, csh...) bozulmadan `sh`'ye ulaştırır.
/// stdin betiğe kalır.
fn wrap(script: &str) -> String {
    let b = b64(script.as_bytes());
    format!("sh -c 'eval \"$(echo {b} | base64 -d 2>/dev/null || echo {b} | base64 -D)\"'")
}

pub fn default_shell() -> String {
    std::env::var("SHELL").ok().filter(|s| Path::new(s).exists()).unwrap_or_else(|| {
        ["/bin/zsh", "/bin/bash"].iter().find(|s| Path::new(s).exists()).unwrap_or(&"/bin/sh").to_string()
    })
}

fn valid_host(h: &str) -> bool {
    !h.is_empty() && !h.starts_with('-') && !h.chars().any(|c| c.is_whitespace() || c.is_control())
}

pub fn open(o: Open, data: impl Fn(Vec<u8>) + Send + 'static, exit: impl FnOnce(u32) + Send + 'static) -> Res<Pty> {
    let token = token()?;
    // Kısa yol şart: unix soket yolları macOS'ta 104 bayt.
    let dir = PathBuf::from(format!("/tmp/vk-{token}"));
    fs::DirBuilder::new().mode(0o700).create(&dir).map_err(e)?;
    let mut link = None;

    let mut cmd = if let Some(r) = o.remote {
        if !valid_host(&r.host) {
            return Err("Geçersiz sunucu adresi".into());
        }
        let l = Link { socket: dir.join("s"), remote: r, stop: None };
        let boot = BOOTSTRAP
            .replace("@TOKEN@", &token)
            .replace("@ZSHENV@", ZSHENV)
            .replace("@ZSH@", ZSH)
            .replace("@BASH@", BASH)
            .replace("@FISH@", FISH)
            .replace("@SH@", SH);
        let mut c = CommandBuilder::new("ssh");
        c.args(["-t", "-o", "ControlMaster=yes", "-o", "ControlPersist=no", "-o", "ServerAliveInterval=15"]);
        c.args(["-o", &format!("ControlPath={}", l.socket.display())]);
        if let Some(p) = l.remote.port {
            c.args(["-p", &p.to_string()]);
        }
        c.args(["--", &l.remote.host, &wrap(&boot)]);
        link = Some(l);
        c
    } else {
        let shell = o.shell.filter(|s| Path::new(s).is_file()).unwrap_or_else(default_shell);
        for (name, body) in [(".zshenv", ZSHENV), ("vk.zsh", ZSH), ("vk.bash", BASH), ("vk.fish", FISH), ("vk.sh", SH)] {
            fs::write(dir.join(name), body).map_err(e)?;
        }
        let mut c = CommandBuilder::new(&shell);
        // macOS'ta terminaller login kabuk açar, Linux'ta açmaz.
        let login = cfg!(target_os = "macos");
        match Path::new(&shell).file_name().and_then(|s| s.to_str()).unwrap_or("") {
            "zsh" => {
                if let Ok(z) = std::env::var("ZDOTDIR") {
                    c.env("VK_ZDOTDIR", z);
                }
                c.env("ZDOTDIR", &dir);
                c.env("VK_DIR", &dir);
                if login {
                    c.arg("-l");
                }
            }
            "bash" => {
                c.env("VK_DIR", &dir);
                if login {
                    c.env("VK_LOGIN", "1");
                }
                c.args(["--init-file", &dir.join("vk.bash").to_string_lossy(), "-i"]);
            }
            "fish" => {
                c.env("VK_DIR", &dir);
                if login {
                    c.arg("-l");
                }
                c.args(["-C", &format!("source {}/vk.fish", dir.display())]);
            }
            name => {
                if matches!(name, "sh" | "dash" | "ash" | "ksh") {
                    if let Ok(v) = std::env::var("ENV") {
                        c.env("VK_ENV", v);
                    }
                    c.env("ENV", dir.join("vk.sh"));
                }
                if login {
                    c.arg("-l");
                }
            }
        }
        c
    };
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "vk-terminal");
    for k in ["TERM_PROGRAM_VERSION", "TERM_SESSION_ID", "NO_COLOR"] {
        cmd.env_remove(k);
    }
    // Finder'dan açılan uygulamalarda LANG boştur; UTF-8 olmadan Türkçe karakterler bozulur.
    if ["LC_ALL", "LC_CTYPE", "LANG"].iter().all(|k| std::env::var(k).map_or(true, |v| v.is_empty())) {
        cmd.env("LANG", if cfg!(target_os = "macos") { "en_US.UTF-8" } else { "C.UTF-8" });
    }
    let home = std::env::var("HOME").unwrap_or_else(|_| "/".into());
    cmd.cwd(o.cwd.filter(|c| link.is_none() && Path::new(c).is_dir()).unwrap_or(home));

    let pair = native_pty_system()
        .openpty(PtySize { rows: o.rows.max(2), cols: o.cols.max(2), pixel_width: 0, pixel_height: 0 })
        .map_err(e)?;
    let mut child = pair.slave.spawn_command(cmd).map_err(e)?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(e)?;
    let mut writer = pair.master.take_writer().map_err(e)?;
    let flow = Arc::new(Flow::default());

    let f = flow.clone();
    thread::spawn(move || {
        let mut buf = vec![0u8; 64 * 1024];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            let mut p = f.pending.lock().unwrap();
            while p.0 > HIGH_WATER && !p.1 {
                p = f.cv.wait(p).unwrap();
            }
            if p.1 {
                break;
            }
            p.0 += n;
            drop(p);
            data(buf[..n].to_vec());
        }
    });
    let (input, rx) = mpsc::channel::<Vec<u8>>();
    // Yazma ayrı iş parçacığında: karşı taraf okumazsa arayüz donmaz, tuş sırası da korunur.
    thread::spawn(move || {
        for b in rx {
            if writer.write_all(&b).and_then(|_| writer.flush()).is_err() {
                break;
            }
        }
    });
    let pid = child.process_id().unwrap_or(0);
    let killer = Mutex::new(child.clone_killer());
    thread::spawn(move || {
        let code = child.wait().map(|s| s.exit_code()).unwrap_or(1);
        // Son çıktının ekrana ulaşması için okuyucuya kısa bir pay.
        thread::sleep(std::time::Duration::from_millis(80));
        exit(code)
    });
    Ok(Pty { master: Mutex::new(pair.master), input, killer, flow, pid, dir, token, link })
}

impl Pty {
    pub fn write(&self, b: Vec<u8>) -> Res<()> {
        self.input.send(b).map_err(e)
    }
    pub fn resize(&self, cols: u16, rows: u16) -> Res<()> {
        let size = PtySize { rows: rows.max(2), cols: cols.max(2), pixel_width: 0, pixel_height: 0 };
        self.master.lock().unwrap().resize(size).map_err(e)
    }
    pub fn ack(&self, n: usize) {
        let mut p = self.flow.pending.lock().unwrap();
        p.0 = p.0.saturating_sub(n);
        self.flow.cv.notify_all();
    }
    /// Kabuğun kendisi mi ön planda, yoksa çalıştırdığı bir program mı?
    pub fn idle(&self) -> bool {
        self.master.lock().unwrap().process_group_leader().is_some_and(|p| p as u32 == self.pid)
    }
    pub fn cwd(&self) -> Option<String> {
        process_cwd(self.pid)
    }

    /// Komutu kabukta, kullanıcı yazmış gibi çalıştırır.
    pub fn run(&self, cmd: &str, widget: bool) -> Res<()> {
        if self.link.is_none() && !self.idle() {
            return Err("mesgul".into());
        }
        if !widget {
            // Doğrudan yazılan metindeki kontrol karakterleri tuş vuruşu sayılırdı.
            if cmd.chars().any(char::is_control) {
                return Err("Ad, bu kabuğa güvenle yazılamayan karakterler içeriyor".into());
            }
            return self.write(format!("\x05\x15{cmd}\r").into_bytes());
        }
        if self.link.is_some() {
            let script = format!("umask 077; cat > /tmp/vkr-{}/cmd", self.token);
            let r = self.exec(&script, Some(cmd.as_bytes()))?;
            if r.code != 0 {
                return Err(r.stderr);
            }
        } else {
            let mut f = fs::OpenOptions::new()
                .write(true).create(true).truncate(true).mode(0o600)
                .open(self.dir.join("cmd")).map_err(e)?;
            f.write_all(cmd.as_bytes()).map_err(e)?;
        }
        self.write(RUN_KEY.to_vec())
    }

    pub fn command(&self, script: &str) -> Command {
        match &self.link {
            Some(l) => l.command(script),
            None => {
                let mut c = Command::new("/bin/sh");
                c.args(["-c", script]);
                c
            }
        }
    }
    pub fn exec(&self, script: &str, stdin: Option<&[u8]>) -> Res<Output> {
        let o = pipe(self.command(script), stdin)?;
        Ok(Output {
            code: o.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&o.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&o.stderr).into_owned(),
        })
    }
}

#[derive(serde::Serialize)]
pub struct Output {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

pub fn pipe(mut c: Command, stdin: Option<&[u8]>) -> Res<std::process::Output> {
    c.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() });
    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(e)?;
    let input = child.stdin.take();
    thread::scope(|s| {
        if let (Some(mut w), Some(b)) = (input, stdin) {
            s.spawn(move || {
                let _ = w.write_all(b);
            });
        }
        child.wait_with_output().map_err(e)
    })
}

pub fn done(c: Command) -> Res<()> {
    let o = pipe(c, None)?;
    if o.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&o.stderr).into_owned()) }
}

/// Klasör ve ad
fn split(p: &str) -> (&str, &str) {
    p.trim_end_matches('/').rsplit_once('/').map_or(("/", "."), |(d, n)| (if d.is_empty() { "/" } else { d }, n))
}
/// `from | to`; ikisi de başarılı olmalı.
fn flow(mut from: Command, mut to: Command) -> Res<()> {
    let mut a = from.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(e)?;
    let b = to.stdin(a.stdout.take().unwrap()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn();
    let b = match b {
        Ok(b) => b,
        Err(x) => {
            let _ = a.kill();
            let _ = a.wait();
            return Err(e(x));
        }
    };
    // Yazanın hata çıktısı dolup akışı kilitlemesin diye ikisi birlikte okunur.
    let mut err = a.stderr.take().unwrap();
    let why = Arc::new(Mutex::new(vec![]));
    let w = why.clone();
    let read = thread::spawn(move || {
        let mut v = [0; 4096];
        while let Ok(n @ 1..) = err.read(&mut v) {
            w.lock().unwrap().extend(&v[..n]);
        }
    });
    let b = b.wait_with_output();
    // Okuyan erken vazgeçtiyse yazan ssh borunun koptuğunu fark etmeyip asılı kalabilir: kısa süre beklenir, sonra kesilir.
    let good = b.as_ref().is_ok_and(|b| b.status.success());
    let t = std::time::Instant::now();
    let wrote = loop {
        match a.try_wait() {
            Ok(Some(s)) => break s.success(),
            Ok(None) if good || t.elapsed().as_secs() < 2 => thread::sleep(std::time::Duration::from_millis(20)),
            _ => {
                let _ = a.kill();
                let _ = a.wait();
                break false;
            }
        }
    };
    if good && wrote {
        return Ok(());
    }
    // Asıl neden çoğunlukla yazandadır; okuyan yalnız arşivin yarım geldiğini görür.
    // Ana ssh bağlantısı borunun ucunu açık tutabilir; sonuna kadar beklenmez.
    let t = std::time::Instant::now();
    while !read.is_finished() && t.elapsed().as_millis() < 300 {
        thread::sleep(std::time::Duration::from_millis(10));
    }
    let why = String::from_utf8_lossy(&why.lock().unwrap()).into_owned();
    Err(why + &String::from_utf8_lossy(&b.map_err(e)?.stderr))
}

#[cfg(target_os = "linux")]
fn process_cwd(pid: u32) -> Option<String> {
    fs::read_link(format!("/proc/{pid}/cwd")).ok()?.into_os_string().into_string().ok()
}
#[cfg(target_os = "macos")]
fn process_cwd(pid: u32) -> Option<String> {
    use std::{ffi::CStr, mem};
    unsafe {
        let mut i: libc::proc_vnodepathinfo = mem::zeroed();
        let n = mem::size_of_val(&i) as i32;
        let got = libc::proc_pidinfo(pid as i32, libc::PROC_PIDVNODEPATHINFO, 0, &mut i as *mut _ as *mut _, n);
        if got != n {
            return None;
        }
        CStr::from_ptr(i.pvi_cdir.vip_path.as_ptr() as *const _).to_str().ok().map(String::from)
    }
}
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn process_cwd(_: u32) -> Option<String> {
    None
}

#[cfg(test)]
mod tests;
