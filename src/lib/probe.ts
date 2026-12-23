/** Makineden bilgi toplayan betikler ve çıktılarının ayrıştırılması. Yerelde de SSH'ta da aynı betik çalışır. */
import { posix } from './shell'

export interface Entry { name: string; dir: boolean; link: boolean; size: number; mtime: number; mode: number; owner: string; group: string }

/** ss ve netstat olmayan sunucularda bağlantılar çekirdekten okunur; program adı yalnız yetkin olanlarda görünür */
export const PROC_TCP = `echo '#@tcp'; cat /proc/net/tcp /proc/net/tcp6 2>/dev/null
echo '#@sock'; ls -l /proc/[0-9]*/fd 2>/dev/null | awk '/^\\/proc/ { split($0, a, "/"); p = a[3] } match($0, /socket:\\[[0-9]+\\]/) { print substr($0, RSTART + 8, RLENGTH - 9), p }'
echo '#@comm'; grep -s . /proc/[0-9]*/comm`
const hexAddr = (h: string): string => {
  const at = h.lastIndexOf(':')
  const b = h.slice(0, at).match(/.{8}/g)?.flatMap((w) => w.match(/../g)!.reverse().map((x) => parseInt(x, 16))) ?? []
  const v4 = b.length === 16 && b.slice(0, 10).every((x) => !x) && b[10] === 255 && b[11] === 255 ? b.slice(12) : b
  const ip = v4.length === 4 ? v4.join('.') : b.every((x) => !x) ? '::' : b.slice(0, 15).every((x) => !x) && b[15] === 1 ? '::1'
    : Array.from({ length: 8 }, (_, i) => ((b[2 * i] << 8) | b[2 * i + 1]).toString(16)).join(':')
  return `${ip}:${parseInt(h.slice(at + 1), 16)}`
}
export function procTcp(s: Record<string, string[]>): { state: string; local: string; peer: string; pid: string; name: string }[] {
  const owner = new Map((s.sock ?? []).map((l) => l.trim().split(' ') as [string, string]))
  const names = new Map((s.comm ?? []).map((l) => [l.split('/')[2], l.slice(l.indexOf(':') + 1)]))
  const states: Record<string, string> = { '01': 'ESTAB', '02': 'SYN-SENT', '03': 'SYN-RECV', '0A': 'LISTEN' }
  return (s.tcp ?? []).flatMap((l) => {
    const w = l.trim().split(/\s+/)
    if (!/^\d+:$/.test(w[0]) || !states[w[3]]) return []
    const pid = owner.get(w[9]) ?? ''
    return [{ state: states[w[3]], local: hexAddr(w[1]), peer: hexAddr(w[2]), pid, name: names.get(pid) ?? '' }]
  })
}
const PATHS = 'PATH=$PATH:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin; export PATH; LC_ALL=C; export LC_ALL\n'

function sections(out: string): Record<string, string[]> {
  const r: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) {
    if (l.startsWith('#@')) r[l.slice(2)] = cur = []
    else if (l.trim()) cur.push(l)
  }
  return r
}

export const listScript = (path: string) => `cd ${posix(path)} && ls . >/dev/null || exit 1
if stat -c %f . >/dev/null 2>&1
then find . -maxdepth 1 ! -name . -exec stat -c '%f %s %Y %U:%G %n' {} +
else find . -maxdepth 1 ! -name . -exec stat -f '%Xp %z %m %Su:%Sg %N' {} +
fi
find . -maxdepth 1 -type l -exec sh -c 'for f; do [ -d "$f" ] && printf "L %s\\n" "$f"; done' _ {} +
exit 0`

export function parseList(out: string): Entry[] {
  const map = new Map<string, Entry>()
  for (const l of out.split('\n')) {
    const link = l.match(/^L \.\/(.+)$/)
    if (link) {
      const x = map.get(link[1])
      if (x) x.dir = true
      continue
    }
    const m = l.match(/^([0-9a-fA-F]+) (\d+) (-?\d+) (.*?):(.*?) \.\/(.+)$/)
    if (!m) continue
    const mode = parseInt(m[1], 16)
    const type = mode & 0o170000
    map.set(m[6], { name: m[6], dir: type === 0o040000, link: type === 0o120000, size: +m[2], mtime: +m[3], mode: mode & 0o7777, owner: m[4], group: m[5] })
  }
  return [...map.values()]
}

