<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import type { Ask, Session } from '../lib/session.svelte'
  import Icon from './Icon.svelte'
  let { s, ask }: { s: Session; ask: Ask } = $props()
  let v = $state('')
  let see = $state(false)
  let caps = $state(false)
  let field = $state<HTMLInputElement>()
  let card: HTMLElement
  // Yalnız sudo'nun yerel makinedeki kendi sorusunda hangi parola olduğu kesin
  const own = $derived(ask.kind === 'secret' && !s.remote && /^\s*sudo\b/.test(ask.cmd))
  const title = $derived({ secret: t('Parola gerekiyor'), confirm: t('Onayın gerekiyor'), text: t('Bilgi gerekiyor'), enter: t('Devam edilsin mi?') }[ask.kind])

  onMount(() => {
    const before = document.activeElement as HTMLElement | null
    // Komutu terminale kendisi yazan kişi orada yazmayı sürdürebilsin
    if (ask.focus) (field ?? card).focus()
    return () => {
      v = ''
      if (before?.isConnected && (document.activeElement === document.body || card?.contains(document.activeElement))) before.focus()
    }
  })
  function send(x: string) {
    v = ''
    s.answer(x)
  }
  function key(e: KeyboardEvent) {
    caps = e.getModifierState?.('CapsLock') ?? false
    if (e.key === 'Escape') s.answer(null)
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="card" role="dialog" aria-label={title} tabindex="-1" bind:this={card} onkeydown={key}>
  <h1>{#if ask.kind === 'secret'}<Icon n="lock" s={20} />{/if}{title}</h1>
  {#if ask.cmd}<p class="sub cut">{s.remote ? s.remote.host + ': ' : ''}<code>{ask.cmd}</code></p>{:else if s.remote}<p class="sub cut">{s.remote.host}</p>{/if}
  <pre>{#each ask.context as l}<span class="sub">{l}</span>{'\n'}{/each}{ask.text}</pre>
  <form onsubmit={(e) => (e.preventDefault(), send(v))}>
    {#if ask.kind === 'secret' || ask.kind === 'text'}
      <div class="in">
        <input class="field" type={ask.kind === 'secret' && !see ? 'password' : 'text'} bind:this={field} bind:value={v} aria-label={ask.text} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
        {#if ask.kind === 'secret'}<button type="button" class="ico" class:on={see} aria-label={see ? t('Gizle') : t('Göster')} aria-pressed={see} onclick={() => ((see = !see), field?.focus())}><Icon n="eye" s={17} /></button>{/if}
      </div>
      {#if caps && ask.kind === 'secret'}<p class="warn">{t('Caps Lock açık')}</p>{/if}
      {#if own}<p class="sub">{t('Bu bilgisayarda oturum açarken kullandığın parola.')}</p>{/if}
      {#if ask.kind === 'secret'}<p class="sub">{t('Yalnız bekleyen komuta iletilir, kaydedilmez.')}</p>{/if}
    {/if}
    <div class="acts">
      <button type="button" class="link" onclick={() => s.dismissAsk()}>{t('Terminalde yaz')}</button>
      {#if ask.kind === 'confirm'}
        <button type="button" class="btn" onclick={() => send(ask.words[1])}>{t('Hayır')}</button><button type="button" class="btn go" onclick={() => send(ask.words[0])}>{t('Evet')}</button>
      {:else}
        <button type="button" class="btn" onclick={() => s.answer(null)}>{t('Vazgeç')}</button><button type="submit" class="btn go" disabled={ask.kind !== 'enter' && !v}>{ask.kind === 'enter' ? t('Devam et') : t('Gönder')}</button>
      {/if}
    </div>
  </form>
</div>

<style>
  .card { position: absolute; z-index: 20; top: 14px; left: 50%; translate: -50% 0; width: min(440px, calc(100% - 28px)); max-height: calc(100% - 28px); overflow: auto; display: grid; gap: 10px; padding: 18px; border-radius: 12px; background: var(--pop); color: var(--ink); box-shadow: 0 0 0 1px var(--line), 0 14px 44px #0007; }
  .card:focus-visible { outline: none; }
  h1 { display: flex; align-items: center; gap: 8px; }
  pre { margin: 0; padding: 9px 11px; border-radius: 6px; background: var(--hover); font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  form { display: grid; gap: 8px; }
  .in { position: relative; }
  .in .field { width: 100%; height: 38px; padding-right: 42px; font-family: var(--mono); }
  .in .ico { position: absolute; right: 4px; top: 4px; }
  form p { font-size: 13px; }
  .warn { font-weight: 600; }
  .acts { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .link { margin-right: auto; text-decoration: underline; text-underline-offset: 2px; color: var(--ink-2); }
  .link:hover { color: var(--ink); }
</style>
