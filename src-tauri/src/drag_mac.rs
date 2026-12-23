//! macOS'ta uygulamadan Finder'a ve öbür uygulamalara sürükleme. Yerel dosya olduğu gibi verilir;
//! uzak dosya söz olarak verilir ve bırakıldığı klasöre o an ssh üzerinden iner.
use crate::pty::{Link, Res};
use block2::DynBlock;
use objc2::{
    define_class, msg_send,
    rc::Retained,
    runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject},
    AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
    NSDragOperation, NSDraggingContext, NSDraggingItem, NSDraggingSession, NSDraggingSource, NSEvent, NSEventModifierFlags,
    NSEventType, NSFilePromiseProvider, NSFilePromiseProviderDelegate, NSPasteboardWriting, NSView, NSWorkspace,
};
use objc2_foundation::{NSArray, NSError, NSOperationQueue, NSPoint, NSProcessInfo, NSRect, NSSize, NSString, NSURL};
use std::cell::OnceCell;
use tauri::{AppHandle, Emitter, Webview};

#[derive(serde::Deserialize)]
pub struct Item {
    path: String,
    dir: bool,
}
fn name(path: &str) -> &str {
    path.trim_end_matches('/').rsplit('/').next().unwrap_or(path)
}

/// Aktarımın başladığını ve nasıl bittiğini arayüze bildirir: start, ok, bad
type Tell = Box<dyn Fn(&str, &str, String)>;
struct Far {
    tell: Tell,
    link: Link,
    path: String,
    queue: Retained<NSOperationQueue>,
}
define_class!(
    #[unsafe(super(NSObject))]
    #[name = "VKDragPromise"]
    #[ivars = Far]
    struct Promise;

    unsafe impl NSObjectProtocol for Promise {}
    unsafe impl NSFilePromiseProviderDelegate for Promise {
        #[unsafe(method_id(filePromiseProvider:fileNameForType:))]
        fn file_name(&self, _p: &NSFilePromiseProvider, _t: &NSString) -> Retained<NSString> {
            NSString::from_str(name(&self.ivars().path))
        }
        #[unsafe(method(filePromiseProvider:writePromiseToURL:completionHandler:))]
        fn write(&self, _p: &NSFilePromiseProvider, url: &NSURL, done: &DynBlock<dyn Fn(*mut NSError)>) {
            let f = self.ivars();
            let to = url.path().map(|p| p.to_string()).unwrap_or_default();
            (f.tell)("start", &f.link.remote.host, String::new());
            match f.link.copy(false, std::slice::from_ref(&f.path), &to) {
                Ok(()) => {
                    (f.tell)("ok", &f.link.remote.host, String::new());
                    done.call((std::ptr::null_mut(),));
                }
                Err(x) => {
                    (f.tell)("bad", &f.link.remote.host, x);
                    let err = NSError::new(1, &NSString::from_str("VKTerminal"));
                    done.call((Retained::as_ptr(&err) as *mut _,));
                }
            }
        }
        #[unsafe(method_id(operationQueueForFilePromiseProvider:))]
        fn queue(&self, _p: &NSFilePromiseProvider) -> Retained<NSOperationQueue> {
            self.ivars().queue.clone()
        }
    }
);

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "VKDragSource"]
    #[ivars = AppHandle]
    struct Source;

    unsafe impl NSObjectProtocol for Source {}
    unsafe impl NSDraggingSource for Source {
        // Yalnız kopya: Finder aynı diskte kendiliğinden taşımasın.
        #[unsafe(method(draggingSession:sourceOperationMaskForDraggingContext:))]
        fn mask(&self, _s: &NSDraggingSession, _c: NSDraggingContext) -> NSDragOperation {
            NSDragOperation::Copy
        }
        #[unsafe(method(draggingSession:endedAtPoint:operation:))]
        fn ended(&self, _s: &NSDraggingSession, _p: NSPoint, _o: NSDragOperation) {
            let _ = self.ivars().emit_to("main", "drag-end", ());
        }
    }
);

thread_local! {
    static SOURCE: OnceCell<Retained<Source>> = const { OnceCell::new() };
    /// Tek ssh bağlantısının kanal sınırına takılmamak için uzak dosyalar ikişer iner.
    static QUEUE: OnceCell<Retained<NSOperationQueue>> = const { OnceCell::new() };
}

