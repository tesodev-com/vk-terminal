/** Uygulama içi sürükleme. Bırakılabilir yerler: [data-drop="dir|term|tab"] */
import { t } from './i18n.svelte'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { listen } from '@tauri-apps/api/event'
import { ipc } from './ipc'
import { drop, sameHost, tabs, type Session } from './session.svelte'
import { base, posix } from './shell'
import { mac } from './term'
import { ui } from './ui.svelte'

class Drag {
  from = $state.raw<Session | null>(null)
  paths = $state.raw<string[]>([])
  on = $state(false)
  x = $state(0)
  y = $state(0)
  copy = $state(false)
  target = $state.raw<HTMLElement | null>(null)
  label = $derived(this.paths.length === 1 ? base(this.paths[0]) : t('{0} öğe', this.paths.length))
  #hover = 0
  /** Pencereden çıkıp sisteme devredilen sürükleme; geri dönerse yine içeriden sayılır */
  #out: { from: Session; paths: string[] } | null = null

  #at(x: number, y: number) {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-drop]') ?? null
    if (el === this.target) return
    this.target?.classList.remove('drop')
    el?.classList.add('drop')
    this.target = el
    clearTimeout(this.#hover)
    // Sekmenin üstünde bekleyince o sekme açılır; böylece yerel ile uzak arasında taşınır.
    if (el?.dataset.drop === 'tab') this.#hover = window.setTimeout(() => (tabs.key = Number(el.dataset.key)), 450)
  }
  #end() {
    clearTimeout(this.#hover)
    this.target?.classList.remove('drop')
    this.target = null
    this.on = false
  }
  #drop(from: Session | null, paths: string[], copy: boolean) {
    const el = this.target
    this.#end()
    const to = tabs.list.find((s) => s.key === Number(el?.dataset.key))
    if (!el || !to) return
    // Terminalin üstüne: aynı makinedeyse yolu yazılır, başka makinedeyse dosya oraya aktarılır.
    if (el.dataset.drop === 'term' && sameHost(from?.remote, to.remote)) {
      if (paths.some((p) => /[\x00-\x1f\x7f]/.test(p))) return ui.toast('Ad, terminale güvenle yazılamayan karakterler içeriyor.', true)
      to.term.x.paste(paths.map(from === to ? to.rel : to.shell === 'fish' ? to.q : posix).join(' ') + ' ')
      to.term.x.focus()
    } else drop(from, paths, to, el.dataset.path || (el.dataset.drop === 'term' ? to.cwd : to.path), copy)
  }

  start(ev: PointerEvent, from: Session, items: { path: string; dir: boolean }[]) {
    if (ev.button) return
    const [x0, y0] = [ev.clientX, ev.clientY]
    const paths = items.map((x) => x.path)
    const move = (e: PointerEvent) => {
      if (!this.on) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < 6) return
        this.from = from
        this.paths = paths
        this.on = true
      }
      if (e.clientX < 0 || e.clientY < 0 || e.clientX >= innerWidth || e.clientY >= innerHeight) {
        cancel()
        this.#out = { from, paths }
        ipc.dragOut(from.remote ? from.pid : undefined, items).catch(() => (this.#out = null))
        return
      }
      this.x = e.clientX
      this.y = e.clientY
      this.copy = mac ? e.altKey : e.ctrlKey
      this.#at(e.clientX, e.clientY)
    }
    const stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('keydown', esc, true)
      removeEventListener('blur', cancel)
    }
    const cancel = () => (stop(), this.#end())
    const up = (e: PointerEvent) => {
      stop()
      if (this.on) this.#drop(from, paths, mac ? e.altKey : e.ctrlKey)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), cancel())
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('keydown', esc, true)
    addEventListener('blur', cancel)
  }

  /** Finder'dan ya da masaüstünden bırakılanlar */
  listen() {
    let note: number | undefined
    let left = 0
    listen('drag-end', () => ((this.#out = null), this.#end()))
    listen<[string, string, string]>('drag-file', ({ payload: [what, host, why] }) => {
      if (what === 'start') left++
      else left--
      if (what === 'late') ui.toast('Aktarım uzun sürdü, dosyalar İndirilenler klasörüne kondu.')
      if (what === 'bad') ui.fail(why)
      if (left && note === undefined) note = ui.toast(t('{0} makinesinden alınıyor', host), false, true)
      if (!left && note !== undefined) {
        ui.drop(note)
        note = undefined
        if (what === 'ok') ui.toast('Aktarım tamamlandı.')
      }
    })
    return getCurrentWebview().onDragDropEvent(({ payload: p }) => {
      if (p.type === 'leave') return this.#end()
      // macOS'ta ve Linux'ta konum "fiziksel" denip mantıksal piksel olarak geliyor
      this.#at(p.position.x, p.position.y)
      if (p.type !== 'drop') return
      const o = this.#out
      if (o) this.#drop(o.from, o.paths, false)
      else if (p.paths.length) this.#drop(null, p.paths, true)
      else this.#end()
    })
  }
}
export const drag = new Drag()
