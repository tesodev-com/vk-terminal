<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { onMount } from 'svelte'
  import { listen } from '@tauri-apps/api/event'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { ipc } from '../lib/ipc'
  import { tabs, type Session } from '../lib/session.svelte'
  import { drag } from '../lib/drag.svelte'
  import { mac } from '../lib/term'
  import { history } from '../lib/history.svelte'
  import { mcp } from '../lib/mcp.svelte'
  import { ui } from '../lib/ui.svelte'
  import { i18n } from '../lib/i18n.svelte'
  import { themeOf } from '../lib/themes'
  import Icon from './Icon.svelte'
  import Finder from './Finder.svelte'
  import Mcp from './Mcp.svelte'
  import Servers from './Servers.svelte'
  import Overlays from './Overlays.svelte'
  import Tip from './Tip.svelte'
  import Tab from './Tab.svelte'

  let ready = $state(false)
  $effect(() => {
    document.documentElement.lang = i18n.lang
    if (mac) ipc.menu(menuLabels()).catch(() => {})
  })
  $effect(() => {
    const x = themeOf(ui.palette)
    const v = { '--frame': x.frame, '--on-frame': x.text, '--tint': x.tint, '--mark': x.mark, '--act-l': x.act[0], '--act-d': x.act[1] }
    for (const [k, c] of Object.entries(v)) document.documentElement.style.setProperty(k, c)
  })
  /** macOS menü çubuğunu Rust kurar; metinleri buradan alır */
  const menuLabels = () => ({
    about: t('VK Terminal Hakkında'), hide: t("VK Terminal'i Gizle"), others: t('Diğerlerini Gizle'), quit: t("VK Terminal'den Çık"), file: t('Dosya'), new: t('Yeni sekme'), remote: t('Uzak makineye bağlan…'), save: t('Kaydet'), close: t('Sekmeyi kapat'),
    edit: t('Düzen'), undo: t('Geri Al'), redo: t('Yinele'), cut: t('Kes'), copy: t('Kopyala'), paste: t('Yapıştır'), all: t('Tümünü Seç'), find: t('Bul'), everything: t('Her şeyi ara'),
    view: t('Görünüm'), 'view-desk': t('Yalnız arayüz'), 'view-split': t('Yan yana'), 'view-term': t('Yalnız terminal'), path: t('Klasöre git…'), bigger: t('Terminal yazısını büyüt'), smaller: t('Terminal yazısını küçült'), next: t('Sonraki sekme'), prev: t('Önceki sekme'),
  })
  const os = matchMedia('(prefers-color-scheme: dark)')
  let osDark = $state(os.matches)
  os.onchange = () => (osDark = os.matches)
  $effect(() => {
    document.documentElement.dataset.theme = ui.theme === 'auto' ? (osDark ? 'dark' : 'light') : ui.theme
  })
  $effect(() => {
    if (ready) tabs.save()
  })

  const connect = () => {
    if (ui.review) return
    ui.settingsOpen = ui.finder = false
    ui.servers = true
  }
  async function leave() {
    const busy = tabs.list.filter((s) => (s.state === 'running' && s.last) || s.dirty).length
    if (busy && !(await ui.confirm(t('Çıkmak istiyor musun?'), t('{0} sekmede çalışan komut ya da kaydedilmemiş değişiklik var.', busy), t('Yine de çık')))) return
    tabs.save()
    ipc.quit()
  }
  const act: Record<string, () => void> = {
    everything: () => {
      if (ui.review || !tabs.active) return
      ui.menu = null
      ui.settingsOpen = ui.servers = false
      ui.explain = ''
      ui.finder = !ui.finder
    },
    new: () => tabs.add(undefined, tabs.active?.remote ? undefined : tabs.active?.path), remote: connect, quit: leave,
    close: () => tabs.active && tabs.close(tabs.active),
    save: () => dispatchEvent(new Event('vk-save')), find: () => dispatchEvent(new Event('vk-find')), path: () => dispatchEvent(new Event('vk-path')),
    'view-desk': () => view('desk'), 'view-split': () => view('split'), 'view-term': () => view('term'),
    bigger: () => size(1), smaller: () => size(-1), next: () => tabs.step(1), prev: () => tabs.step(-1),
  }
  const view = (v: Session['view']) => tabs.active && (tabs.active.view = v)
  function size(d: number) {
    ui.fontSize = Math.min(28, Math.max(9, ui.fontSize + d))
    ui.save()
  }
  // Linux'ta Ctrl tek başına kabuğundur; kısayollar Ctrl+Shift ile.
  const keys: Record<string, string> = { t: 'new', k: 'remote', p: 'everything', w: 'close', s: 'save', f: 'find', l: 'path', '1': 'view-desk', '2': 'view-split', '3': 'view-term', '!': 'view-desk', '"': 'view-split', '+': 'bigger', _: 'smaller' }
  function key(e: KeyboardEvent) {
    if (mac) return
    const id = e.ctrlKey && (e.key === 'Tab' ? (e.shiftKey ? 'prev' : 'next') : e.shiftKey && keys[e.key.toLowerCase()])
    if (id) {
      e.preventDefault()
      e.stopPropagation()
      act[id]()
    }
  }
  $effect(() => {
    ui.review = mcp.queue.length > 0
  })
  onMount(() => {
    const off = [
      listen<string>('menu', (e) => (ui.dialog && e.payload !== 'quit' ? null : act[e.payload]?.())),
      listen<number>('fs', (e) => tabs.list.filter((s) => s.pid === e.payload).forEach((s) => s.rev++)),
      getCurrentWindow().onCloseRequested((e) => (e.preventDefault(), leave())),
      drag.listen(),
    ]
    ipc.reset().then(() => {
      tabs.restore()
      ready = true
      history.load().catch(() => {})
      mcp.start()
    })
    return () => off.forEach((p) => p.then((f) => f()))
  })
  const newMenu = async (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const shells = await ipc.shells()
    ui.menu = {
      x: r.left, y: r.bottom + 4,
      items: [
        { label: t('Yeni sekme'), key: mac ? '⌘T' : '', act: act.new }, { label: t('Uzak makineye bağlan…'), key: mac ? '⇧⌘K' : '', act: connect }, null,
        ...shells.map((s) => ({ label: t('{0} ile aç', s.split('/').pop()!), act: () => { const old = ui.shell; ui.shell = s; act.new(); setTimeout(() => (ui.shell = old), 300) } })),
      ],
    }
  }