export const stampScript = (path: string) =>
  `stat -L -c %Y-%s ${posix(path)} 2>/dev/null || stat -L -f %m-%z ${posix(path)}`

export interface Proc { pid: number; user: string; cpu: number; mem: number; name: string }
export interface System {
  os: string; cores: number; load: number[]; up: string
  memTotal: number; memUsed: number; diskTotal: number; diskUsed: number; procs: Proc[]
}
export const systemScript = `${PATHS}echo '#@os'; uname -sr
echo '#@cores'; getconf _NPROCESSORS_ONLN
echo '#@up'; uptime
echo '#@mem'; if [ -r /proc/meminfo ]; then head -5 /proc/meminfo; else sysctl -n hw.memsize; vm_stat; fi
echo '#@df'; if [ -d /System/Volumes/Data ]; then df -kP /System/Volumes/Data; else df -kP /; fi
echo '#@ps'; ps -axo pid=,user=,pcpu=,rss=,comm= 2>/dev/null || ps -o pid,user,rss,comm | awk 'NR>1{print $1,$2,0,$3,$4}'`

const scaled = (s: string) => parseFloat(s) * ({ m: 1024, g: 1048576 }[s.slice(-1).toLowerCase()] ?? 1)

export function parseSystem(out: string): System {
  const s = sections(out)
  const mem = s.mem ?? []
  let memTotal = 0, memUsed = 0
  if (/^MemTotal/.test(mem[0] ?? '')) {
    const kb = (k: string) => Number(mem.find((l) => l.startsWith(k + ':'))?.match(/\d+/)?.[0] ?? 0) * 1024
    memTotal = kb('MemTotal')
    memUsed = memTotal - (kb('MemAvailable') || kb('MemFree'))
  } else if (mem.length) {
    memTotal = Number(mem[0])
    const page = Number(mem[1]?.match(/page size of (\d+)/)?.[1] ?? 4096)
    const pages = (k: string) => Number(mem.find((l) => l.startsWith(k))?.match(/(\d+)\.?$/)?.[1] ?? 0)
    // Etkinlik Monitörü'ndeki "kullanılan" ile aynı hesap: uygulama + sabit + sıkıştırılmış
    memUsed = (pages('Anonymous pages') - pages('Pages purgeable') + pages('Pages wired down') + pages('Pages occupied by compressor')) * page
  }
  const df = (s.df?.[1] ?? '').trim().split(/\s+/)
  const up = s.up?.[0] ?? ''
  return {
    os: s.os?.[0] ?? '', cores: Number(s.cores?.[0]) || 1, memTotal, memUsed,
    load: (up.match(/load averages?:\s*(.+)$/)?.[1] ?? '').split(/[\s,]+/).map(Number).filter((n) => !isNaN(n)),
    up: up.match(/up\s+(.+?),\s+(?:\d+ users?|load)/)?.[1].trim() ?? '',
    diskTotal: Number(df[1]) * 1024 || 0, diskUsed: (Number(df[1]) - Number(df[3])) * 1024 || 0,
    procs: (s.ps ?? []).flatMap((l) => {
      const m = l.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+(\S+)\s+(.+)$/)
      return m ? [{ pid: +m[1], user: m[2], cpu: +m[3], mem: scaled(m[4]) * 1024, name: m[5].replace(/^.*\/(?=[^/]+$)/, '') }] : []
    }),
  }
}

export interface Listener { port: number; addr: string; pid: number | null; name: string }
export interface Network { ifs: { name: string; addrs: string[] }[]; gateway: string; dns: string[]; listen: Listener[] }
export const networkScript = `${PATHS}has() { command -v "$1" >/dev/null 2>&1; }
echo '#@if'; if has ip; then ip -o addr show; else ifconfig; fi
echo '#@gw'; if has ip; then ip route show default; else route -n get default 2>/dev/null; fi
echo '#@dns'; if has scutil; then scutil --dns; else cat /etc/resolv.conf; fi | grep nameserver
if has ss; then echo '#@ss'; ss -ltnpH 2>/dev/null
elif [ "$(uname)" = Darwin ] || lsof -v 2>&1 | grep -q revision; then echo '#@lsof'; lsof -nP -iTCP -sTCP:LISTEN 2>/dev/null
elif has netstat; then echo '#@netstat'; netstat -ltnp 2>/dev/null
else ${PROC_TCP}; fi
exit 0`

