/** Bir sekme: bir kabuk ve onunla aynı klasöre bakan arayüz. */
import { apps, groupOf } from './apps'
import { t } from './i18n.svelte'
import { tick } from 'svelte'
import type { IMarker } from '@xterm/xterm'
import { askKind, askLine, clean, confirmWords, type AskKind } from './ask'
import { mac, Term } from './term'
import { ipc, type Remote } from './ipc'
import { diagnose, type Issue } from './diagnose'
import { history, secret, type Source } from './history.svelte'
import { pins } from './saved.svelte'
import { ui } from './ui.svelte'
import { listScript, parseList, whereScript, type Entry } from './probe'
import { base, inside, join, posix, quoter, relative, type Quote, parent } from './shell'

export type View = 'desk' | 'split' | 'term'
export type AppId = 'files' | 'editor' | 'web' | 'commands' | 'search' | 'history' | 'git' | 'apps' | 'services' | 'system' | 'disks' | 'network' | 'users' | 'jobs' | 'ssh'
/** Terminaldeki programın sorusu. `open`: kart görünür; kapatılırsa kullanıcı terminalde yanıtlar. */
export interface Ask { kind: AskKind; text: string; context: string[]; cmd: string; words: [string, string]; focus: boolean; open: boolean }
export interface Doc { path: string; dirty: boolean }

let keys = 0
export class Session {
  readonly key = ++keys
  readonly term: Term
  readonly remote?: Remote
  pid = $state(0)
  state = $state<'starting' | 'ready' | 'running' | 'closed'>('starting')
  shell = $state('')
  /** Terminalin klasörü */
  cwd = $state('')
  /** Arayüzün gösterdiği klasör; terminal meşgulken geçici olarak ayrılabilir */
  path = $state('')
  back = $state<string[]>([])
  fwd = $state<string[]>([])
  last = $state<{ cmd: string; code: number | null; denied: boolean } | null>(null)
  view = $state<View>('split')
  app = $state<AppId>('files')
  ratio = $state(0.56)
  admin = $state(false)
  ask = $state<Ask | null>(null)
  /** Soru göründüğünden beri terminale elle bir şey yazıldı */
  typed = false
  #askTimer = 0
  /** Sorunun bağlamı bu satırdan başlar */
  #from?: IMarker
  #answered?: IMarker
  #byGui = false
  /** Çalışan komutun çıktısı buradan başlar */
  #began?: IMarker
  /** Son komutun ekrana yazdıkları */
  output = ''
  #startedAt = 0
  issue = $state<Issue | null>(null)
  /** Biten son komutlar ve çıktıları */
  blocks: { cmd: string; code: number; out: string; mark: IMarker }[] = []
  #source: Source = 'user'
  #client = ''
  home = $state('')
  /** Klasör içeriği değişti; Dosyalar yeniden okusun */
  rev = $state(0)
  openFile = $state<{ path: string; line?: number } | null>(null)
  /** Başka bir ekrandan gelen arama metni; ekran okuyunca siler */
  seed = $state<{ app: AppId; text: string; out?: { cmd: string; text: string } } | null>(null)
  /** Komutlar ekranında seçili olan */
  recipe = $state('')
  webUrl = $state('')
  webTo = $state<{ url: string } | null>(null)
  dirty = $state(false)
  /** Editörde açık dosya sayısı; hiç yoksa Editör menüde görünmez */
  docs = $state(0)
  hasScreen = (id: AppId) => id !== 'editor' || this.docs > 0 || this.app === 'editor'
  synced = $derived(this.path === this.cwd)
  title = $derived(this.remote?.host.replace(/^.*@/, '') ?? (!this.path ? t('Yeni sekme') : this.path === this.home ? t('Ev') : base(this.path || '/')))

