//! Linux'ta uygulamadan dosya yöneticisine ve öbür uygulamalara sürükleme (X11 ve Wayland).
//! Yerel dosya olduğu gibi verilir. Uzak dosya için iki yol var:
//! - KDE: Dolphin bırakılan klasörü D-Bus'tan söyler (Ark'ın kullandığı yol), dosya doğrudan oraya iner.
//! - Öbürleri: dosya önbelleğe iner, inince oradan verilir. Karşı taraf bekleyemeyecek kadar uzun
//!   sürerse dosya kaybolmaz, İndirilenler klasörüne konur.
use crate::pty::{done, e, token, Link, Res};
use gtk::{gdk, gio, glib, prelude::*};
use std::{
    cell::{Cell, RefCell},
    fs,
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::Command,
    rc::Rc,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, Webview};

#[derive(serde::Deserialize)]
pub struct Item {
    path: String,
    dir: bool,
}
/// GTK 3 dosya yöneticileri veriyi 30 saniye bekler; ondan önce yanıt verilmeli.
const WAIT: Duration = Duration::from_secs(25);
const ARK: &str = "org.kde.ark.DndExtract";
const ARK_XML: &str = "<node><interface name='org.kde.ark.DndExtract'><method name='extractSelectedFilesTo'><arg type='s' name='dest' direction='in'/></method></interface></node>";

/// Arka plandaki indirmenin sonucu; sürerken boş
type Job = Arc<Mutex<Option<Res<()>>>>;
struct Drag {
    app: AppHandle,
    link: Option<Link>,
    paths: Vec<String>,
    /// Uzak dosyaların önbellekte ineceği klasör
    dir: PathBuf,
    ark: Option<Ark>,
    /// Arka plandaki indirme: yok, sürüyor, bitti
    job: RefCell<Option<Job>>,
    stop: Arc<AtomicBool>,
    /// Adlar verildi mi, bırakıldı mı, inmiş dosya karşıya ulaştı mı?
    named: Cell<bool>,
    dropped: Cell<bool>,
    given: Cell<bool>,
    over: Cell<bool>,
}
struct Ark {
    bus: gio::DBusConnection,
    path: String,
    id: RefCell<Option<gio::RegistrationId>>,
}
impl Ark {
    fn close(&self) {
        if let Some(id) = self.id.take() {
            let _ = self.bus.unregister_object(id);
        }
    }
}

thread_local! {
    static NOW: RefCell<Option<Rc<Drag>>> = const { RefCell::new(None) };
    static WIRED: Cell<bool> = const { Cell::new(false) };
    /// Sürükleme şu an kendi penceremizin üstünde mi?
    static HOME: Cell<bool> = const { Cell::new(false) };
}

fn name(path: &str) -> &str {
    path.trim_end_matches('/').rsplit('/').next().unwrap_or(path)
}
fn tell(app: &AppHandle, what: &str, host: &str, why: String) {
    let _ = app.emit_to("main", "drag-file", (what, host, why));
}
fn uris(paths: impl Iterator<Item = PathBuf>) -> Vec<String> {
    paths.filter_map(|p| glib::filename_to_uri(p, None).ok()).map(String::from).collect()
}

