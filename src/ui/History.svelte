<script lang="ts">
  import { t, i18n } from '../lib/i18n.svelte'
  import { history, type Entry, type Source } from '../lib/history.svelte'
  import { risky } from '../lib/mcp'
  import { pinIt, type Session } from '../lib/session.svelte'
  import { fold } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  let { s }: { s: Session } = $props()
  let find = $state('')
  let by = $state<Source | ''>('')
  let failed = $state(false)
  let limit = $state(200)
  const who: Record<Source, string> = $derived({ user: t('Sen'), gui: t('Arayüz'), mcp: 'MCP' })
  const list = $derived(history.list.filter((x) => (!by || x.by === by) && (!failed || x.code !== 0) && fold(`${x.cmd} ${x.cwd} ${x.host} ${x.client ?? ''}`).includes(fold(find))).reverse())
  const day = $derived(new Intl.DateTimeFormat(i18n.lang, { weekday: 'long', day: 'numeric', month: 'long' }))
  const time = $derived(new Intl.DateTimeFormat(i18n.lang, { hour: '2-digit', minute: '2-digit' }))

  async function again(x: Entry) {
    if (risky(x.cmd) && !(await ui.confirm(t('Bu komut yeniden çalışsın mı?'), x.cmd, t('Çalıştır')))) return
    s.run(x.cmd, true).catch(ui.fail)
  }
  function edit(x: Entry) {
    if (s.view === 'desk') s.view = 'split'
    s.term.x.paste(x.cmd)
    s.focusTerm()
  }
  async function clear() {
    if (await ui.confirm(t('Geçmiş silinsin mi?'), t('Bu bilgisayarda saklanan bütün komut kayıtları silinir. Kabuğunun kendi geçmişi etkilenmez.'), t('Geçmişi sil'))) history.clear().catch(ui.fail)
  }
</script>

<div class="app">
  <header>
    <input class="field" placeholder={t('Komut, klasör ya da sunucu ara')} bind:value={find} spellcheck="false" autocapitalize="off" />
    <select class="field" bind:value={by} aria-label={t('Kim çalıştırdı')}><option value="">{t('Hepsi')}</option>{#each Object.entries(who) as [k, n]}<option value={k}>{n}</option>{/each}</select>
    <label><input type="checkbox" bind:checked={failed} />{t('Yalnız hatalar')}</label>
    <button class="btn" disabled={!history.list.length} onclick={clear}>{t('Geçmişi sil')}</button>
  </header>
  <div class="scroll">
    {#each list.slice(0, limit) as x, i (x)}
      {#if !i || day.format(x.at) !== day.format(list[i - 1].at)}<h2>{day.format(x.at)}</h2>{/if}
      <div class="row">
        <span class="sub time">{time.format(x.at)}</span>
        <div class="what"><code>{x.file ? t('{0} değiştirildi', x.file) : x.cmd}</code><span class="sub cut">{[x.by === 'mcp' ? `MCP, ${x.client}` : who[x.by], x.host, x.cwd].filter(Boolean).join('  ')}</span></div>
        {#if x.code !== 0}<span class="code" data-tip={t('Komut hatayla bitti. Kod: {0}', x.code)}>{x.code}</span>{/if}
        <span class="acts">
          {#if !x.file}<button class="btn sm" disabled={!s.canRun} onclick={() => again(x)}>{t('Çalıştır')}</button><button class="ico" aria-label={t('Terminale yaz, çalıştırma')} disabled={!s.canRun} onclick={() => edit(x)}><Icon n="editor" s={16} /></button><button class="ico" aria-label={t('Düğme yap…')} onclick={() => pinIt(x.cmd)}><Icon n="pin" s={16} /></button><button class="ico" aria-label={t('Ne yaptığını açıkla')} onclick={() => (ui.explain = x.cmd)}><Icon n="help" s={16} /></button>
          {:else}<button class="btn sm" onclick={() => s.edit(x.file!)}>{t('Aç')}</button>{/if}
          <button class="ico" aria-label={t('Kaydı sil')} onclick={() => history.remove(x).catch(ui.fail)}><Icon n="x" s={14} /></button>
        </span>
      </div>
    {:else}
      <div class="empty"><h1>{find || by || failed ? t('Eşleşen komut yok') : t('Geçmiş boş')}</h1><p class="sub">{t('Çalıştırdığın komutlar burada görünür.')}</p></div>
    {/each}
    {#if list.length > limit}<button class="btn more" onclick={() => (limit += 500)}>{t('Daha fazla göster')}</button>{/if}
  </div>
  <footer class="sub">{t('Yalnız bu bilgisayarda, 30 gün saklanır.')}<Help text={t('Parola ya da anahtar içeriyor gibi görünen komutlar ve başına boşluk koyarak yazdıkların kaydedilmez.')} /></footer>
</div>

<style>
  header { flex-wrap: wrap; }
  header .field:first-child { flex: 1 1 180px; }
  label { display: flex; align-items: center; gap: 5px; }
  h2 { padding: 14px 14px 4px; font-size: 13px; color: var(--ink-2); }
  .row { display: flex; align-items: center; gap: 10px; padding: 6px 14px; }
  .row:hover { background: var(--hover); }
  .time { width: 44px; flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
  .what { flex: 1; display: grid; }
  .what code { font-size: 13px; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .what .sub { font-size: 12px; }
  .code { padding: 1px 7px; border-radius: 4px; background: var(--bad-bg); color: var(--bad); font-size: 12px; font-weight: 600; }
  .acts { display: flex; align-items: center; gap: 2px; }
  .sm { height: 26px; padding: 0 9px; font-size: 13px; }
  .more { margin: 12px 14px; }
  footer { padding: 5px 14px; border-top: 1px solid var(--line); font-size: 13px; }
</style>
