<script lang="ts">
  /** Tek arama kutusu: ekran, dosya, komut, geçmiş, uygulama, sekme ve ayar. */
  import { onMount } from 'svelte'
  import { apps } from '../lib/apps'
  import { appsFor } from '../lib/catalog'
  import { highlight, indexScript, matchFiles, MAX_INDEX, norm, parseIndex, score, type Indexed } from '../lib/finder'
  import { history } from '../lib/history.svelte'
  import { i18n, languages, t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { risky } from '../lib/mcp'
  import { recipes } from '../lib/recipes'
  import { tabs, type AppId } from '../lib/session.svelte'
  import { join, resolve } from '../lib/shell'
  import { label, pins, servers } from '../lib/saved.svelte'
  import { mac } from '../lib/term'
  import { themes } from '../lib/themes'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  let { act }: { act: Record<string, () => void> } = $props()
  interface Item { id: string; group: string; icon: string; text: string; note?: string; mono?: boolean; extra?: string; boost?: number; run: () => void; alt?: () => void }

  // Kutu açıkken sekme değişmez
  const s = tabs.active!
  let q = $state('')
  let at = $state(0)
  let input: HTMLInputElement
  let box = $state<HTMLElement>()
  let index = $state.raw<Indexed[] | null>(null)
  const root = s.path
  const words = $derived(norm(q).split(/\s+/).filter(Boolean))

  onMount(() => {
    const was = document.activeElement as HTMLElement | null
    input.focus()
    if (root && s.pid && s.state !== 'closed')
      ipc.exec(s.pid, indexScript(root, s.home, s.mac)).then((o) => (index = parseIndex(o.stdout))).catch(() => (index = []))
    return () => was?.isConnected && document.activeElement === document.body && was.focus()
  })

  const show = (id: AppId, seed = '') => {
    if (s.view === 'term') s.view = 'split'
    if (seed) s.seed = { app: id, text: seed }
    s.show(id)
  }
  const type = (cmd: string) => {
    s.focusTerm()
    s.term.x.paste(cmd)
  }
  async function start(cmd: string) {
    if (risky(cmd) && !(await ui.confirm(t('Bu komut çalışsın mı?'), cmd, t('Çalıştır')))) return
    s.run(cmd, true).catch(ui.fail)
  }
  const set = (f: () => void) => () => (f(), ui.save())
  const G = { pin: 'Düğmelerim', server: 'Sunucular', screen: 'Ekranlar', file: 'Bu klasördekiler', recipe: 'Komutlar', history: 'Geçmiş', app: 'Uygulama kur', tab: 'Açık sekmeler', do: 'İşlemler ve ayarlar', more: 'Başka' }

  const fixed: Item[] = $derived([
    ...apps.filter(([id]) => s.hasScreen(id)).map(([id, name, about]) => ({ id: 's' + id, group: G.screen, icon: id as string, text: t(name), note: t(about), boost: 14, run: () => show(id) })),
    ...tabs.list.filter((x) => x !== s).map((x) => ({ id: 't' + x.key, group: G.tab, icon: x.remote ? 'remote' : 'files', text: x.title, note: x.path, extra: 'sekme tab', boost: 6, run: () => void (tabs.key = x.key) })),
    ...pins.list.map((x) => ({ id: 'p' + x.id, group: G.pin, icon: 'pin', text: x.name, note: x.cmd, boost: 12, run: () => start(x.cmd), alt: () => type(x.cmd) })),
    ...servers.list.map((x) => ({ id: 'v' + label(x), group: G.server, icon: 'remote', text: label(x), note: t('Bağlan'), extra: 'ssh', boost: 6, run: () => (servers.used(x.host, x.port), void tabs.add({ host: x.host, port: x.port })) })),
    ...recipes.map((r) => ({ id: 'r' + r.id, group: G.recipe, icon: 'commands', text: t(r.title), note: t(r.about), extra: `${t(r.group)} ${r.id}`, boost: 5, run: () => show('commands', r.id) })),
    ...([
      ['new', 'plus', t('Yeni sekme'), act.new, '⌘T', 'Ctrl+Shift+T'], ['remote', 'remote', t('Uzak makineye bağlan…'), act.remote, '⇧⌘K', 'Ctrl+Shift+K', 'ssh'],
      ['admin', s.admin ? 'unlock' : 'lock', s.admin ? t('Yönetici modundan çık') : t('Yönetici modunu aç'), () => void s.setAdmin(!s.admin), '', '', 'sudo root'],
      ['desk', 'desk', t('Yalnız arayüz'), act['view-desk'], '⌘1', 'Ctrl+Shift+1', t('Görünüm')], ['split', 'split', t('Yan yana'), act['view-split'], '⌘2', 'Ctrl+Shift+2', t('Görünüm')], ['term', 'term', t('Yalnız terminal'), act['view-term'], '⌘3', 'Ctrl+Shift+3', t('Görünüm')],
      ['hidden', 'eye', ui.hidden ? t('Gizli dosyaları sakla') : t('Gizli dosyaları göster'), set(() => (ui.hidden = !ui.hidden))],
      ['grid', ui.grid ? 'rows' : 'grid', ui.grid ? t('Dosyaları liste olarak göster') : t('Dosyaları simge olarak göster'), set(() => (ui.grid = !ui.grid))],
      ['bigger', 'plus', t('Terminal yazısını büyüt'), act.bigger, '⌘+', 'Ctrl+Shift++'], ['smaller', 'minus', t('Terminal yazısını küçült'), act.smaller, '⌘-', 'Ctrl+Shift+-'],
      ['light', 'gear', t('Açık görünüm'), set(() => (ui.theme = 'light')), '', '', t('Tema')], ['dark', 'gear', t('Koyu görünüm'), set(() => (ui.theme = 'dark')), '', '', t('Tema')],
      ['settings', 'gear', t('Ayarlar'), () => (ui.settingsOpen = true), '', '', `${t('Tema')} ${t('Dil')} settings`], ['mcp', 'spark', t('Yapay zekâ erişimi (MCP)'), () => (ui.settingsOpen = true), '', '', 'claude ai'],
      ...themes.map((x) => ['theme' + x.id, 'gear', `${t('Tema')}: ${t(x.name)}`, set(() => (ui.palette = x.id))]),
      ...languages.map(([id, name]) => ['lang' + id, 'gear', `${t('Dil')}: ${name}`, () => i18n.set(id), '', '', 'language']),
    ] as [string, string, string, () => void, string?, string?, string?][]).map(([id, icon, text, run, m, l, extra]) => ({ id: 'd' + id, group: G.do, icon, text, note: (mac ? m : l) || undefined, extra, boost: 2, run })),
  ])
  const names = $derived(new Map(fixed.map((x) => [x.id, [norm(x.text), norm(`${x.note ?? ''} ${x.extra ?? ''}`)]] as const)))
  const past = $derived.by(() => {
    const seen = new Set<string>()
    const out: Item[] = []
    for (let i = history.list.length - 1; i >= 0 && out.length < 1500; i--) {
      const x = history.list[i]
      if (x.file || seen.has(x.cmd)) continue
      seen.add(x.cmd)
      out.push({ id: 'h' + x.cmd, group: G.history, icon: 'history', text: x.cmd, mono: true, run: () => type(x.cmd), alt: () => start(x.cmd) })
    }
    return out
  })
  const catalog: Item[] = $derived(appsFor(s.mac ? 'brew' : 'apt').map((x) => ({ id: 'a' + x.name, group: G.app, icon: 'apps', text: x.name, note: t(x.group), run: () => show('apps', x.name) })))

  const groups = $derived.by(() => {
    if (!words.length) return [[G.pin, fixed.filter((x) => x.group === G.pin)], [G.tab, fixed.filter((x) => x.group === G.tab)], [G.history, past.slice(0, 5)], [G.screen, fixed.filter((x) => x.group === G.screen)]].filter(([, v]) => v.length) as [string, Item[]][]
    const hits: { x: Item; v: number }[] = []
    for (const x of fixed) {
      const [a, b] = names.get(x.id)!
      const v = score(words, a, b)
      if (v) hits.push({ x, v: v + (x.boost ?? 0) })
    }
    past.forEach((x, i) => {
      const v = score(words, norm(x.text))
      if (v) hits.push({ x, v: v - Math.min(15, i / 20) })
    })
    for (const x of catalog) {
      const v = score(words, norm(x.text))
      if (v) hits.push({ x, v: v - 10 })
    }
    for (const { x, score: v } of matchFiles(index ?? [], words, 8)) {
      const full = join(root, x.path)
      hits.push({ v, x: { id: 'f' + x.path, group: G.file, icon: x.dir ? 'files' : 'editor', text: x.path, run: () => void s.openPath(full), alt: () => type(s.rel(full) + ' ') } })
    }
    const by = new Map<string, { top: number; v: { x: Item; v: number }[] }>()
    for (const h of hits.sort((a, b) => b.v - a.v)) {
      const g = by.get(h.x.group) ?? { top: h.v, v: [] }
      if (g.v.length < (h.x.group === G.file ? 8 : 5)) g.v.push(h)
      by.set(h.x.group, g)
    }
    const out = [...by].sort((a, b) => b[1].top - a[1].top).map(([k, g]) => [k, g.v.map((h) => h.x)] as [string, Item[]])
    const raw = q.trim()
    const more: Item[] = [
      { id: 'grep', group: G.more, icon: 'search', text: t('"{0}" metnini dosyaların içinde ara', raw), run: () => show('search', raw) },
      { id: 'run', group: G.more, icon: 'commands', text: t('"{0}" komutunu terminale yaz', raw), run: () => type(raw), alt: () => start(raw) },
    ]
    if (/^(~|\.{0,2}\/)/.test(raw)) out.unshift([G.file, [{ id: 'go', group: G.file, icon: 'files', text: t('{0} yoluna git', raw), run: () => void s.openPath(resolve(raw, s.path, s.home)) }]])
    return [...out, [G.more, more] as [string, Item[]]]
  })
  const flat = $derived(groups.flatMap(([, v]) => v))
  const on = $derived(Math.min(at, flat.length - 1))

  function pick(x: Item | undefined, alt = false) {
    if (!x) return
    ui.finder = false
    ;(alt && x.alt ? x.alt : x.run)()
  }
  function key(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') at = (on + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length
    else if (e.key === 'Enter') pick(flat[on], mac ? e.metaKey : e.ctrlKey)
    else if (e.key !== 'Tab') return
    e.preventDefault()
    queueMicrotask(() => box?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }))
  }
