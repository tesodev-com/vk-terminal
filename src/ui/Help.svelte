<script lang="ts">
  /** Terimin yanındaki soru işareti; açıklama Tip.svelte'nin anlık ipucunda çıkar. */
  let { text }: { text: string } = $props()
</script>
<button type="button" class="help" data-tip={text} aria-label={text} onclick={(e) => (e.preventDefault(), e.stopPropagation())}>?</button>

<style>
  .help { display: inline-grid; place-items: center; width: 15px; height: 15px; margin-left: 5px; vertical-align: 1px; border-radius: 50%; font: 600 11px/1 'Atkinson Hyperlegible Next Variable', system-ui, sans-serif; color: var(--ink-2); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ink) 38%, transparent); cursor: help; position: relative; }
  .help::after { content: ''; position: absolute; inset: -7px; }
  .help:hover, .help:focus-visible { background: var(--ink); color: var(--desk); }
</style>
