use crate::pty::{e, Res};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::{
    collections::HashMap,
    fs,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::Path,
    sync::{mpsc, Mutex},
    time::Duration,
};

#[derive(serde::Serialize)]
pub struct Entry {
    name: String,
    dir: bool,
    link: bool,
    size: u64,
    /// Unix saniyesi
    mtime: i64,
    mode: u32,
    owner: String,
    group: String,
}

/// Numaradan ad; adı olmayan numara `ls` gibi olduğu gibi kalır.
fn id_name(id: u32, group: bool) -> String {
    let mut buf = vec![0 as libc::c_char; 16384];
    // SAFETY: tampon ve sonuç yapısı çağrı boyunca yaşar; ad, tampon silinmeden kopyalanır.
    unsafe {
        let name = if group {
            let (mut g, mut r) = (std::mem::zeroed::<libc::group>(), std::ptr::null_mut());
            libc::getgrgid_r(id, &mut g, buf.as_mut_ptr(), buf.len(), &mut r);
            if r.is_null() { std::ptr::null_mut() } else { g.gr_name }
        } else {
            let (mut p, mut r) = (std::mem::zeroed::<libc::passwd>(), std::ptr::null_mut());
            libc::getpwuid_r(id, &mut p, buf.as_mut_ptr(), buf.len(), &mut r);
            if r.is_null() { std::ptr::null_mut() } else { p.pw_name }
        };
        if name.is_null() { id.to_string() } else { std::ffi::CStr::from_ptr(name).to_string_lossy().into_owned() }
    }
}

pub fn list(path: &str) -> Res<Vec<Entry>> {
    let mut out = vec![];
    let mut names = HashMap::new();
    let mut name = |id, group| names.entry((id, group)).or_insert_with(|| id_name(id, group)).clone();
    for it in fs::read_dir(path).map_err(e)?.flatten() {
        let Ok(m) = it.metadata() else { continue };
        let link = m.file_type().is_symlink();
        out.push(Entry {
            name: it.file_name().to_string_lossy().into_owned(),
            dir: if link { it.path().is_dir() } else { m.is_dir() },
            link,
            size: m.len(),
            mtime: m.mtime(),
            mode: m.permissions().mode() & 0o7777,
            owner: name(m.uid(), false),
            group: name(m.gid(), true),
        });
    }
    Ok(out)
}

pub const MAX_FILE: u64 = 20 * 1024 * 1024;

pub fn read(path: &str) -> Res<Vec<u8>> {
    let m = fs::metadata(path).map_err(e)?;
    if !m.is_file() {
        return Err("Bu bir dosya değil".into());
    }
    if m.len() > MAX_FILE {
        return Err("Dosya 20 MB'tan büyük".into());
    }
    fs::read(path).map_err(e)
}

pub fn trash(paths: Vec<String>) -> Res<()> {
    #[allow(unused_mut)]
    let mut t = trash::TrashContext::new();
    #[cfg(target_os = "macos")]
    {
        // Finder'ı otomasyonla sürmek yerine sistem API'si: izin penceresi çıkmaz.
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        t.set_delete_method(DeleteMethod::NsFileManager);
    }
    t.delete_all(paths).map_err(e)
}

#[derive(Default)]
pub struct Watchers(Mutex<HashMap<u32, RecommendedWatcher>>);
impl Watchers {
    pub fn set(&self, id: u32, path: Option<String>, changed: impl Fn() + Send + 'static) -> Res<()> {
        let mut map = self.0.lock().unwrap();
        map.remove(&id);
        let Some(path) = path else { return Ok(()) };
        let (tx, rx) = mpsc::channel();
        let mut w = notify::recommended_watcher(move |ev: notify::Result<notify::Event>| {
            if ev.is_ok_and(|x| !x.kind.is_access()) {
                let _ = tx.send(());
            }
        })
        .map_err(e)?;
        w.watch(Path::new(&path), RecursiveMode::NonRecursive).map_err(e)?;
        std::thread::spawn(move || {
            while rx.recv().is_ok() {
                std::thread::sleep(Duration::from_millis(150));
                while rx.try_recv().is_ok() {}
                changed();
            }
        });
        map.insert(id, w);
        Ok(())
    }
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sahip_ve_grup_adlari() {
        let run = |a: &str| String::from_utf8(std::process::Command::new("id").arg(a).output().unwrap().stdout).unwrap().trim().to_string();
        assert_eq!(super::id_name(run("-u").parse().unwrap(), false), run("-un"));
        assert_eq!(super::id_name(run("-g").parse().unwrap(), true), run("-gn"));
        assert_eq!(super::id_name(3999999999, false), "3999999999");
    }
}
