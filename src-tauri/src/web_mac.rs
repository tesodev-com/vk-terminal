//! macOS'ta wry'nin karşılamadığı tarayıcı işleri: sayfanın soruları (alert, confirm, prompt), parola isteyen
//! siteler, doğrulanamayan sertifika, açılmayan sayfa. wry'nin temsilcisinin önüne geçer, gerisini ona bırakır.
use objc2::{
    define_class, msg_send,
    rc::{Allocated, Retained},
    runtime::{AnyClass, AnyObject, Bool, NSObject, Sel},
    sel, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_foundation::{NSError, NSString, NSURL};
use std::{cell::RefCell, collections::HashMap, ffi::c_void};
use tauri::{AppHandle, Emitter, Webview};

type Reply = Box<dyn FnOnce(Option<(String, String)>)>;
/// WebKit yanıtsız bırakılan soruda uygulamayı düşürür; bırakılan soru "vazgeçildi" sayılır.
struct Question {
    tab: u32,
    reply: Option<Reply>,
}
impl Drop for Question {
    fn drop(&mut self) {
        if let Some(f) = self.reply.take() {
            f(None)
        }
    }
}
#[derive(Clone, PartialEq)]
struct Cert {
    host: String,
    port: isize,
    der: Vec<u8>,
}
#[derive(Default)]
struct State {
    next: u32,
    asked: HashMap<u32, Question>,
    /// Bağlanırken görülen, sistemin kararına bırakılan sertifikalar (sekme başına son birkaçı)
    seen: HashMap<u32, Vec<Cert>>,
    /// Sekmede en son geri çevrilen sertifika
    refused: HashMap<u32, Cert>,
    /// Kullanıcının bu oturum için kabul ettikleri; sertifika değişirse yeniden sorulur
    trusted: Vec<Cert>,
}
thread_local!(static STATE: RefCell<State> = RefCell::default());

#[derive(Clone, serde::Serialize)]
struct Ask {
    tab: u32,
    n: u32,
    kind: &'static str,
    host: String,
    text: String,
    value: String,
    /// login: önceki deneme yanlıştı / parola şifresiz gidecek
    again: bool,
    open: bool,
}
#[derive(Clone, serde::Serialize)]
struct Failure {
    tab: u32,
    url: String,
    kind: &'static str,
    text: String,
}

#[link(name = "Security", kind = "framework")]
extern "C" {
    fn SecTrustCopyCertificateChain(trust: *const c_void) -> *const c_void;
    fn SecCertificateCopyData(cert: *const c_void) -> *const c_void;
}
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFArrayGetCount(a: *const c_void) -> isize;
    fn CFArrayGetValueAtIndex(a: *const c_void, i: isize) -> *const c_void;
    fn CFDataGetLength(d: *const c_void) -> isize;
    fn CFDataGetBytePtr(d: *const c_void) -> *const u8;
    fn CFRelease(x: *const c_void);
}
/// Sunucunun kendi sertifikası (zincirin ilki)
unsafe fn leaf(trust: *const c_void) -> Option<Vec<u8>> {
    if trust.is_null() {
        return None;
    }
    let chain = SecTrustCopyCertificateChain(trust);
    if chain.is_null() {
        return None;
    }
    let mut out = None;
    if CFArrayGetCount(chain) > 0 {
        let d = SecCertificateCopyData(CFArrayGetValueAtIndex(chain, 0));
        if !d.is_null() {
            out = Some(std::slice::from_raw_parts(CFDataGetBytePtr(d), CFDataGetLength(d) as usize).to_vec());
            CFRelease(d);
        }
    }
    CFRelease(chain);
    out
}

