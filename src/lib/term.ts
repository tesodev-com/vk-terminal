import { Terminal, type IMarker } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { ImageAddon } from '@xterm/addon-image'
import { UnicodeGraphemesAddon } from '@xterm/addon-unicode-graphemes'
import { ipc } from './ipc'
import { t } from './i18n.svelte'
import { themeOf, xtermTheme } from './themes'
import { ui } from './ui.svelte'
import type { Session } from './session.svelte'

export const mac = /Mac/.test(navigator.platform)

const FONTS = '"JetBrains Mono", "Symbols Nerd Font Mono", "MesloLGS NF", Menlo, "DejaVu Sans Mono", monospace'
const family = () => (ui.font ? `"${ui.font.replace(/["\\]/g, '')}", ${FONTS}` : FONTS)

export class Term {
  readonly x: Terminal
  readonly search = new SearchAddon()
  #fit = new FitAddon()
  #el?: HTMLElement
  #gl?: WebglAddon

  constructor(private s: Session) {
    const x = (this.x = new Terminal({
      allowProposedApi: true, cursorBlink: true, fontFamily: family(), fontSize: ui.fontSize, lineHeight: 1.2,
      scrollback: 10000, theme: xtermTheme(themeOf(ui.palette)), minimumContrastRatio: 1,
      // Option, Türkçe klavyede @ # { [ yazmak için gerekli; Meta yapma.
      macOptionIsMeta: false, macOptionClickForcesSelection: true, rightClickSelectsWord: true,
      linkHandler: { activate: (ev, uri) => this.#link(ev, uri) },
    }))
    x.loadAddon(this.#fit)
    x.loadAddon(this.search)
    x.loadAddon(new UnicodeGraphemesAddon())
    x.loadAddon(new ImageAddon())
    x.loadAddon(new WebLinksAddon((ev, uri) => this.#link(ev, uri)))
    x.onData((d) => {
      if (s.state === 'closed') return void (d.includes('\r') && s.onEnter())
      ipc.write(s.pid, d)
      s.typed = true
      s.onKey()
      if (d.includes('\r')) s.onEnter()
    })
    // Komuttan komuta atlama: ⌘↑/⌘↓, Linux'ta Ctrl+Shift+↑/↓
    x.attachCustomKeyEventHandler((e) => {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !(mac ? e.metaKey : e.ctrlKey && e.shiftKey)) return true
      if (e.type === 'keydown') this.jump(e.key === 'ArrowUp' ? -1 : 1)
      e.preventDefault()
      return false
    })
    x.onBinary((d) => ipc.write(s.pid, d))
    x.onResize(({ cols, rows }) => s.pid && s.state !== 'closed' && ipc.resize(s.pid, cols, rows))
    x.onWriteParsed(() => s.onOutput())
    x.parser.registerOscHandler(6977, (v) => {
      const i = v.indexOf(';')
      const [k, a] = [v.slice(0, i), v.slice(i + 1)]
      if (k === 's') s.onShell(a)
      else if (k === 'p') s.onPrompt(Number(a) || 0)
      else if (k === 'd') s.onCwd(a)
      else if (k === 'c') s.onCommand(a)
      else if (k === 'o') s.onOpen(a)
      return true
    })
    // Programların panoya yazması (tmux, vim). Okuma isteği bilerek yanıtsız.
    x.parser.registerOscHandler(52, (v) => {
      const d = v.slice(v.indexOf(';') + 1)
      if (d && d !== '?')
        try {
          navigator.clipboard.writeText(new TextDecoder().decode(Uint8Array.from(atob(d), (c) => c.charCodeAt(0)))).catch(() => {})
        } catch {}
      return true
    })
  }
  #link(ev: MouseEvent, uri: string) {
    if (ev.metaKey || ev.ctrlKey) this.s.browse(uri)
  }
  mount(el: HTMLElement) {
    this.#el = el
    this.x.open(el)
    try {
      this.#gl = new WebglAddon()
      this.#gl.onContextLoss(() => (this.#gl?.dispose(), (this.#gl = undefined)))
      this.x.loadAddon(this.#gl)
    } catch {
      this.#gl = undefined // DOM çizici devralır
    }
    // Yazı tipi sonradan yüklenirse satır yüksekliği değişir ve alt satırlar pencerenin dışında kalır: yeniden ölç
    document.fonts.load(`${ui.fontSize}px ${family()}`).then(() => {
      this.x.options.fontFamily = 'monospace'
      this.style()
    }, () => {})
  }
  fit() {
    if (!this.#el?.offsetWidth || !this.#el.offsetHeight) return
    this.#fit.fit()
    // Boyut değişimi harf ölçüsünü tazeleyebilir; ölçü değiştiyse satır sayısı bir kez daha hesaplanır
    this.#fit.fit()
  }
  style() {
    this.x.options.fontFamily = family()
    this.x.options.fontSize = ui.fontSize
    this.x.options.theme = xtermTheme(themeOf(ui.palette))
    this.fit()
  }
  feed(b: ArrayBuffer | number[]) {
    const u = b instanceof ArrayBuffer ? new Uint8Array(b) : Uint8Array.from(b)
    this.x.write(u, () => ipc.ack(this.s.pid, u.length).catch(() => {}))
  }
  /** İmlecin bulunduğu mantıksal satır (kaydırılmış parçaları birleşik), ve `from` işaretinden o satıra kadar olanlar. */
  promptAt(from?: IMarker): { row: number; line: string; prev: string; above: string[] } | null {
    const b = this.x.buffer.active
    if (b.type === 'alternate') return null // vim, less: ekrandaki yazı soru değildir
    const row = b.baseY + b.cursorY
    const lines: string[] = []
    let cur = ''
    const stop = Math.max(0, row - 40, from && !from.isDisposed ? from.line : 0)
    for (let i = row; i >= stop && lines.length < 8; i--) {
      const l = b.getLine(i)
      if (!l) break
      const wrapped = l.isWrapped && i > stop
      cur = l.translateToString(!cur) + cur
      if (!wrapped) (lines.unshift(cur), (cur = ''))
    }
    const line = lines.pop() ?? ''
    return { row, line, prev: lines[lines.length - 1] ?? '', above: lines.map((x) => x.trimEnd()).filter(Boolean) }
  }
  jump(d: number) {
    const top = this.x.buffer.active.viewportY
    const rows = this.s.blocks.filter((b) => !b.mark.isDisposed).map((b) => b.mark.line)
    const to = d < 0 ? rows.filter((r) => r < top).pop() : rows.find((r) => r > top)
    to === undefined ? d > 0 && this.x.scrollToBottom() : this.x.scrollToLine(to)
  }
  /** Biten komutun istem satırına, soldaki boşlukta tıklanabilir bir işaret koyar */
  mark(began: IMarker, ok: boolean, click: (e: MouseEvent) => void): IMarker | undefined {
    const b = this.x.buffer.active
    if (began.isDisposed || b.type === 'alternate') return
    const mark = this.x.registerMarker(Math.max(0, began.line - 1) - b.baseY - b.cursorY)
    const d = mark && this.x.registerDecoration({ marker: mark, width: 1 })
    d?.onRender((el) => {
      if (el.dataset.tip) return
      el.classList.add('cmd-mark', ok ? 'ok' : 'bad')
      el.dataset.tip = t('Bu komutla yapılabilecekler')
      el.addEventListener('mousedown', (e) => e.stopPropagation())
      el.addEventListener('click', click)
      el.addEventListener('contextmenu', click)
    })
    return mark
  }
  /** İşaretten imlece kadar ekrana yazılanlar; kaydırılmış satırlar birleşik */
  textFrom(from?: IMarker, max = 60000): string {
    if (!from || from.isDisposed) return ''
    return this.lines(from.line).map((l) => l.text).join('\n').trimEnd().slice(-max)
  }
  lines(from = 0): { row: number; text: string }[] {
    const b = this.x.buffer.normal
    const out: { row: number; text: string }[] = []
    for (let i = from; i <= b.baseY + b.cursorY; i++) {
      const l = b.getLine(i)
      if (!l) break
      const next = b.getLine(i + 1)?.isWrapped
      if (l.isWrapped && out.length) out[out.length - 1].text += l.translateToString(!next)
      else out.push({ row: i, text: l.translateToString(!next) })
    }
    return out
  }
  tailHas(re: RegExp) {
    const b = this.x.buffer.active
    const end = b.baseY + b.cursorY
    for (let i = end; i > Math.max(-1, end - 6); i--) if (re.test(b.getLine(i)?.translateToString(true) ?? '')) return true
    return false
  }
}