export function parseNetwork(out: string): Network {
  const s = sections(out)
  const ifs = new Map<string, string[]>()
  let cur = ''
  for (const l of s.if ?? []) {
    const ip = l.match(/^\d+:\s+(\S+)\s+inet6?\s+([^\s/]+)/)
    const head = l.match(/^([\w.-]+):?\s.*(?:flags|Link encap|mtu)/)
    if (ip) cur = ip[1]
    else if (head) cur = head[1]
    const a = ip?.[2] ?? l.match(/^\s+inet6?\s+(?:addr:\s*)?([^\s/%]+)/)?.[1]
    if (a && cur && !/^(127\.|::1$|fe80)/.test(a)) ifs.set(cur, [...(ifs.get(cur) ?? []), a])
  }
  const gw = (s.gw ?? []).join('\n')
  const listen = new Map<string, Listener>()
  const add = (at: string, pid: string | undefined, name: string) => {
    const i = at.lastIndexOf(':')
    const port = Number(at.slice(i + 1))
    if (!port) return
    const key = `${port}/${pid ?? ''}`
    const addr = at.slice(0, i).replace(/^\[|\]$/g, '')
    const old = listen.get(key)
    // Aynı port hem yerel hem dışa açık dinleniyorsa dışa açık olanı göster
    if (!old || isOpen(addr)) listen.set(key, { port, addr, pid: pid ? Number(pid) : null, name })
  }
  for (const l of s.lsof?.slice(1) ?? []) {
    const m = l.match(/^(\S+)\s+(\d+)\s.*\sTCP\s+(\S+)\s+\(LISTEN\)/)
    if (m) add(m[3], m[2], m[1].replace(/\\x20/g, ' '))
  }
  for (const l of s.ss ?? []) {
    const w = l.trim().split(/\s+/)
    const p = l.match(/\("([^"]+)",pid=(\d+)/)
    if (w[3]) add(w[3], p?.[2], p?.[1] ?? '')
  }
  for (const l of s.netstat ?? []) {
    const w = l.trim().split(/\s+/)
    const p = w[6]?.match(/^(\d+)\/(.+)$/)
    if (/^tcp/.test(w[0])) add(w[3], p?.[1], p?.[2] ?? '')
  }
  for (const c of procTcp(s)) if (c.state === 'LISTEN') add(c.local, c.pid || undefined, c.name)
  return {
    ifs: [...ifs].map(([name, addrs]) => ({ name, addrs })),
    gateway: gw.match(/(?:via|gateway:)\s*(\S+)/)?.[1] ?? '',
    dns: [...new Set((s.dns ?? []).map((l) => l.trim().split(/\s+/).pop()!))],
    listen: [...listen.values()].sort((a, b) => a.port - b.port),
  }
}
export const isOpen = (addr: string) => !/^(127\.|::1$|localhost$|::ffff:127\.)/.test(addr)

export interface User { name: string; uid: number; admin: boolean; system: boolean; online: boolean }
export interface Users { me: string; mac: boolean; groups: string[]; users: User[] }
export const usersScript = `${PATHS}echo '#@me'; id -un
echo '#@groups'; id -Gn
if command -v dscl >/dev/null 2>&1; then
echo '#@mac'; dscl . -list /Users UniqueID
echo '#@admin'; dscl . -read /Groups/admin GroupMembership
else
echo '#@passwd'; getent passwd 2>/dev/null || cat /etc/passwd
echo '#@admin'; grep -E '^(sudo|wheel|admin):' /etc/group
fi
echo '#@who'; who 2>/dev/null
exit 0`