fn promise(f: Far) -> Retained<Promise> {
    let d = Promise::alloc().set_ivars(f);
    unsafe { msg_send![super(d), init] }
}
/// Finder'ın yaptığını yapar: adı sorar, dosyayı o yola ister. Dönen: ad, hata var mı, bildirimler.
#[cfg(test)]
pub fn deliver(link: Link, path: &str, dir: &str) -> (String, bool, Vec<String>) {
    use std::{cell::RefCell, rc::Rc};
    let (log, bad) = (Rc::new(RefCell::new(vec![])), Rc::new(RefCell::new(None)));
    let l = log.clone();
    let d = promise(Far { tell: Box::new(move |w, _, _| l.borrow_mut().push(w.into())), link, path: path.into(), queue: NSOperationQueue::new() });
    let kind = NSString::from_str("public.data");
    let p = NSFilePromiseProvider::initWithFileType_delegate(NSFilePromiseProvider::alloc(), &kind, ProtocolObject::from_ref(&*d));
    let file: Retained<NSString> = unsafe { msg_send![&*d, filePromiseProvider: &*p, fileNameForType: &*kind] };
    let url = NSURL::fileURLWithPath(&NSString::from_str(&format!("{dir}/{file}")));
    let b = bad.clone();
    let done = block2::RcBlock::new(move |e: *mut NSError| *b.borrow_mut() = Some(!e.is_null()));
    let _: () = unsafe { msg_send![&*d, filePromiseProvider: &*p, writePromiseToURL: &*url, completionHandler: &*done] };
    let r = (file.to_string(), bad.borrow().expect("tamamlandı denmedi"), log.borrow().clone());
    r
}

/// Fare düğmesi hâlâ basılıyken çağrılır; sürüklemeyi sisteme devreder.
pub fn start(app: AppHandle, view: &Webview, link: Option<Link>, items: Vec<Item>) -> Res<()> {
    let (tx, rx) = std::sync::mpsc::channel();
    view.with_webview(move |p| {
        let r = MainThreadMarker::new().ok_or("ana iş parçacığı değil".to_string()).and_then(|mtm| {
            // SAFETY: wry'nin verdiği işaretçi yaşayan bir WKWebView, yani NSView.
            let view = unsafe { (p.inner() as *mut NSView).as_ref() }.ok_or("görünüm yok")?;
            begin(mtm, app, view, link, items)
        });
        let _ = tx.send(r);
    })
    .map_err(|x| x.to_string())?;
    rx.recv().map_err(|x| x.to_string())?
}

fn begin(mtm: MainThreadMarker, app: AppHandle, view: &NSView, link: Option<Link>, items: Vec<Item>) -> Res<()> {
    if NSEvent::pressedMouseButtons() & 1 == 0 {
        return Err("fare bırakılmış".into());
    }
    let window = view.window().ok_or("pencere yok")?;
    let at = window.mouseLocationOutsideOfEventStream();
    let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
        NSEventType::LeftMouseDragged, at, NSEventModifierFlags::empty(), NSProcessInfo::processInfo().systemUptime(), window.windowNumber(), None, 0, 1, 1.0,
    )
    .ok_or("olay kurulamadı")?;
    let here = view.convertPoint_fromView(at, None);
    let work = NSWorkspace::sharedWorkspace();
    let list: Vec<_> = items
        .into_iter()
        .enumerate()
        .map(|(i, x)| {
            let (writer, icon): (Retained<ProtocolObject<dyn NSPasteboardWriting>>, _) = if let Some(l) = &link {
                let queue = QUEUE.with(|q| {
                    q.get_or_init(|| {
                        let q = NSOperationQueue::new();
                        q.setMaxConcurrentOperationCount(2);
                        q
                    })
                    .clone()
                });
                #[allow(deprecated)]
                let icon = if x.dir { work.iconForFile(&NSString::from_str("/usr")) } else { work.iconForFileType(&NSString::from_str(name(&x.path).rsplit_once('.').map_or("", |e| e.1))) };
                let a = app.clone();
                let tell: Tell = Box::new(move |what, host, why| drop(a.emit_to("main", "drag-file", (what, host, why))));
                let d = promise(Far { tell, link: l.clone(), path: x.path, queue });
                let p = NSFilePromiseProvider::initWithFileType_delegate(
                    NSFilePromiseProvider::alloc(), &NSString::from_str(if x.dir { "public.folder" } else { "public.data" }), ProtocolObject::from_ref(&*d),
                );
                // Sağlayıcı temsilcisini tutmaz; iniş bitene kadar yaşasın.
                unsafe { p.setUserInfo(Some(AsRef::<AnyObject>::as_ref(&*d))) };
                (ProtocolObject::from_retained(p), icon)
            } else {
                let f = NSString::from_str(&x.path);
                (ProtocolObject::from_retained(NSURL::fileURLWithPath_isDirectory(&f, x.dir)), work.iconForFile(&f))
            };
            let d = NSDraggingItem::initWithPasteboardWriter(NSDraggingItem::alloc(), &writer);
            let off = 4.0 * i.min(5) as f64;
            let r = NSRect::new(NSPoint::new(here.x - 24.0 + off, here.y - 24.0 + off), NSSize::new(48.0, 48.0));
            unsafe { d.setDraggingFrame_contents(r, Some(&icon)) };
            d
        })
        .collect();
    SOURCE.with(|s| {
        let s = s.get_or_init(|| {
            let s = Source::alloc(mtm).set_ivars(app);
            unsafe { msg_send![super(s), init] }
        });
        view.beginDraggingSessionWithItems_event_source(&NSArray::from_retained_slice(&list), &event, ProtocolObject::from_ref(&**s));
    });
    Ok(())
}
