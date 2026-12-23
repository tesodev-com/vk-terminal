/** Canlı ağ trafiği: sayaçlardan hız, açık bağlantılar ve "buna bir bak" işaretleri. */
import { PROC_TCP, procTcp } from './probe'
export const trafficScript = `PATH=$PATH:/usr/sbin:/sbin; LC_ALL=C; export PATH LC_ALL
if [ -r /proc/net/dev ]; then echo '#@dev'; cat /proc/net/dev; else echo '#@ibn'; netstat -ibn
echo '#@nettop'; nettop -n -P -L 1 -x -J bytes_in,bytes_out 2>/dev/null; fi
if command -v ss >/dev/null 2>&1; then echo '#@ss'; ss -tanpH 2>/dev/null
elif [ "$(uname)" = Darwin ]; then echo '#@lsof'; lsof -nP -iTCP 2>/dev/null
elif command -v netstat >/dev/null 2>&1; then echo '#@netstat'; netstat -tanp 2>/dev/null
else ${PROC_TCP}; fi
exit 0`

export interface Conn { pid: number; name: string; to: string; port: number; state: 'open' | 'half' }
export interface Sample {
  at: number; rx: number; tx: number
  procs: Map<string, { name: string; pid: number; rx: number; tx: number }>
  conns: Conn[]
  listen: Map<number, string>
  /** Yarım kalmış gelen bağlantılar */
  incoming: number
}
const VIRTUAL = /^(lo|utun|tun|tap|wg|bridge|br-|docker|veth|virbr|vmenet|awdl|llw|gif|stf|anpi|ap\d|ipsec|cni|flannel|cali|nettop)/

export function parseTraffic(out: string, at: number): Sample {
  const s: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) l.startsWith('#@') ? (s[l.slice(2)] = cur = []) : l.trim() && cur.push(l)
  const ifs = new Map<string, [number, number]>()
  for (const l of s.dev ?? []) {
    const m = /^\s*([^\s:]+):\s*(.+)$/.exec(l)
    const w = m?.[2].trim().split(/\s+/).map(Number)
    if (m && w!.length >= 16) ifs.set(m[1], [w![0], w![8]])
  }
  for (const l of s.ibn ?? []) {
    const w = l.trim().split(/\s+/)
    // Adres sütunu bazı satırlarda yoktur; sayaçlar sondan sayılır
    if (/^<Link#/.test(w[2] ?? '')) ifs.set(w[0].replace('*', ''), [Number(w[w.length - 5]) || 0, Number(w[w.length - 2]) || 0])
  }
  let used = [...ifs].filter(([n]) => !VIRTUAL.test(n))
  if (!used.length) used = [...ifs].filter(([n]) => !/^lo/.test(n))
  const r: Sample = { at, rx: 0, tx: 0, procs: new Map(), conns: [], listen: new Map(), incoming: 0 }
  for (const [, [a, b]] of used) (r.rx += a), (r.tx += b)
  for (const l of s.nettop ?? []) {
    const m = /^(.*)\.(\d+),(\d+),(\d+),?$/.exec(l)
    if (m) r.procs.set(m[2], { name: m[1], pid: +m[2], rx: +m[3], tx: +m[4] })
  }
  const end = (a: string): [string, number] => [a.slice(0, a.lastIndexOf(':')).replace(/^\[|\]$/g, '').replace(/^::ffff:/, ''), Number(a.slice(a.lastIndexOf(':') + 1))]
  const add = (state: string, local: string, peer: string, pid: number, name: string) => {
    if (/^LISTEN/.test(state)) return void r.listen.set(end(local)[1], name)
    if (/^SYN[-_]?(RECV|RCVD|RECEIVED)/.test(state)) return void r.incoming++
    const [to, port] = end(peer)
    if (!port || /^(127\.|::1$|fe80:)/.test(to)) return
    if (/^ESTAB/.test(state)) r.conns.push({ pid, name, to, port, state: 'open' })
    else if (/^SYN/.test(state)) r.conns.push({ pid, name, to, port, state: 'half' })
  }
  for (const l of s.lsof?.slice(1) ?? []) {
    const m = /^(\S+)\s+(\d+)\s.*\sTCP\s+(\S+?)(?:->(\S+))?\s+\((\w+)\)/.exec(l)
    if (m) add(m[5], m[3], m[4] ?? '', +m[2], m[1].replace(/\\x20/g, ' '))
  }
  for (const l of s.ss ?? []) {
    const w = l.trim().split(/\s+/)
    const p = /\("([^"]+)",pid=(\d+)/.exec(l)
    if (w[4]) add(w[0], w[3], w[4], +(p?.[2] ?? 0), p?.[1] ?? '')
  }
  for (const l of s.netstat ?? []) {
    const w = l.trim().split(/\s+/)
    const p = /^(\d+)\/(.+)$/.exec(w[6] ?? '')
    if (/^tcp/.test(w[0])) add(w[5], w[3], w[4], +(p?.[1] ?? 0), p?.[2] ?? '')
  }
  for (const c of procTcp(s)) add(c.state, c.local, c.peer, +c.pid, c.name)
  return r
}

