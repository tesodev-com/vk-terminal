# VK Terminal

[English](README.md) · [Tanıtım sayfası](https://tesodev-com.github.io/vk-terminal/tr/) · [İndir](https://github.com/tesodev-com/vk-terminal/releases/latest)

![Solda dosyalar, sağda aynı klasördeki terminal](docs/img/files.png)

Her sekmesi gerçek bir kabuk olan, yanında aynı klasöre bakan bir masaüstü arayüzü bulunan terminal. Tauri 2 + Svelte 5 + xterm.js. macOS 14+ ve Linux.

Arayüzde yapılan dosya işlemleri terminalde görünür komutlar olarak çalışır (`cd`, `mv`, `mkdir`...). Terminalde yapılanlar da arayüze yansır.

## Kurulum

Paketler [sürümler sayfasında](https://github.com/tesodev-com/vk-terminal/releases/latest): macOS için `.dmg` (Apple ve Intel çip), Linux için `.deb`, `.rpm` ve `.AppImage` (x64 ve ARM).

Mac paketi Apple'a onaylatılmadı. İlk açılışta macOS engellerse Sistem Ayarları → Gizlilik ve Güvenlik → **Yine de Aç** de.

## Kaynaktan çalıştırma

Node 22+, pnpm ve Rust gerekir.

    pnpm install
    pnpm app       # geliştirme
    pnpm bundle    # paket
    pnpm test && pnpm check && (cd src-tauri && cargo test)

## Yapı

| Yer | Görev |
| --- | --- |
| `src-tauri/shell/` | Kabuk entegrasyonu (zsh, bash, fish, sh). Klasörü, komutu ve çıkış kodunu `OSC 6977` ile bildirir |
| `src-tauri/src/pty.rs` | PTY, SSH bağlantısı, komut enjeksiyonu |
| `src-tauri/src/drag_mac.rs`, `src-tauri/src/drag_linux.rs`, `src/lib/drag.svelte.ts` | Sürükle bırak. Uygulamadan Finder'a ya da Linux dosya yöneticisine çıkarma; uzak dosya bırakılınca iner. Linux'ta KDE hedef klasörü D-Bus'tan söyler, öbürleri dosyayı önbellekten alır; 25 saniyeyi aşan aktarım İndirilenler'e konur |
| `src-tauri/src/pty.rs` (`relay`) | İki uzak makine arası: `tar` bu bilgisayardan geçerek akar, diske yazılmaz. İki sunucunun birbirine erişmesi gerekmez |
| `src-tauri/src/browser.rs` | Sekme içi tarayıcı webview'ı, indirmeler, açılır pencereler |
| `src-tauri/src/web_mac.rs` | macOS'ta sayfa soruları (alert, confirm, prompt), site girişi, sertifika ve açılmayan sayfa. Linux'ta WebKitGTK'nın kendi kutuları kullanılır, orada denenmedi |
| `src/lib/session.svelte.ts` | Bir sekmenin durumu, terminal ile arayüz eşitlemesi |
| `src/lib/probe.ts` | Sistem, ağ, kullanıcı bilgisi toplayan betikler; yerelde ve SSH'ta aynıdır |
| `src/lib/catalog.ts` | "Uygulamalar" ekranındaki paketler (brew, apt, dnf, pacman, apk, zypper); yeni uygulama tek satırdır |
| `src/lib/messages.ts` | Çeviriler: Türkçe, İngilizce, Çince, İspanyolca, Almanca. Anahtar Türkçe metnin kendisidir; eksik çeviriyi test yakalar |
| `src/lib/themes.ts` | Temalar |
| `src/lib/ask.ts`, `src/ui/Ask.svelte` | Terminaldeki parola ve onay sorularını tanıyıp kart olarak gösterir |
| `src/lib/archive.ts`, `src/ui/Archive.svelte`, `src/ui/Pack.svelte` | Arşivler: içine bakma, tamamını ya da seçileni açma, sıkıştırma. Aracı (tar, unzip, 7z, unrar, bsdtar) makineye göre seçer, eksikse `Need.svelte` kurmayı önerir |
| `src/lib/ssh.ts`, `src/ui/Ssh.svelte` | ssh anahtarları, `~/.ssh/config` sunucuları, `authorized_keys`, eski kimliği unutma |
| `src/lib/cron.ts`, `src/ui/Jobs.svelte` | Zamanlanmış işler: crontab, sistem cron dosyaları, systemd zamanlayıcıları |
| `src/lib/apps.ts` | Yan çubuk ve hangi ekranların tek düğmede toplandığı |
| `src/lib/disks.ts` | Disk, birim ve klasör boyutu bilgisi |
| `src/lib/perms.ts` | İzin ve sahiplik komutları |
| `src/lib/history.svelte.ts` | Komut geçmişi (`~/.vk-terminal/history.jsonl`, 30 gün) |
| `src/lib/search.ts` | `grep` araması ve desen (regex) oluşturucu |
| `src/lib/traffic.ts` | Canlı ağ trafiği ve alışılmadık durum işaretleri; eşikler `anomalies` içindedir |
| `src-tauri/src/mcp.rs` | MCP köprüsü (`vk-terminal mcp`) ve uygulamanın dinlediği yerel soket |
| `src/lib/mcp.ts`, `src/lib/mcp.svelte.ts`, `src/ui/Mcp.svelte` | Gelen komutu tanıma, onay sırası ve onay ekranı |
| `src/lib/recipes.ts` | "Komutlar" ekranındaki komut formları; yeni komut buraya eklenir |
| `src/lib/finder.ts`, `src/ui/Finder.svelte` | Tek arama kutusu (macOS ⌘K, Linux Ctrl+Shift+P) |
| `src/lib/diagnose.ts` | Hata veren komutun açıklaması ve önerilen düzeltme; yeni hata türü buraya eklenir |
| `src/lib/explain.ts` | Komutu parça parça açıklayan sözlük |
| `src/lib/git.ts`, `src/ui/Git.svelte` | Git ekranı |
| `src/lib/saved.svelte.ts` | Kullanıcının düğmeleri ve kayıtlı sunucular |

## Bu bilgisayar ve bağlanılan makine

İkisinin sistemi farklı olabilir (Mac'ten Linux'a, Linux'tan Mac'e). Kısayollar, pencere ve menü için `term.ts` içindeki `mac`, makinede çalışacak komutlar için `session.mac` kullanılır.

Dosya aktarımı sırayla SFTP, eski scp ve ssh içinden `tar` dener. Uzak kabukta UTF-8 olmayan dil ayarı, makinede varsa UTF-8 olanla değiştirilir.

## MCP

Ayarlar'dan açılır; başlangıçta kapalıdır. Claude Code için kurulum komutu aynı yerde hazır durur (`claude mcp add vk-terminal -- <uygulama> mcp`).

Araçlar: `list_tabs`, `run_command`, `propose_file_change`, `read_file`, `read_terminal`. "Önce bana sor" modunda sekme listesi dışındaki her istek onay bekler. "Doğrudan erişim" sormadan çalıştırır, yalnız bildirim gösterir.

## Güvenlik kararları

- MCP ağ portu açmaz; yalnız bu kullanıcının erişebildiği bir soket kullanır. Aynı kullanıcıyla çalışan her program istek gönderebilir.
- Doğrudan erişim yalnız uyarı onaylanınca açılır ve uygulama kapanınca "Önce bana sor"a döner.
- Zincirlenmiş komutlar (`;`, `|`, `&&`...) tanıdık bir iş gibi gösterilmez, komutun tamamı açıkça gösterilir.
- Geçmişe parola ya da anahtar içeriyor gibi görünen ve boşlukla başlayan komutlar yazılmaz. Bu tahmine dayanır, her sırrı yakalamaz.

- Parola kartına yazılan yanıt yalnız o an soran komuta iletilir; diske, günlüğe ya da ayarlara yazılmaz. İsteyen doğrudan terminale de yazabilir.
- Uzak makineye tek ssh bağlantısı üzerinden erişilir (ControlMaster). Bağlantı koparsa arkada yenisi kurulmaz.
- Uzak sekmenin tarayıcısı ssh üzerindeki bir SOCKS5 vekilinden çıkar ve kendi geçici veri deposunu kullanır. Vekil 127.0.0.1 dinler; bağlantı açıkken bu bilgisayardaki diğer programlar da onu kullanabilir. `localhost` adresleri ayrı bir port tüneliyle açılır.
- Doğrulanamayan sertifika yalnız kullanıcı onaylarsa, o sertifikaya özel ve uygulama kapanana kadar kabul edilir. Site parolaları saklanmaz. Kamera ve mikrofon isteği reddedilir.
- Tarayıcıda `http` sayfalara izin verilir (`src-tauri/Info.plist`); uygulamanın kendi arayüzü için geçerli değildir.
- Tarayıcıda açılan sitelerin uygulama komutlarına erişimi yoktur (`capabilities/main.json`).
- Hata kartının önerdiği düzeltme kendiliğinden çalışmaz. Program çıktısından yalnız dar bir kalıba uyan parçalar (port, dal, betik adı) düzeltmeye girer.
- Kayıtlı sunucularda parola tutulmaz. Sunucu penceresi açılınca listedeki makinelerin SSH portuna kısa bir bağlantı denenir, giriş yapılmaz.
- Düğmeler komutu düz metin olarak bu bilgisayarda saklar; içine parola yazılmamalıdır.

## Lisans

[MIT](LICENSE) © 2026 Tesodev
