/** Komut geçmişi: bu bilgisayarda ~/.vk-terminal/history.jsonl içinde 30 gün tutulur. */
import { ipc } from './ipc'

export type Source = 'user' | 'gui' | 'mcp'
export interface Entry { at: number; cmd: string; cwd: string; host: string; code: number; by: Source; client?: string; file?: string }
const DAYS = 30
const MAX = 5000

/** İçinde parola ya da anahtar var gibi görünen komut dosyaya yazılmaz. */
export const secret = (c: string) =>
  /(pass(word|wd)?|parola|secret|token|api[_-]?key|access[_-]?key|credential)[\w-]*\s*[=:]\s*\S|--(password|token|secret|api-key)[= ]\S|\bAuthorization:|\bBearer\s+\S|:\/\/[^/\s:@]+:[^@\s]+@|\bsshpass\b|\bmysql\w*\s.*-p\S|(sk|ghp|gho|xox[bap]|AKIA|glpat)[-_]?[A-Za-z0-9]{12,}/i.test(c)

class History {
  list = $state.raw<Entry[]>([])
  async load() {
    const text = await ipc.historyLoad()
    const from = Date.now() - DAYS * 86400e3
    const all: Entry[] = []
    let lines = 0
    for (const l of text.split('\n')) {
      if (!l) continue
      lines++
      try {
        const x = JSON.parse(l)
        if (typeof x.cmd === 'string' && x.at > from) all.push(x)
      } catch {}
    }
    this.list = all.slice(-MAX)
    if (this.list.length !== lines) await this.#write()
  }
  add(x: Entry) {
    if (!x.cmd.trim() || /^\s/.test(x.cmd) || secret(x.cmd)) return
    this.list = [...this.list, x]
    ipc.historySave(JSON.stringify(x) + '\n', false).catch(() => {})
  }
  remove(x: Entry) {
    this.list = this.list.filter((y) => y !== x)
    return this.#write()
  }
  clear() {
    this.list = []
    return this.#write()
  }
  #write = () => ipc.historySave(this.list.map((x) => JSON.stringify(x) + '\n').join(''), true)
}
export const history = new History()
