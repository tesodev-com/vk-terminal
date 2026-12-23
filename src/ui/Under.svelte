<script lang="ts">
  /** Terminalin altındaki şerit: hata açıklaması ve kullanıcının düğmeleri */
  import { apps } from '../lib/apps'
  import { t } from '../lib/i18n.svelte'
  import { risky } from '../lib/mcp'
  import { pins, servers, type Pin } from '../lib/saved.svelte'
  import { tabs, type Session } from '../lib/session.svelte'
  import { parseHost } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  let { s }: { s: Session } = $props()
  const i = $derived(s.issue)
  /** Elle yazılan ssh: terminal başka makinede, ekranlar burada kalır */
  let hid = $state.raw<unknown>(null)
  const away = $derived(!s.remote && s.state === 'running' && s.last !== hid && /^\s*ssh\s(?!.*-N\b)/.test(s.last?.cmd ?? '') ? parseHost(s.last!.cmd) : null)
  function move() {
    servers.used(away!.host, away!.port)
    tabs.add(away!)
  }
  async function run(cmd: string) {
    if (risky(cmd) && !(await ui.confirm(t('Bu komut çalışsın mı?'), cmd, t('Çalıştır')))) return
    s.run(cmd, true).catch(ui.fail)
  }
  function go() {
    const { app, seed } = i!
    if (seed) s.seed = { app: app!, text: seed }
    if (s.view === 'term') s.view = 'split'
    s.show(app!)
    s.issue = null
  }
  async function edit(p: Pin) {
    const cmd = await ui.ask({ title: t('Düğmenin komutu'), ok: t('Kaydet'), input: { value: p.cmd } })
    if (cmd?.trim()) (p.cmd = cmd.trim()), pins.save()
  }
  async function rename(p: Pin) {
    const v = await ui.ask({ title: t('Düğmenin adı'), ok: t('Kaydet'), input: { value: p.name } })
    if (v?.trim()) (p.name = v.trim()), pins.save()
  }
  const menu = (e: MouseEvent, p: Pin) => {
    e.stopPropagation()
    ui.menu = { x: e.clientX, y: e.clientY, items: [
      { label: t('Terminale yaz, çalıştırma'), act: () => (s.term.x.paste(p.cmd), s.focusTerm()) }, { label: t('Adını değiştir…'), act: () => rename(p) }, { label: t('Komutu değiştir…'), act: () => edit(p) }, null,
      { label: t('Düğmeyi kaldır'), danger: true, act: () => pins.remove(p.id) },
    ] }
  }
</script>

{#if away}
  <div class="issue" role="status">
    <div><p>{t('Ekranlar hâlâ bu bilgisayarı gösteriyor. {0} için ayrı sekme açarsan dosyalar ve servisler de oradan gelir.', away.host)}</p></div>
    <button class="btn go sm" onclick={move}>{t('Yeni sekmede bağlan')}</button>
    <button class="ico" aria-label={t('Kapat')} onclick={() => (hid = s.last)}><Icon n="x" s={13} /></button>
  </div>
{/if}
{#if i}
  <div class="issue" role="status">
    <div><p>{t(i.why, ...i.args)}</p>{#if i.fix}<code>{i.fix}</code>{/if}</div>
    {#if i.fix}<button class="btn go sm" disabled={!s.canRun} onclick={() => run(i.fix!)}>{t('Bunu çalıştır')}</button>{/if}
    {#if i.app}<button class="btn sm" onclick={go}>{t('{0} ekranını aç', t(apps.find((a) => a[0] === i.app)![1]))}</button>{/if}
    <button class="ico" aria-label={t('Kapat')} onclick={() => (s.issue = null)}><Icon n="x" s={13} /></button>
  </div>
{/if}
{#if pins.list.length}
  <div class="pins" role="toolbar" aria-label={t('Düğmelerim')}>
    {#each pins.list as p (p.id)}<button class="btn sm" data-tip={p.cmd} disabled={!s.canRun} onclick={() => run(p.cmd)} oncontextmenu={(e) => menu(e, p)}>{p.name}</button>{/each}
  </div>
{/if}

<style>
  .issue { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 10px 8px; padding: 10px 8px 10px 14px; border-radius: 9px; background: var(--pop); color: var(--ink); box-shadow: 0 0 0 1px var(--line); flex: none; }
  .issue div { flex: 1 1 220px; display: grid; gap: 5px; }
  .issue p { user-select: text; -webkit-user-select: text; overflow-wrap: anywhere; }
  .issue code { overflow-wrap: anywhere; color: var(--ink-2); }
  .sm { height: 28px; }
  .pins { display: flex; gap: 6px; padding: 6px 12px 9px; overflow-x: auto; flex: none; scrollbar-width: none; }
  .pins .btn { background: var(--frame-2); border-color: transparent; color: var(--on-frame); flex: none; max-width: 200px; }
  .pins .btn:hover:not(:disabled) { background: color-mix(in oklab, var(--frame) 76%, var(--on-frame)); }
</style>