</script>

<div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && (ui.finder = false)}>
  <div class="card" role="dialog" aria-modal="true" aria-label={t('Her şeyi ara')}>
    <div class="q"><Icon n="search" s={19} />
      <input bind:this={input} bind:value={q} oninput={() => ((at = 0), box?.scrollTo(0, 0))} onkeydown={key} placeholder={t('Dosya, komut, ekran ya da ayar ara')} aria-label={t('Her şeyi ara')} role="combobox" aria-expanded="true" aria-controls="finder" aria-activedescendant="fi{on}" spellcheck="false" autocapitalize="off" autocomplete="off" /></div>
    <div class="list" id="finder" role="listbox" bind:this={box}>
      {#each groups as [g, items] (g)}
        <h2>{t(g)}</h2>
        {#each items as x (x.id)}
          {@const i = flat.indexOf(x)}
          <button id="fi{i}" class:on={i === on} role="option" aria-selected={i === on} tabindex="-1" onpointermove={() => (at = i)} onclick={(e) => pick(x, mac ? e.metaKey : e.ctrlKey)}>
            <Icon n={x.icon} s={17} /><span class="cut" class:mono={x.mono}>{#each highlight(x.text, x.group === G.more ? [] : words) as [v, hit]}{#if hit}<b>{v}</b>{:else}{v}{/if}{/each}</span>{#if x.note}<small class="cut">{x.note}</small>{/if}
          </button>
        {/each}
      {/each}
      {#if root && !index}<p class="sub">{t('Klasördeki dosyalar okunuyor')}</p>{/if}
    </div>
    <footer class="sub"><span>↵ {flat[on]?.group === G.history || flat[on]?.id === 'run' ? t('Terminale yaz') : flat[on]?.group === G.pin ? t('Hemen çalıştır') : t('Aç')}</span>{#if flat[on]?.alt}<span>{mac ? '⌘↵' : 'Ctrl+↵'} {flat[on].group === G.file ? t('Yolu terminale yaz') : flat[on].group === G.pin ? t('Terminale yaz') : t('Hemen çalıştır')}</span>{/if}{#if index && index.length >= MAX_INDEX}<span class="end">{t('Klasör çok büyük; dosyaların bir kısmı aranıyor.')}</span>{/if}</footer>
  </div>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 48; display: grid; justify-items: center; align-items: start; padding-top: 9vh; background: #08140f66; }
  .card { display: flex; flex-direction: column; width: min(640px, 92vw); max-height: 74vh; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; overflow: hidden; }
  .q { display: flex; align-items: center; gap: 11px; padding: 0 17px; border-bottom: 1px solid var(--line); flex: none; }
  .q input { flex: 1; height: 54px; border: 0; background: none; font-size: 17px; user-select: text; -webkit-user-select: text; }
  .q input:focus { outline: none; }
  .list { flex: 1; overflow: auto; padding: 4px 8px 8px; }
  h2 { padding: 10px 10px 4px; font-size: 13px; color: var(--ink-2); font-weight: 500; }
  button { display: flex; align-items: center; gap: 11px; width: 100%; padding: 7px 10px; border-radius: 7px; }
  button :global(svg) { flex: none; opacity: .75; }
  button span { flex: 0 1 auto; }
  button b { font-weight: 700; text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 3px; text-decoration-color: var(--mark); }
  small { flex: 1 1 0; text-align: right; color: var(--ink-2); font-size: 13px; }
  .on { background: var(--sel); color: var(--sel-ink); }
  .on small { color: inherit; }
  .list p { padding: 8px 10px; }
  footer { display: flex; gap: 18px; padding: 8px 17px; border-top: 1px solid var(--line); font-size: 13px; flex: none; }
  .end { margin-left: auto; }
</style>
