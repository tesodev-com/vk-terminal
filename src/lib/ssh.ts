/** ssh anahtarları, kayıtlı sunucular (~/.ssh/config) ve bu makineye girebilen anahtarlar. */
import { unescape } from './archive'

export interface Key { name: string; bits: number; print: string; note: string; type: string; pub: string; secret: boolean; loose: boolean; lock: boolean | null; loaded: boolean }
export interface Guest { print: string; note: string; type: string; line: string }
export interface Ssh { dir: boolean; loose: boolean; copyId: boolean; agent: boolean; keys: Key[]; guests: Guest[] }

export const sshScript = `d=$HOME/.ssh; t=$(printf '\\t')
echo '#@dir'; [ -d "$d" ] && ls -ld "$d"
echo '#@copy'; command -v ssh-copy-id
echo '#@agent'; ssh-add -l 2>/dev/null; [ $? -lt 2 ] && echo on
echo '#@keys'
for p in "$d"/*.pub; do [ -f "$p" ] || continue; f=\${p%.pub}; m=; l=
i=$(ssh-keygen -lf "$p" 2>/dev/null) || continue
if [ -f "$f" ]; then m=$(ls -l "$f" | cut -c1-10); case "$m" in -r??------) if ssh-keygen -y -P '' -f "$f" >/dev/null 2>&1 </dev/null; then l=no; else l=yes; fi;; esac; fi
printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "\${f##*/}" "$m" "$l" "$i" "$(head -n 1 "$p")"; done
echo '#@guests'
[ -r "$d/authorized_keys" ] && while IFS= read -r x || [ -n "$x" ]; do case "$x" in ''|'#'*) ;; *) printf '%s\\t%s\\n' "$(printf '%s\\n' "$x" | ssh-keygen -lf - 2>/dev/null)" "$x";; esac; done < "$d/authorized_keys"
exit 0`

const info = (s: string) => {
  const m = /^(\d+) (\S+) (.*) \(([^)]+)\)$/.exec(s.trim())
  return { bits: Number(m?.[1] ?? 0), print: m?.[2] ?? '', note: m && m[3] !== 'no comment' ? unescape(m[3]) : '', type: m?.[4] ?? '' }
}
export function parseSsh(out: string): Ssh {
  const s: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) /^#@(dir|copy|agent|keys|guests)$/.test(l) ? (s[l.slice(2)] = cur = []) : l && cur.push(l)
  const agent = s.agent ?? []
  return {
    dir: !!s.dir?.length, loose: /^d...(?!------)/.test(s.dir?.[0] ?? ''), copyId: !!s.copy?.length, agent: agent.includes('on'),
    keys: (s.keys ?? []).map((l) => {
      const [name, mode, lock, i, ...pub] = l.split('\t')
      const k = info(i)
      return { name, ...k, pub: pub.join('\t'), secret: !!mode, loose: !!mode && !/^-r..------/.test(mode), lock: lock ? lock === 'yes' : null, loaded: agent.some((a) => a.split(' ')[1] === k.print) }
    }),
    guests: (s.guests ?? []).map((l) => {
      const i = l.indexOf('\t')
      const { print, note, type } = info(l.slice(0, i))
      return { print, note, type, line: l.slice(i + 1) }
    }),
  }
}
/** Dosya adı: yol ya da seçenek gibi okunmasın */
export const validKey = (n: string) => /^[A-Za-z0-9_][\w.@-]{0,60}$/.test(n) && !/\.pub$|^(config|known_hosts|authorized_keys)/.test(n)
/** Yapıştırılan metin tek bir açık anahtar mı? Gizli anahtar yanlışlıkla yapıştırılırsa kabul edilmez. */
export const validPub = (l: string) => /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-\S+|sk-\S+) [A-Za-z0-9+/]+=*( [^\r\n]*)?$/.test(l.trim())