impl Drag {
    /// Uzak dosyaları önbelleğe indirmeye başlar; ikinci çağrı aynı işi verir.
    fn fetch(&self, link: &Link) -> Job {
        self.job
            .borrow_mut()
            .get_or_insert_with(|| {
                let job = Job::default();
                let (j, dir, paths) = (job.clone(), self.dir.clone(), self.paths.clone());
                let link = Link { stop: Some(self.stop.clone()), ..link.clone() };
                thread::spawn(move || {
                    // Yarım dosya hiçbir an verilen yolda görünmesin: yanda iner, bitince adını alır.
                    let part = dir.with_extension("yarim");
                    let r = fs::DirBuilder::new().recursive(true).mode(0o700).create(&part).map_err(e)
                        .and_then(|_| link.copy(false, &paths, &part.to_string_lossy()))
                        .and_then(|_| fs::rename(&part, &dir).map_err(e));
                    if r.is_err() {
                        let _ = fs::remove_dir_all(&part);
                    }
                    *j.lock().unwrap() = Some(r);
                });
                job
            })
            .clone()
    }
    fn ready(&self) -> bool {
        self.job.borrow().as_ref().is_some_and(|j| matches!(*j.lock().unwrap(), Some(Ok(()))))
    }
    /// Kullanıcı düğmeyi bıraktı, karşı taraf da kabul etti.
    fn released(&self) {
        self.dropped.set(true);
        if let (Some(link), None) = (&self.link, &self.ark) {
            tell(&self.app, "start", &link.remote.host, String::new());
            self.fetch(link);
            self.given.set(self.named.get() && self.ready());
        }
    }
    /// Karşı taraf veriyi istedi.
    fn give(self: &Rc<Self>, data: &gtk::SelectionData) {
        let set = |list: Vec<String>| data.set_uris(&list.iter().map(String::as_str).collect::<Vec<_>>());
        let Some(link) = &self.link else {
            set(uris(self.paths.iter().map(PathBuf::from)));
            return;
        };
        if let Some(a) = &self.ark {
            match data.target().name().as_str() {
                "application/x-kde-ark-dndextract-service" => data.set(&data.target(), 8, a.bus.unique_name().unwrap_or_default().as_bytes()),
                "application/x-kde-ark-dndextract-path" => data.set(&data.target(), 8, a.path.as_bytes()),
                _ => {}
            }
            return;
        }
        // Kendi penceremizin üstündeyken indirme başlamasın; arayüz neyin sürüklendiğini zaten biliyor.
        let own = gtk::current_event().is_some_and(|e| {
            matches!(e.event_type(), gdk::EventType::DragEnter | gdk::EventType::DragLeave | gdk::EventType::DragMotion | gdk::EventType::DropStart)
        });
        if own || HOME.get() {
            set(uris(self.paths.iter().map(PathBuf::from)));
            return;
        }
        // Dosya yöneticileri adları daha üstünde gezinirken ister ve almadan bırakmayı kabul etmez. Orada
        // beklenmez: yol bellidir, dosya inince orada belirir. Beklemek bırakma anına kalır.
        // Bu sırada pencere donmasın diye ana döngü içeriden sürdürülür.
        let job = self.fetch(link);
        let tick = glib::timeout_add_local(Duration::from_millis(50), || glib::ControlFlow::Continue);
        let t = Instant::now();
        while self.dropped.get() && job.lock().unwrap().is_none() && t.elapsed() < WAIT && !self.over.get() {
            gtk::main_iteration_do(true);
        }
        tick.remove();
        if self.over.get() || (self.dropped.get() && !self.ready()) {
            return;
        }
        self.named.set(true);
        self.given.set(self.dropped.get());
        set(uris(self.paths.iter().map(|p| self.dir.join(name(p)))));
    }
    fn end(self: &Rc<Self>) {
        self.over.set(true);
        let _ = self.app.emit_to("main", "drag-end", ());
        if let Some(a) = &self.ark {
            // Dolphin çağrıyı bırakma anında yapar; geciken çağrıya kısa bir pay.
            if !self.dropped.get() {
                a.close();
            } else {
                let me = self.clone();
                glib::timeout_add_local_once(Duration::from_secs(10), move || me.ark.iter().for_each(Ark::close));
            }
        }
        let Some(job) = self.job.borrow().clone() else { return };
        let (dropped, given) = (self.dropped.get(), self.given.get());
        self.stop.store(!dropped, Ordering::Relaxed);
        let (dir, app, host) = (self.dir.clone(), self.app.clone(), self.link.as_ref().map(|l| l.remote.host.clone()).unwrap_or_default());
        thread::spawn(move || {
            while job.lock().unwrap().is_none() {
                thread::sleep(Duration::from_millis(100));
            }
            let r = job.lock().unwrap().take().unwrap();
            match r {
                _ if !dropped => {}
                Err(x) => tell(&app, "bad", &host, x),
                // Karşı taraf hâlâ kopyalıyor olabilir; uygulama kapanınca silinir.
                Ok(()) if given => return tell(&app, "ok", &host, String::new()),
                Ok(()) => match keep(&app, &dir) {
                    Ok(()) => tell(&app, "late", &host, String::new()),
                    Err(x) => return tell(&app, "bad", &host, x),
                },
            }
            let _ = fs::remove_dir_all(&dir);
        });
    }
}

