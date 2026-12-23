<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import Help from './Help.svelte'
  import { untrack } from 'svelte'
  import { ipc } from '../lib/ipc'
  import { isOpen, networkScript, parseNetwork, type Network } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  import Reload from './Reload.svelte'
  import Traffic from './Traffic.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  let d = $state.raw<Network | null>(null)
  let host = $state('')
  const target = $derived(host.trim().replace(/^-+/, ''))
  async function load() {
    try {
      d = parseNetwork((await ipc.exec(s.pid, networkScript)).stdout)
    } catch (x) {
      ui.fail(x)
      return false
    }
  }
  $effect(() => {
    s.rev
    if (active) untrack(load)
  })
  const run = (c: string) => target && s.run(`${c} ${s.q(target)}`, true).catch(ui.fail)
  async function stop(pid: number, name: string, port: number) {
    if (await ui.confirm(t('{0} sonlandırılsın mı?', name), t('{0} portunu dinleyen program sonlandırılır.', port), t('Sonlandır'))) s.op(() => `kill ${pid}`)
  }
</script>

<div class="app">
  <header>
    <form onsubmit={(e) => (e.preventDefault(), run('ping -c 5'))}>
      <input class="field" placeholder={t('Sunucu ya da IP')} bind:value={host} spellcheck="false" autocapitalize="off" />
      <button class="btn" disabled={!target || !s.canRun}>{t('Ulaşılıyor mu?')}</button>
      <button class="btn" type="button" disabled={!target || !s.canRun} onclick={() => run('nslookup')}>DNS</button>
      <button class="btn" type="button" disabled={!target || !s.canRun} onclick={() => run('traceroute')}>{t('Rota')}</button>
    </form>
    <Reload run={load} />
  </header>
  <div class="scroll">
    <Traffic {s} {active} />
    {#if d}
      <dl>
        {#each d.ifs as i}<div><dt>{i.name}</dt><dd>{#each i.addrs as a}<code>{a}</code>{/each}</dd></div>{/each}
        <div><dt>{t('Ağ geçidi')}<Help text={t('Bu makineyi internete ve diğer ağlara bağlayan cihaz; evde genellikle modemin.')} /></dt><dd><code>{d.gateway || t('Yok')}</code></dd></div>
        <div><dt>DNS<Help text={t('Site adlarını (ornek.com) IP adreslerine çeviren sunucu. Çalışmazsa siteler adıyla açılmaz.')} /></dt><dd>{#each d.dns as a}<code>{a}</code>{:else}<code>{t('Yok')}</code>{/each}</dd></div>
      </dl>
      <h2>{t('Bağlantı bekleyen programlar')}</h2>
      <table>
        <thead><tr><th class="n">{t('Port')}<Help text={t('Bir makinede aynı anda çalışan programları ayıran kapı numarası. Aynı portu iki program kullanamaz.')} /></th><th>{t('Program')}</th><th>{t('Erişim')}<Help text={t('Ağa açık: aynı ağdaki başka cihazlar da bağlanabilir. Yalnız bu makine: dışarıdan erişilemez.')} /></th><th></th></tr></thead>
        <tbody>{#each d.listen as l}<tr><td class="n"><b>{l.port}</b></td><td class="cut">{l.name || t('Bilinmiyor')}</td><td>{#if isOpen(l.addr)}<span class="open">{t('Ağa açık')}</span>{:else}<span class="sub">{t('Yalnız bu makine')}</span>{/if}</td>
          <td class="n"><button class="btn sm" onclick={() => s.browse(`http://localhost:${l.port}`)}>{t('Tarayıcıda aç')}</button>{#if l.pid}<button class="btn sm" disabled={!s.canRun} onclick={() => stop(l.pid!, l.name, l.port)}>{t('Sonlandır')}</button>{/if}</td></tr>{/each}</tbody>
      </table>
      {#if !d.listen.length}<p class="sub none">{t('Görünen bir program yok. Başka kullanıcılarınkiler yönetici yetkisi ister.')}</p>{/if}
    {/if}
  </div>
</div>

<style>
  form { flex: 1; display: flex; gap: 6px; }
  .field { flex: 1; }
  dl { margin: 0; padding: 14px; display: grid; gap: 8px; }
  dl div { display: grid; grid-template-columns: 110px 1fr; }
  dt { color: var(--ink-2); }
  dd { margin: 0; display: flex; flex-wrap: wrap; gap: 2px 16px; user-select: text; -webkit-user-select: text; }
  h2 { padding: 8px 14px; }
  th:first-child { width: 80px; }
  .open { padding: 1px 7px; border-radius: 4px; background: var(--sel); color: var(--sel-ink); }
  .sm { height: 26px; padding: 0 8px; margin-left: 4px; font-size: 13px; }
  .none { padding: 8px 14px; }
</style>