export function parseUsers(out: string): Users {
  const s = sections(out)
  const admins = new Set((s.admin ?? []).flatMap((l) => (s.mac ? l.replace(/^GroupMembership:/, '').trim().split(/\s+/) : (l.split(':')[3] ?? '').split(','))))
  const on = new Set((s.who ?? []).map((l) => l.split(/\s+/)[0]))
  const mk = (name: string, uid: number, system: boolean): User => ({ name, uid, system, admin: uid === 0 || admins.has(name), online: on.has(name) })
  const users = s.mac
    ? s.mac.flatMap((l) => {
        const [n, u] = l.trim().split(/\s+/)
        return n ? [mk(n, Number(u), n.startsWith('_') || Number(u) < 500)] : []
      })
    : (s.passwd ?? []).map((l) => {
        const f = l.split(':')
        return mk(f[0], Number(f[2]), Number(f[2]) < 1000 || Number(f[2]) >= 65534)
      })
  users.sort((a, b) => Number(a.system) - Number(b.system) || a.uid - b.uid)
  return { me: s.me?.[0] ?? '', mac: !!s.mac, groups: (s.groups?.[0] ?? '').split(' ').filter(Boolean), users }
}

// ---- paketler
export interface Packages { mac: boolean; root: boolean; pm: string; bin: string; installed: Set<string> }
export const packagesScript = `${PATHS}has() { command -v "$1" >/dev/null 2>&1; }
echo '#@uid'; id -u
echo '#@os'; uname
if [ "$(uname)" = Darwin ]; then
if has brew; then echo '#@pm'; echo brew
echo '#@bin'; "\${SHELL:-/bin/sh}" -lc 'command -v brew' >/dev/null 2>&1 </dev/null || command -v brew
echo '#@list'; brew list --formula -1; brew list --cask -1 | sed 's/^/cask:/'
fi
echo '#@apps'; ls /Applications "$HOME/Applications" 2>/dev/null | sed -n 's/\\.app$//p'
elif has apt-get; then echo '#@pm'; echo apt; echo '#@list'; dpkg-query -W -f '\${Status} \${Package}\\n' | sed -n 's/^install ok installed //p'
elif has dnf; then echo '#@pm'; echo dnf; echo '#@list'; rpm -qa --qf '%{NAME}\\n'
elif has pacman; then echo '#@pm'; echo pacman; echo '#@list'; pacman -Qq
elif has zypper; then echo '#@pm'; echo zypper; echo '#@list'; rpm -qa --qf '%{NAME}\\n'
elif has apk; then echo '#@pm'; echo apk; echo '#@list'; apk info 2>/dev/null
fi
exit 0`
export function parsePackages(out: string): Packages {
  const s = sections(out)
  return {
    mac: s.os?.[0] === 'Darwin', root: s.uid?.[0] === '0', pm: s.pm?.[0] ?? '', bin: s.bin?.[0] ?? '',
    installed: new Set([...(s.list ?? []), ...(s.apps ?? []).map((a) => 'app:' + a)]),
  }
}

