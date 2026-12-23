<script lang="ts" module>
  import type { Session as S } from '../lib/session.svelte'
  /** Kes/kopyala panosu sekmeler arasında ortak */
  let clip = $state.raw<{ from: S; paths: string[]; cut: boolean } | null>(null)
</script>
<script lang="ts">
  import { t, size, i18n } from '../lib/i18n.svelte'
  import { untrack } from 'svelte'
  import { drag } from '../lib/drag.svelte'
  import { ipc } from '../lib/ipc'
  import type { Entry } from '../lib/probe'
  import { kindOf } from '../lib/archive'
  import { download, drop, type Session } from '../lib/session.svelte'
  import { base, fold, freeName, inside, join, parent, relative } from '../lib/shell'
  import { mac } from '../lib/term'
  import { explain, ui } from '../lib/ui.svelte'
  import FileIcon from './FileIcon.svelte'
  import Icon from './Icon.svelte'
  import Reload from './Reload.svelte'
  import Help from './Help.svelte'
  import { modeText } from '../lib/perms'
  import Perms from './Perms.svelte'
  import Archive from './Archive.svelte'
  import Pack from './Pack.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()

  let all = $state.raw<Entry[]>([])
  let error = $state('')
  let shown = $state('')
  let sel = $state.raw(new Set<string>())
  let anchor = ''
  let filter = $state('')
  let perms = $state.raw<{ dir: string; items: Entry[] } | null>(null)
  let archive = $state('')
  let pack = $state.raw<Entry[] | null>(null)
  let sort = $state<{ by: 'name' | 'size' | 'mode' | 'owner' | 'mtime'; down: boolean }>({ by: 'name', down: false })
  let limit = $state(600)
  let box = $state<HTMLElement>()
  let n = 0
  /** Elle yenilemenin sonucu: altta yazar, yeni ve değişen öğeler kısa süre parlar */
  let note = $state.raw<{ text: string; fresh: Set<string> } | null>(null)
  let noteTimer = 0

  const cmp = $derived(new Intl.Collator(i18n.lang, { numeric: true, sensitivity: 'base' }).compare)
  const list = $derived.by(() => {
    const f = fold(filter)
    const v = all.filter((x) => (ui.hidden || !x.name.startsWith('.')) && fold(x.name).includes(f))
    const k = sort.by
    v.sort((a, b) => Number(b.dir) - Number(a.dir) || (k === 'name' ? cmp(a.name, b.name) : (k === 'owner' ? cmp(who(a), who(b)) : a[k] - b[k]) || cmp(a.name, b.name)) * (sort.down ? -1 : 1))
    return v
  })
  const chosen = $derived(list.filter((x) => sel.has(x.name)))
  const dots = $derived(all.filter((x) => x.name.startsWith('.')).length)
  const hiddenCount = $derived(ui.hidden ? 0 : dots)
  const toggleHidden = () => ((ui.hidden = !ui.hidden), ui.save())
  const day = $derived(new Intl.DateTimeFormat(i18n.lang, { day: 'numeric', month: 'short', year: 'numeric' }))
  const time = $derived(new Intl.DateTimeFormat(i18n.lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))
  const when = (t: number) => (Date.now() / 1000 - t < 180 * 86400 ? time : day).format(t * 1000)
  const who = (x: Entry) => `${x.owner}:${x.group}`
  const full = (x: Entry) => join(s.path, x.name)

  $effect(() => {
    if (!active || !s.path) return
    s.rev
    const p = s.path
    untrack(() => load(p))
  })
  $effect(() => {
    if (active && !s.remote && s.path) {
      const [id, p] = [s.pid, s.path]
      ipc.watch(id, p).catch(() => {})
    }
  })
  /** Olmadıysa false, yerini daha yeni bir okuma aldıysa null */
  async function load(p: string): Promise<boolean | null> {
    const me = ++n
    try {
      const v = await s.list(p)
      if (me !== n) return null
      all = v
      error = ''
    } catch (x) {
      if (me !== n) return null
      all = []
      error = String(x)
    }
    if (shown !== p) {
      const from = shown
      shown = p
      note = null
      filter = ''
      limit = 600
      // Yukarı çıkınca geldiğin klasör seçili dursun
      sel = new Set(from && parent(from) === p ? [base(from)] : [])
      box?.scrollTo(0, 0)
    } else sel = new Set([...sel].filter((k) => all.some((x) => x.name === k)))
    return !error
  }
  async function refresh() {
    const p = s.path
    const before = new Map(all.map((x) => [x.name, x]))
    let ok: boolean | null
    do ok = await load(p)
    while (ok === null && p === s.path)
    if (!ok || p !== s.path) return false
    const added = all.filter((x) => !before.has(x.name))
    const changed = all.filter((x) => {
      const o = before.get(x.name)
      return o && (o.size !== x.size || o.mtime !== x.mtime || o.mode !== x.mode || who(o) !== who(x))
    })
    const gone = before.size - (all.length - added.length)
    const parts = [added.length && t('{0} yeni', added.length), changed.length && t('{0} değişmiş', changed.length), gone && t('{0} silinmiş', gone)].filter(Boolean)
    note = { text: parts.length ? parts.join(', ') : t('Yenilendi, değişiklik yok'), fresh: new Set([...added, ...changed].map((x) => x.name)) }
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => (note = null), 5000)
  }

  function open(x: Entry) {
    if (x.dir) s.go(full(x))
    else if (kindOf(x.name)) archive = full(x)
    else s.edit(full(x))
  }
  function click(e: MouseEvent, x: Entry) {
    if (e.shiftKey && anchor) {
      const [a, b] = [list.findIndex((i) => i.name === anchor), list.indexOf(x)].sort((p, q) => p - q)
      sel = new Set(list.slice(Math.max(0, a), b + 1).map((i) => i.name))
    } else if (mac ? e.metaKey : e.ctrlKey) {
      const v = new Set(sel)
      v.has(x.name) ? v.delete(x.name) : v.add(x.name)
      sel = v
      anchor = x.name
    } else {
      sel = new Set([x.name])
      anchor = x.name
    }
  }
  function press(e: PointerEvent, x: Entry) {
    if (e.button) return
    drag.start(e, s, (sel.has(x.name) ? chosen : [x]).map((c) => ({ path: full(c), dir: c.dir })))
  }

  async function create(dir: boolean) {
    const name = await ui.ask({ title: dir ? t('Yeni klasör') : t('Yeni dosya'), ok: t('Oluştur'), input: { value: dir ? t('Yeni klasör') : t('yeni.txt') } })
    if (!name || !valid(name)) return
    if (all.some((x) => x.name === name)) return ui.toast('Bu adda bir öğe zaten var.', true)
    if (await s.op((p) => `${dir ? 'mkdir' : 'touch'} ${p(join(s.path, name))}`)) sel = new Set([name])
  }
  function valid(name: string) {
    if (!/[/\x00]/.test(name) && name !== '.' && name !== '..') return true
    ui.toast('Ad "/" içeremez.', true)
    return false
  }
  async function rename(x: Entry) {
    const dot = x.dir ? -1 : x.name.lastIndexOf('.')
    const name = await ui.ask({ title: t('Yeniden adlandır'), ok: t('Adlandır'), input: { value: x.name, select: dot > 0 ? dot : undefined } })
    if (!name || name === x.name || !valid(name)) return
    if (all.some((y) => y.name === name)) return ui.toast('Bu adda bir öğe zaten var.', true)
    const [a, b] = [full(x), join(s.path, name)]
    if (await s.op((p) => `mv ${p(a)} ${p(b)}`)) sel = new Set([name])
  }
  async function remove() {
    const paths = chosen.map(full)
    if (!paths.length) return
    const what = paths.length === 1 ? `"${chosen[0].name}"` : t('{0} öğe', paths.length)
    if (s.remote || s.admin) {
      if (await ui.confirm(t('{0} kalıcı olarak silinsin mi?', what), `${s.remote ? t('Uzak makinede çöp kutusu yok.') : t('Yönetici modunda çöp kutusu kullanılmaz.')} ${t('Bu işlem geri alınamaz.')}`, t('Kalıcı olarak sil')))
        await s.op((p) => `rm -r ${paths.map(p).join(' ')}`)
      return
    }
    try {
      await ipc.trash(paths)
      ui.toast(t('{0} çöp kutusuna taşındı.', what))
      s.rev++
    } catch (x) {
      ui.fail(x)
    }
  }
  async function paste() {
    if (!clip) return
    const { from, paths, cut } = clip
    if (from === s && !cut && paths.every((p) => parent(p) === s.path)) {
      const taken = new Set(all.map((x) => x.name))
      for (const p of paths) {
        const name = freeName(base(p), taken, t('kopya'))
        taken.add(name)
        await s.op((q) => `cp -R ${q(p)} ${q(join(s.path, name))}`)
      }
      return
    }
    await drop(from, paths, s, s.path, !cut)
    if (cut) clip = null
  }
  const cut = (c: boolean) => chosen.length && (clip = { from: s, paths: chosen.map(full), cut: c })

  function menu(e: MouseEvent, x?: Entry) {
    e.stopPropagation()
    if (x && !sel.has(x.name)) sel = new Set([x.name])
    if (!x) sel = new Set()
    const one = x && sel.size <= 1
    const plainFiles = chosen.every((c) => !c.dir)
    const runs = chosen.every((c) => c.mode & 0o100)
    const k = (m: string) => (mac ? m : '')
    const canPaste = { label: t('Yapıştır'), key: k('⌘V'), off: !clip, act: paste }
    ui.menu = {
      x: e.clientX, y: e.clientY,
      items: x
        ? [
            { label: t('Aç'), key: '↵', off: !one, act: () => open(x) },
            ...(s.remote || x.dir ? [] : [{ label: t('Varsayılan uygulamayla aç'), off: !one, act: () => void s.op((p) => `${mac ? 'open' : 'xdg-open'} ${p(full(x))}`) }]),
            null,
            { label: t('Kes'), key: k('⌘X'), act: () => cut(true) }, { label: t('Kopyala'), key: k('⌘C'), act: () => cut(false) }, canPaste,
            { label: t('Yeniden adlandır…'), key: 'F2', off: !one, act: () => rename(x) },
            null,
            ...(plainFiles ? [{ label: runs ? t('Çalıştırılabilirliği kaldır') : t('Çalıştırılabilir yap'), act: () => void s.op((p) => `chmod ${runs ? '-x' : '+x'} ${chosen.map((c) => p(full(c))).join(' ')}`) }] : []),
            { label: t('Sıkıştır…'), act: () => (pack = chosen) },
            { label: t('İzinler…'), act: () => (perms = { dir: s.path, items: chosen }) },
            null,
            { label: t('Yolu terminale yaz'), act: () => (s.term.x.paste(chosen.map((c) => s.rel(full(c))).join(' ') + ' '), s.term.x.focus()) },
            ...(s.remote ? [{ label: t('Bu bilgisayara indir'), act: () => void download(s, chosen.map(full)) }] : []),
            { label: t('Tam yolu kopyala'), act: () => navigator.clipboard.writeText(chosen.map(full).join('\n')) },
            null,
            { label: s.remote || s.admin ? t('Kalıcı olarak sil…') : t('Çöp kutusuna taşı'), key: k('⌘⌫'), danger: true, act: remove },
          ]
        : [
            { label: t('Yeni klasör…'), act: () => create(true) }, { label: t('Yeni dosya…'), act: () => create(false) }, null, canPaste,
            { label: ui.hidden ? t('Gizli dosyaları sakla') : t('Gizli dosyaları göster'), act: () => ((ui.hidden = !ui.hidden), ui.save()) },
          ],
    }
  }
  function key(e: KeyboardEvent) {
    const mod = mac ? e.metaKey : e.ctrlKey
    const i = list.findIndex((x) => sel.has(x.name))
    const step = ui.grid && box ? Math.max(1, Math.floor((box.clientWidth - 20) / 112)) : 1
    const to = { ArrowDown: step, ArrowUp: -step, ArrowRight: ui.grid ? 1 : 0, ArrowLeft: ui.grid ? -1 : 0 }[e.key]
    const x = chosen[0]
    if (mod && e.key === 'ArrowUp') s.path !== '/' && s.go(parent(s.path))
    else if (to && !mod) {
      const y = list[Math.min(list.length - 1, Math.max(0, i < 0 ? 0 : i + to))]
      if (y) (sel = new Set([y.name])), (anchor = y.name), queueMicrotask(() => box?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }))
    } else if (e.key === 'Enter' && x) open(x)
    else if (e.key === 'F2' && x) rename(x)
    else if ((mod && e.key === 'Backspace') || e.key === 'Delete') remove()
    else if (e.key === 'Backspace') s.path !== '/' && s.go(parent(s.path))
    else if (mod && e.key === 'a') sel = new Set(list.map((y) => y.name))
    else if (e.key === 'Escape') sel = new Set()
    else return
    e.preventDefault()
  }
  // ⌘C/⌘V macOS menüsünden "copy/paste" olayı olarak gelir
  const focused = () => active && !!box && (document.activeElement === box || box.contains(document.activeElement))
  function clipboard(e: ClipboardEvent, f: () => void) {
    if (!focused()) return
    e.preventDefault()
    f()
  }
  function by(k: typeof sort.by) {
    sort = { by: k, down: sort.by === k ? !sort.down : k !== 'name' && k !== 'owner' }
  }