/// Önbelleğe inenleri İndirilenler'e taşır; aynı adlı dosyaya dokunmaz.
fn keep(app: &AppHandle, dir: &Path) -> Res<()> {
    let to = PathBuf::from(crate::downloads(app.clone())?);
    for x in fs::read_dir(dir).map_err(e)? {
        let x = x.map_err(e)?;
        let p = free(&to, &x.file_name().to_string_lossy());
        if fs::rename(x.path(), &p).is_err() {
            let mut c = Command::new("cp");
            c.args(["-RP", "--"]).arg(x.path()).arg(&p);
            done(c)?;
        }
    }
    Ok(())
}
fn free(dir: &Path, name: &str) -> PathBuf {
    let (a, b) = match name.rfind('.') {
        Some(i) if i > 0 => name.split_at(i),
        _ => (name, ""),
    };
    let mut p = dir.join(name);
    let mut n = 2;
    while p.symlink_metadata().is_ok() {
        p = dir.join(format!("{a} ({n}){b}"));
        n += 1;
    }
    p
}

fn root(app: &AppHandle) -> Res<PathBuf> {
    app.path().app_cache_dir().map(|d| d.join("drag")).map_err(e)
}
/// Artık çalışmayan pencerelerden kalan önbelleği siler. `me`: bu uygulamanınkini de.
pub fn sweep(app: &AppHandle, me: bool) {
    let Ok(d) = root(app).and_then(|d| fs::read_dir(d).map_err(e)) else { return };
    for x in d.flatten() {
        let pid = x.file_name().to_string_lossy().parse::<u32>().unwrap_or(0);
        if if pid == std::process::id() { me } else { !Path::new(&format!("/proc/{pid}")).exists() } {
            let _ = fs::remove_dir_all(x.path());
        }
    }
}

/// Bırakılan yer: Dolphin düz yol ya da file:// adresi verir.
fn dest(s: &str) -> Option<String> {
    let p = if s.starts_with("file:") { glib::filename_from_uri(s).ok()?.0.to_str()?.to_string() } else { s.to_string() };
    Path::new(&p).is_dir().then_some(p).filter(|p| p.starts_with('/'))
}
fn ark(app: &AppHandle, link: &Link, paths: &[String]) -> Res<Ark> {
    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).map_err(e)?;
    let path = format!("/DndExtract/{}", token()?);
    let node = gio::DBusNodeInfo::for_xml(ARK_XML).map_err(e)?;
    let info = node.lookup_interface(ARK).ok_or("arayüz yok")?;
    let (app, link, paths, used) = (app.clone(), link.clone(), paths.to_vec(), Cell::new(false));
    let id = bus
        .register_object(&path, &info)
        .method_call(move |_, _, _, _, _, args, call| {
            let to = args.child_value(0).str().and_then(dest);
            let Some(to) = to.filter(|_| !used.replace(true)) else {
                return call.return_dbus_error("org.freedesktop.DBus.Error.InvalidArgs", "dest");
            };
            call.return_value(None);
            let (app, link, paths) = (app.clone(), link.clone(), paths.clone());
            thread::spawn(move || {
                let host = &link.remote.host;
                tell(&app, "start", host, String::new());
                match link.copy(false, &paths, &to) {
                    Ok(()) => tell(&app, "ok", host, String::new()),
                    Err(x) => tell(&app, "bad", host, x),
                }
            });
        })
        .build()
        .map_err(e)?;
    Ok(Ark { bus, path, id: RefCell::new(Some(id)) })
}