// ---- servisler ve günlükler
export type Kind = 'systemd' | 'docker' | 'brew' | 'file' | 'system'
export interface Service { kind: Kind; id: string; state: 'run' | 'stop' | 'fail' | ''; about: string; /** Açılışta başlar mı; bilinmiyorsa ya da değiştirilemezse yok */ boot?: boolean }
export interface Services { mac: boolean; root: boolean; list: Service[]; files: Service[] }
export const servicesScript = `${PATHS}has() { command -v "$1" >/dev/null 2>&1; }
echo '#@uid'; id -u
echo '#@os'; uname
if has systemctl; then echo '#@systemd'; systemctl list-units --type=service --all --no-legend --plain --no-pager 2>/dev/null
echo '#@boot'; systemctl list-unit-files --type=service --no-legend --no-pager 2>/dev/null; fi
if has docker; then echo '#@docker'; docker ps -a --format '{{.Names}}|{{.State}}|{{.Status}}|{{.Image}}' 2>/dev/null; fi
if has brew; then echo '#@brew'; brew services list 2>/dev/null; fi
echo '#@files'; find /var/log /opt/homebrew/var/log /usr/local/var/log "$HOME/Library/Logs" -maxdepth 3 -type f -size +0 \\( -name '*.log' -o -name syslog -o -name messages \\) 2>/dev/null | head -300
exit 0`
export function parseServices(out: string): Services {
  const s = sections(out)
  const list: Service[] = []
  for (const l of s.docker ?? []) {
    const [id, st, status, image] = l.split('|')
    const bad = /^Exited \((?!0\)|143\)|137\))/.test(status) || st === 'dead' || /unhealthy/.test(status) || st === 'restarting'
    list.push({ kind: 'docker', id, state: bad ? 'fail' : st === 'running' ? 'run' : 'stop', about: `${image}, ${status}` })
  }
  for (const l of s.brew?.slice(1) ?? []) {
    const [id, st] = l.trim().split(/\s+/)
    list.push({ kind: 'brew', id, state: st === 'started' ? 'run' : st === 'error' ? 'fail' : 'stop', about: 'Homebrew' })
  }
  const boot = new Map((s.boot ?? []).map((l) => l.trim().split(/\s+/)).filter((w) => /^(enabled|disabled)$/.test(w[1])).map((w) => [w[0].replace(/\.service$/, ''), w[1] === 'enabled']))
  for (const l of s.systemd ?? []) {
    const m = l.trim().match(/^(\S+)\.service\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/)
    if (m && m[2] === 'loaded') list.push({ kind: 'systemd', id: m[1], state: m[3] === 'failed' ? 'fail' : m[4] === 'running' ? 'run' : 'stop', about: m[5], boot: boot.get(m[1]) })
  }
  const rank = { fail: 0, run: 1, stop: 2, '': 3 }
  list.sort((a, b) => rank[a.state] - rank[b.state] || a.id.localeCompare(b.id))
  return {
    mac: s.os?.[0] === 'Darwin', root: s.uid?.[0] === '0', list,
    files: (s.files ?? []).sort().map((id) => ({ kind: 'file', id, state: '', about: id.replace(/\/[^/]*$/, '') })),
  }
}
/** Uygulamanın kendi satırları dışarıda kalır: yoksa ekrana basılan her satır yeni günlük üretir, akış kendini besler. */
const NOT_US = `--predicate 'process != "vk-terminal" AND NOT process BEGINSWITH "com.apple.WebKit"'`
/** Günlüğün son satırları. `follow` terminalde canlı izlemek içindir. */
export function logCommand(x: Service, lines: number, mac: boolean, follow = false): string {
  const id = posix(x.id)
  const f = follow ? ' -f' : ''
  switch (x.kind) {
    case 'systemd': return `journalctl -u ${id}.service -n ${lines} --no-pager -o short-iso${f}`
    case 'docker': return `docker logs --tail ${lines} --timestamps${f} ${id}${follow ? '' : ' 2>&1'}`
    case 'brew': return follow ? `tail -n ${lines} -f "$(brew --prefix)"/var/log/${id}*` : `tail -n ${lines} "$(brew --prefix)"/var/log/${id}* "$(brew --prefix)"/var/log/${posix(x.id.replace(/@.*$/, ''))}.log 2>/dev/null; exit 0`
    case 'system':
      if (mac) return follow ? `log stream --style compact ${NOT_US}` : `log show --last 1m --style compact ${NOT_US} | tail -n ${lines}`
      return `journalctl -n ${lines} --no-pager -o short-iso${f}`
    default: return `tail -n ${lines}${f} ${id}`
  }
}
export const logScript = (x: Service, lines: number, mac: boolean) => PATHS + logCommand(x, lines, mac)
export function serviceCommand(x: Service, act: 'start' | 'stop' | 'restart' | 'enable' | 'disable', root: boolean): string {
  const id = posix(x.id)
  if (x.kind === 'docker') return `docker ${act} ${id}`
  if (x.kind === 'brew') return `brew services ${act} ${id}`
  return `${root ? '' : 'sudo '}systemctl ${act} ${id}`
}
export const level = (l: string): 'bad' | 'warn' | '' =>
  /\b(error|err|fatal|panic|critical|crit|emerg|exception|failed|failure)\b|"level":\s*"?(error|fatal|[56]0)\b/i.test(l) ? 'bad' : /\bwarn(ing)?\b|"level":\s*"?40\b/i.test(l) ? 'warn' : ''
/** Renk ve imleç kodlarını atar */
export const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|[\x00-\x08\x0b-\x1f\x7f]/g, '')

/** Bağlanılan makine: ev klasörü, çekirdek adı, görünen ad */
export const whereScript = `printf '%s\\n' "$HOME"; uname -s
if command -v sw_vers >/dev/null 2>&1; then echo "macOS $(sw_vers -productVersion)"
elif [ -r /etc/os-release ]; then (. /etc/os-release; echo "\${NAME%% GNU/Linux} \${VERSION_ID}")
else uname -sr; fi`
