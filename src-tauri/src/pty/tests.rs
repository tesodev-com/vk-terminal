use super::*;
use std::time::{Duration, Instant};

struct T {
    p: Pty,
    out: Arc<Mutex<Vec<u8>>>,
}
fn start(shell: &str, cwd: &Path, remote: Option<Remote>) -> T {
    let out = Arc::new(Mutex::new(vec![]));
    let o = out.clone();
    let opts = Open { shell: Some(shell.into()), cwd: Some(cwd.display().to_string()), cols: 100, rows: 30, remote };
    let p = open(opts, move |b| o.lock().unwrap().extend(b), |_| {}).unwrap();
    T { p, out }
}
impl T {
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.out.lock().unwrap()).into_owned()
    }
    fn wait(&self, what: &str) {
        let t = Instant::now();
        while !self.text().contains(what) {
            assert!(t.elapsed() < Duration::from_secs(12), "beklenen: {what:?}\nçıktı: {:?}", self.text());
            thread::sleep(Duration::from_millis(20));
        }
    }
    fn clear(&self) {
        thread::sleep(Duration::from_millis(150));
        self.out.lock().unwrap().clear();
    }
}
fn tmp(n: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("vk-test-{n}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(d.join("iç klasör")).unwrap();
    d.canonicalize().unwrap()
}

fn sync(shell: &str, widget: bool) {
    let d = tmp(shell.rsplit('/').next().unwrap());
    let t = start(shell, &d, None);
    t.wait("\x1b]6977;s;");
    t.wait(&format!("\x1b]6977;d;{}\x07", d.display()));
    t.clear();
    assert!(t.p.idle());
    // Arayüzden cd
    t.p.run("cd 'iç klasör'", widget).unwrap();
    t.wait("\x1b]6977;p;0\x07");
    t.wait(&format!("\x1b]6977;d;{}/iç klasör\x07", d.display()));
    t.clear();
    // Çıkış kodu
    t.p.run("(exit 7)", widget).unwrap();
    t.wait("\x1b]6977;p;7\x07");
    t.clear();
    // Elle yazılan komut bildirilir; program çalışırken arayüz araya giremez
    t.p.write(b"sleep 1.5\r".to_vec()).unwrap();
    t.wait("\x1b]6977;c;sleep 1.5\x07");
    thread::sleep(Duration::from_millis(300));
    assert!(!t.p.idle());
    assert_eq!(t.p.run("echo x", widget).unwrap_err(), "mesgul");
    t.wait("\x1b]6977;p;0\x07");
    // vk <dosya> arayüzde açar
    t.p.write(b"vk not.txt\r".to_vec()).unwrap();
    t.wait(&format!("\x1b]6977;o;{}/iç klasör/not.txt\x07", d.display()));
    let dir = t.p.dir.clone();
    drop(t);
    assert!(!dir.exists());
    fs::remove_dir_all(d).unwrap();
}
#[test]
fn zsh_sync() {
    sync("/bin/zsh", true)
}
#[test]
fn bash_sync() {
    let v = Command::new("/bin/bash").args(["-c", "echo ${BASH_VERSINFO[0]}"]).output().unwrap();
    sync("/bin/bash", v.stdout[0] > b'3')
}
#[test]
fn zsh_keeps_half_typed_line() {
    let d = tmp("yarim");
    let t = start("/bin/zsh", &d, None);
    t.wait("\x1b]6977;d;");
    t.clear();
    t.p.write(b"echo yari".to_vec()).unwrap();
    thread::sleep(Duration::from_millis(200));
    t.p.run("touch once", true).unwrap();
    t.wait("\x1b]6977;p;0");
    t.clear();
    t.p.write(b"m_kalan\r".to_vec()).unwrap();
    t.wait("c;echo yarim_kalan\x07");
    assert!(d.join("once").exists());
}
#[test]
fn plain_sh_is_probed_and_typed() {
    let d = tmp("sh");
    let t = start("/bin/sh", &d, None);
    thread::sleep(Duration::from_millis(400));
    assert!(t.p.idle());
    assert_eq!(t.p.cwd().unwrap(), d.display().to_string());
    assert!(t.p.run("echo a\rb", false).is_err());
    t.p.run("cd 'iç klasör'", false).unwrap();
    thread::sleep(Duration::from_millis(400));
    assert!(t.p.cwd().unwrap().ends_with("iç klasör"));
}
#[test]
fn backpressure_stops_reading() {
    let t = start("/bin/sh", Path::new("/tmp"), None);
    t.p.run("yes aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", false).unwrap();
    thread::sleep(Duration::from_millis(1500));
    let n = t.out.lock().unwrap().len();
    assert!((HIGH_WATER..HIGH_WATER + 200_000).contains(&n), "{n}");
    t.p.ack(n);
    thread::sleep(Duration::from_millis(300));
    assert!(t.out.lock().unwrap().len() > n);
}
#[test]
fn base64_matches_system() {
    for s in ["", "a", "ab", "abc", "çğı\n$(x)'\""] {
        let o = Command::new("sh").args(["-c", &wrap(&format!("printf %s {}", b64(s.as_bytes())))]).output().unwrap();
        let sys = pipe(Command::new("base64"), Some(s.as_bytes())).unwrap();
        // wrap() betiği çalıştırdı ve çıktısı sistemin base64'üyle aynı
        assert!(o.status.success());
        assert_eq!(b64(s.as_bytes()), String::from_utf8_lossy(&sys.stdout).trim());
        assert!(String::from_utf8_lossy(&o.stdout).contains(&b64(s.as_bytes())));
    }
}
#[test]
fn rejects_option_like_hosts() {
    assert!(!valid_host("-oProxyCommand=x"));
    assert!(!valid_host("a b"));
    assert!(valid_host("ada@10.0.0.2"));
}

#[test]
fn akis_takilmaz() {
    let sh = |s: &str| {
        let mut c = Command::new("sh");
        c.args(["-c", s]);
        c
    };
    flow(sh("echo x"), sh("grep -q x")).unwrap();
    // Yazan asılı, üstelik hata ucunu başka bir süreç açık tutuyor
    let t = Instant::now();
    let x = flow(sh("echo yazan >&2; sleep 6 & exec sleep 6"), sh("echo okuyan >&2; exit 1")).unwrap_err();
    assert!(x.contains("yazan") && x.contains("okuyan"), "{x}");
    assert!(t.elapsed() < Duration::from_secs(4));
    // Yazanın hata çıktısı borudan büyük
    assert!(flow(sh("head -c 300000 /dev/zero >&2; exit 1"), sh("cat")).is_err());
}

/// Gerçek bir sshd'ye karşı: giriş, klasör eşitleme, dosya aktarma, tünel, kopan bağlantı.
#[test]
fn ssh_round_trip() {
    round_trip("ssh", "Subsystem sftp internal-sftp\n", "");
    // SFTP'si olmayan sunucu
    round_trip("ssh-sftpsiz", "", "");
    // SFTP'si de scp'si de olmayan sunucu
    round_trip("ssh-yalin", "", "case \" $* \" in *' -O '*) echo 'sh: 1: scp: not found' >&2; exit 1;; esac\n");
    // 8.7'den eski scp: -s ve -O yok, uzak yolu kabuk açar
    round_trip("ssh-eski", "", "case \" $* \" in *' -s '*|*' -O '*) echo 'scp: unknown option -- s' >&2; exit 1;; esac; set -- -O \"$@\"\n");
}
fn round_trip(name: &str, sftp: &str, old: &str) {
    use std::os::unix::fs::PermissionsExt;
    if !Path::new("/usr/sbin/sshd").exists() {
        return eprintln!("sshd yok, atlandı");
    }
    let d = tmp(name);
    let sh = |s: &str| assert!(Command::new("sh").args(["-ec", s]).current_dir(&d).status().unwrap().success(), "{s}");
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let dir = d.display();
    sh("ssh-keygen -q -t ed25519 -N '' -f host; ssh-keygen -q -t ed25519 -N '' -f me; cp me.pub allowed; mkdir bin");
    fs::write(d.join("sshd"), format!("Port {port}\nListenAddress 127.0.0.1\nHostKey {dir}/host\nAuthorizedKeysFile {dir}/allowed\nStrictModes no\nUsePAM no\nPidFile none\n{sftp}")).unwrap();
    fs::write(d.join("cfg"), format!("Host kutu\n HostName 127.0.0.1\n Port {port}\n IdentityFile {dir}/me\n IdentitiesOnly yes\n StrictHostKeyChecking no\n UserKnownHostsFile /dev/null\n LogLevel ERROR\n")).unwrap();
    // Uygulama "ssh" çağırıyor; testte kullanıcının ayarları yerine bu dosya okunsun.
    for t in ["ssh", "scp"] {
        let f = d.join("bin").join(t);
        let old = if t == "scp" { old } else { "" };
        fs::write(&f, format!("#!/bin/sh\n{old}exec /usr/bin/{t} -F {dir}/cfg \"$@\"\n")).unwrap();
        fs::set_permissions(&f, fs::Permissions::from_mode(0o755)).unwrap();
    }
    std::env::set_var("PATH", format!("{dir}/bin:{}", std::env::var("PATH").unwrap()));
    struct Srv(std::process::Child);
    impl Drop for Srv {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
    let _srv = Srv(Command::new("/usr/sbin/sshd").args(["-D", "-e", "-f", &format!("{dir}/sshd")]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(fs::File::create(d.join("log")).unwrap()).spawn().unwrap());
    thread::sleep(Duration::from_millis(400));

    let t = start("", &d, Some(Remote { host: "kutu".into(), port: None }));
    t.wait("\x1b]6977;s;");
    let widget = t.text().contains(":1\x07");
    t.wait("\x1b]6977;d;/");
    t.clear();
    t.p.run(&format!("cd '{dir}/iç klasör'"), widget).unwrap();
    t.wait(&format!("\x1b]6977;d;{dir}/iç klasör\x07"));
    let o = t.p.exec("cat; exit 3", Some("çift 'tırnak'\n".as_bytes())).unwrap();
    assert_eq!((o.code, o.stdout.as_str()), (3, "çift 'tırnak'\n"));

    let l = t.p.link.clone().unwrap();
    fs::write(d.join("a b.txt"), "x").unwrap();
    l.copy(true, &[format!("{dir}/a b.txt")], &format!("{dir}/iç klasör")).unwrap();
    assert!(d.join("iç klasör/a b.txt").exists());
    l.copy(false, &[format!("{dir}/iç klasör")], &format!("{dir}/bin")).unwrap();
    assert!(d.join("bin/iç klasör/a b.txt").exists());

    #[cfg(target_os = "macos")]
    {
        // Finder'a bırakma: dosya, klasör, artık olmayan dosya
        use crate::drag_mac::deliver;
        sh("mkdir masa");
        let masa = format!("{dir}/masa");
        assert_eq!(deliver(l.clone(), &format!("{dir}/iç klasör/a b.txt"), &masa), ("a b.txt".into(), false, vec!["start".into(), "ok".into()]));
        assert!(!deliver(l.clone(), &format!("{dir}/iç klasör"), &masa).1);
        assert!(d.join("masa/a b.txt").is_file() && d.join("masa/iç klasör/a b.txt").is_file());
        assert_eq!(deliver(l.clone(), &format!("{dir}/yok"), &masa), ("yok".into(), true, vec!["start".into(), "bad".into()]));
    }

    // Bir uzak makineden öbürüne: yeni ad, var olanın üstüne, olmayan dosya
    sh("mkdir öbür; printf eski > 'öbür/a b.txt'; mkdir 'öbür/iç klasör'; printf kalsın > 'öbür/iç klasör/dur'; ln -s 'a b.txt' 'iç klasör/-bağ'; printf y > '-tire'; chmod 755 ./-tire");
    let other = format!("{dir}/öbür");
    l.relay(&l, &[format!("{dir}/a b.txt"), format!("{dir}/iç klasör"), format!("{dir}/-tire")], &other).unwrap();
    assert_eq!(fs::read_to_string(d.join("öbür/a b.txt")).unwrap(), "x");
    assert_eq!(fs::read_to_string(d.join("öbür/iç klasör/dur")).unwrap(), "kalsın");
    assert!(fs::symlink_metadata(d.join("öbür/iç klasör/-bağ")).unwrap().is_symlink());
    assert!(fs::metadata(d.join("öbür/-tire")).unwrap().permissions().mode() & 0o111 != 0);
    let x = l.relay(&l, &[format!("{dir}/yok")], &other).unwrap_err();
    assert!(x.contains("yok"), "{x}");
    assert!(l.relay(&l, &[format!("{dir}/a b.txt")], &format!("{dir}/olmayan")).is_err());
    assert!(l.relay(&l, &["/".into()], &other).is_err());
    assert_eq!(fs::read_dir(&other).unwrap().count(), 3, "geçici klasör kalmamalı");

    let web = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let local = l.forward(web.local_addr().unwrap().port()).unwrap();
    std::net::TcpStream::connect(("127.0.0.1", local)).unwrap();
    web.accept().unwrap();

    // SOCKS5 vekili hedefe uzak makineden bağlanır
    let mut via = std::net::TcpStream::connect(("127.0.0.1", l.socks().unwrap())).unwrap();
    let mut ask = |send: &[u8], n: usize| {
        via.write_all(send).unwrap();
        let mut b = vec![0; n];
        via.read_exact(&mut b).unwrap();
        b
    };
    assert_eq!(ask(&[5, 1, 0], 2), [5, 0]);
    let mut req = vec![5, 1, 0, 3, 9];
    req.extend(b"127.0.0.1");
    req.extend(web.local_addr().unwrap().port().to_be_bytes());
    assert_eq!(ask(&req, 10)[..2], [5, 0]);
    web.accept().unwrap();

    drop(t);
    thread::sleep(Duration::from_millis(300));
    assert!(!pipe(l.command("true"), None).unwrap().status.success(), "kopan bağlantı yeniden kurulmamalı");
    fs::remove_dir_all(&d).unwrap();
}
