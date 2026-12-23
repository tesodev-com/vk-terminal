<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { explain } from '../lib/explain'
  let { cmd }: { cmd: string } = $props()
  const parts = $derived(explain(cmd))
</script>
<dl>{#each parts as p}<dt class="mono" class:op={p.op}>{p.text}</dt><dd class:sub={!p.about}>{p.about ? t(p.about) : p.name ? t('Bu komutun açıklaması yok') : p.text.startsWith('-') ? t('Bu seçeneğin açıklaması yok') : t('Değer ya da ad')}</dd>{/each}</dl>
<style>
  dl { display: grid; grid-template-columns: minmax(64px, max-content) 1fr; gap: 5px 14px; margin: 0; max-height: 34vh; overflow: auto; }
  dt { max-width: 260px; font-weight: 600; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  dt.op { color: var(--act); }
  dd { margin: 0; }
</style>