</script>

<svelte:window onkeydowncapture={key} />
<div class="win">
  <nav class:mac data-tauri-drag-region>
    {#each tabs.list as s (s.key)}
      <div class="tab" class:on={s.key === tabs.key} data-drop="tab" data-key={s.key} role="tab" tabindex="0" aria-selected={s.key === tabs.key}
        onpointerdown={(e) => e.button === 0 && (tabs.key = s.key)} onauxclick={(e) => e.button === 1 && tabs.close(s)} onkeydown={(e) => e.key === 'Enter' && (tabs.key = s.key)}>
        <span class="dot" class:run={s.state === 'running'} class:bad={s.state === 'closed'} title={{ running: t('Komut çalışıyor'), ready: t('Hazır'), closed: t('Kapandı'), starting: t('Açılıyor') }[s.state]}></span>
        {#if s.remote}<Icon n="remote" s={14} />{/if}
        <span class="cut">{s.title}</span>
        <button class="ico" aria-label={t('Sekmeyi kapat')} data-kbd={s.key === tabs.key ? (mac ? '⌘W' : 'Ctrl+Shift+W') : ''} onpointerdown={(e) => e.stopPropagation()} onclick={() => tabs.close(s)}><Icon n="x" s={12} /></button>
      </div>
    {/each}
    <button class="ico" aria-label={t('Yeni sekme')} data-kbd={mac ? '⌘T' : 'Ctrl+Shift+T'} onclick={act.new}><Icon n="plus" s={16} /></button>
    <button class="ico more" aria-label={t('Kabuk ve bağlantı seçenekleri')} onclick={newMenu}><Icon n="down" s={14} /></button>
    <span class="gap" data-tauri-drag-region></span>
    {#if mcp.mode === 'direct'}<span class="badge direct"><span data-tip={t('Yapay zekâ sana sormadan komut çalıştırabilir ve dosya değiştirebilir.')}>{t('MCP: doğrudan erişim')}</span><button class="ico" aria-label={t('Doğrudan erişimi kapat, onaylı moda dön')} onclick={() => mcp.set('ask')}><Icon n="x" s={12} /></button></span>
    {:else if mcp.mode === 'ask'}<button class="badge" data-tip={t('Yapay zekâ istekleri önce sana sorulur. Ayarlar için tıkla.')} onclick={() => (ui.settingsOpen = true)}>MCP</button>{/if}
    <button class="btn far" data-tip={t('Dosya, komut, ekran ya da ayar ara')} data-kbd={mac ? '⌘K' : 'Ctrl+Shift+P'} onclick={act.everything}><Icon n="search" s={15} />{t('Her şeyi ara')}</button>
    <button class="btn far" onclick={connect}><Icon n="remote" s={15} />{t('Uzak makine')}</button>
    <button class="ico" aria-label={t('Ayarlar')} onclick={() => (ui.settingsOpen = true)}><Icon n="gear" s={17} /></button>
  </nav>
  <main>
    {#each tabs.list as s (s.key)}<Tab {s} active={s.key === tabs.key} />{/each}
  </main>
</div>
{#if mcp.queue[0]}{#key mcp.queue[0]}<Mcp req={mcp.queue[0]} />{/key}{/if}
{#if ui.finder}<Finder {act} />{/if}
{#if ui.servers}<Servers />{/if}
<Overlays />
<Tip />
{#if drag.on}<div class="ghost" style:left="{drag.x + 12}px" style:top="{drag.y + 8}px">{drag.copy ? `${t('Kopyala')}: ` : ''}{drag.label}</div>{/if}

<style>
  .win { display: flex; flex-direction: column; height: 100%; }
  nav { display: flex; align-items: center; gap: 3px; height: 42px; padding: 0 8px; color: var(--on-frame); flex: none; }
  nav.mac { padding-left: 84px; }
  .tab { display: flex; align-items: center; gap: 7px; align-self: flex-end; height: 34px; padding: 0 4px 0 12px; flex: 0 1 190px; min-width: 64px; border-radius: 8px 8px 0 0; color: var(--on-frame-2); }
  .tab .cut { flex: 1; }
  .tab .ico { width: 22px; height: 22px; opacity: 0; }
  .tab:hover { background: var(--frame-2); color: var(--on-frame); }
  .tab:hover .ico, .tab.on .ico, .tab .ico:focus-visible { opacity: 1; }
  .tab.on { background: var(--bar); color: var(--ink); font-weight: 600; }
  .dot { width: 7px; height: 7px; border-radius: 50%; border: 1.500px solid currentColor; opacity: .6; flex: none; }
  .dot.run { background: var(--mark); border-color: var(--mark-2); opacity: 1; animation: pulse 1.200s ease-in-out infinite alternate; }
  .dot.bad { background: var(--bad); border-color: var(--bad); opacity: 1; }
  @keyframes pulse { to { opacity: .35; } }
  .more { width: 20px; margin-left: -4px; }
  .gap { flex: 1; align-self: stretch; min-width: 24px; }
  .far { background: none; border-color: var(--frame-2); height: 28px; }
  .far:hover { background: var(--frame-2) !important; }
  main { flex: 1; min-height: 0; position: relative; }
  .ghost { position: fixed; z-index: 99; pointer-events: none; padding: 5px 10px; border-radius: 6px; background: var(--sel); color: var(--sel-ink); font-weight: 600; box-shadow: 0 4px 14px #0004; }
  .badge { display: inline-flex; align-items: center; gap: 4px; flex: none; height: 24px; margin-right: 8px; padding: 0 9px; border-radius: 5px; font-size: 13px; color: var(--on-frame-2); box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 45%, transparent); }
  .badge.direct { padding-right: 2px; background: #c93a22; color: #fff; font-weight: 600; box-shadow: none; }
  .badge .ico { width: 20px; height: 20px; }
</style>