struct Ivars {
    app: AppHandle,
    tab: u32,
    /// Sayfanın açtığı ayrı pencere (ör. "Google ile giriş")
    popup: bool,
    /// wry'nin gezinme ve arayüz temsilcileri
    nav: Option<Retained<AnyObject>>,
    ui: Option<Retained<AnyObject>>,
}
fn responds(o: &Option<Retained<AnyObject>>, s: Sel) -> bool {
    o.as_ref().is_some_and(|o| unsafe { msg_send![&**o, respondsToSelector: s] })
}
unsafe fn string(o: &AnyObject, s: Sel) -> String {
    let p: *mut NSString = objc2::runtime::MessageReceiver::send_message(o, s, ());
    p.as_ref().map(|s| s.to_string()).unwrap_or_default()
}
unsafe fn frame_host(frame: &AnyObject) -> String {
    let origin: *mut AnyObject = msg_send![frame, securityOrigin];
    origin.as_ref().map(|o| string(o, sel!(host))).unwrap_or_default()
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Ivars]
    struct Delegate;

    impl Delegate {
        #[unsafe(method(respondsToSelector:))]
        fn responds_to(&self, s: Sel) -> Bool {
            let mine: Bool = unsafe { msg_send![super(self), respondsToSelector: s] };
            let v = self.ivars();
            Bool::new(mine.as_bool() || responds(&v.nav, s) || responds(&v.ui, s))
        }
        #[unsafe(method(forwardingTargetForSelector:))]
        fn forward(&self, s: Sel) -> *mut AnyObject {
            let v = self.ivars();
            for o in [&v.nav, &v.ui] {
                if responds(o, s) {
                    return Retained::as_ptr(o.as_ref().unwrap()) as *mut AnyObject;
                }
            }
            std::ptr::null_mut()
        }

        #[unsafe(method(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn alert(&self, _w: &AnyObject, text: &NSString, frame: &AnyObject, done: &block2::Block<dyn Fn()>) {
            let done = done.copy();
            self.ask("alert", unsafe { frame_host(frame) }, text.to_string(), String::new(), false, false, Box::new(move |_| done.call(())));
        }
        #[unsafe(method(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn confirm(&self, _w: &AnyObject, text: &NSString, frame: &AnyObject, done: &block2::Block<dyn Fn(Bool)>) {
            let done = done.copy();
            self.ask("confirm", unsafe { frame_host(frame) }, text.to_string(), String::new(), false, false, Box::new(move |v| done.call((Bool::new(v.is_some()),))));
        }
        #[unsafe(method(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:))]
        fn prompt(&self, _w: &AnyObject, text: &NSString, value: Option<&NSString>, frame: &AnyObject, done: &block2::Block<dyn Fn(*mut NSString)>) {
            let done = done.copy();
            let value = value.map(|v| v.to_string()).unwrap_or_default();
            self.ask("prompt", unsafe { frame_host(frame) }, text.to_string(), value, false, false, Box::new(move |v| match v {
                Some((v, _)) => done.call((Retained::as_ptr(&NSString::from_str(&v)) as *mut NSString,)),
                None => done.call((std::ptr::null_mut(),)),
            }));
        }

        #[unsafe(method(webView:didReceiveAuthenticationChallenge:completionHandler:))]
        fn challenge(&self, _w: &AnyObject, c: &AnyObject, done: &block2::Block<dyn Fn(isize, *mut AnyObject)>) {
            const USE: isize = 0;
            const DEFAULT: isize = 1;
            const CANCEL: isize = 2;
            unsafe {
                let space: Retained<AnyObject> = msg_send![c, protectionSpace];
                let method = string(&space, sel!(authenticationMethod));
                let host = string(&space, sel!(host));
                let port: isize = msg_send![&*space, port];
                let class = AnyClass::get(c"NSURLCredential").unwrap();
                if method == "NSURLAuthenticationMethodServerTrust" {
                    let trust: *mut Opaque = msg_send![&*space, serverTrust];
                    if let Some(der) = leaf(trust as _) {
                        let cert = Cert { host, port, der };
                        if STATE.with_borrow(|s| s.trusted.contains(&cert)) {
                            let cred: Retained<AnyObject> = msg_send![class, credentialForTrust: trust];
                            return done.call((USE, Retained::as_ptr(&cred) as *mut _));
                        }
                        STATE.with_borrow_mut(|s| {
                            let v = s.seen.entry(self.ivars().tab).or_default();
                            v.retain(|c| c.host != cert.host || c.port != cert.port);
                            v.push(cert);
                            if v.len() > 32 {
                                v.remove(0);
                            }
                        });
                    }
                    return done.call((DEFAULT, std::ptr::null_mut()));
                }
                if !matches!(method.as_str(), "NSURLAuthenticationMethodDefault" | "NSURLAuthenticationMethodHTTPBasic" | "NSURLAuthenticationMethodHTTPDigest" | "NSURLAuthenticationMethodNTLM") {
                    return done.call((DEFAULT, std::ptr::null_mut()));
                }
                let failures: isize = msg_send![c, previousFailureCount];
                let safe: Bool = msg_send![&*space, receivesCredentialSecurely];
                let https = string(&space, sel!(protocol)) == "https";
                let done = done.copy();
                self.ask("login", host, string(&space, sel!(realm)), String::new(), failures > 0, !https && !safe.as_bool(), Box::new(move |v| match v {
                    Some((user, pass)) => {
                        // 1: yalnız bu oturum; anahtar zincirine yazılmaz
                        let cred: Retained<AnyObject> = msg_send![class, credentialWithUser: &*NSString::from_str(&user), password: &*NSString::from_str(&pass), persistence: 1usize];
                        done.call((USE, Retained::as_ptr(&cred) as *mut _))
                    }
                    None => done.call((CANCEL, std::ptr::null_mut())),
                }));
            }
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed(&self, w: &AnyObject, _n: Option<&AnyObject>, e: &NSError) {
            let code = e.code();
            let domain = e.domain().to_string();
            // Vazgeçilen gezinme ya da indirmeye dönen adres hata değildir
            if code == -999 || domain == "WebKitErrorDomain" && code == 102 {
                return self.stopped(w);
            }
            let v = self.ivars();
            let info = e.userInfo();
            let get = |k: &str| -> Option<Retained<AnyObject>> { unsafe { msg_send![&*info, objectForKey: &*NSString::from_str(k)] } };
            let url = get("NSErrorFailingURLKey").and_then(|u| u.downcast::<NSURL>().ok()).and_then(|u| u.absoluteString())
                .or_else(|| get("NSErrorFailingURLStringKey").and_then(|u| u.downcast::<NSString>().ok()))
                .map(|u| u.to_string()).unwrap_or_default();
            let mut kind = match code {
                -1003 | -1006 => "dns",
                -1004 | -1005 => "refused",
                -1001 => "timeout",
                -1009 => "offline",
                -1022 => "plain",
                _ => "other",
            };
            if (-1204..=-1201).contains(&code) {
                if let Ok(u) = tauri::Url::parse(&url) {
                    let host = u.host_str().unwrap_or("").trim_matches(['[', ']']);
                    let port = u.port_or_known_default().unwrap_or(443) as isize;
                    STATE.with_borrow_mut(|s| {
                        if let Some(c) = s.seen.get(&v.tab).and_then(|l| l.iter().find(|c| c.host == host && c.port == port)).cloned() {
                            s.refused.insert(v.tab, c);
                            kind = "cert";
                        }
                    });
                }
            }
            let _ = v.app.emit_to("main", "web-fail", Failure { tab: v.tab, url, kind, text: e.localizedDescription().to_string() });
            if v.popup {
                self.close_popup(w); // hata asıl sekmede gösterilir
            }
        }
        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn broke(&self, w: &AnyObject, _n: Option<&AnyObject>, _e: &NSError) {
            self.stopped(w);
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, w: &AnyObject, n: Option<&AnyObject>) {
            if let Some(o) = &self.ivars().nav {
                let _: () = unsafe { msg_send![&**o, webView: w, didCommitNavigation: n] };
            }
            if self.ivars().popup {
                self.title(w);
            }
        }
        #[unsafe(method(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn create(&self, w: &AnyObject, conf: &AnyObject, action: &AnyObject, features: &AnyObject) -> *mut AnyObject {
            let v = self.ivars();
            let Some(o) = &v.ui else { return std::ptr::null_mut() };
            let new: Option<Retained<AnyObject>> = unsafe { msg_send![&**o, webView: w, createWebViewWithConfiguration: conf, forNavigationAction: action, windowFeatures: features] };
            let Some(new) = new else { return std::ptr::null_mut() };
            // Açılır giriş penceresi de soru sorabilsin, kendini kapatabilsin
            attach(&new, v.app.clone(), v.tab, true);
            self.title(&new);
            Retained::autorelease_return(new)
        }
        #[unsafe(method(webViewDidClose:))]
        fn closed(&self, w: &AnyObject) {
            if self.ivars().popup {
                self.close_popup(w);
            }
        }
    }
);