  /** Bağlanılan makinenin sistemi (uname) ve görünen adı. Uzak sekmede bu bilgisayarın sistemine bakma. */
  #sys = $state('')
  system = $state('')
  mac = $derived(this.remote ? this.#sys === 'Darwin' : mac)

  #widget = false
  #waiters: ((code: number) => void)[] = []
  #nav: 'push' | 'keep' = 'push'
  #timer = 0

  constructor(remote?: Remote, private start?: string) {
    this.remote = remote
    this.term = new Term(this)
  }

  async spawn() {
    this.state = 'starting'
    this.shell = ''
    this.term.x.reset()
    if (this.pid) {
      ipc.webClose(this.pid)
      ipc.close(this.pid)
    }
    const { cols, rows } = this.term.x
    try {
      if (!this.remote) this.home = await ipc.home()
      this.pid = await ipc.open(
        { shell: ui.shell || undefined, cwd: this.path || this.start, cols, rows, remote: this.remote },
        (m) => ('exit' in m ? this.#exited(m.exit) : this.term.feed(m)),
      )
      this.term.fit()
      if (!this.remote) {
        clearInterval(this.#timer)
        this.#timer = window.setInterval(() => this.#probe(), 1000)
      }
    } catch (x) {
      this.state = 'closed'
      ui.fail(x)
    }
  }
  /** Entegrasyonu olmayan kabuklarda (nu, tcsh...) klasörü işletim sisteminden öğren. */
  async #probe() {
    if (this.shell || !this.pid || this.state === 'closed') return
    const [cwd, idle] = await ipc.probe(this.pid).catch(() => [null, false] as const)
    if (this.shell || (this.state as string) === 'closed') return
    if (idle && this.state !== 'ready') this.onPrompt(0)
    else if (!idle) this.state = 'running'
    if (cwd && cwd !== this.cwd) this.onCwd(cwd)
  }
  #exited(code: number) {
    this.state = 'closed'
    this.#clearAsk()
    this.admin = this.#dropSudo = false
    this.#waiters.splice(0).forEach((f) => f(code || 1))
    if (this.remote && !this.cwd) this.view = 'split'
    this.term.x.write(`\r\n\x1b[2m${this.remote ? t('Bağlantı kapandı') : t('Kabuk kapandı')} (${code}). ${t("Yeniden başlatmak için Enter'a bas.")}\x1b[0m\r\n`)
  }
  dispose() {
    clearInterval(this.#timer)
    if (this.pid) {
      ipc.webClose(this.pid)
      ipc.close(this.pid)
    }
    this.term.x.dispose()
  }

  // ---- terminalden gelenler
  onShell(v: string) {
    const [name, w] = v.split(':')
    this.shell = name
    this.#widget = w === '1'
    if (this.remote) ipc.exec(this.pid, whereScript).then((o) => ([this.home, this.#sys, this.system] = o.stdout.split('\n'))).catch(() => {})
  }
  onCommand(cmd: string) {
    this.state = 'running'
    this.stubborn = false
    this.last = { cmd, code: null, denied: false }
    this.issue = null
    this.#startedAt = Date.now()
    this.#from = this.#began = this.term.x.registerMarker(0)
  }
  onPrompt(code: number) {
    const was = this.state
    this.state = 'ready'
    this.stubborn = false
    this.#clearAsk()
    if (was === 'running' && this.last && this.last.code === null) {
      this.last.code = code
      this.output = this.term.textFrom(this.#began)
      const by = this.#source
      this.#remember(this.last.cmd, code)
      this.#finish(this.last.cmd, code, by)
      this.last.denied = code !== 0 && !/^\s*sudo\b/.test(this.last.cmd) && this.term.tailHas(/permission denied|not permitted|must be root|are you root|izin verilmedi|erişim engellendi/i)
    }
    this.rev++
    if (was === 'running') this.#waiters.splice(0).forEach((f) => f(code))
    if (this.#dropSudo) {
      this.#dropSudo = false
      if (!this.admin) setTimeout(() => this.run('sudo -k').catch(() => (this.#dropSudo = true)))
    }
  }
  #finish(cmd: string, code: number, by: Source) {
    const out = this.output
    if (by !== 'mcp') this.issue = diagnose(cmd, code, out, this.mac)
    const mark = this.#began && this.term.mark(this.#began, code === 0, (e) => (e.preventDefault(), e.stopPropagation(), this.#blockMenu(e, cmd, out)))
    if (mark) {
      this.blocks = [...this.blocks.filter((b) => !b.mark.isDisposed), { cmd, code, out, mark }]
      // Eski çıktılar bellekte birikmesin; işaretleri durur
      for (const b of this.blocks.slice(0, -40)) b.out = ''
    }
    const sec = Math.round((Date.now() - this.#startedAt) / 1000)
    if (ui.notify && sec >= 20 && (!document.hasFocus() || tabs.key !== this.key))
      ipc.notify(code ? t('Komut hatayla bitti') : t('Komut bitti'), `${secret(cmd) ? '' : cmd.slice(0, 120)}\n${t('{0}, {1} sn', this.title, sec)}`.trim()).catch(() => {})
  }
  #blockMenu(e: MouseEvent, cmd: string, out: string) {
    const copy = (v: string) => navigator.clipboard.writeText(v).then(() => ui.toast('Kopyalandı.')).catch(ui.fail)
    ui.menu = {
      x: e.clientX, y: e.clientY,
      items: [
        { label: t('Çıktısını kopyala'), off: !out, act: () => copy(out) },
        { label: t('Çıktısında ara…'), off: !out, act: () => ((this.seed = { app: 'search', text: '', out: { cmd, text: out } }), this.show('search'), this.view === 'term' && (this.view = 'split')) },
        null,
        { label: t('Komutu kopyala'), act: () => copy(cmd) },
        { label: t('Terminale yaz, çalıştırma'), off: !this.canRun, act: () => (this.term.x.paste(cmd), this.focusTerm()) },
        { label: t('Ne yaptığını açıkla'), act: () => (ui.explain = cmd) },
        { label: t('Düğme yap…'), act: () => pinIt(cmd) },
      ],
    }
  }
  #remember(cmd: string, code: number) {
    const by = this.#source
    this.#source = 'user'
    // Arayüzde gezinmek geçmişi doldurmasın
    if (by === 'gui' && /^(cd |sudo -[kv]$)/.test(cmd)) return
    history.add({ at: Date.now(), cmd, cwd: this.cwd, host: this.remote?.host ?? '', code, by, ...(by === 'mcp' && { client: this.#client }) })
  }
  onCwd(p: string) {
    const first = !this.cwd
    const detached = !first && !this.synced
    this.cwd = p
    if (detached && this.#nav === 'push' && this.#pendingCd) {
      // Terminal meşgulken arayüzde gezilmişti; şimdi terminal onu izlesin.
      const to = this.path
      this.#pendingCd = false
      queueMicrotask(() => this.go(to))
      return
    }
    if (p !== this.path) {
      if (!first && this.#nav === 'push') {
        this.back.push(this.path)
        this.fwd = []
      }
      this.path = p
    }
    this.#nav = 'push'
  }
  #pendingCd = false
  #dropSudo = false
  /** Kullanıcı Enter'a bastı: komut başlangıcını bildirmeyen kabuklarda araya girme. */
  onEnter() {
    this.#byGui = false
    if (this.state === 'closed') this.spawn()
    else if (this.shell && !this.#widget && this.state === 'ready' && this.remote) this.state = 'running'
  }
  onOpen(target: string) {
    // Bunu ekrana basılan herhangi bir çıktı tetikleyebilir: yalnız dosya ve yerel sunucu açılır.
    if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(target)) this.browse(target)
    else if (target.startsWith('/')) this.edit(target)
  }

  onOutput() {
    // Akıp giden çıktı soru sanılmasın: satır bir süre yerinde durmalı
    clearTimeout(this.#askTimer)
    if (this.state === 'running' || (this.remote && this.state === 'starting')) this.#askTimer = window.setTimeout(() => this.#look(), 180)
  }
  #look() {
    const p = this.term.promptAt(this.#from)
    const line = p ? askLine(p.line, p.prev) : ''
    const kind = p && askKind(line)
    if (!p || !kind) return void (this.ask = null)
    if (this.#answered && !this.#answered.isDisposed && this.#answered.line === p.row) return
    const text = line.trim()
    if (this.ask?.text === text) return
    this.typed = false
    this.ask = { kind, text, context: line === p.line ? p.above : p.above.slice(0, -1), cmd: this.last?.code === null ? this.last.cmd : '', words: confirmWords(line), focus: this.#byGui || this.view === 'desk' || !this.term.x.textarea?.matches(':focus'), open: true }
  }
  /** "Bir tuşa bas" sorusu terminalden yanıtlandı; bu tuş ekrana yazılmayabilir, kart açık kalmasın */
  onKey() {
    if (this.ask?.kind !== 'enter') return
    this.ask = null
    this.#answered = this.term.x.registerMarker(0)
    this.#from = this.term.x.registerMarker(1)
  }
  #clearAsk() {
    clearTimeout(this.#askTimer)
    this.ask = null
    this.#answered = undefined
  }
  #cancelled = false
  /** Bekleyen soruyu yanıtlar; `null` komutu iptal eder. Yanıt hiçbir yerde saklanmaz. */
  answer(v: string | null) {
    if (!this.ask) return
    this.#cancelled = v === null
    this.ask = null
    this.#answered = this.term.x.registerMarker(0)
    // Yeniden sorulursa kartta yalnız yeni çıktı görünsün
    this.#from = this.term.x.registerMarker(1)
    // Terminale yarım yazılmış bir şey varsa önce satırı sil (Ctrl-U)
    ipc.write(this.pid, v === null ? '\x03' : (this.typed ? '\x15' : '') + clean(v) + '\r')
  }
  /** İlk istek kibarca (Ctrl-C) gider; komut buna uymazsa düğme zorla durdurmaya (Ctrl-\\) döner */
  stubborn = $state(false)
  stop() {
    if (this.state !== 'running') return
    this.term.x.input(this.stubborn ? '\x1c' : '\x03')
    const at = this.#startedAt
    setTimeout(() => (this.stubborn = this.state === 'running' && this.#startedAt === at), 1500)
  }
  dismissAsk() {
    if (this.ask) this.ask.open = false
    this.focusTerm()
  }
  focusTerm() {
    if (this.view === 'desk') this.view = 'split'
    tick().then(() => this.term.x.focus())
  }

  // ---- arayüzden terminale
  get canRun() {
    return this.state === 'ready'
  }
  get q(): Quote {
    return quoter(this.shell)
  }
  rel = (p: string) => this.q(relative(p, this.cwd))

  /** Komutu terminalde görünür biçimde çalıştırır, çıkış kodunu döndürür. */
  async run(cmd: string, show = false, client = ''): Promise<number> {
    if (show && this.view === 'desk') this.view = 'split'
    if (!this.canRun) throw t('Terminal şu an başka bir iş yapıyor. Bitince yeniden dene.')
    this.onCommand(cmd)
    this.#byGui = true
    this.#source = client ? 'mcp' : 'gui'
    this.#client = client
    const done = new Promise<number>((r) => this.#waiters.push(r))
    try {
      await ipc.run(this.pid, cmd, this.#widget)
    } catch (x) {
      this.#waiters.pop()
      this.#source = 'user'
      this.last = null
      this.state = x === 'mesgul' ? 'running' : 'ready'
      throw x === 'mesgul' ? t('Terminal şu an başka bir iş yapıyor. Bitince yeniden dene.') : x
    }
    return done
  }

  async go(to: string, how: 'push' | 'keep' = 'push') {
    if (to === this.path && this.synced) return
    if (!this.canRun) {
      if (how === 'push') {
        this.back.push(this.path)
        this.fwd = []
      }
      this.path = to
      this.#pendingCd = true
      return
    }
    this.#nav = how
    const r = to === this.home ? '~' : this.rel(to)
    try {
      if ((await this.run(`cd ${r}`)) !== 0) {
        this.#nav = 'push'
        this.path = this.cwd
        ui.toast(this.last?.denied ? t('Bu klasöre girme yetkin yok.') : t('Klasöre girilemedi.'), true)
      }
    } catch (x) {
      this.#nav = 'push'
      ui.fail(x)
    }
  }
  goBack() {
    const p = this.back.pop()
    if (p === undefined) return
    this.fwd.push(this.path)
    this.go(p, 'keep')
  }
  goFwd() {
    const p = this.fwd.pop()
    if (p === undefined) return
    this.back.push(this.path)
    this.go(p, 'keep')
  }

  /**
   * Dosya işlemi. Terminal boştaysa görünür komut olarak, meşgulse arkada çalışır.
   * `make`, yolları alıntılayan fonksiyonu alıp komutu kurar.
   */
  async op(make: (p: (path: string) => string) => string): Promise<boolean> {
    try {
      if (this.canRun) {
        const cmd = make(this.rel)
        const code = await this.run(this.admin ? `sudo ${cmd}` : cmd, this.admin)
        if (code !== 0) ui.toast(this.last?.denied ? t('Buna yetkin yok. Yönetici modunu açıp yeniden deneyebilirsin.') : t('İşlem tamamlanamadı; ayrıntısı terminalde.'), true)
        return code === 0
      }
      if (this.admin) throw t('Yönetici işlemleri için terminalin boşta olması gerekiyor.')
      const o = await ipc.exec(this.pid, make(posix))
      if (o.code !== 0) throw o.stderr
      this.rev++
      return true
    } catch (x) {
      ui.fail(x)
      return false
    }
  }

  async setAdmin(on: boolean) {
    try {
      if (!on) {
        this.admin = false
        if (this.canRun) await this.run('sudo -k')
        else if (this.state === 'running') {
          // sudo yetkisi bu terminale bağlı; ancak kabuk boşa çıkınca bırakılabilir
          this.#dropSudo = true
          ui.toast('Yönetici modu kapandı. Çalışan komut bitince sudo yetkisi de bırakılacak.')
        }
        return
      }
      this.#cancelled = false
      this.admin = (await this.run('sudo -v')) === 0
      // Parola sorusundan vazgeçmek hata değil (kartta Vazgeç ya da terminalde Ctrl-C)
      if (!this.admin && !this.#cancelled && !/a password is required/.test(this.output)) ui.toast('Yönetici yetkisi alınamadı.', true)
    } catch (x) {
      ui.fail(x)
    }
  }
  retryAsAdmin() {
    const c = this.last?.cmd
    if (!c) return
    // Boru, yönlendirme ve && içeren komutun tamamı yetkili çalışsın
    const simple = !/[|&;<>()$`\n]/.test(c)
    this.run(simple ? `sudo ${c}` : `sudo sh -c ${this.q(c)}`, true).catch(ui.fail)
  }

  // ---- dosyalar
  async list(path: string): Promise<Entry[]> {
    if (!this.remote) return ipc.list(path)
    const o = await ipc.exec(this.pid, listScript(path))
    if (o.code !== 0) throw o.stderr
    return parseList(o.stdout)
  }
  /** Dosyayı yazar; yönetici modunda ya da `sudo` istenince görünür bir sudo komutuyla. */
  async save(path: string, text: string, sudo = this.admin, client = '') {
    if (!sudo) return void (await ipc.save(this.pid, path, text))
    const tmp = await ipc.save(this.pid, path, text, true)
    const code = await this.run(`sudo cp ${posix(tmp)} ${this.rel(path)}`, true, client).finally(() => ipc.exec(this.pid, `rm -f ${posix(tmp)}`))
    if (code !== 0) throw t('Kaydedilemedi; ayrıntısı terminalde.')
  }
  #before: { app: AppId; view: View } = { app: 'files', view: 'split' }
  show(app: AppId) {
    if (app === 'editor' && this.app !== 'editor') this.#before = { app: this.app, view: this.view }
    this.app = app
    const g = groupOf(app)
    if (g) this.#lastIn[g[0]] = app
  }
  #lastIn: Partial<Record<AppId, AppId>> = {}
  /** Yan çubuktan: gruptaki en son bakılan ekrana döner */
  enter = (id: AppId) => this.show(this.#lastIn[id] ?? id)
  takeSeed(app: AppId, use: (text: string, out?: { cmd: string; text: string }) => void) {
    if (this.seed?.app !== app) return
    const { text, out } = this.seed
    this.seed = null
    use(text, out)
  }
  /** Yol klasörse oraya gider, dosyaysa editörde açar */
  async openPath(to: string) {
    const hit = (await this.list(parent(to)).catch(() => [])).find((x) => join(parent(to), x.name) === to)
    if (hit && !hit.dir) return this.edit(to)
    if (this.view === 'term') this.view = 'split'
    if (this.app === 'web' || this.app === 'editor' || hit) this.show('files')
    await this.go(to)
  }
  edit(path: string, line?: number) {
    this.show('editor')
    this.openFile = { path, line }
    if (this.view === 'term') {
      this.#before.view = 'term'
      this.view = 'split'
    }
  }
  /** Editörde açık dosya kalmadı: açmadan önceki ekrana dön. */
  leaveEditor() {
    if (this.app !== 'editor') return
    this.app = this.#before.app
    if (this.#before.view === 'term') this.view = 'term'
    this.#before = { app: 'files', view: 'split' }
  }
  /** Uzak makinedeki localhost, ssh tüneliyle burada açılır. */
  async browse(url: string) {
    try {
      const u = new URL(url)
      if (this.remote && /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/.test(u.hostname)) {
        u.port = String(await ipc.forward(this.pid, Number(u.port) || (u.protocol === 'https:' ? 443 : 80)))
        u.hostname = 'localhost'
      } else if (/^(0\.0\.0\.0|\[::\])$/.test(u.hostname)) u.hostname = 'localhost'
      this.webTo = { url: u.href }
      this.app = 'web'
      if (this.view === 'term') this.view = 'split'
    } catch (x) {
      ui.fail(x)
    }
  }
}

/** Komutu terminalin altındaki düğmelere ekler */
export async function pinIt(cmd: string) {
  const name = await ui.ask({ title: t('Düğmenin adı'), body: cmd, ok: t('Ekle'), input: { value: cmd.split(/\s+/).slice(0, 2).join(' ') } })
  if (name?.trim()) pins.add(name.trim(), cmd)
}

// ---- sekmeler
class Tabs {
  list = $state<Session[]>([])
  key = $state(0)
  active = $derived(this.list.find((s) => s.key === this.key))
  add(remote?: Remote, cwd?: string) {
    const s = new Session(remote, cwd)
    this.list.push(s)
    this.key = s.key
    return s
  }
  async close(s: Session) {
    if (s.dirty && !(await ui.confirm(t('Kaydedilmemiş değişiklikler var'), t('Sekme kapanırsa editördeki değişiklikler kaybolur.'), t('Kaydetmeden kapat')))) return
    if (s.state === 'running' && s.last && !(await ui.confirm(t('Bu sekmede bir komut çalışıyor'), s.last.cmd, t('Durdur ve kapat')))) return
    const i = this.list.indexOf(s)
    if (i < 0) return
    this.list.splice(i, 1)
    if (this.key === s.key) this.key = this.list[Math.min(i, this.list.length - 1)]?.key ?? 0
    s.dispose()
    if (!this.list.length) this.add()
  }
  step(d: number) {
    const i = this.list.findIndex((s) => s.key === this.key)
    this.key = this.list[(i + d + this.list.length) % this.list.length].key
  }
  save() {
    const tabs = this.list.map((s) => ({ remote: s.remote, path: s.remote ? undefined : s.path, view: s.view, app: s.app, ratio: s.ratio, on: s.key === this.key }))
    localStorage.setItem('tabs', JSON.stringify(tabs))
  }
  restore() {
    let old: any[] = []
    let on = 0
    try {
      old = JSON.parse(localStorage.getItem('tabs') ?? '[]')
    } catch {}
    // Uzak sekmeler kendiliğinden bağlanmaz: açılışta parola sorulmasın.
    for (const o of old.filter((o) => !o.remote)) {
      const s = this.add(undefined, o.path || undefined)
      s.view = o.view ?? 'split'
      s.app = apps.some(([id]) => id === o.app) && !['editor', 'web'].includes(o.app) ? o.app : 'files'
      if (o.on) on = s.key
      s.ratio = o.ratio ?? s.ratio
    }
    if (!this.list.length) this.add()
    this.key = on || this.list[0].key
  }
}
export const tabs = new Tabs()

// ---- taşıma ve kopyalama
/** from: null ise Finder gibi dış bir kaynaktan, yerel makineden */
type Place = Pick<Session, 'pid' | 'remote' | 'list' | 'op' | 'rev'>
export const sameHost = (a?: Remote, b?: Remote) => a?.host === b?.host && (a?.port ?? 22) === (b?.port ?? 22)
/** Uzak dosyaları bu bilgisayarın indirilenler klasörüne alır */
export async function download(from: Session, paths: string[]) {
  const here: Place = { pid: 0, remote: undefined, rev: 0, list: ipc.list, op: async () => false }
  await drop(from, paths, here, await ipc.downloads(), true)
}
export async function drop(from: Session | null, paths: string[], to: Place, dest: string, copy: boolean) {
  const same = from === to
  // Aynı makinenin iki sekmesi arasında dosya ağdan geçmez, orada kopyalanır.
  const near = same || sameHost(from?.remote, to.remote)
  if (near) paths = paths.filter((p) => join(dest, base(p)) !== p)
  if (!paths.length) return
  if (near && paths.some((p) => inside(dest, p))) return ui.toast('Bir klasör kendi içine konamaz.', true)
  try {
    const there = new Set((await to.list(dest)).map((x) => x.name))
    const clash = paths.map(base).filter((n) => there.has(n))
    if (clash.length && !(await ui.confirm(clash.length > 1 ? t('{0} öğe hedefte zaten var', clash.length) : t('"{0}" hedefte zaten var', clash[0]), t('Devam edersen aynı adlı dosyaların üzerine yazılır.'), t('Üzerine yaz')))) return
    if (near) {
      await to.op((p) => `${copy || !same ? 'cp -R' : 'mv -f'} ${paths.map(p).join(' ')} ${p(dest)}`)
      return
    }
    const up = !!to.remote
    const host = (up ? to : from!).remote!.host
    const relay = from?.remote && to.remote
    const note = ui.toast(relay ? t('{0} öğe {1} makinesinden {2} makinesine gönderiliyor', paths.length, from.remote!.host, host)
      : t(up ? '{0} öğe {1} makinesine gönderiliyor' : '{0} öğe {1} makinesinden alınıyor', paths.length, host), false, true)
    try {
      if (relay) await ipc.relay(from.pid, to.pid, paths, dest)
      else await ipc.transfer((up ? to : from!).pid, up, paths, dest)
      ui.toast('Aktarım tamamlandı.')
    } finally {
      ui.drop(note)
    }
    to.rev++
  } catch (x) {
    ui.fail(x)
  }
}
