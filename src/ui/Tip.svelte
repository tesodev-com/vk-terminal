<script lang="ts">
  /** Anında çıkan ipucu: [data-tip] olan her öğe ve yalnız ikondan oluşan her düğme (.ico). */
  let tip = $state<{ text: string; kbd: string } | null>(null)
  let box = $state<HTMLElement>()
  let on: HTMLElement | null = null
  let timer = 0
  let hidAt = 0
  const of = (e: Event) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-tip], .ico[aria-label]') ?? null
  function show(el: HTMLElement) {
    on = el
    clearTimeout(timer)
    // İlk ipucu 80 ms bekler; düğmeler arasında gezerken hiç beklemez.
    timer = window.setTimeout(() => {
      if (!el.isConnected) return
      tip = { text: el.dataset.tip || el.getAttribute('aria-label') || '', kbd: el.dataset.kbd ?? '' }
    }, tip || performance.now() - hidAt < 300 ? 0 : 80)
  }
  function hide() {
    clearTimeout(timer)
    if (tip) hidAt = performance.now()
    tip = on = null
  }
  const over = (e: PointerEvent) => {
    const el = of(e)
    if (el === on) return
    el && !e.buttons ? show(el) : hide()
  }
  $effect(() => {
    if (!tip || !box || !on) return
    const [r, b] = [on.getBoundingClientRect(), box.getBoundingClientRect()]
    const below = r.bottom + 6 + b.height < innerHeight
    box.style.left = Math.max(6, Math.min(innerWidth - b.width - 6, r.left + r.width / 2 - b.width / 2)) + 'px'
    box.style.top = (below ? r.bottom + 6 : r.top - b.height - 6) + 'px'
  })
</script>

<svelte:window onpointerover={over} onpointerdown={(e) => !of(e)?.classList.contains('help') && hide()} onblur={hide} onkeydowncapture={hide} onwheel={hide}
  onfocusin={(e) => { const el = of(e); el?.matches(':focus-visible') ? show(el) : hide() }} />
{#if tip}<div class="tip" role="tooltip" bind:this={box}>{tip.text}{#if tip.kbd}<kbd>{tip.kbd}</kbd>{/if}</div>{/if}

<style>
  .tip { position: fixed; left: 0; top: 0; z-index: 90; pointer-events: none; max-width: 280px; padding: 5px 9px; border-radius: 6px; background: var(--ink); color: var(--desk); font-size: 13px; box-shadow: 0 3px 12px #0005; }
  kbd { margin-left: 8px; font: inherit; opacity: .65; }
</style>
