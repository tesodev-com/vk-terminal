/** Pencere genelindeki durum: ayarlar, bildirimler, iletişim kutuları, menüler. */
import { t } from './i18n.svelte'
export interface MenuItem { label: string; key?: string; danger?: boolean; off?: boolean; act: () => void }
export interface Ask {
  title: string; body?: string; ok: string; danger?: boolean
  /** Tek düğmeli bilgi kutusu */
  alone?: boolean
  input?: { value: string; hint?: string; select?: number; list?: string[]; empty?: boolean }
  /** İkinci, gizli alan (site girişi) */
  secret?: { hint: string; set: (v: string) => void }
}

const saved = JSON.parse(localStorage.getItem('settings') ?? '{}')

class Ui {
  palette = $state<string>(saved.palette ?? 'pine')
  theme = $state<'auto' | 'light' | 'dark'>(saved.theme ?? 'auto')
  fontSize = $state<number>(saved.fontSize ?? 13)
  font = $state<string>(saved.font ?? '')
  hidden = $state<boolean>(saved.hidden ?? false)
  grid = $state<boolean>(saved.grid ?? true)
  shell = $state<string>(saved.shell ?? '')
  /** Uzun süren komut bitince bildirim */
  notify = $state<boolean>(saved.notify ?? true)

  toasts = $state<{ id: number; text: string; bad: boolean; busy: boolean }[]>([])
  dialog = $state<(Ask & { done: (v: string | null) => void }) | null>(null)
  menu = $state<{ x: number; y: number; items: (MenuItem | null)[] } | null>(null)
  settingsOpen = $state(false)
  /** Tek arama kutusu */
  finder = $state(false)
  servers = $state(false)
  /** Parça parça açıklanan komut */
  explain = $state('')
  /** MCP onay ekranı açık */
  review = $state(false)
  /** Yerel tarayıcı görünümü HTML'in üstünde durur; bir şey açılınca geri çekilmeli. */
  covered = $derived(!!this.dialog || !!this.menu || this.settingsOpen || this.finder || this.servers || !!this.explain || this.review)

  save() {
    const { palette, theme, fontSize, font, hidden, grid, shell, notify } = this
    localStorage.setItem('settings', JSON.stringify({ palette, theme, fontSize, font, hidden, grid, shell, notify }))
  }
  #n = 0
  /** Metin çeviri anahtarı ya da hazır metin olabilir; anahtarsa burada çevrilir */
  toast(text: string, bad = false, busy = false) {
    const id = ++this.#n
    this.toasts.push({ id, text: t(text.trim()), bad, busy })
    if (!busy) setTimeout(() => this.drop(id), bad ? 9000 : 4000)
    return id
  }
  drop(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id)
  }
  fail = (x: unknown) => void this.toast(explain(String(x)), true)
  ask(a: Ask): Promise<string | null> {
    this.dialog?.done(null)
    return new Promise((r) => {
      this.dialog = { ...a, done: (v) => ((this.dialog = null), r(v)) }
    })
  }
  confirm = async (title: string, body: string, ok: string, danger = true) => (await this.ask({ title, body, ok, danger })) !== null
}
export const ui = new Ui()

export function explain(s: string): string {
  if (/permission denied|not permitted|os error (13|1)\b/i.test(s)) return t('Buna yetkin yok. Yönetici modunu açıp yeniden deneyebilirsin.')
  if (/no such file|os error 2\b/i.test(s)) return t('Dosya ya da klasör bulunamadı.')
  if (/no space left/i.test(s)) return t('Diskte yer kalmadı.')
  if (/control socket|mux_client|ProxyCommand|Connection closed/i.test(s)) return t('Uzak makineyle bağlantı koptu.')
  return t(s.trim())
}