export interface Rate { at: number; rx: number; tx: number }
/** İki örnek arasındaki hız (bayt/sn). Sayaç sıfırlanmışsa (yeniden başlatma) hız bilinmez. */
export function rate(a: Sample, b: Sample): Rate | null {
  const dt = (b.at - a.at) / 1000
  if (dt <= 0 || b.rx < a.rx || b.tx < a.tx) return null
  return { at: b.at, rx: (b.rx - a.rx) / dt, tx: (b.tx - a.tx) / dt }
}

export interface Flag { id: string; text: string; args: (string | number)[]; pid?: number }
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0
/** Kesin tespit değil: alışılmışın dışındaki durumlar. `base`: ekran açıldığında dinlenen portlar. */
export function anomalies(now: Sample, rates: Rate[], base: Map<number, string>): Flag[] {
  const out: Flag[] = []
  const last = rates.at(-1)
  const old = rates.slice(0, -3)
  if (last && old.length >= 12)
    for (const [k, text] of [['tx', 'Gönderilen veri birden arttı: normalin {0} katı'], ['rx', 'Alınan veri birden arttı: normalin {0} katı']] as const) {
      const usual = Math.max(median(old.map((r) => r[k])), 20e3)
      if (last[k] > 1e6 && last[k] > usual * 8) out.push({ id: k, text, args: [Math.round(last[k] / usual)] })
    }
  for (const [port, name] of now.listen) if (!base.has(port)) out.push({ id: 'port' + port, text: '{0} yeni bir port dinlemeye başladı: {1}', args: [name || '?', port] })
  const by = new Map<string, Conn[]>()
  for (const c of now.conns) by.get(c.pid + c.name)?.push(c) ?? by.set(c.pid + c.name, [c])
  for (const [k, v] of by) {
    const { name, pid } = v[0]
    const half = v.filter((c) => c.state === 'half').length
    const peers = new Set(v.map((c) => c.to)).size
    if (half >= 20) out.push({ id: 'half' + k, text: '{0} yanıt vermeyen {1} adrese bağlanmaya çalışıyor; port taramasına benziyor', args: [name || '?', half], pid })
    else if (peers >= 50) out.push({ id: 'peers' + k, text: '{0} aynı anda {1} farklı adrese bağlı', args: [name || '?', peers], pid })
    else if (v.length >= 200) out.push({ id: 'many' + k, text: '{0} aynı anda {1} bağlantı açmış', args: [name || '?', v.length], pid })
  }
  if (now.incoming >= 50) out.push({ id: 'syn', text: 'Yarım kalmış {0} gelen bağlantı var; bağlantı seline (SYN flood) benziyor', args: [now.incoming] })
  return out
}
