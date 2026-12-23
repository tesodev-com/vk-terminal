/** Git ekranının okuma betikleri ve ayrıştırıcıları. Depoya özgü yardımcı programlar çalıştırılmaz. */
import { posix } from './shell'
const G = 'git -c core.fsmonitor=false -c core.quotePath=false'
export const gitScript = (dir: string) => `cd ${posix(dir)} || exit 1
command -v git >/dev/null 2>&1 || { echo '#@nogit'; exit 0; }
export GIT_OPTIONAL_LOCKS=0
top=$(git rev-parse --show-toplevel 2>/dev/null) || { echo '#@none'; exit 0; }
printf '#@top\\n%s\\n#@status\\n' "$top"; ${G} status --porcelain=v2 --branch -z | tr '\\n\\0' '\\001\\n'
echo '#@branches'; git for-each-ref --sort=-committerdate --format='%(refname:short)' refs/heads | head -100
echo '#@remotes'; git remote
echo '#@log'; git log -20 --format='%h%x09%ct%x09%an%x09%s' 2>/dev/null
exit 0`
export interface Change { path: string; from?: string; kind: 'M' | 'A' | 'D' | 'R' | 'U' | '?' }
export interface Repo { top: string; branch: string; upstream: string; ahead: number; behind: number; staged: Change[]; work: Change[]; branches: string[]; remotes: string[]; log: { id: string; at: number; who: string; text: string }[] }
export function parseGit(out: string): Repo | 'nogit' | 'none' {
  const s: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) /^#@\w+$/.test(l) ? (s[l.slice(2)] = cur = []) : l && cur.push(l)
  if (s.nogit) return 'nogit'
  if (!s.top) return 'none'
  const r: Repo = { top: s.top[0], branch: '', upstream: '', ahead: 0, behind: 0, staged: [], work: [], branches: s.branches ?? [], remotes: s.remotes ?? [], log: [] }
  const kind = (c: string): Change['kind'] => (c === 'T' ? 'M' : c === 'C' ? 'A' : (c as Change['kind']))
  const st = (s.status ?? []).map((x) => x.replaceAll('\x01', '\n'))
  for (let i = 0; i < st.length; i++) {
    const l = st[i]
    if (l.startsWith('# branch.head ')) r.branch = l.slice(14)
    else if (l.startsWith('# branch.upstream ')) r.upstream = l.slice(18)
    else if (l.startsWith('# branch.ab ')) [r.ahead, r.behind] = l.slice(12).split(' ').map((n) => Math.abs(Number(n)))
    else if (l.startsWith('? ')) r.work.push({ path: l.slice(2), kind: '?' })
    else if (/^[12u] /.test(l)) {
      const f = l.split(' ')
      const skip = l[0] === '1' ? 8 : l[0] === '2' ? 9 : 10
      const path = f.slice(skip).join(' ')
      const from = l[0] === '2' ? st[++i] : undefined
      if (l[0] === 'u') r.work.push({ path, kind: 'U' })
      else {
        if (f[1][0] !== '.') r.staged.push({ path, from, kind: kind(f[1][0]) })
        if (f[1][1] !== '.') r.work.push({ path, kind: kind(f[1][1]) })
      }
    }
  }
  for (const l of s.log ?? []) {
    const [id, at, who, ...text] = l.split('\t')
    r.log.push({ id, at: Number(at), who, text: text.join('\t') })
  }
  return r
}
export const diffScript = (top: string, c: Change, staged: boolean) =>
  `cd ${posix(top)} || exit 1
GIT_OPTIONAL_LOCKS=0 ${G} --no-pager diff --no-color --no-ext-diff --no-textconv ${c.kind === '?' ? `--no-index -- /dev/null ${posix('./' + c.path)}` : `${staged ? '--cached ' : ''}-- ${[c.from, c.path].filter(Boolean).map((p) => posix(p!)).join(' ')}`} | head -c 300000`
export const diffLines = (out: string) => {
  const l = out.replace(/\n$/, '').split('\n')
  const at = l.findIndex((x) => x.startsWith('@@') || x.startsWith('Binary'))
  return at < 0 ? [] : l.slice(at, at + 3000)
}
