/** MCP istekleri: sıraya alma, onay ya da doğrudan çalıştırma, yanıt. */
import { listen } from '@tauri-apps/api/event'
import { history } from './history.svelte'
import { t } from './i18n.svelte'
import { ipc } from './ipc'
import { applyEdits, classify } from './mcp'
import { stampScript } from './probe'
import { tabs, type Session } from './session.svelte'
import { resolve } from './shell'
import { ui } from './ui.svelte'

export type Mode = 'off' | 'ask' | 'direct'
export interface Req {
  id: number; client: string; reason: string; s: Session
  kind: 'run' | 'file' | 'read'
  /** run: komut; file: ardından önerilen komut */
  command: string
  path: string; before: string; after: string; crlf: boolean; stamp: string; isNew: boolean
  /** read: onaylanırsa gönderilecek metin */
  text: string
}
const MAX_TEXT = 200_000
const clip = (v: string) => (v.length > MAX_TEXT ? v.slice(0, MAX_TEXT) + '\n[truncated]' : v)

class Mcp {
  mode = $state<Mode>('off')
  queue = $state.raw<Req[]>([])
  /** Doğrudan modda son yapılan; rozetin ipucunda görünür */
  busy = $state(false)

  async start() {
    listen<[number, string]>('mcp', (e) => this.#take(e.payload[0], e.payload[1]))
    listen<number>('mcp-gone', (e) => (this.queue = this.queue.filter((r) => r.id !== e.payload)))
    // Doğrudan erişim oturumluktur: uygulama her açılışta yeniden sorar.
    if (localStorage.getItem('mcp') === 'on') await this.set('ask')
  }
  async set(m: Mode) {
    if (m === 'direct' && !(await ui.confirm(t('Doğrudan erişim açılsın mı?'), t('Bu tehlikeli bir moddur. Yapay zekâ sana sormadan bütün sekmelerinde komut çalıştırabilir, dosya okuyup değiştirebilir. Bağlı olduğun sunucular ve açık yönetici yetkisi de buna dahildir. Okuduğu bir sayfa ya da dosyadaki kötü niyetli bir yazı onu kandırabilir. Silinen dosyalar geri gelmeyebilir. Uygulamayı kapatınca onaylı moda döner.'), t('Tehlikeyi anladım, aç')))) return
    try {
      await ipc.mcpServe(m !== 'off')
      this.mode = m
      if (m === 'off') this.queue = []
      localStorage.setItem('mcp', m === 'off' ? 'off' : 'on')
    } catch (x) {
      this.mode = 'off'
      ui.fail(x)
    }
  }
  reply = (id: number, text: string, error = false) => void ipc.mcpReply(id, clip(text), error).catch(() => {})

  async #take(id: number, line: string) {
    try {
      const { tool, args: a = {}, client } = JSON.parse(line)
      const args = a ?? {}
      if (tool === 'list_tabs')
        return this.reply(id, JSON.stringify(tabs.list.map((s) => ({ id: s.key, active: s.key === tabs.key, host: s.remote?.host ?? null, system: s.system || (s.mac ? 'macOS' : 'Linux'), folder: s.cwd, shell: s.shell, busy: s.state !== 'ready' }))))
      const s = args.tab == null ? tabs.active : tabs.list.find((x) => x.key === Number(args.tab))
      if (!s?.pid || s.state === 'closed') throw 'No such tab, or its shell is closed. Call list_tabs.'
      const r: Req = { id, client: String(client || 'MCP'), reason: String(args.reason ?? '').slice(0, 600), s, kind: 'run', command: '', path: '', before: '', after: '', crlf: false, stamp: '', isNew: false, text: '' }
      const need = (k: string) => {
        if (typeof args[k] !== 'string' || !args[k].trim()) throw `Missing argument: ${k}`
        return args[k] as string
      }
      if (tool === 'run_command') r.command = need('command').trim()
      else if (tool === 'read_terminal') {
        r.kind = 'read'
        r.text = s.term.lines().slice(-Math.min(1000, Math.max(1, Number(args.lines) || 100))).map((l) => l.text).join('\n')
      } else if (tool === 'read_file') {
        r.kind = 'read'
        r.path = resolve(need('path'), s.cwd, s.home)
        r.text = this.#text(await ipc.read(s.pid, r.path))
      } else if (tool === 'propose_file_change') await this.#file(r, args, resolve(need('path'), s.cwd, s.home))
      else throw `Unknown tool: ${tool}`
      if (r.command && /[\x00-\x08\x0b-\x1f\x7f]/.test(r.command)) throw 'Control characters are not allowed in commands.'

      if (this.mode === 'direct') return await this.#direct(r)
      if (this.mode !== 'ask') throw 'MCP access is turned off.'
      // Ekrandaki istek yerinde kalır, bekleyenler geliş sırasıyla dizilir
      this.queue = [...this.queue.slice(0, 1), ...[...this.queue.slice(1), r].sort((a, b) => a.id - b.id)]
      if (this.queue.length === 1) this.reveal(r)
      ipc.toFront().catch(() => {})
    } catch (x) {
      this.reply(id, String((x as any)?.message ?? x), true)
    }
  }
  #text(b: ArrayBuffer): string {
    const u = new Uint8Array(b)
    if (u.subarray(0, 8000).includes(0)) throw 'This is not a text file.'
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(u)
    } catch {
      throw 'The file is not UTF-8 text.'
    }
  }
  #stamp = async (r: Req) => (await ipc.exec(r.s.pid, stampScript(r.path))).stdout.trim()
  async #file(r: Req, args: any, path: string) {
    r.kind = 'file'
    r.path = path
    r.stamp = await this.#stamp(r)
    r.isNew = !r.stamp
    const raw = r.isNew ? '' : this.#text(await ipc.read(r.s.pid, path))
    r.crlf = raw.includes('\r\n')
    r.before = raw.replaceAll('\r\n', '\n')
    if (typeof args.content === 'string') r.after = args.content.replaceAll('\r\n', '\n')
    else if (Array.isArray(args.edits) && args.edits.length) r.after = applyEdits(r.before, args.edits)
    else throw 'Give either content or edits.'
    if (r.after === r.before) throw 'The file already has this content.'
    if (typeof args.then_command === 'string') r.command = args.then_command.trim()
  }
  /** İsteğe uygun sekme ve ekranı getirir */
  reveal(r: Req) {
    tabs.key = r.s.key
    const app = r.kind === 'run' ? classify(r.command).app : undefined
    if (app) r.s.show(app)
    if (r.s.view === 'term' && app) r.s.view = 'split'
  }
  done(r: Req) {
    this.queue = this.queue.filter((x) => x !== r)
    if (this.queue[0]) this.reveal(this.queue[0])
  }
  reject(r: Req, note = '') {
    this.reply(r.id, `The user rejected this request.${note.trim() ? ` They said: ${note.trim()}` : ''}`, true)
    this.done(r)
  }

  async write(r: Req, text: string) {
    const now = await this.#stamp(r)
    if (now !== r.stamp) throw t('Dosya bu arada değişmiş. İsteği reddedip yeniden göndermesini iste.')
    const out = r.crlf ? text.replaceAll('\n', '\r\n') : text
    try {
      await r.s.save(r.path, out, r.s.admin, r.client)
    } catch (x) {
      if (!/permission denied|not permitted/i.test(String(x))) throw x
      await r.s.save(r.path, out, true, r.client)
    }
    r.s.rev++
    history.add({ at: Date.now(), cmd: r.path, file: r.path, cwd: r.s.cwd, host: r.s.remote?.host ?? '', code: 0, by: 'mcp', client: r.client })
  }
  /** Komutu görünür çalıştırır; 10 dakikadan uzun sürerse beklemeyi bırakır, komut sürer. */
  async exec(r: Req, command: string): Promise<{ code: number | null; output: string }> {
    let timer = 0
    const late = new Promise<null>((ok) => (timer = window.setTimeout(() => ok(null), 600_000)))
    const code = await Promise.race([r.s.run(command, true, r.client), late]).finally(() => clearTimeout(timer))
    return { code, output: code === null ? r.s.term.lines().slice(-50).map((l) => l.text).join('\n') : r.s.output }
  }
  report = (cmd: string, x: { code: number | null; output: string }) =>
    `Command: ${cmd}\n${x.code === null ? 'Still running after 10 minutes; use read_terminal to follow it. Last lines:' : `Exit code: ${x.code}\nOutput:`}\n${x.output}`

  async #direct(r: Req) {
    if (r.kind === 'read') {
      ui.toast(r.path ? t('{0} şu dosyayı okudu: {1}', r.client, r.path) : t('{0} terminali okudu', r.client))
      return this.reply(r.id, r.text)
    }
    let out = ''
    if (r.kind === 'file') {
      await this.write(r, r.after)
      ui.toast(t('{0} şu dosyayı değiştirdi: {1}', r.client, r.path))
      out = `Applied to ${r.path}.\n`
    }
    if (r.command) {
      if (!r.s.canRun) throw out + 'The terminal in this tab is busy. Try again later or use another tab.'
      ui.toast(t('{0} çalıştırdı: {1}', r.client, r.command))
      const x = await this.exec(r, r.command)
      out += this.report(r.command, x)
    }
    this.reply(r.id, out)
  }
}
export const mcp = new Mcp()