/// `SecTrustRef` için doğru tür kodu
#[repr(C)]
struct Opaque {
    _p: [u8; 0],
}
unsafe impl objc2::encode::RefEncode for Opaque {
    const ENCODING_REF: objc2::encode::Encoding = objc2::encode::Encoding::Pointer(&objc2::encode::Encoding::Struct("__SecTrust", &[]));
}

impl Delegate {
    #[allow(clippy::too_many_arguments)]
    fn ask(&self, kind: &'static str, host: String, text: String, value: String, again: bool, open: bool, reply: Reply) {
        let v = self.ivars();
        let n = STATE.with_borrow_mut(|s| {
            s.next += 1;
            s.asked.insert(s.next, Question { tab: v.tab, reply: Some(reply) });
            s.next
        });
        let _ = v.app.emit_to("main", "web-ask", Ask { tab: v.tab, n, kind, host, text, value, again, open });
    }
    fn stopped(&self, w: &AnyObject) {
        if !self.ivars().popup {
            let url: Option<Retained<NSURL>> = unsafe { msg_send![w, URL] };
            let url = url.and_then(|u| u.absoluteString()).map(|s| s.to_string()).unwrap_or_default();
            let _ = self.ivars().app.emit_to("main", "web", (self.ivars().tab, url, true));
        }
    }
    /// Açılır pencerede adres çubuğu yok; başlıkta hangi site olduğu görünsün
    fn title(&self, w: &AnyObject) {
        unsafe {
            let url: Option<Retained<NSURL>> = msg_send![w, URL];
            let host = url.and_then(|u| u.host()).map(|h| h.to_string()).unwrap_or_default();
            let win: Option<Retained<AnyObject>> = msg_send![w, window];
            if let Some(win) = win {
                let _: () = msg_send![&*win, setTitle: &*NSString::from_str(&host)];
            }
        }
    }
    fn close_popup(&self, w: &AnyObject) {
        unsafe {
            let win: Option<Retained<AnyObject>> = msg_send![w, window];
            if let Some(win) = win {
                let _: () = msg_send![&*win, close];
            }
        }
    }
}

