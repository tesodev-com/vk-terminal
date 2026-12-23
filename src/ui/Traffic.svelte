<script lang="ts">
  import { untrack } from 'svelte'
  import { t, size } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import type { Session } from '../lib/session.svelte'
  import { anomalies, parseTraffic, rate, trafficScript, type Flag, type Rate, type Sample } from '../lib/traffic'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  const KEEP = 90
  let rates = $state.raw<Rate[]>([])
  let now = $state.raw<Sample | null>(null)
  let speed = $state.raw(new Map<number, { rx: number; tx: number }>())
  let flags = $state.raw<Flag[]>([])
  let muted = $state.raw(new Set<string>())
  let base: Map<number, string> | null = null

  $effect(() => {
    s.pid
    if (!active) return
    let stop = false
    let prev: Sample | null = null
    const loop = async () => {
      const o = await ipc.exec(s.pid, trafficScript).catch(() => null)
      if (stop) return
      if (o) {
        const x = parseTraffic(o.stdout, Date.now())
        base ??= x.listen
        if (prev) {
          const r = rate(prev, x)
          if (r) rates = [...rates, r].slice(-KEEP)
          const dt = (x.at - prev.at) / 1000
          const m = new Map<number, { rx: number; tx: number }>()
          for (const [k, p] of x.procs) {
            const q = prev.procs.get(k)
            if (q && p.rx >= q.rx && p.tx >= q.tx) m.set(p.pid, { rx: (p.rx - q.rx) / dt, tx: (p.tx - q.tx) / dt })
          }
          speed = m
        }
        prev = now = x
        flags = anomalies(x, rates, base)
      }
      setTimeout(() => !stop && loop(), 2000)
    }
    untrack(loop)
    return () => (stop = true)
  })
  const top = $derived(Math.max(10e3, ...rates.map((r) => Math.max(r.rx, r.tx))))
  const line = (k: 'rx' | 'tx') => rates.map((r, i) => `${((KEEP - rates.length + i) / (KEEP - 1)) * 600},${78 - (r[k] / top) * 72}`).join(' ')
  const seen = $derived(flags.filter((f) => !muted.has(f.id)))
  const progs = $derived.by(() => {
    const m = new Map<string, { name: string; pid: number; to: Map<string, number>; n: number }>()
    for (const c of now?.conns ?? []) {
      const k = c.pid + c.name
      const p = m.get(k) ?? { name: c.name, pid: c.pid, to: new Map(), n: 0 }
      p.n++
      const at = `${c.to.includes(':') ? `[${c.to}]` : c.to}:${c.port}`
      p.to.set(at, (p.to.get(at) ?? 0) + 1)
      m.set(k, p)
    }
    const v = (p: { pid: number }) => (speed.get(p.pid)?.rx ?? 0) + (speed.get(p.pid)?.tx ?? 0)
    return [...m.values()].sort((a, b) => v(b) - v(a) || b.n - a.n).slice(0, 60)
  })
  const ps = (n: number) => t('{0}/sn', size(n))
  const watch = () => s.run(`sudo tcpdump -n -c 200${s.mac ? '' : ' -i any'}`, true).catch(ui.fail)
</script>

<section>
  <div class="head">
    <h2>{t('Canlı trafik')}</h2>
    <span class="rx"><i></i>{t('İndirme')} <b>{ps(rates.at(-1)?.rx ?? 0)}</b></span><span class="tx"><i></i>{t('Yükleme')} <b>{ps(rates.at(-1)?.tx ?? 0)}</b></span>
    <button class="btn sm" disabled={!s.canRun} onclick={watch}>{t('Paketleri izle')}</button><Help text={t('Geçen 200 ağ paketini terminalde tcpdump ile gösterir. Yönetici parolası ister.')} />
  </div>
  <svg viewBox="0 0 600 80" preserveAspectRatio="none" role="img" aria-label={t('Son 3 dakikanın indirme ve yükleme hızı')}>
    <line x1="0" y1="78" x2="600" y2="78" /><polyline class="l-rx" points={line('rx')} /><polyline class="l-tx" points={line('tx')} />
  </svg>
  <p class="sub scale">{t('Son 3 dakika, en yüksek {0}', ps(top))}</p>
  {#if seen.length}
    <div class="flags" role="status">
      <b>{t('Buna bir bak')}<Help text={t('Alışılmışın dışındaki durumlar. Saldırı olduğu anlamına gelmez; yedekleme ya da güncelleme de böyle görünebilir. Tanımadığın bir programsa araştır.')} /></b>
      {#each seen as f (f.id)}<div><span>{t(f.text, ...f.args)}</span><button class="link" onclick={() => (muted = new Set([...muted, f.id]))}>{t('Sorun değil')}</button></div>{/each}
    </div>
  {:else if rates.length > 14}<p class="sub scale">{t('Alışılmadık bir şey görünmüyor.')}</p>{/if}
  <h2>{t('İnternete bağlı programlar')}</h2>
  {#if progs.length}
    <table>
      <thead><tr><th>{t('Program')}</th>{#if speed.size}<th class="n">{t('İndirme')}</th><th class="n">{t('Yükleme')}</th>{/if}<th class="n">{t('Bağlantı')}</th><th>{t('Adres')}</th></tr></thead>
      <tbody>{#each progs as p (p.pid + p.name)}{@const v = speed.get(p.pid)}<tr><td class="cut">{p.name || t('Bilinmiyor')} <span class="sub">{p.pid || ''}</span></td>{#if speed.size}<td class="n">{v ? ps(v.rx) : ''}</td><td class="n">{v ? ps(v.tx) : ''}</td>{/if}<td class="n">{p.n}</td><td class="cut" title={[...p.to.keys()].join('\n')}><code>{[...p.to.keys()].slice(0, 2).join('  ')}</code>{#if p.to.size > 2}&nbsp;<span class="sub">+{p.to.size - 2}</span>{/if}</td></tr>{/each}</tbody>
    </table>
  {:else}<p class="sub scale">{t('Açık bağlantı görünmüyor. Başka kullanıcılarınkiler yönetici yetkisi ister.')}</p>{/if}
</section>

<style>
  section { padding-bottom: 6px; border-bottom: 1px solid var(--line); margin-bottom: 6px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; padding: 12px 14px 4px; }
  .head h2 { flex: 1; }
  .head span { font-variant-numeric: tabular-nums; }
  .head i { display: inline-block; width: 10px; height: 3px; margin-right: 6px; vertical-align: middle; border-radius: 2px; }
  .rx i { background: var(--act); } .tx i { background: var(--mark-2); }
  h2 { padding: 10px 14px 4px; }
  .head h2 { padding: 0; }
  .sm { height: 26px; padding: 0 9px; font-size: 13px; }
  .head :global(.help) { margin-left: -8px; }
  svg { display: block; width: calc(100% - 28px); height: 84px; margin: 2px 14px 0; }
  polyline { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
  .l-rx { stroke: var(--act); } .l-tx { stroke: var(--mark-2); }
  line { stroke: var(--line); vector-effect: non-scaling-stroke; }
  .scale { padding: 3px 14px; font-size: 13px; }
  .flags { display: grid; gap: 5px; margin: 8px 14px; padding: 10px 12px; border-radius: 8px; background: var(--sel); color: var(--sel-ink); }
  .flags div { display: flex; justify-content: space-between; gap: 12px; }
  .link { flex: none; text-decoration: underline; text-underline-offset: 2px; }
  table { table-layout: fixed; }
  th:first-child { width: 28%; } th.n { width: 92px; }
</style>
