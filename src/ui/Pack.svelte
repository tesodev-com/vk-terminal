<script lang="ts">
  import { onMount } from 'svelte'
  import { formats, lacks, packCommand, parseTools, toolsScript, type Format, type Tools } from '../lib/archive'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import type { Entry } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { base, freeName } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Need from './Need.svelte'
  let { s, items, taken, close }: { s: Session; items: Entry[]; taken: string[]; close: () => void } = $props()
  // svelte-ignore state_referenced_locally
  const names = items.map((x) => x.name)
  // svelte-ignore state_referenced_locally
  let name = $state(names.length === 1 ? names[0].replace(/(?<=.)\.[^.]+$/, items[0].dir ? '$&' : '') : base(s.path) === '/' ? 'arsiv' : base(s.path))
  let format = $state<Format>('zip')
  let secret = $state(false)
  let have = $state.raw<Tools | null>(null)
  let input = $state<HTMLInputElement>()
  const can = $derived(format === 'zip' || format === '7z')
  const lock = $derived(secret && can)
  const need = $derived(have ? lacks(format, have, lock) : '')
  const out = $derived(`${name.trim()}.${format}`)
  const clash = $derived(taken.includes(out))
  const cmd = $derived(have && !need ? packCommand(format, out, names, have, { secret: lock, mac: s.mac }, s.q) : '')
  const ready = $derived(!!cmd && !!name.trim() && !/[/\x00-\x1f]/.test(name) && !clash && s.canRun && s.synced)
  const load = () => ipc.exec(s.pid, toolsScript).then((o) => (have = parseTools(o.stdout))).catch(ui.fail)
  // zip kurulu değilse baştan hazır olan biçim seçili gelsin
  onMount(() => (load().then(() => have && lacks('zip', have, false) && (format = 'tar.gz')), input?.select()))
  async function run() {
    const [c, file] = [s.admin ? `sudo ${cmd}` : cmd, out]
    close()
    try {
      if ((await s.run(c, true)) === 0) ui.toast(t('{0} hazır.', file))
      else ui.toast(t('İşlem tamamlanamadı; ayrıntısı terminalde.'), true)
    } catch (x) {
      ui.fail(x)
    }
  }
</script>

<div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form class="card" role="dialog" aria-modal="true" aria-label={t('Sıkıştır')} onkeydown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())} onsubmit={(e) => (e.preventDefault(), ready && run())}>
    <div><h1>{t('Sıkıştır')}</h1><p class="sub cut">{names.length === 1 ? names[0] : t('{0} öğe', names.length)}</p></div>
    <label>{t('Ad')}<span class="pair"><input class="field" bind:this={input} bind:value={name} spellcheck="false" autocapitalize="off" autocomplete="off" /><select class="field" bind:value={format} aria-label={t('Tür')}>{#each formats as [f]}<option value={f}>.{f}</option>{/each}</select></span></label>
    <p class="sub">{t(formats.find(([f]) => f === format)![1])}</p>
    {#if can}<label class="tick"><input type="checkbox" bind:checked={secret} /><span>{t('Parola koy')}<Help text={t('Parola terminalde sorulur, komuta ve geçmişe yazılmaz. zip parolası zayıftır ve dosya adlarını gizlemez; önemli dosyalar için 7z seç.')} /></span></label>{/if}
    {#if need}<Need {s} tool={need} done={load} />{/if}
    {#if clash}<p class="bad">{t('Bu adda bir öğe zaten var.')} <button type="button" class="link" onclick={() => (name = freeName(out, new Set(taken), '').slice(0, -format.length - 1))}>{t('Başka ad öner')}</button></p>{/if}
    {#if cmd}<pre>{cmd}</pre>{/if}
    {#if !s.canRun || !s.synced}<p class="sub">{t('Terminal şu an başka bir iş yapıyor. Bitince yeniden dene.')}</p>{/if}
    <footer><button type="button" class="btn" onclick={close}>{t('Vazgeç')}</button><button class="btn go" disabled={!ready}>{t('Sıkıştır')}</button></footer>
  </form>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: #08140f80; }
  .card { display: grid; gap: 11px; width: min(440px, 90vw); max-height: 92vh; overflow: auto; padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; }
  label { display: grid; gap: 4px; }
  .pair { display: grid; grid-template-columns: 1fr auto; gap: 8px; }
  .tick { display: flex; align-items: center; gap: 8px; }
  .tick input { width: 16px; height: 16px; margin: 0; accent-color: var(--act); }
  .bad { color: var(--bad); }
  .link { text-decoration: underline; text-underline-offset: 2px; }
  pre { margin: 0; padding: 9px 11px; max-height: 120px; overflow: auto; border-radius: 6px; background: var(--hover); font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
