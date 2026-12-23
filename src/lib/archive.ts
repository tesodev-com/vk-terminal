/** Arşivler: türü tanıma, içini listeleme, açma ve oluşturma. Hangi aracın kullanılacağı bağlanılan makineye göre seçilir. */
import { posix, type Quote } from './shell'

export type Kind = 'zip' | 'tar' | '7z' | 'rar' | 'one'
const KINDS: [RegExp, Kind][] = [
  [/\.(tar(\.(gz|bz2|xz|zst|lz4|lzma|z))?|tgz|tbz2?|txz|tzst)$/i, 'tar'],
  [/\.(zip|jar|war|apk|ipa|cbz|whl|xpi)$/i, 'zip'], [/\.7z$/i, '7z'], [/\.(rar|cbr)$/i, 'rar'], [/\.(gz|bz2|xz|zst)$/i, 'one'],
]
export const kindOf = (name: string): Kind | null => KINDS.find(([r]) => r.test(name))?.[1] ?? null
/** Uzantısız ad: açılacak klasörün adı olur */
export const stem = (name: string) => name.replace(/(\.tar)?\.[^.]+$/i, '') || name

export const toolsScript = `PATH=$PATH:/usr/local/bin:/opt/homebrew/bin; for x in tar bsdtar zip unzip 7z 7zz 7za unrar gzip bzip2 xz zstd; do command -v $x >/dev/null 2>&1 && echo $x; done
tar --version 2>/dev/null | grep -q bsdtar && echo bsd; exit 0`
export type Tools = Set<string>
export const parseTools = (out: string): Tools => new Set(out.split('\n').filter(Boolean))

/** bsdtar tek başına zip, 7z ve rar da okur; macOS'un kendi tar'ı budur */
const bsd = (h: Tools) => (h.has('bsd') ? 'tar' : h.has('bsdtar') ? 'bsdtar' : '')
const seven = (h: Tools) => ['7z', '7zz', '7za'].find((x) => h.has(x)) ?? ''
const packer = (name: string) => (/\.t?gz$/i.test(name) ? 'gzip' : /\.t?xz$/i.test(name) ? 'xz' : /\.t?zst$/i.test(name) ? 'zstd' : /\.(bz2|tbz2?)$/i.test(name) ? 'bzip2' : '')

/** Bu arşivi okuyacak araç; yoksa kurulması gereken */
export function reader(name: string, h: Tools): { tool: string } | { need: string } {
  const pick = (list: string[], need: string) => { const tool = list.find(Boolean); return tool ? { tool } : { need } }
  const has = (x: string) => (h.has(x) ? x : '')
  const p = packer(name)
  switch (kindOf(name)) {
    case 'zip': return pick([bsd(h), has('unzip'), seven(h)], 'unzip')
    case '7z': return pick([seven(h), bsd(h)], '7z')
    case 'rar': return pick([has('unrar'), bsd(h)], 'bsdtar')
    case 'one': return pick([has(p)], p)
    // libarchive gzip, bzip2 ve xz'yi kendi açar; zstd her yapıda yok
    default: return !p || h.has(p) || (h.has('bsd') && p !== 'zstd') ? pick([has('tar'), has('bsdtar')], 'tar') : { need: p }
  }
}
/** Eksik aracın paket adı. Sıra: brew, apt, dnf, pacman, apk, zypper */
const PKG: Record<string, string[]> = {
  unzip: ['unzip', 'unzip', 'unzip', 'unzip', 'unzip', 'unzip'], zip: ['zip', 'zip', 'zip', 'zip', 'zip', 'zip'], tar: ['gnu-tar', 'tar', 'tar', 'tar', 'tar', 'tar'],
  '7z': ['sevenzip', 'p7zip-full', 'p7zip', '7zip', '7zip', '7zip'], bsdtar: ['libarchive', 'libarchive-tools', 'bsdtar', 'libarchive', 'libarchive-tools', 'bsdtar'],
  gzip: ['gzip', 'gzip', 'gzip', 'gzip', 'gzip', 'gzip'], bzip2: ['bzip2', 'bzip2', 'bzip2', 'bzip2', 'bzip2', 'bzip2'], xz: ['xz', 'xz-utils', 'xz', 'xz', 'xz', 'xz'], zstd: ['zstd', 'zstd', 'zstd', 'zstd', 'zstd', 'zstd'],
}
export const packageOf = (tool: string, pm: string) => PKG[tool]?.[['brew', 'apt', 'dnf', 'pacman', 'apk', 'zypper'].indexOf(pm)] ?? ''