// ---- ~/.ssh/config
export interface Host { name: string; address: string; user: string; port: string; key: string; jump: string }
const FIELDS: [keyof Host, string][] = [['address', 'HostName'], ['user', 'User'], ['port', 'Port'], ['key', 'IdentityFile'], ['jump', 'ProxyJump']]
const word = (l: string) => {
  const m = /^\s*([A-Za-z]+)(?:\s*=\s*|\s+)(.*?)\s*$/.exec(l)
  return m ? { k: m[1].toLowerCase(), v: m[2].replace(/^"(.*)"$/, '$1') } : null
}
/** Her "Host" bölümünün satır aralığı */
function blocks(lines: string[]) {
  const at = lines.flatMap((l, i) => (/^(host|match)$/.test(word(l)?.k ?? '') ? [i] : []))
  return at.map((from, n) => ({ from, to: at[n + 1] ?? lines.length, ...word(lines[from])! }))
}
const plain = (v: string) => !/[*?!]/.test(v)
export function parseHosts(text: string): Host[] {
  const lines = text.split(/\r?\n/)
  return blocks(lines).filter((b) => b.k === 'host' && plain(b.v)).map((b) => {
    const h: Host = { name: b.v, address: '', user: '', port: '', key: '', jump: '' }
    for (const l of lines.slice(b.from + 1, b.to)) {
      const w = word(l)
      const f = FIELDS.find(([, k]) => k.toLowerCase() === w?.k)
      if (f && !h[f[0]]) h[f[0]] = w!.v
    }
    return h
  })
}
const quoted = (v: string) => (/\s/.test(v) ? `"${v}"` : v)
/** Bir sunucuyu ekler, değiştirir (`old`) ya da siler (`h` boş). Dosyanın geri kalanına, yorumlara ve tanınmayan ayarlara dokunmaz. */
export function editHosts(text: string, old: string, h: Host | null): string {
  const lines = text.split('\n')
  const all = blocks(lines)
  const b = old ? all.find((x) => x.k === 'host' && x.v === old) : undefined
  if (b) {
    // Sonraki bölümün üstündeki yorum ve boşluk ona aittir
    let end = b.to
    while (end > b.from + 1 && /^\s*(#.*)?$/.test(lines[end - 1])) end--
    if (!h) lines.splice(b.from, end - b.from)
    else {
      const body = lines.slice(b.from + 1, end)
      for (const [f, k] of FIELDS) {
        const i = body.findIndex((l) => word(l)?.k === k.toLowerCase())
        if (i >= 0 && word(body[i])!.v === h[f]) continue
        const l = `${/^\s*/.exec(body[0] ?? '')![0] || '  '}${k} ${quoted(h[f])}`
        if (i >= 0) h[f] ? (body[i] = l) : body.splice(i, 1)
        else if (h[f]) body.push(l)
      }
      lines.splice(b.from, end - b.from, h.name === old ? lines[b.from] : `Host ${h.name}`, ...body)
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n')
  }
  if (!h) return text
  const add = [`Host ${h.name}`, ...FIELDS.filter(([f]) => h[f]).map(([f, k]) => `  ${k} ${quoted(h[f])}`)]
  // ssh'ta ilk yazılan geçerlidir: "Host *" ve Match'ten önce durmalı
  const star = all.find((x) => x.k === 'match' || !plain(x.v))
  if (star) {
    let at = star.from
    while (at > 0 && /^\s*#/.test(lines[at - 1])) at--
    lines.splice(at, 0, ...add, '')
    return lines.join('\n')
  }
  return (text.trim() ? text.replace(/\s*$/, '\n\n') : '') + add.join('\n') + '\n'
}
export function validHost(h: Host): boolean {
  const ok = (v: string) => !/[\s"'#\x00-\x1f]/.test(v) && !v.startsWith('-')
  return !!h.name && plain(h.name) && [h.name, h.address, h.user, h.jump].every(ok) && (!h.port || (/^\d+$/.test(h.port) && +h.port > 0 && +h.port < 65536)) && !/["\x00-\x1f]/.test(h.key)
}
/** Girişi parola sormadan dener */
export function verdict(code: number, err: string): 'ok' | 'password' | 'changed' | 'unknown' | 'down' {
  if (code === 0) return 'ok'
  if (/IDENTIFICATION HAS CHANGED/.test(err)) return 'changed'
  if (/Host key verification failed|host key is known/i.test(err)) return 'unknown'
  return /Permission denied|Too many authentication/i.test(err) ? 'password' : 'down'
}
