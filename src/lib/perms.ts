/** Dosya izinleri ve sahiplik: okuma betiği ve chmod/chown komutlarının kurulması. */
import { posix } from './shell'

/** Seçilen öğelerin hepsinde aynıysa true/false, değilse null */
export type Bit = boolean | null
export interface Perms {
  me: string; root: boolean; groups: string[]
  /** Seçilenlerin ortak sahibi/grubu; farklıysa boş */
  owner: string; group: string
  /** Kullanıcıya ait olmayan bir öğe var */
  foreign: boolean
  bits: Bit[]
  allUsers: string[]; allGroups: string[]
}

export const permsScript = (paths: string[]) => `LC_ALL=C; export LC_ALL
echo '#@uid'; id -u; echo '#@me'; id -un; echo '#@groups'; id -Gn
echo '#@stat'
if stat -c %f . >/dev/null 2>&1; then stat -L -c '%f %U:%G' -- ${paths.map(posix).join(' ')}
else stat -L -f '%Xp %Su:%Sg' -- ${paths.map(posix).join(' ')}; fi || exit 1
if command -v dscl >/dev/null 2>&1; then
echo '#@users'; dscl . -list /Users | grep -v '^_'; echo '#@allgroups'; dscl . -list /Groups | grep -v '^_'
else
echo '#@users'; { getent passwd 2>/dev/null || cat /etc/passwd; } | cut -d: -f1; echo '#@allgroups'; { getent group 2>/dev/null || cat /etc/group; } | cut -d: -f1
fi
exit 0`

export function parsePerms(out: string): Perms {
  const s: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) l.startsWith('#@') ? (s[l.slice(2)] = cur = []) : l.trim() && cur.push(l.trim())
  const rows = (s.stat ?? []).map((l) => /^([0-9a-f]+) (.*):(.*)$/i.exec(l)).filter((m) => !!m)
  if (!rows.length) throw 'İzinler okunamadı.'
  const same = (i: number) => (rows.every((r) => r[i] === rows[0][i]) ? rows[0][i] : '')
  const modes = rows.map((r) => parseInt(r[1], 16))
  const me = s.me?.[0] ?? ''
  return {
    me, root: s.uid?.[0] === '0', groups: (s.groups?.[0] ?? '').split(' '),
    owner: same(2), group: same(3), foreign: rows.some((r) => r[2] !== me),
    bits: Array.from({ length: 9 }, (_, i) => {
      const on = modes.filter((m) => m & (0o400 >> i)).length
      return on === modes.length ? true : on ? null : false
    }),
    allUsers: s.users ?? [], allGroups: s.allgroups ?? [],
  }
}

export const octal = (b: Bit[]) =>
  b.includes(null) ? '' : [0, 3, 6].map((i) => +b[i]! * 4 + +b[i + 1]! * 2 + +b[i + 2]!).join('')
export const fromOctal = (v: string): Bit[] | null =>
  /^[0-7]{3}$/.test(v) ? [...v].flatMap((d) => [4, 2, 1].map((n) => !!(+d & n))) : null

/**
 * chmod kipi. Tek öğede yalnız değişen bitler yazılır; setuid gibi özel bitler korunur.
 * İçeriğe uygularken görünen durumun tamamı yazılır ve x yerine X kullanılır:
 * klasörlere girilebilir ama sıradan dosyalar çalıştırılabilir olmaz.
 */
export function chmodMode(was: Bit[], now: Bit[], deep: boolean): string {
  const parts = ['u', 'g', 'o'].flatMap((who, c) => {
    const at = [0, 1, 2].map((i) => c * 3 + i)
    const x = 'rw' + (deep ? 'X' : 'x')
    if (deep && at.every((i) => now[i] !== null)) return [`${who}=${at.map((i, k) => (now[i] ? x[k] : '')).join('')}`]
    const diff = (v: boolean) => at.map((i, k) => (now[i] === v && (deep || was[i] !== v) ? (v ? x[k] : 'rwx'[k]) : '')).join('')
    const [add, del] = [diff(true), diff(false)]
    return add || del ? [who + (add && '+' + add) + (del && '-' + del)] : []
  })
  // u+x,g+x,o+x yerine a+x
  const rest = new Set(parts.map((x) => x.slice(1)))
  return parts.length === 3 && rest.size === 1 ? 'a' + [...rest][0] : parts.join(',')
}

export const validName = (v: string) => /^[^\s:\-][^\s:]*$/.test(v)

export interface PermChange { bits: Bit[]; owner: string; group: string; deep: boolean }
/** Çalıştırılacak komutlar. Önce chmod: sahip değişince izin değiştirmek yetki ister. */
export function permCommands(p: Perms, c: PermChange, files: string, q: (v: string) => string): string[] {
  const R = c.deep ? '-R ' : ''
  const out: string[] = []
  const mode = chmodMode(p.bits, c.bits, c.deep)
  const [owner, group] = [c.owner.trim(), c.group.trim()]
  if (mode && (!c.deep || c.bits.some((b, i) => b !== p.bits[i]) || (owner === p.owner && group === p.group)))
    out.push(`${p.foreign && !p.root ? 'sudo ' : ''}chmod ${R}${mode} ${files}`)
  const newOwner = owner && owner !== p.owner ? owner : ''
  const newGroup = group && group !== p.group ? group : ''
  if (newOwner) out.push(`${p.root ? '' : 'sudo '}chown ${R}${q(newOwner)}${newGroup ? ':' + q(newGroup) : ''} ${files}`)
  else if (newGroup) out.push(`${p.root || (!p.foreign && p.groups.includes(newGroup)) ? '' : 'sudo '}chgrp ${R}${q(newGroup)} ${files}`)
  return out
}

/** `ls -l` yazımı: drwxr-xr-x */
export function modeText(x: { mode: number; dir: boolean; link: boolean }): string {
  const c = [...'rwxrwxrwx'].map((v, i) => (x.mode & (0o400 >> i) ? v : '-'))
  for (const [bit, i, v] of [[0o4000, 2, 's'], [0o2000, 5, 's'], [0o1000, 8, 't']] as const) if (x.mode & bit) c[i] = c[i] === '-' ? v.toUpperCase() : v
  return (x.link ? 'l' : x.dir ? 'd' : '-') + c.join('')
}
