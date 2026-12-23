<script lang="ts">
  /** Eksik bir araç: ne olduğunu söyler, paket yöneticisi varsa tek düğmeyle kurar. */
  import { onMount } from 'svelte'
  import { packageOf } from '../lib/archive'
  import { packageCommand } from '../lib/catalog'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { packagesScript, parsePackages, type Packages } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  let { s, tool, done }: { s: Session; tool: string; done: () => void } = $props()
  let d = $state.raw<Packages | null>(null)
  const cmd = $derived(d?.pm && packageOf(tool, d.pm) ? packageCommand('add', d.pm, packageOf(tool, d.pm), d) : '')
  onMount(() => void ipc.exec(s.pid, packagesScript).then((o) => (d = parsePackages(o.stdout))).catch(ui.fail))
  const install = () => s.run(cmd, true).then((c) => (c === 0 ? done() : ui.toast(t('İşlem tamamlanamadı; ayrıntısı terminalde.'), true))).catch(ui.fail)
</script>

<div class="need">
  <p>{t('Bunun için {0} gerekiyor, bu makinede kurulu değil.', tool)}</p>
  {#if cmd}<code>{cmd}</code><button type="button" class="btn go" disabled={!s.canRun} onclick={install}>{t('Kur')}</button>{/if}
</div>

<style>
  .need { display: grid; justify-items: start; gap: 8px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; }
  code { overflow-wrap: anywhere; font-size: 13px; user-select: text; -webkit-user-select: text; }
</style>
