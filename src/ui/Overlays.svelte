<script lang="ts">
  import Explain from './Explain.svelte'
  import Help from './Help.svelte'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { i18n, languages } from '../lib/i18n.svelte'
  import { mcp, type Mode } from '../lib/mcp.svelte'
  import { themes } from '../lib/themes'
  import { ui } from '../lib/ui.svelte'
  let value = $state('')
  let secret = $state('')
  let shells = $state<string[]>([])
  let input = $state<HTMLInputElement>()
  let okBtn = $state<HTMLButtonElement>()
  $effect(() => {
    const d = ui.dialog
    if (!d) return
    value = d.input?.value ?? ''
    secret = ''
    queueMicrotask(() => {
      if (input) (input.focus(), input.setSelectionRange(0, d.input?.select ?? value.length))
      else okBtn?.focus()
    })
  })
  $effect(() => {
    if (ui.settingsOpen) ipc.shells().then((v) => (shells = v))
  })
  let exe = $state('')
  $effect(() => {
    if (ui.settingsOpen && mcp.mode !== 'off') ipc.mcpExe().then((v) => (exe = v)).catch(() => {})
  })
  const sh = (v: string) => (/^[\w@%+=:,./-]+$/.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`)
  const claude = $derived(`claude mcp add vk-terminal -- ${sh(exe)} mcp`)
  const other = $derived(JSON.stringify({ mcpServers: { 'vk-terminal': { command: exe, args: ['mcp'] } } }, null, 2))
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => ui.toast('Kopyalandı.')).catch(ui.fail)
  const done = () => ui.dialog && (!ui.dialog.input || ui.dialog.input.empty || value.trim()) && (ui.dialog.secret?.set(secret), (secret = ''), ui.dialog.done(value))
  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !ui.covered) return
    e.stopPropagation()
    if (ui.menu) ui.menu = null
    else if (ui.dialog) ui.dialog.done(null)
    else if (ui.settingsOpen) ui.settingsOpen = false
    else if (ui.explain) ui.explain = ''
    else ui.finder = ui.servers = false
  }
  /** Menü pencerenin dışına taşmasın */
  function place(el: HTMLElement) {
    const r = el.getBoundingClientRect()
    el.style.left = Math.max(6, Math.min(r.left, innerWidth - r.width - 6)) + 'px'
    el.style.top = Math.max(6, Math.min(r.top, innerHeight - r.height - 6)) + 'px'
    el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }
  function arrows(e: KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const b = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:not(:disabled)')]
    b[(b.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus()
  }
</script>

<svelte:window onkeydowncapture={key} onblur={() => (ui.menu = null)} />
{#if ui.menu}
  <div class="veil clear" onpointerdown={() => (ui.menu = null)} role="presentation"></div>
  {#key ui.menu}
    <div class="menu" use:place style:left="{ui.menu.x}px" style:top="{ui.menu.y}px" role="menu" tabindex="-1" onkeydown={arrows}>
      {#each ui.menu.items as it}
        {#if it}<button role="menuitem" class:danger={it.danger} disabled={it.off} onclick={() => ((ui.menu = null), it.act())}><span>{it.label}</span><kbd>{it.key ?? ''}</kbd></button>{:else}<hr />{/if}
      {/each}
    </div>
  {/key}
{/if}
{#if ui.dialog}
  <div class="veil" role="presentation">
    <form class="card" role="dialog" aria-modal="true" aria-label={ui.dialog.title} onsubmit={(e) => (e.preventDefault(), done())}>
      <h1>{ui.dialog.title}</h1>
      {#if ui.dialog.body}<p class="sub body">{ui.dialog.body}</p>{/if}
      {#if ui.dialog.input}
        <input class="field" bind:this={input} bind:value placeholder={ui.dialog.input.hint} list={ui.dialog.input.list ? 'dlg' : undefined} spellcheck="false" autocapitalize="off" autocomplete="off" />
        {#if ui.dialog.input.list?.length}<datalist id="dlg">{#each ui.dialog.input.list as o}<option value={o}></option>{/each}</datalist>{/if}
      {/if}
      {#if ui.dialog.secret}<input class="field" type="password" bind:value={secret} placeholder={ui.dialog.secret.hint} aria-label={ui.dialog.secret.hint} autocomplete="off" />{/if}
      <footer>{#if !ui.dialog.alone}<button type="button" class="btn" onclick={() => ui.dialog?.done(null)}>{t('Vazgeç')}</button>{/if}<button class="btn {ui.dialog.danger ? 'bad' : 'go'}" bind:this={okBtn} disabled={!!ui.dialog.input && !ui.dialog.input.empty && !value.trim()}>{ui.dialog.ok}</button></footer>
    </form>
  </div>
{:else if ui.settingsOpen}
  <div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && (ui.settingsOpen = false)}>
    <div class="card" role="dialog" aria-modal="true" aria-label={t('Ayarlar')} onchange={() => ui.save()}>
      <h1>{t('Ayarlar')}</h1>
      <label><span>{t('Dil')}</span><select class="field" id="lang" value={i18n.choice} onchange={(e) => i18n.set(e.currentTarget.value as any)}><option value="">{t('Sistem dili')}</option>{#each languages as [id, name]}<option value={id}>{name}</option>{/each}</select></label>
      <div class="themes" role="radiogroup" aria-label={t('Tema')}>
        {#each themes as x}<button type="button" role="radio" aria-checked={ui.palette === x.id} onclick={() => ((ui.palette = x.id), ui.save())}><i style:background={x.frame} style:color={x.text}><b style:background={x.mark}></b><b style:background={x.ansi[1]}></b><b style:background={x.ansi[2]}></b><b style:background={x.ansi[4]}></b></i>{t(x.name)}</button>{/each}
      </div>
      <label><span>{t('Aydınlık')}</span><select class="field" bind:value={ui.theme}><option value="auto">{t('Sistemle aynı')}</option><option value="light">{t('Açık')}</option><option value="dark">{t('Koyu')}</option></select></label>
      <label><span>{t('Terminal yazı boyutu')}</span><input class="field" type="number" min="9" max="28" bind:value={ui.fontSize} /></label>
      <label><span>{t('Terminal yazı tipi')}</span><input class="field" bind:value={ui.font} placeholder="JetBrains Mono" /></label>
      <label><span>{t('Yeni sekmelerin kabuğu')}</span><select class="field" bind:value={ui.shell}><option value="">{t('Sistem varsayılanı')}</option>{#each shells as x}<option value={x}>{x}</option>{/each}</select></label>
      <label><span>{t('Uzun süren komut bitince haber ver')}<Help text={t('20 saniyeden uzun süren komut, sen başka bir pencere ya da sekmedeyken biterse bildirim gösterir.')} /></span><input type="checkbox" bind:checked={ui.notify} /></label>
      <label class="mcp"><span>{t('Yapay zekâ erişimi (MCP)')}<Help text={t('Claude Code gibi yapay zekâ araçları bu uygulamaya istek gönderebilir. Onaylı modda her istek önce sana gösterilir.')} /></span><select class="field" value={mcp.mode} onchange={async (e) => { const x = e.currentTarget; await mcp.set(x.value as Mode); x.value = mcp.mode }}><option value="off">{t('Kapalı')}</option><option value="ask">{t('Önce bana sor')}</option><option value="direct">{t('Doğrudan erişim (tehlikeli)')}</option></select></label>
      {#if mcp.mode !== 'off' && exe}
        <div class="setup"><p class="sub">{t('Claude Code için bu komutu bir kez çalıştır:')}</p><code>{claude}</code><div><button type="button" class="btn" onclick={() => copy(claude)}>{t('Komutu kopyala')}</button><button type="button" class="btn" onclick={() => copy(other)}>{t('Diğer araçlar için ayarı kopyala')}</button></div></div>
      {/if}
      <footer><button class="btn go" onclick={() => (ui.settingsOpen = false)}>{t('Tamam')}</button></footer>
    </div>
  </div>
{/if}
{#if ui.explain}
  <div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && (ui.explain = '')}>
    <div class="card" role="dialog" aria-modal="true" aria-label={t('Bu komut ne yapar?')}><h1>{t('Bu komut ne yapar?')}</h1><Explain cmd={ui.explain} /><footer><button class="btn go" onclick={() => (ui.explain = '')}>{t('Tamam')}</button></footer></div>
  </div>
{/if}
<div class="toasts" aria-live="polite">
  {#each ui.toasts as t (t.id)}<button class:bad={t.bad} class:busy={t.busy} onclick={() => !t.busy && ui.drop(t.id)}>{t.text}</button>{/each}
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 50; display: grid; justify-items: center; align-items: start; padding-top: 8vh; background: #08140f80; }
  .body { white-space: pre-line; }
  .veil.clear { background: none; }
  .card { max-height: 86vh; overflow: auto; display: grid; gap: 12px; width: min(440px, 90vw); padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; overflow-wrap: anywhere; }
  .card label { display: grid; grid-template-columns: 1fr 200px; align-items: center; }
  .setup { display: grid; gap: 7px; padding: 11px 12px; border-radius: 8px; background: var(--hover); }
  .setup code { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .setup div { display: flex; flex-wrap: wrap; gap: 6px; }
  footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
  .themes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .themes button { padding: 5px 5px 7px; border-radius: 8px; font-size: 13px; text-align: center; box-shadow: inset 0 0 0 1px var(--line); }
  .themes button[aria-checked='true'] { box-shadow: inset 0 0 0 2px var(--act); font-weight: 600; }
  .themes i { display: flex; gap: 5px; align-items: end; height: 38px; margin-bottom: 5px; padding: 8px; border-radius: 5px; box-shadow: inset 0 0 0 1px #8883; }
  .themes b { flex: 1; height: 6px; border-radius: 3px; }
  .themes b:first-child { height: 16px; }
  .menu { position: fixed; z-index: 60; min-width: 210px; max-width: 340px; padding: 5px; border-radius: 9px; background: var(--pop); box-shadow: 0 8px 30px #0005, 0 0 0 1px var(--line); }
  .menu button { display: flex; justify-content: space-between; gap: 20px; width: 100%; padding: 6px 10px; border-radius: 5px; }
  .menu button:hover:not(:disabled), .menu button:focus { background: var(--sel); color: var(--sel-ink); outline: none; }
  .menu button:disabled { opacity: .4; }
  .menu .danger { color: var(--bad); }
  kbd { font: inherit; opacity: .55; }
  hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; }
  .toasts { position: fixed; z-index: 70; left: 92px; bottom: 14px; display: grid; gap: 6px; justify-items: start; max-width: 420px; }
  .toasts button { padding: 9px 14px; border-radius: 8px; background: var(--frame); color: var(--on-frame); box-shadow: 0 4px 18px #0005, 0 0 0 1px var(--frame-2); white-space: pre-wrap; overflow-wrap: anywhere; }
  .toasts .bad { background: var(--bad-bg); color: var(--bad); box-shadow: 0 4px 18px #0004, 0 0 0 1px var(--bad); }
  .toasts .busy::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%; background: var(--mark); }
</style>
