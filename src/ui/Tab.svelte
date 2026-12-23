<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { onMount, untrack } from 'svelte'
  import { apps, groupOf, groups, inBar } from '../lib/apps'
  import { mac } from '../lib/term'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  import Ask from './Ask.svelte'
  import PathBar from './PathBar.svelte'
  import Files from './Files.svelte'
  import Editor from './Editor.svelte'
  import Web from './Web.svelte'
  import Commands from './Commands.svelte'
  import Search from './Search.svelte'
  import History from './History.svelte'
  import Git from './Git.svelte'
  import Under from './Under.svelte'
  import Apps from './Apps.svelte'
  import Services from './Services.svelte'
  import Disks from './Disks.svelte'
  import System from './System.svelte'
  import Network from './Network.svelte'
  import Users from './Users.svelte'
  import Jobs from './Jobs.svelte'
  import Ssh from './Ssh.svelte'

  let { s, active }: { s: Session; active: boolean } = $props()
  let host: HTMLElement
  let body: HTMLElement
  let find = $state(false)
  let needle = $state('')
  let sizing = $state(false)
  const tabs = $derived(groups.find((g) => g.some(([id]) => id === s.app)))
  const desk = $derived(active && s.view !== 'term')
  // Uzak makineye daha giriş yapılmadıysa arayüzün göstereceği bir şey yok.
  const linked = $derived(!!s.path && s.state !== 'closed')

  onMount(() => {
    s.term.mount(host)
    s.term.fit()
    s.spawn()
    const ro = new ResizeObserver(() => s.term.fit())
    ro.observe(host)
    return () => ro.disconnect()
  })
  $effect(() => {
    ui.fontSize, ui.font, ui.palette
    untrack(() => s.term.style())
  })
  $effect(() => {
    if (active && s.view === 'term') s.term.x.focus()
  })
  function split(e: PointerEvent) {
    sizing = true
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  function resize(e: PointerEvent) {
    if (!sizing) return
    const r = body.getBoundingClientRect()
    s.ratio = Math.min(0.8, Math.max(0.25, (e.clientX - r.left) / r.width))
  }
  function onfind() {
    if (active && host.contains(document.activeElement)) find = true
  }
  function closeFind() {
    find = false
    s.term.search.clearDecorations()
    s.term.x.focus()
  }
  function termMenu(e: MouseEvent) {
    const x = s.term.x
    const sel = x.getSelection()
    ui.menu = {
      x: e.clientX, y: e.clientY,
      items: [
        { label: t('Kopyala'), key: mac ? '⌘C' : 'Ctrl+Shift+C', off: !sel, act: () => navigator.clipboard.writeText(sel) },
        { label: t('Yapıştır'), key: mac ? '⌘V' : 'Ctrl+Shift+V', act: () => navigator.clipboard.readText().then((t) => (x.paste(t), x.focus())).catch(ui.fail) },
        null,
        { label: t('Terminalde bul'), act: () => (find = true) },
        { label: t('Ekranı temizle'), act: () => x.clear() },
      ],
    }
  }
</script>

<svelte:window onvk-find={onfind} />
<section class="s-{s.view}" class:off={!active} class:sizing>
  <PathBar {s} {active} />
  <div class="body" bind:this={body}>
    <div class="desk" style:width={s.view === 'split' ? `${s.ratio * 100}%` : '100%'}>
      <nav>
        {#each apps.filter(([id]) => inBar(id) && s.hasScreen(id)) as [id, name] (id)}
          <button class:on={(groupOf(s.app)?.[0] ?? s.app) === id} onclick={() => s.enter(id)}><Icon n={id} s={21} /><span>{t(name)}</span></button>
        {/each}
      </nav>
      <div class="side">
      {#if tabs && linked}<div class="tabs" role="tablist">{#each tabs as [id, name] (id)}<button role="tab" aria-selected={s.app === id} class:on={s.app === id} onclick={() => s.show(id)}>{t(name)}</button>{/each}</div>{/if}
      <div class="stage">
        {#if s.state === 'closed'}
          <div class="empty"><h1>{s.remote ? t('Bağlantı kapandı') : t('Kabuk kapandı')}</h1><p class="sub">{t('Terminaldeki son çıktı duruyor.')}</p><button class="btn go" onclick={() => s.spawn()}>{s.remote ? t('Yeniden bağlan') : t('Yeniden başlat')}</button></div>
        {:else if !linked}
          <div class="empty">
            {#if s.remote}<h1>{t('{0} bekleniyor', s.remote.host)}</h1><p class="sub">{t('Parola ya da onay istenirse burada sorulur. Giriş yaptığında dosyalar burada açılır.')}</p>{:else}<p class="sub">{t('Kabuk açılıyor')}</p>{/if}
          </div>
        {:else if s.app === 'files'}<Files {s} active={desk} />
        {:else if s.app === 'commands'}<Commands {s} />
        {:else if s.app === 'search'}<Search {s} />
        {:else if s.app === 'history'}<History {s} />
        {:else if s.app === 'git'}<Git {s} active={desk} />
        {:else if s.app === 'apps'}<Apps {s} />
        {:else if s.app === 'services'}<Services {s} active={desk} />
        {:else if s.app === 'system'}<System {s} active={desk} />
        {:else if s.app === 'disks'}<Disks {s} />
        {:else if s.app === 'network'}<Network {s} active={desk} />
        {:else if s.app === 'users'}<Users {s} />
        {:else if s.app === 'jobs'}<Jobs {s} />
        {:else if s.app === 'ssh'}<Ssh {s} />{/if}
        <!-- Editör ve tarayıcı açık içeriklerini korusun diye hep yerinde durur -->
        <div class="keep" hidden={s.app !== 'editor' || !linked}><Editor {s} active={desk && s.app === 'editor'} /></div>
        <div class="keep" hidden={s.app !== 'web' || !linked}><Web {s} active={desk && s.app === 'web' && linked && !sizing && !s.ask?.open} /></div>
      </div>
      </div>
    </div>
    <div class="grip" onpointerdown={split} onpointermove={resize} onpointerup={() => (sizing = false)} role="separator" aria-orientation="vertical"></div>
    <div class="term" data-drop="term" data-key={s.key} oncontextmenu={termMenu} role="presentation">
      <div class="space"><div class="host" bind:this={host}></div></div>
      <Under {s} />
      {#if find}
        <form class="find" onsubmit={(e) => (e.preventDefault(), s.term.search.findPrevious(needle))}>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="field" autofocus placeholder={t('Terminalde bul')} bind:value={needle} oninput={() => s.term.search.findPrevious(needle, { incremental: true })} onkeydown={(e) => e.key === 'Escape' && closeFind()} />
          <button class="ico" type="submit" aria-label={t('Önceki')}><Icon n="up" s={15} /></button>
          <button class="ico" type="button" aria-label={t('Kapat')} onclick={closeFind}><Icon n="x" s={14} /></button>
        </form>
      {/if}
    </div>
    {#if s.ask?.open}{#key s.ask}<Ask {s} ask={s.ask} />{/key}{/if}
  </div>
</section>

<style>
  section { position: absolute; inset: 0; display: flex; flex-direction: column; }
  section.off { visibility: hidden; }
  .body { position: relative; flex: 1; min-height: 0; display: flex; background: var(--frame); }
  .desk { display: flex; background: var(--desk); flex: none; }
  .s-term .desk, .s-term .grip, .s-desk .grip { display: none; }
  .s-desk .term { position: absolute; visibility: hidden; width: 50%; height: 100%; }
  nav { display: flex; flex-direction: column; width: 86px; padding: 6px; gap: 2px; background: var(--bar); flex: none; overflow: auto; }
  nav button { display: grid; justify-items: center; gap: 3px; padding: 7px 0 5px; flex: none; border-radius: 7px; font-size: 12px; color: var(--ink-2); }
  nav button:hover { color: var(--ink); background: color-mix(in srgb, var(--ink) 6%, transparent); }
  nav button.on { background: var(--desk); color: var(--ink); font-weight: 600; }
  .side { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .stage { flex: 1; min-height: 0; position: relative; }
  .tabs { display: flex; gap: 2px; padding: 0 10px; border-bottom: 1px solid var(--line); overflow-x: auto; flex: none; }
  .tabs button { padding: 9px 9px 7px; border-bottom: 2px solid transparent; color: var(--ink-2); white-space: nowrap; flex: none; }
  .tabs button:hover { color: var(--ink); }
  .tabs button.on { color: var(--ink); font-weight: 600; border-color: var(--mark); }
  .keep { position: absolute; inset: 0; background: var(--desk); }
  .grip { width: 7px; margin: 0 -3px; z-index: 5; cursor: col-resize; touch-action: none; }
  .grip:hover, .sizing .grip { background: var(--mark); }
  .sizing { cursor: col-resize; }
  .term { flex: 1; position: relative; display: flex; flex-direction: column; }
  .space { flex: 1; position: relative; min-height: 60px; overflow: hidden; }
  .host { position: absolute; inset: 10px 4px 6px 14px; }
  .find { position: absolute; top: 8px; right: 18px; display: flex; gap: 2px; padding: 5px; border-radius: 8px; background: var(--pop); box-shadow: 0 4px 18px #0006; }
</style>
