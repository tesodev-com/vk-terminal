/** Dosyalarda arama (grep) ve düzenli ifade oluşturucu. Desenler grep -E (POSIX ERE) yazımındadır. */
import { posix } from './shell'

export interface Find { text: string; regex: boolean; anyCase: boolean; word: boolean }
export const flags = (f: Find) => `${f.regex ? 'E' : 'F'}${f.anyCase ? 'i' : ''}${f.word ? 'w' : ''}`

/** Kullanıcıya gösterilen ve terminalde de çalışabilen komut */
export function grepCommand(f: Find, where: string, only: string, skip: boolean, q: (s: string) => string): string {
  const globs = only.split(/[\s,]+/).filter(Boolean).map((g) => ` --include=${q(/[*?]/.test(g) ? g : '*.' + g.replace(/^\./, ''))}`).join('')
  return `grep -rnI${flags(f)}${skip ? ' --exclude-dir=.git --exclude-dir=node_modules' : ''}${globs} -e ${q(f.text)} ${where}`
}
/** Aynı arama, arka planda: 60 saniye ve 2000 satırla sınırlı. BusyBox grep'te olmayan seçenekler atlanır. */
export const grepScript = (f: Find, dir: string, only: string, skip: boolean) => `cd ${posix(dir)} || exit 1
if command -v timeout >/dev/null 2>&1; then lim() { timeout 60 "$@"; }
elif command -v perl >/dev/null 2>&1; then lim() { perl -e 'alarm 60; exec @ARGV' "$@"; }
else lim() { "$@"; }; fi
grep -I --exclude-dir=x --include=y -e x /dev/null >/dev/null 2>&1
if [ $? -lt 2 ]; then lim ${grepCommand(f, '.', only, skip, posix)}
else lim grep -rn${flags(f)} -e ${posix(f.text)} .; fi 2>/dev/null | head -n 2001 | cut -c1-600`

export interface Hit { file: string; line: number; text: string }
export function parseHits(out: string): Hit[] {
  return out.split('\n').flatMap((l) => {
    const m = /^(?:\.\/)?(.+?):(\d+):(.*)$/.exec(l)
    return m ? [{ file: m[1], line: +m[2], text: m[3] }] : []
  })
}

/** grep deseninin tarayıcıdaki karşılığı; geçersizse null */
export function toJs(f: Find): RegExp | null {
  if (!f.text) return null
  const cls: Record<string, string> = { alpha: '\\p{L}', alnum: '\\p{L}\\p{N}', digit: '0-9', space: '\\s', upper: '\\p{Lu}', lower: '\\p{Ll}', punct: '\\p{P}\\p{S}', blank: ' \\t' }
  let src = f.regex ? f.text.replace(/\[:(\w+):\]/g, (m, k) => cls[k] ?? m) : escape(f.text)
  if (f.word) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`
  for (const u of ['u', '']) {
    try {
      return new RegExp(src, 'g' + u + (f.anyCase ? 'i' : ''))
    } catch {}
  }
  return null
}
/** Metni eşleşen ve eşleşmeyen parçalara böler */
export function marks(text: string, re: RegExp | null): [string, boolean][] {
  if (!re) return [[text, false]]
  const out: [string, boolean][] = []
  let at = 0
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue
    if (m.index > at) out.push([text.slice(at, m.index), false])
    out.push([m[0], true])
    at = m.index + m[0].length
  }
  if (at < text.length || !out.length) out.push([text.slice(at), false])
  return out
}

// ---- oluşturucu
export const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export type PieceKind = 'text' | 'oneof' | 'start' | 'end' | 'digit' | 'letter' | 'word' | 'space' | 'any' | 'email' | 'ip' | 'url' | 'date' | 'time'
export type Times = 'one' | 'many' | 'opt' | 'exact'
export interface Piece { kind: PieceKind; value: string; times: Times; n: number }
export const pieces: [PieceKind, string][] = [
  ['text', 'Şu metin'], ['oneof', 'Şunlardan biri'], ['start', 'Satır başı'], ['end', 'Satır sonu'], ['digit', 'Rakam'], ['letter', 'Harf'],
  ['word', 'Harf, rakam ya da _'], ['space', 'Boşluk'], ['any', 'Herhangi bir karakter'], ['email', 'E-posta adresi'], ['ip', 'IP adresi'], ['url', 'Web adresi'], ['date', 'Tarih (2026-01-31)'], ['time', 'Saat (14:05)'],
]
const base: Partial<Record<PieceKind, string>> = {
  start: '^', end: '$', digit: '[0-9]', letter: '[[:alpha:]]', word: '[[:alnum:]_]', space: '[[:space:]]', any: '.',
  email: '[[:alnum:]._%+-]+@[[:alnum:].-]+\\.[[:alpha:]]{2,}', ip: '([0-9]{1,3}\\.){3}[0-9]{1,3}', url: 'https?://[^[:space:]]+',
  date: '[0-9]{4}-[0-9]{2}-[0-9]{2}', time: '[0-9]{2}:[0-9]{2}(:[0-9]{2})?',
}
export const repeats = (k: PieceKind) => k !== 'start' && k !== 'end'
export function build(list: Piece[]): string {
  return list.map((p) => {
    let s = base[p.kind] ?? ''
    if (p.kind === 'text') s = escape(p.value)
    if (p.kind === 'oneof') s = '(' + p.value.split(',').map((x) => escape(x.trim())).filter(Boolean).join('|') + ')'
    if (!s || s === '()') return ''
    if (!repeats(p.kind) || p.times === 'one') return s
    const single = s.length === 1 || /^\\.$/.test(s) || /^\[(\[:\w+:\]|[^\]])*\]$/.test(s) || p.kind === 'oneof'
    return (single ? s : `(${s})`) + (p.times === 'many' ? '+' : p.times === 'opt' ? '?' : `{${Math.max(1, p.n || 1)}}`)
  }).join('')
}