export const MAX_LIST = 20000
const isSeven = (t: string) => t.startsWith('7z')
/** İçindekiler; parola gerekiyorsa beklemeden döner */
export function listCommand(tool: string, f: string): string {
  const q = posix(f)
  const c = isSeven(tool) ? `${tool} l -slt -sccUTF-8 -p -- ${q}` : tool === 'unzip' ? `LC_ALL=C.UTF-8 unzip -l ${q}` : tool === 'unrar' ? `unrar l -p- -- ${q}` : `LC_ALL=C ${tool} -tvf ${q}`
  return `PATH=$PATH:/usr/local/bin:/opt/homebrew/bin; ${c} </dev/null | head -n ${isSeven(tool) ? MAX_LIST * 12 : MAX_LIST}`
}
export interface Item { path: string; size: number; dir: boolean }

/** tar ve ssh-keygen, ASCII dışındaki baytları \303\247 gibi yazar */
export function unescape(s: string): string {
  if (!s.includes('\\')) return s
  const out: number[] = []
  const enc = new TextEncoder()
  const map: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 }
  for (let i = 0; i < s.length; i++) {
    const m = s[i] === '\\' ? /^\\([0-7]{3}|.)/.exec(s.slice(i, i + 4)) : null
    if (!m) {
      const ch = String.fromCodePoint(s.codePointAt(i)!)
      out.push(...enc.encode(ch))
      i += ch.length - 1
    } else {
      out.push(m[1].length === 3 ? parseInt(m[1], 8) : (map[m[1]] ?? m[1].charCodeAt(0)))
      i += m[1].length
    }
  }
  return new TextDecoder().decode(Uint8Array.from(out))
}
export function parseItems(tool: string, out: string): Item[] {
  const items: Item[] = []
  const add = (path: string, size: number, dir: boolean) => path && path !== './' && path !== '.' && items.push({ path: path.replace(/\/+$/, ''), size, dir: dir || path.endsWith('/') })
  if (isSeven(tool)) {
    for (const b of out.slice(out.indexOf('\n----------') + 1).split(/\r?\n\r?\n/)) {
      const v = (k: string) => new RegExp(`^${k} = (.*)$`, 'm').exec(b)?.[1] ?? ''
      add(v('Path'), Number(v('Size')) || 0, v('Folder') === '+' || v('Attributes').startsWith('D'))
    }
    return items
  }
  for (const l of out.split(/\r?\n/)) {
    if (tool === 'unzip') {
      const m = /^\s*(\d+)\s+\d{2,4}-\d\d-\d{2,4}\s+\d\d:\d\d\s+(.+)$/.exec(l)
      if (m) add(m[2], Number(m[1]), false)
    } else if (tool === 'unrar') {
      const m = /^\s*\*?\s*(\S{7,10})\s+(\d+)\s+\d{2,4}-\d\d-\d\d\s+\d\d:\d\d\s+(.+)$/.exec(l)
      if (m) add(m[3], Number(m[2]), /^d|D/.test(m[1]))
    } else {
      const m = /^([-dlhbcps])\S{9}\S?\s+(?:\S+\/\S+\s+(\d+)\s+\d{4}-\d\d-\d\d\s+\d\d:\d\d(?::\d\d)?|\d+\s+\S+\s+\S+\s+(\d+)\s+\w{3}\s+\d+\s+[\d:]+)\s(.+)$/.exec(l)
      if (m) add(unescape(m[1] === 'l' ? m[4].replace(/ -> .*$/, '') : m[4].replace(/ link to .*$/, '')), Number(m[2] ?? m[3]), m[1] === 'd')
    }
  }
  return items
}
const flat = (p: string) => p.replace(/^(\.?\/)+/, '')
/** Arşivin en üstündeki adlar; birden çoksa ayrı klasöre açmak iyidir */
export const roots = (items: Item[]) => [...new Set(items.map((x) => flat(x.path).split('/')[0]).filter(Boolean))]
export interface Row { name: string; path: string; dir: boolean; size: number; count: number }
/** Bir klasörün içindekiler; arşivde kaydı olmayan ara klasörler de görünür */
export function under(items: Item[], dir: string): Row[] {
  const rows = new Map<string, Row>()
  for (const x of items) {
    const p = flat(x.path)
    if (dir && !p.startsWith(dir + '/')) continue
    const rest = p.slice(dir ? dir.length + 1 : 0)
    if (!rest) continue
    const name = rest.split('/')[0]
    const deep = rest.includes('/')
    const r = rows.get(name) ?? { name, path: dir ? `${dir}/${name}` : name, dir: false, size: 0, count: 0 }
    r.dir ||= deep || x.dir
    r.size += x.size
    if (!x.dir) r.count++
    rows.set(name, r)
  }
  return [...rows.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

const glob = (s: string) => s.replace(/[\\*?[\]]/g, '\\$&')
const safe = (s: string) => (s.startsWith('-') ? './' + s : s)
/** `f` ve `to` alıntılanmış gelir. bsdtar ve unzip adları desen sayar. `picks` seçilen satırlar; boşsa hepsi açılır. `over`: üzerine yazma onayı ekranda alındı. */
export function extractCommand(tool: string, f: string, to: string, h: Tools, items: Item[] = [], picks: Row[] = [], q: Quote = posix, over = false): string {
  // Arşivdeki yazılışıyla ("./x" gibi) istenmeli; kaydı olmayan ara klasörde içindekiler tek tek verilir
  const want = picks.flatMap((r) => {
    const own = items.find((x) => flat(x.path) === r.path)
    return own ? [{ p: own.path, dir: r.dir }] : items.filter((x) => flat(x.path).startsWith(r.path + '/')).map((x) => ({ p: x.path, dir: x.dir }))
  })
  if (tool === 'unzip') return `unzip -q ${over ? '-o ' : ''}${f}${want.map((w) => ' ' + q(glob(w.p) + (w.dir ? '/*' : ''))).join('')} -d ${to}`
  if (isSeven(tool)) return `${tool} x -o${to} -spd ${over ? '-y ' : ''}-- ${f}${want.map((w) => ' ' + q(w.p)).join('')}`
  if (tool === 'unrar') return `unrar x ${over ? '-o+ ' : ''}-- ${f}${want.map((w) => ' ' + q(w.p + (w.dir ? '/*' : ''))).join('')} ${to}/`
  if (['gzip', 'bzip2', 'xz', 'zstd'].includes(tool)) return `${tool} -dk${over ? 'f' : ''} ${f}`
  return `${tool} -xf ${f} -C ${to}${want.length ? ' --' + want.map((w) => ' ' + q(tool === 'bsdtar' || tool === bsd(h) ? glob(w.p) : w.p)).join('') : ''}`
}

export type Format = 'zip' | 'tar.gz' | 'tar.xz' | 'tar.zst' | '7z' | 'tar'
export const formats: [Format, string][] = [
  ['zip', 'Her bilgisayarda açılır'], ['tar.gz', "Linux ve Mac'te yaygın, izinleri korur"], ['tar.xz', 'Daha küçük, daha yavaş'],
  ['tar.zst', 'Hızlı ve küçük, yeni sistemler için'], ['7z', 'En küçük, güçlü parola koruması'], ['tar', 'Sıkıştırmadan tek dosya yapar'],
]
/** Oluşturmak için gereken araç; hazırsa boş */
export function lacks(f: Format, h: Tools, secret: boolean): string {
  if (f === 'zip') return h.has('zip') || (bsd(h) && !secret) ? '' : 'zip'
  if (f === '7z') return seven(h) || (bsd(h) && !secret) ? '' : '7z'
  if (!h.has('tar')) return 'tar'
  const p = { 'tar.gz': 'gzip', 'tar.xz': 'xz', 'tar.zst': 'zstd', tar: '' }[f]
  return !p || h.has(p) || (h.has('bsd') && p !== 'zstd') ? '' : p
}
/** Parola komuta yazılmaz; program terminalde sorar. */
export function packCommand(f: Format, out: string, names: string[], h: Tools, o: { secret: boolean; mac: boolean }, q: Quote): string {
  const list = names.map((n) => q(safe(n))).join(' ')
  const to = q(safe(out))
  // macOS'un "._" dosyaları ve .DS_Store arşive girmesin
  const tar = (t: string) => (o.mac ? `env COPYFILE_DISABLE=1 ${t} --exclude .DS_Store` : t)
  if (f === 'zip') return h.has('zip') ? `zip -qr${o.secret ? 'e' : ''} ${to} ${list}${o.mac ? " -x '*.DS_Store'" : ''}` : `${tar(bsd(h))} --format zip -cf ${to} ${list}`
  if (f === '7z') return seven(h) ? `${seven(h)} a ${o.secret ? '-p -mhe=on ' : ''}${o.mac ? "'-xr!.DS_Store' " : ''}-- ${to} ${list}` : `${tar(bsd(h))} --format 7zip -cf ${to} ${list}`
  return `${tar('tar')} ${{ 'tar.gz': '-czf', 'tar.xz': '-cJf', 'tar.zst': '--zstd -cf', tar: '-cf' }[f]} ${to} ${list}`
}