fn attach(w: &AnyObject, app: AppHandle, tab: u32, popup: bool) {
    static KEY: u8 = 0;
    let Some(mtm) = MainThreadMarker::new() else { return };
    let nav: Option<Retained<AnyObject>> = unsafe { msg_send![w, navigationDelegate] };
    let ui: Option<Retained<AnyObject>> = unsafe { msg_send![w, UIDelegate] };
    let new: Allocated<Delegate> = mtm.alloc();
    let d: Retained<Delegate> = unsafe { msg_send![super(new.set_ivars(Ivars { app, tab, popup, nav, ui })), init] };
    unsafe {
        // Görünüm temsilcisini tutmaz; ömrünü görünüme bağla
        objc2::ffi::objc_setAssociatedObject(w as *const _ as *mut _, &KEY as *const u8 as *const c_void, Retained::as_ptr(&d) as *mut _, objc2::ffi::OBJC_ASSOCIATION_RETAIN_NONATOMIC);
        let _: () = msg_send![w, setNavigationDelegate: &*d];
        let _: () = msg_send![w, setUIDelegate: &*d];
    }
}
pub fn install(app: &AppHandle, view: &Webview, tab: u32) -> tauri::Result<()> {
    let app = app.clone();
    view.with_webview(move |p| unsafe {
        if let Some(w) = (p.inner() as *mut AnyObject).as_ref() {
            attach(w, app, tab, false);
        }
    })
}
/// Ana iş parçacığında çağrılmalı
pub fn reply(n: u32, v: Option<(String, String)>) {
    let q = STATE.with_borrow_mut(|s| s.asked.remove(&n));
    if let Some(f) = q.and_then(|mut q| q.reply.take()) {
        f(v)
    }
}
pub fn trust(tab: u32) {
    STATE.with_borrow_mut(|s| {
        if let Some(c) = s.refused.remove(&tab) {
            s.trusted.push(c)
        }
    })
}
pub fn forget(tab: u32) {
    let gone: Vec<Question> = STATE.with_borrow_mut(|s| {
        s.refused.remove(&tab);
        s.seen.remove(&tab);
        let k: Vec<u32> = s.asked.iter().filter(|(_, q)| q.tab == tab).map(|(k, _)| *k).collect();
        k.iter().filter_map(|k| s.asked.remove(k)).collect()
    });
    drop(gone);
}
/// Siteler motoru tanımayınca "tarayıcın desteklenmiyor" diyebiliyor; motor sistemdeki Safari'ninki.
pub fn user_agent() -> String {
    let v = std::process::Command::new("/usr/bin/defaults").args(["read", "/Applications/Safari.app/Contents/Info", "CFBundleShortVersionString"]).output();
    let v = v.ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_digit() || c == '.'));
    format!("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/{} Safari/605.1.15", v.unwrap_or_else(|| "18.5".into()))
}