/// Fare düğmesi hâlâ basılıyken çağrılır; sürüklemeyi sisteme devreder.
pub fn start(app: AppHandle, view: &Webview, link: Option<Link>, items: Vec<Item>) -> Res<()> {
    let (tx, rx) = std::sync::mpsc::channel();
    view.with_webview(move |p| {
        let _ = tx.send(begin(app, p.inner().upcast(), link, items));
    })
    .map_err(e)?;
    rx.recv().map_err(e)?
}
fn begin(app: AppHandle, view: gtk::Widget, link: Option<Link>, items: Vec<Item>) -> Res<()> {
    // Kaynak pencerenin kendisi: WebKit kendi sürüklemeleri için webview'ın sinyallerini dinliyor.
    let top = view.toplevel().ok_or("pencere yok")?;
    let win = top.window().ok_or("pencere yok")?;
    let mouse = win.display().default_seat().and_then(|s| s.pointer()).ok_or("fare yok")?;
    let (_, x, y, mask) = win.device_position(&mouse);
    if !mask.contains(gdk::ModifierType::BUTTON1_MASK) {
        return Err("fare bırakılmış".into());
    }
    sweep(&app, false);
    if !WIRED.replace(true) {
        let now = || NOW.with_borrow(Clone::clone);
        top.connect_drag_data_get(move |_, _, data, _, _| {
            if let Some(d) = now() {
                d.give(data)
            }
        });
        top.connect_drag_end(move |_, _| {
            if let Some(d) = NOW.take() {
                d.end()
            }
        });
        view.connect_drag_motion(|_, _, _, _, _| {
            HOME.set(true);
            false
        });
        view.connect_drag_leave(|_, _, _| HOME.set(false));
    }
    let paths: Vec<String> = items.iter().map(|x| x.path.clone()).collect();
    let kde = std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|v| v.split(':').any(|x| x.eq_ignore_ascii_case("kde")));
    let ark = link.as_ref().filter(|_| kde).and_then(|l| ark(&app, l, &paths).ok());
    let kinds: &[&str] = if ark.is_some() { &["application/x-kde-ark-dndextract-service", "application/x-kde-ark-dndextract-path"] } else { &["text/uri-list"] };
    let kinds: Vec<_> = kinds.iter().map(|k| gtk::TargetEntry::new(k, gtk::TargetFlags::empty(), 0)).collect();
    let dir = root(&app)?.join(std::process::id().to_string()).join(token()?);
    HOME.set(false);
    NOW.set(Some(Rc::new(Drag {
        app, link, paths, dir, ark,
        job: RefCell::default(),
        stop: Arc::default(),
        given: Cell::default(),
        named: Cell::default(),
        dropped: Cell::default(),
        over: Cell::default(),
    })));
    // Yalnız kopya: dosya yöneticisi aynı diskte kendiliğinden taşımasın.
    let ctx = top.drag_begin_with_coordinates(&gtk::TargetList::new(&kinds), gdk::DragAction::COPY, 1, None, x, y);
    if ctx.is_none() {
        NOW.take();
    }
    let ctx = ctx.ok_or("olay kurulamadı")?;
    let icon = if items.len() > 1 { "edit-copy" } else if items[0].dir { "folder" } else { "text-x-generic" };
    ctx.drag_set_icon_name(icon, 0, 0);
    ctx.connect_drop_performed(|_, _| {
        if let Some(d) = NOW.with_borrow(Clone::clone) {
            d.released()
        }
    });
    release(&view, &mouse);
    Ok(())
}
/// Bundan sonrasını GTK izler, düğmenin bırakıldığını sayfa hiç görmez ve sonraki basışı yok sayardı.
/// Bırakma pencerenin dışında olmuş gibi bildirilir; hiçbir şeye tıklanmış sayılmaz.
fn release(view: &gtk::Widget, mouse: &gdk::Device) {
    use gtk::glib::translate::{IntoGlibPtr, ToGlibPtrMut};
    let Some(win) = view.window() else { return };
    let mut ev = gdk::Event::new(gdk::EventType::ButtonRelease);
    // SAFETY: olay ButtonRelease türünde, yani `button` alanı geçerli; pencerenin sahipliği olaya geçer.
    unsafe {
        let p: *mut gdk::ffi::GdkEvent = ev.to_glib_none_mut().0;
        (*p).button.window = win.into_glib_ptr();
        (*p).button.button = 1;
        (*p).button.state = gdk::ffi::GDK_BUTTON1_MASK;
        (*p).button.time = gtk::current_event_time();
        ((*p).button.x, (*p).button.y) = (-1.0, -1.0);
    }
    ev.set_device(Some(mouse));
    view.event(&ev);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bos_ad_ve_birakilan_yer() {
        let d = std::env::temp_dir().join(format!("vk-ad {}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        for f in ["a.txt", "a (2).txt", ".gizli"] {
            fs::write(d.join(f), "").unwrap();
        }
        assert_eq!(free(&d, "a.txt"), d.join("a (3).txt"));
        assert_eq!(free(&d, ".gizli"), d.join(".gizli (2)"));
        assert_eq!(free(&d, "yeni"), d.join("yeni"));
        let s = d.to_string_lossy();
        assert_eq!(dest(&format!("file://{}", s.replace(' ', "%20"))).unwrap(), s);
        assert_eq!(dest(&s).unwrap(), s);
        assert!(dest("sftp://x/y").is_none() && dest("goreli").is_none());
        fs::remove_dir_all(d).unwrap();
    }
}