</script>

<svelte:window oncopy={(e) => clipboard(e, () => cut(false))} oncut={(e) => clipboard(e, () => cut(true))} onpaste={(e) => clipboard(e, paste)} onvk-find={() => active && !document.activeElement?.closest('.term') && document.getElementById(`f${s.key}`)?.focus()} />
<div class="app">
  <header>
    <button class="btn" data-tip={t('Yeni klasör')} aria-label={t('Yeni klasör')} onclick={() => create(true)}><Icon n="folderplus" s={17} /><span>{t('Klasör')}</span></button>
    <button class="btn" data-tip={t('Yeni dosya')} aria-label={t('Yeni dosya')} onclick={() => create(false)}><Icon n="fileplus" s={17} /><span>{t('Dosya')}</span></button>
    <input id="f{s.key}" class="field" placeholder={t('Bu klasörde süz')} bind:value={filter} onkeydown={(e) => e.key === 'Escape' ? (filter = '', box?.focus()) : e.key === 'Enter' && list[0] && open(list[0])} />
    <button class="ico" class:on={ui.hidden} aria-pressed={ui.hidden} aria-label={ui.hidden ? t('Gizli dosyaları sakla') : t('Gizli dosyaları göster')} onclick={() => ((ui.hidden = !ui.hidden), ui.save())}><Icon n="eye" /></button>
    <button class="ico" aria-label={ui.grid ? t('Liste olarak göster') : t('Simge olarak göster')} onclick={() => ((ui.grid = !ui.grid), ui.save())}><Icon n={ui.grid ? 'rows' : 'grid'} /></button>
    <Reload run={refresh} />
  </header>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="scroll" bind:this={box} tabindex="0" role="listbox" aria-multiselectable="true" aria-label={t('Dosyalar')} data-drop="dir" data-key={s.key} data-path={s.path}
    onkeydown={key} oncontextmenu={(e) => menu(e)} onclick={(e) => e.target === e.currentTarget && (sel = new Set())}>
    {#if error}
      <div class="empty"><h1>{t('Bu klasör açılamadı')}</h1><p class="sub">{explain(error)}</p>
        {#if /permission|not permitted/i.test(error)}<button class="btn go" disabled={!s.canRun} onclick={() => s.run(`sudo ls -la ${s.rel(s.path)}`, true).catch(ui.fail)}>{t('İçeriği sudo ile terminalde listele')}</button>{/if}</div>
    {:else if !list.length && shown === s.path}
      <div class="empty"><h1>{filter ? t('Eşleşen öğe yok') : t('Bu klasör boş')}</h1><p class="sub">{filter ? t('"{0}" adında geçen bir şey bulunamadı.', filter) : hiddenCount ? t('{0} gizli öğe var. Göz simgesiyle görebilirsin.', hiddenCount) : t('Dosyaları buraya sürükleyebilir ya da yenisini oluşturabilirsin.')}</p></div>
    {:else if ui.grid}
      <div class="grid">
        {#each list.slice(0, limit) as x (x.name)}
          <button class="cell" class:fresh={note?.fresh.has(x.name)} class:on={sel.has(x.name)} class:dim={x.name.startsWith('.') || (clip?.cut && clip.paths.includes(full(x)))} role="option" aria-selected={sel.has(x.name)} tabindex="-1" title={`${x.name}\n${modeText(x)}  ${who(x)}  ${when(x.mtime)}`}
            data-drop={x.dir ? 'dir' : undefined} data-key={s.key} data-path={x.dir ? full(x) : undefined}
            onpointerdown={(e) => press(e, x)} onclick={(e) => (click(e, x), box?.focus())} ondblclick={() => open(x)} oncontextmenu={(e) => menu(e, x)}>
            <FileIcon f={x} s={52} /><span>{x.name}</span>{#if !x.dir}<small class="sub">{size(x.size)}</small>{/if}</button>
        {/each}
      </div>
    {:else}
      <table>
        <thead><tr>{#each [['name', t('Ad')], ['size', t('Boyut')], ['mode', t('İzinler')], ['owner', t('Sahip:grup')], ['mtime', t('Değişme')]] as [k, label]}<th class="c-{k}" class:n={k === 'size'} aria-sort={sort.by === k ? (sort.down ? 'descending' : 'ascending') : undefined}><button onclick={() => by(k as any)}>{label}{sort.by === k ? (sort.down ? ' ↓' : ' ↑') : ''}</button>{#if k === 'mode'}<Help text={t('İlk harf türdür: d klasör, l kısayol. Sonraki üçlüler sırayla sahip, grup ve diğerleri içindir: r okuma, w yazma, x çalıştırma, - izin yok.')} />{/if}</th>{/each}</tr></thead>
        <tbody>
          {#each list.slice(0, limit) as x (x.name)}
            <tr class:fresh={note?.fresh.has(x.name)} class:on={sel.has(x.name)} class:dim={x.name.startsWith('.') || (clip?.cut && clip.paths.includes(full(x)))} aria-selected={sel.has(x.name)}
              data-drop={x.dir ? 'dir' : undefined} data-key={s.key} data-path={x.dir ? full(x) : undefined}
              onpointerdown={(e) => press(e, x)} onclick={(e) => (click(e, x), box?.focus())} ondblclick={() => open(x)} oncontextmenu={(e) => menu(e, x)}>
              <td class="name"><FileIcon f={x} /><span class="cut">{x.name}</span></td><td class="n sub">{x.dir ? '' : size(x.size)}</td><td class="sub mono">{modeText(x)}</td><td class="sub cut c-owner" title={who(x)}>{who(x)}</td><td class="sub c-mtime">{when(x.mtime)}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
    {#if list.length > limit}<button class="btn all" onclick={() => (limit = Infinity)}>{t('Kalan {0} öğeyi de göster', list.length - limit)}</button>{/if}
  </div>
  <footer class="sub"><span class="left">{#if chosen.length}{t('{0} seçili', chosen.length)}{chosen.some((x) => x.dir) ? '' : `, ${size(chosen.reduce((a, x) => a + x.size, 0))}`}{:else}{t('{0} öğe', list.length)}{/if}{#if dots}<button class="link" onclick={toggleHidden}>{ui.hidden ? t('Gizlileri sakla') : t('{0} gizli öğeyi göster', dots)}</button>{/if}</span>
    <span class="note" role="status">{note?.text ?? ''}</span>
    {#if !s.synced && !s.ask}<span class="lag">{t('Terminal meşgul. Bitince bu klasöre geçecek.')}</span>{/if}</footer>
</div>

{#if archive}<Archive {s} path={archive} taken={all.map((x) => x.name)} close={() => (archive = '')} />{/if}
{#if pack}<Pack {s} items={pack} taken={all.map((x) => x.name)} close={() => (pack = null)} />{/if}
{#if perms}<Perms {s} dir={perms.dir} items={perms.items} close={() => (perms = null)} />{/if}

<style>
  .app { container-type: inline-size; }
  header .field { flex: 1; }
  @container (max-width: 460px) { header .btn span { display: none; } }
  .scroll:focus-visible { outline: none; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 6px 8px; padding: 12px 10px; align-items: start; }
  .cell { display: grid; justify-items: center; gap: 5px; padding: 8px 4px 6px; border-radius: 8px; content-visibility: auto; contain-intrinsic-size: 104px 100px; }
  .cell span { max-width: 100%; padding: 0 4px; border-radius: 4px; text-align: center; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.25; }
  .cell:hover { background: var(--hover); }
  .on { background: var(--sel) !important; color: var(--sel-ink); }
  .on .sub { color: inherit; }
  .fresh { background: color-mix(in srgb, var(--good) 22%, transparent); }
  .note { margin-left: auto; color: var(--good); }
  .dim { opacity: .55; }
  table { table-layout: fixed; }
  .cell small { margin-top: -3px; font-size: 12px; }
  th, td { padding-inline: 8px; }
  th:first-child, td:first-child { padding-left: 14px; }
  td { padding-block: 4px; }
  td.mono { font-size: 12px; }
  .c-size { width: 80px; }
  .c-mode { width: 112px; }
  th.c-owner { width: 112px; }
  th.c-mtime { width: 122px; }
  @container (max-width: 560px) { .c-mtime { display: none; } }
  @container (max-width: 430px) { .c-owner { display: none; } }
  .name { display: flex; align-items: center; gap: 9px; }
  .all { margin: 10px 14px; }
  footer { display: flex; justify-content: space-between; gap: 12px; padding: 5px 14px; border-top: 1px solid var(--line); font-size: 13px; }
  .left, .lag { display: flex; gap: 10px; }
  footer { white-space: nowrap; }
  .left { min-width: 0; overflow: hidden; }
  .note { flex: none; }
  .link { text-decoration: underline; text-underline-offset: 2px; }
  .link:hover { color: var(--ink); }
  .lag { background: var(--sel); color: var(--sel-ink); padding: 0 6px; border-radius: 4px; }
</style>
