/** Kabuk için alıntılama ve yol yardımcıları. Saf fonksiyonlar. */
export type Quote = (s: string) => string

const PLAIN = /^[A-Za-z0-9_./@+:,][A-Za-z0-9_./@+:,%=-]*$/

export const posix: Quote = (s) => (PLAIN.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`)
export const fish: Quote = (s) =>
  PLAIN.test(s) ? s : `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
export const quoter = (shell: string): Quote => (shell === 'fish' ? fish : posix)

export const join = (dir: string, name: string) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`)
export const base = (p: string) => p.replace(/\/+$/, '').split('/').pop() || '/'
export const parent = (p: string) => p.replace(/\/+$/, '').replace(/\/[^/]*$/, '') || '/'
export const inside = (p: string, dir: string) => p === dir || p.startsWith(dir === '/' ? '/' : dir + '/')

/** cwd'ye göre en kısa okunur yol; '-' ile başlayan adlar seçenek sanılmasın. */
export function relative(p: string, cwd: string): string {
  if (p === cwd) return '.'
  if (parent(cwd) === p && cwd !== '/') return '..'
  if (cwd && inside(p, cwd)) {
    const r = p.slice(cwd === '/' ? 1 : cwd.length + 1)
    return r.startsWith('-') ? './' + r : r
  }
  return p
}

/** Yol çubuğuna yazılanı tam yola çevirir. */
export function resolve(input: string, cwd: string, home: string): string {
  let s = input.trim()
  if (s === '~' || s.startsWith('~/')) s = home + s.slice(1)
  if (!s.startsWith('/')) s = join(cwd, s)
  const out: string[] = []
  for (const part of s.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

/** "ssh ada@host -p 2222", "ada@host:2222" ya da "host" */
export function parseHost(input: string): { host: string; port?: number } | null {
  const w = input.trim().replace(/^ssh\s+/, '').replace(/^ssh:\/\//, '').split(/\s+/)
  let host = ''
  let port: number | undefined
  for (let i = 0; i < w.length; i++) {
    if (w[i] === '-p') port = Number(w[++i])
    else if (/^-p\d+$/.test(w[i])) port = Number(w[i].slice(2))
    else if (w[i].startsWith('-') || host) return null
    else host = w[i]
  }
  const m = host.match(/^([^:]+):(\d+)$/)
  if (m) [host, port] = [m[1], Number(m[2])]
  if (!host || /[\s\x00-\x1f]/.test(host)) return null
  if (port !== undefined && !(port > 0 && port < 65536)) return null
  return { host, port }
}

export function freeName(name: string, taken: Set<string>, word = 'kopya'): string {
  if (!taken.has(name)) return name
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let i = 1; ; i++) {
    const n = `${stem} ${word ? word + (i > 1 ? ' ' + i : '') : i + 1}${ext}`
    if (!taken.has(n)) return n
  }
}

/** Aramada büyük/küçük harf ve Türkçe I/İ/ı farkı gözetilmez */
export const fold = (s: string) => s.replace(/[İIı]/g, 'i').toLowerCase()

export function bytes(n: number, dec: (n: number) => string = (x) => x.toFixed(1)): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= 1024 && i < 4) (n /= 1024), i++
  return `${n < 10 && i ? dec(n) : Math.round(n)} ${u[i]}`
}

/** Adres çubuğuna yazılanı adrese çevirir: port, iç ağ adı, site ya da arama. */
export function toUrl(v: string): string {
  const s = v.trim()
  if (!s || /^https?:\/\//i.test(s)) return s
  if (/^:?\d{2,5}$/.test(s)) return 'http://localhost:' + s.replace(':', '')
  if (/^(localhost|\d+\.\d+\.\d+\.\d+|\[[\da-f:]+\])(:\d+)?([/?#]|$)/i.test(s)) return 'http://' + s
  // "ic-servis:8080", "yazici.local": şirket ve ev ağındaki adlar çoğunlukla https sunmaz
  if (/^[\w-]+(\.[\w-]+)*:\d{2,5}([/?#]|$)/.test(s) || /^[\w.-]+\.(local|lan|internal|home|corp|intranet)([/?#]|$)/i.test(s)) return 'http://' + s
  if (/^[^\s/]+\.[a-z]{2,}([/:?#]|$)/i.test(s)) return 'https://' + s
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(s)
}
export const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])([:/?#]|$)/i.test(url)
