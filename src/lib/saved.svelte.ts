/** Kullanıcının kendi düğmeleri ve kayıtlı sunucuları; bu bilgisayarda localStorage'da durur. */
import { posix } from './shell'
const read = <T>(k: string): T[] => {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
export interface Pin { id: string; name: string; cmd: string }
class Pins {
  list = $state<Pin[]>(read<Pin>('pins'))
  save = () => localStorage.setItem('pins', JSON.stringify(this.list))
  add(name: string, cmd: string) {
    this.list.push({ id: `${Date.now()}`, name, cmd })
    this.save()
  }
  remove(id: string) {
    this.list = this.list.filter((x) => x.id !== id)
    this.save()
  }
}
export const pins = new Pins()

export interface Server { host: string; port?: number; at: number }
export const label = (s: { host: string; port?: number }) => s.host + (s.port ? `:${s.port}` : '')
class Servers {
  list = $state<Server[]>(read<Server>('servers'))
  used(host: string, port?: number) {
    this.list = [{ host, port, at: Date.now() }, ...this.list.filter((x) => label(x) !== label({ host, port }))].slice(0, 50)
    localStorage.setItem('servers', JSON.stringify(this.list))
  }
  remove(k: string) {
    this.list = this.list.filter((x) => label(x) !== k)
    localStorage.setItem('servers', JSON.stringify(this.list))
  }
}
export const servers = new Servers()

/** Her sunucunun SSH portu yanıt veriyor mu? Yalnız bağlantı denenir, giriş yapılmaz. Aracı makine kullananlar atlanır. */
export const reachScript = (list: { host: string; port?: number }[]) => `command -v nc >/dev/null 2>&1 || exit 0
g=; [ "$(uname)" = Darwin ] && g='-G 2'
one() { c=$(ssh -G $3 -- "$2" 2>/dev/null) || return
case "$c" in *"
proxyjump "*|*"
proxycommand "*) return;; esac
h=$(printf '%s\\n' "$c" | sed -n 's/^hostname //p'); p=$(printf '%s\\n' "$c" | sed -n 's/^port //p')
if nc -z -w 2 $g "$h" "$p" >/dev/null 2>&1; then echo "$1 up"; else echo "$1 down"; fi; }
${list.map((x, i) => `one ${i} ${posix(x.host)} ${x.port ? `'-p ${x.port}'` : "''"} &`).join('\n')}
wait; exit 0`
