/** Zamanlanmış işler: kullanıcının crontab'ı, sistemin cron dosyaları ve systemd zamanlayıcıları. */
import { posix } from './shell'

export interface Job { line: string; when: string; cmd: string; from: string }
export interface Timer { id: string; about: string; next: string; last: string; on: boolean }
export interface Jobs { mac: boolean; cron: boolean; mine: Job[]; system: Job[]; timers: Timer[] }

export const jobsScript = `PATH=$PATH:/usr/sbin:/sbin; LC_ALL=C; export PATH LC_ALL
echo '#@os'; uname
command -v crontab >/dev/null 2>&1 && { echo '#@cron'; echo yes; }
echo '#@mine'; crontab -l 2>/dev/null
echo '#@sys'; for f in /etc/crontab /etc/cron.d/*; do [ -r "$f" ] && [ -f "$f" ] && sed "s|^|$f	|" "$f"; done
echo '#@every'; for p in hourly daily weekly monthly; do for f in /etc/cron.$p/* /etc/periodic/$p/*; do [ -f "$f" ] && echo "$p $f"; done; done
if command -v systemctl >/dev/null 2>&1; then echo '#@timers'; systemctl show '*.timer' --property=Id,Description,NextElapseUSecRealtime,LastTriggerUSec,ActiveState --no-pager 2>/dev/null; fi
exit 0`

const PART = /^(@(?:reboot|yearly|annually|monthly|weekly|daily|midnight|hourly)|(?:[\d*][\w*,/-]*\s+){2}(?:[\d*][\w*,/-]*\s+){2}[\w*][\w*,/-]*)\s+(.+)$/

export function parseJobs(out: string): Jobs {
  const s: Record<string, string[]> = {}
  let cur: string[] = []
  // Boş satır systemd'nin kayıt ayracı olduğundan korunur
  for (const l of out.split('\n')) l.startsWith('#@') ? (s[l.slice(2)] = cur = []) : cur.push(l)
  const mine: Job[] = []
  for (const line of s.mine ?? []) {
    const m = PART.exec(line.trim())
    if (m) mine.push({ line, when: m[1].replace(/\s+/g, ' '), cmd: m[2], from: '' })
  }
  const system: Job[] = []
  for (const l of s.sys ?? []) {
    const i = l.indexOf('\t')
    const m = PART.exec(l.slice(i + 1).trim())
    // Sistem dosyalarında zamandan sonra kullanıcı adı gelir
    if (m) system.push({ line: l.slice(i + 1), when: m[1].replace(/\s+/g, ' '), cmd: m[2].replace(/^\S+\s+/, ''), from: l.slice(0, i) })
  }
  for (const l of s.every ?? []) {
    const [p, f] = l.split(' ')
    if (f && !/\/(\.placeholder|0anacron)$/.test(f)) system.push({ line: l, when: '@' + p, cmd: f, from: f.replace(/\/[^/]*$/, '') })
  }
  const timers: Timer[] = []
  for (const block of (s.timers ?? []).join('\n').split(/\n\s*\n/)) {
    const v = Object.fromEntries(block.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    const day = (x = '') => (/\d{4}-/.test(x) ? x.replace(/^\w{3} /, '').replace(/:\d\d( \S+)?$/, '') : '')
    if (v.Id) timers.push({ id: v.Id.replace(/\.timer$/, ''), about: v.Description ?? '', next: day(v.NextElapseUSecRealtime), last: day(v.LastTriggerUSec), on: v.ActiveState === 'active' })
  }
  timers.sort((a, b) => Number(b.on) - Number(a.on) || (a.next || '9').localeCompare(b.next || '9'))
  return { mac: s.os?.[0] === 'Darwin', cron: !!s.cron, mine, system, timers }
}

export type Every = 'minutes' | 'hour' | 'day' | 'week' | 'month' | 'boot'
export interface Plan { every: Every; step: number; time: string; week: number; day: number }
export function schedule(p: Plan): string {
  const [h, m] = p.time.split(':').map(Number)
  switch (p.every) {
    case 'minutes': return p.step > 1 ? `*/${p.step} * * * *` : '* * * * *'
    case 'hour': return `${m} * * * *`
    case 'day': return `${m} ${h} * * *`
    case 'week': return `${m} ${h} * * ${p.week}`
    case 'month': return `${m} ${h} ${p.day} * *`
    case 'boot': return '@reboot'
  }
}
/** Zamanı okunur yapar: çeviri anahtarı ve değerleri. Tanınmayan yazım olduğu gibi kalır. */
export function describe(when: string): [string, ...(string | number)[]] {
  const named: Record<string, string> = { '@reboot': 'Bilgisayar açılınca', '@hourly': 'Her saat', '@daily': 'Her gün', '@midnight': 'Her gün', '@weekly': 'Her hafta', '@monthly': 'Her ay' }
  if (named[when]) return [named[when]]
  const [m, h, d, mo, w] = when.split(' ')
  const num = (x?: string) => /^\d+$/.test(x ?? '')
  const at = `${(h ?? '').padStart(2, '0')}:${(m ?? '').padStart(2, '0')}`
  if (mo === '*') {
    if (when === '* * * * *') return ['Her dakika']
    if (/^\*\/\d+$/.test(m) && h === '*' && d === '*' && w === '*') return ['{0} dakikada bir', m.slice(2)]
    if (num(m) && h === '*' && d === '*' && w === '*') return ['Her saat, {0}. dakikada', m]
    if (num(m) && num(h)) {
      if (d === '*' && w === '*') return ['Her gün {0}', at]
      if (d === '*' && num(w)) return ['Haftada bir, {1} {0}', at, 'gün' + (Number(w) % 7)]
      if (num(d) && w === '*') return ['Her ayın {0}. günü {1}', d, at]
    }
  }
  return [when]
}
/** cron'da % satır sonu demektir; komutta geçiyorsa kaçırılmalı */
export const jobLine = (when: string, cmd: string) => `${when} ${cmd.trim().replace(/(?<!\\)%/g, '\\%')}`
// Boru ve parantez her kabukta aynı değil; bu yüzden sh -c
export const addJob = (line: string) => `(crontab -l 2>/dev/null; printf '%s\\n' ${posix(line)}) | crontab -`
/** Yalnız ilk eşleşen satırı siler; aynı işten iki tane varsa öteki kalır */
export const dropJob = (line: string) => `crontab -l | L=${posix(line)} awk '!d && $0 == ENVIRON["L"] { d = 1; next } { print }' | crontab -`
