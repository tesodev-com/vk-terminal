<script lang="ts">
  import { t, num, pct, size } from '../lib/i18n.svelte'
  import Help from './Help.svelte'
  import { ipc } from '../lib/ipc'
  import { parseSystem, systemScript, type System } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  let d = $state.raw<System | null>(null)
  let find = $state('')
  let by = $state<'cpu' | 'mem'>('cpu')
  let pid = $state(0)
  const procs = $derived((d?.procs ?? []).filter((p) => `${p.name} ${p.pid} ${p.user}`.toLowerCase().includes(find.toLowerCase())).sort((a, b) => b[by] - a[by]).slice(0, 200))
  const one = $derived(d?.procs.find((p) => p.pid === pid))
  $effect(() => {
    if (!active) return
    let stop = false
    const loop = async () => {
      try {
        const o = await ipc.exec(s.pid, systemScript)
        if (!stop && o.stdout) d = parseSystem(o.stdout)
      } catch {}
      if (!stop) setTimeout(loop, 3000)
    }
    loop()
    return () => (stop = true)
  })
  const part = (a: number, b: number) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0)
  const bars = $derived(d ? [
    { n: t('İşlemci yükü'), v: part(d.load[0] ?? 0, d.cores), sub: t('{0} / {1} çekirdek', num(d.load[0] ?? 0), d.cores) },
    { n: t('Bellek'), v: part(d.memUsed, d.memTotal), sub: `${size(d.memUsed)} / ${size(d.memTotal)}` },
    { n: t('Disk'), v: part(d.diskUsed, d.diskTotal), sub: t('{0} boş', size(d.diskTotal - d.diskUsed)), disk: true },
  ] : [])
  async function kill(force: boolean) {
    const p = one
    if (!p || !(await ui.confirm(t(force ? '{0} zorla kapatılsın mı?' : '{0} sonlandırılsın mı?', p.name), force ? t('Kaydedilmemiş işler kaybolur.') : t('Programdan düzgünce kapanması istenir.'), force ? t('Zorla kapat') : t('Sonlandır')))) return
    s.op(() => `kill ${force ? '-9 ' : ''}${p.pid}`)
  }
</script>

<div class="app">
  <div class="top">
    {#each bars as b}<div><span>{b.n}</span><b>{pct(b.v)}</b><i><u style:width="{b.v}%" class:hot={b.v > 90}></u></i><span class="sub">{b.sub}{#if b.disk}<button class="more" onclick={() => s.show('disks')}>{t('Ayrıntılar')}</button>{/if}</span></div>{/each}
  </div>
  <header>
    <input class="field" placeholder={t('Süreç ara')} bind:value={find} />
    {#if one}<button class="btn" disabled={!s.canRun} onclick={() => kill(false)}>{t('Sonlandır')}</button><button class="btn" disabled={!s.canRun} onclick={() => kill(true)}>{t('Zorla kapat')}</button>{:else if d}<span class="sub cut">{d.os}{d.up ? `, ${t('açık: {0}', d.up.replace(/days?/, t('gün')).replace(/hrs?/, t('saat')).replace(/mins?/, t('dakika')).replace(/secs?/, t('saniye')))}` : ''}</span>{/if}
  </header>
  <div class="scroll">
    <table>
      <thead><tr><th>{t('Süreç')}<Help text={t('Şu an çalışan program. Bir uygulama birden çok süreç açabilir.')} /></th><th>{t('Kullanıcı')}</th><th class="n">PID<Help text={t('Sürecin numarası. Terminalde bir programı bu numarayla durdurursun: kill 1234')} /></th><th class="n"><button onclick={() => (by = 'cpu')}>{t('İşlemci')}{by === 'cpu' ? ' ↓' : ''}</button></th><th class="n"><button onclick={() => (by = 'mem')}>{t('Bellek')}{by === 'mem' ? ' ↓' : ''}</button></th></tr></thead>
      <tbody>{#each procs as p (p.pid)}<tr class:on={p.pid === pid} onclick={() => (pid = pid === p.pid ? 0 : p.pid)}><td class="cut" title={p.name}>{p.name}</td><td class="sub cut">{p.user}</td><td class="n sub">{p.pid}</td><td class="n">{pct(p.cpu, 1)}</td><td class="n">{size(p.mem)}</td></tr>{/each}</tbody>
    </table>
  </div>
</div>

<style>
  .top { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; padding: 16px 14px 14px; min-height: 106px; }
  .top div { display: grid; align-content: start; }
  .top b { font-size: 28px; line-height: 1.15; font-variant-numeric: tabular-nums; }
  .top i { height: 6px; margin: 5px 0; border-radius: 3px; background: var(--line); overflow: hidden; }
  .top u { display: block; height: 100%; background: var(--act); }
  .top u.hot { background: var(--bad); }
  .more { margin-left: 8px; text-decoration: underline; text-underline-offset: 2px; }
  header { border-top: 1px solid var(--line); }
  header .field { flex: 1; min-width: 100px; }
  table { table-layout: fixed; }
  th:nth-child(2) { width: 22%; } th:nth-child(3) { width: 76px; } th:nth-child(4), th:nth-child(5) { width: 92px; }
  tr.on { background: var(--sel); color: var(--sel-ink); }
</style>
