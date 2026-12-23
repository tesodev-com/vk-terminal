/** Tek arama kutusunun eşleştirme mantığı ve dosya dizini betiği. */
import { fold, inside, posix } from './shell'

/** Büyük harf, Türkçe I/İ ve aksan farkı gözetilmez: "gecmis" → "Geçmiş" */
export const norm = (s: string) => fold(s).normalize('NFD').replace(/\p{M}/gu, '')

/** Bütün kelimeler geçiyorsa puan, yoksa 0. `extra` görünmeyen ya da ikincil metindir. İkisi de norm'lanmış gelir. */
export function score(words: string[], text: string, extra = ''): number {
  let sum = 0
  for (const w of words) {
    const at = text.indexOf(w)
    if (at === 0) sum += text.length === w.length ? 120 : 100
    else if (at > 0) sum += /[\s/._:-]/.test(text[at - 1]) ? 75 : 45
    else if (extra.includes(w)) sum += 25
    else return 0
  }
  return words.length ? Math.max(1, sum / words.length - Math.min(20, text.length / 8)) : 0
}

/** Görünen metinde eşleşen harfleri işaretler */
export function highlight(text: string, words: string[]): [string, boolean][] {
  let flat = ''
  const from: number[] = []
  let i = 0
  for (const ch of text) {
    for (const c of norm(ch)) (flat += c), from.push(i)
    i += ch.length
  }
  from.push(text.length)
  const on = new Array<boolean>(text.length).fill(false)
  for (const w of words) {
    const at = w ? flat.indexOf(w) : -1
    if (at >= 0) on.fill(true, from[at], from[at + w.length])
  }
  const out: [string, boolean][] = []
  for (let k = 0; k < text.length; k++) {
    const last = out[out.length - 1]
    if (last && last[1] === on[k]) last[0] += text[k]
    else out.push([text[k], on[k]])
  }
  return out
}

export const MAX_INDEX = 20000
/**
 * Klasörün altındaki öğeler; klasörler '/' ile biter. En çok 6 kat, 6 saniye.
 * Yerel macOS'ta ev klasöründen Masaüstü, Belgeler gibi yerlerin içine girilmez: sistem her biri için izin sorardı.
 */
export function indexScript(dir: string, home: string, mac: boolean): string {
  const shy = mac && dir === home ? ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Movies', 'Music', 'Library', 'Public'] : []
  const depth = home !== dir && inside(home, dir) ? 2 : 6
  const skip = ['.git', 'node_modules', '.cache', '.Trash', '__pycache__', '.venv', 'proc', 'sys'].map((n) => `-name ${n}`).join(' -o ')
  const find = (type: string) => `lim find . -mindepth 1 -maxdepth ${depth} \\( ${skip} \\) -prune -o ${shy.length ? `\\( ${shy.map((n) => `-path './${n}/*'`).join(' -o ')} \\) -prune -o ` : ''}${type} -print 2>/dev/null`
  return `cd ${posix(dir)} || exit 1
if command -v timeout >/dev/null 2>&1; then lim() { timeout 3 "$@"; }
elif command -v perl >/dev/null 2>&1; then lim() { perl -e 'alarm 3; exec @ARGV' "$@"; }
else lim() { "$@"; }; fi
${find('-type d')} | head -n 6000 | sed 's|$|/|'
${find('! -type d')} | head -n ${MAX_INDEX - 6000}
exit 0`
}
export interface Indexed { path: string; dir: boolean; key: string; name: string }
export const parseIndex = (out: string): Indexed[] =>
  out.split('\n').flatMap((l) => {
    if (!l.startsWith('./') || l.length < 3) return []
    const dir = l.endsWith('/')
    const path = l.slice(2, dir ? -1 : undefined)
    const key = norm(path)
    return [{ path, dir, key, name: key.slice(key.lastIndexOf('/') + 1) }]
  })
/** En iyi eşleşen dosyalar: önce ad, sonra yol; yakındakiler öne */
export function matchFiles(list: Indexed[], words: string[], max: number): { x: Indexed; score: number }[] {
  const hit: { x: Indexed; score: number }[] = []
  for (const x of list) {
    const v = score(words, x.name, x.key)
    if (v) hit.push({ x, score: v - 4 * (x.path.split('/').length - 1) - (x.path.startsWith('.') ? 8 : 0) })
  }
  return hit.sort((a, b) => b.score - a.score || a.x.path.length - b.x.path.length).slice(0, max)
}
