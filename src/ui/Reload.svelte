<script lang="ts">
  /** Yenile düğmesi: iş sürerken döner, bitince kısa süre onay işareti gösterir. `run` olmadıysa false döndürür. */
  import { t } from '../lib/i18n.svelte'
  import Icon from './Icon.svelte'
  let { run }: { run: () => Promise<unknown> } = $props()
  let state = $state<'' | 'busy' | 'done'>('')
  let timer = 0
  async function go() {
    if (state === 'busy') return
    clearTimeout(timer)
    state = 'busy'
    // Çok hızlı bitse de göz fark etsin
    const [ok] = await Promise.all([run().catch(() => false), new Promise((r) => setTimeout(r, 400))])
    state = ok === false ? '' : 'done'
    timer = window.setTimeout(() => (state = ''), 1600)
  }
  $effect(() => () => clearTimeout(timer))
</script>

<button class="ico" class:busy={state === 'busy'} class:done={state === 'done'} aria-label={state === 'done' ? t('Yenilendi') : t('Yenile')} aria-busy={state === 'busy'} onclick={go}><Icon n={state === 'done' ? 'tick' : 'reload'} /></button>

<style>
  .busy :global(svg) { animation: turn .7s linear infinite; }
  .done { color: var(--good); }
  @keyframes turn { to { transform: rotate(360deg); } }
</style>
