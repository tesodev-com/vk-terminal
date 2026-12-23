<script lang="ts">
  import { untrack } from 'svelte'
  import { addJob, describe, dropJob, jobLine, jobsScript, parseJobs, schedule, type Every, type Job, type Jobs } from '../lib/cron'
  import { i18n, t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  let { s }: { s: Session } = $props()
  let d = $state.raw<Jobs | null>(null)
  let every = $state<Every>('day')
  let step = $state(15)
  let time = $state('09:00')
  let week = $state(1)
  let day = $state(1)
  let cmd = $state('')
  $effect(() => {
    s.rev
    untrack(() => ipc.exec(s.pid, jobsScript).then((o) => (d = parseJobs(o.stdout))).catch(ui.fail))
  })
  const often: [Every, string][] = [['minutes', 'Birkaç dakikada bir'], ['hour', 'Her saat'], ['day', 'Her gün'], ['week', 'Her hafta'], ['month', 'Her ay'], ['boot', 'Bilgisayar açılınca']]
  const weekday = (n: number) => new Intl.DateTimeFormat(i18n.lang, { weekday: 'long' }).format(new Date(2024, 0, 7 + n))
  function when(w: string) {
    const [key, ...args] = describe(w)
    return t(key, ...args.map((x) => (typeof x === 'string' && x.startsWith('gün') ? weekday(Number(x.slice(3))) : x)))
  }
  const line = $derived(jobLine(schedule({ every, step, time: time || '00:00', week, day }), cmd || t('komut')))
  const sh = (c: string) => s.run(`sh -c ${s.q(c)}`, true)
  async function add() {
    if (!cmd.trim()) return
    try {
      if ((await sh(addJob(line))) === 0) cmd = ''
    } catch (x) {
      ui.fail(x)
    }
  }
  async function drop(j: Job) {
    if (await ui.confirm(t('Bu iş kaldırılsın mı?'), j.line, t('Kaldır'))) sh(dropJob(j.line)).catch(ui.fail)
  }
</script>

{#snippet rows(list: Job[], own: boolean)}
  <ul>{#each list as j, i (i)}
    <li><div class="what"><b>{when(j.when)}</b><code>{j.cmd}</code>{#if !own}<span class="sub">{j.from}</span>{/if}</div>
      {#if own}<button class="btn sm" disabled={!s.canRun} onclick={() => s.run(j.cmd.replace(/\\%/g, '%'), true).catch(ui.fail)}>{t('Şimdi çalıştır')}</button><button class="ico" aria-label={t('Kaldır')} disabled={!s.canRun} onclick={() => drop(j)}><Icon n="x" s={14} /></button>{/if}</li>
  {/each}</ul>
{/snippet}
<div class="app">
  <div class="scroll">
    {#if d}
      {#if d.cron}
        <form onsubmit={(e) => (e.preventDefault(), add())}>
          <h2>{t('Yeni iş')}<Help text={t('cron, sen başında olmasan da komutu belirlediğin zamanda çalıştırır. Bilgisayar kapalıysa o seferki atlanır.')} /></h2>
          <div class="line">
            <select class="field" bind:value={every} aria-label={t('Ne sıklıkla')}>{#each often as [k, n]}<option value={k}>{t(n)}</option>{/each}</select>
            {#if every === 'minutes'}<select class="field" bind:value={step} aria-label={t('Dakika')}>{#each [1, 5, 10, 15, 20, 30] as n}<option value={n}>{n}</option>{/each}</select>{/if}
            {#if every === 'week'}<select class="field" bind:value={week} aria-label={t('Gün')}>{#each [1, 2, 3, 4, 5, 6, 0] as n}<option value={n}>{weekday(n)}</option>{/each}</select>{/if}
            {#if every === 'month'}<select class="field" bind:value={day} aria-label={t('Gün')}>{#each Array.from({ length: 28 }, (_, i) => i + 1) as n}<option value={n}>{n}</option>{/each}</select>{/if}
            {#if every !== 'minutes' && every !== 'boot'}<input class="field" type="time" bind:value={time} aria-label={t('Saat')} />{/if}
          </div>
          <input class="field mono" bind:value={cmd} placeholder={t('Çalışacak komut, tam yoluyla: /home/ben/yedekle.sh')} aria-label={t('Komut')} spellcheck="false" autocapitalize="off" autocomplete="off" />
          <div class="line"><code class="sub grow">{line}</code><button class="btn go" disabled={!cmd.trim() || !s.canRun}>{t('Ekle')}</button></div>
        </form>
        <h2>{t('Senin işlerin')}</h2>
        {#if d.mine.length}{@render rows(d.mine, true)}{:else}<p class="sub">{t('Zamanlanmış işin yok.')}</p>{/if}
      {:else}<p class="sub">{t('Bu makinede cron kurulu değil.')}</p>{/if}
      {#if d.timers.length}
        <h2>{t('Sistem zamanlayıcıları')}<Help text={t("systemd'nin belirli zamanlarda başlattığı servisler.")} /></h2>
        <ul>{#each d.timers as x (x.id)}<li><div class="what"><b>{x.id}</b><span>{x.about}</span><span class="sub">{[x.next && t('Sıradaki: {0}', x.next), x.last && t('Son: {0}', x.last), !x.on && t('Kapalı')].filter(Boolean).join('  ')}</span></div></li>{/each}</ul>
      {/if}
      {#if d.system.length}<h2>{t('Sistemin işleri')}</h2>{@render rows(d.system, false)}{/if}
    {/if}
  </div>
</div>

<style>
  form { display: grid; gap: 8px; padding: 12px 14px 14px; border-bottom: 1px solid var(--line); }
  form h2 { padding: 0; }
  h2 { padding: 14px 14px 4px; font-size: 14px; }
  p { padding: 4px 14px; }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 6px; padding: 8px 14px; border-bottom: 1px solid var(--line); }
  .what { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .what code { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .what .sub { font-size: 13px; }
  .sm { height: 26px; padding: 0 8px; font-size: 13px; flex: none; }
</style>
