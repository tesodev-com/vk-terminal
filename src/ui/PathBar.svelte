<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { tick } from 'svelte'
  import type { Session, View } from '../lib/session.svelte'
  import { fold, join, parent, resolve } from '../lib/shell'
  import { mac } from '../lib/term'
  import Icon from './Icon.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()

  let editing = $state(false)
  let text = $state('')
  let hints = $state<string[]>([])
  let pick = $state(-1)
  let input = $state<HTMLInputElement>()
  let menu = $state<HTMLElement>()
  $effect(() => {
    if (pick >= 0) menu?.children[pick]?.scrollIntoView({ block: 'nearest' })
  })
  let n = 0
  let width = $state(1200)

  const crumbs = $derived.by(() => {
    const home = !!s.home && (s.path === s.home || s.path.startsWith(s.home + '/'))
    const root = home ? s.home : '/'
    const rest = s.path.slice(home ? s.home.length : 0).split('/').filter(Boolean)
    let at = root
    const all = [{ name: home ? t('Ev') : '/', path: root }, ...rest.map((name) => ({ name, path: (at = join(at, name)) }))]
    const keep = width > 1050 ? 6 : 3
    // Derin yollarda ortası kısalır; "…" gizlenen son klasöre gider
    return all.length > keep ? [all[0], { name: '…', path: all[all.length - keep + 1].path }, ...all.slice(2 - keep)] : all
  })
  const views: [View, string][] = [['desk', 'Yalnız arayüz'], ['split', 'Yan yana'], ['term', 'Yalnız terminal']]

  async function edit() {
    if (!s.path) return
    editing = true
    text = s.path === '/' ? '/' : s.path + '/'
    suggest()
    await tick()
    input?.focus()
    input?.setSelectionRange(text.length, text.length)
  }
  async function suggest() {
    const me = ++n
    pick = -1
    const cut = text.lastIndexOf('/') + 1
    const [dir, stem] = [text.slice(0, cut), fold(text.slice(cut))]
    const list = await s.list(resolve(dir || '.', s.path, s.home)).catch(() => [])
    if (me !== n) return
    hints = list.filter((x) => x.dir && fold(x.name).startsWith(stem) && (stem || !x.name.startsWith('.')))
      .map((x) => dir + x.name).sort((a, b) => a.localeCompare(b, 'tr')).slice(0, 500)
  }
  async function submit(v = text) {
    editing = false
    const to = resolve(v, s.path, s.home)
    await s.openPath(to)
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') editing = false
    else if (e.key === 'ArrowDown') pick = Math.min(hints.length - 1, pick + 1), e.preventDefault()
    else if (e.key === 'ArrowUp') pick = Math.max(-1, pick - 1), e.preventDefault()
    else if (e.key === 'Tab') {
      e.preventDefault()
      const h = hints[Math.max(0, pick)]
      if (h) (text = h + '/'), suggest()
    } else if (e.key === 'Enter') submit(pick >= 0 ? hints[pick] : text)
  }
</script>

<svelte:window onvk-path={() => active && edit()} />
<header bind:clientWidth={width} class:narrow={width < 1000} class:admin={s.admin} class:remote={s.remote}>
  <button class="ico" aria-label={t('Geri')} disabled={!s.back.length} onclick={() => s.goBack()}><Icon n="back" /></button>
  <button class="ico" aria-label={t('İleri')} disabled={!s.fwd.length} onclick={() => s.goFwd()}><Icon n="fwd" /></button>
  <button class="ico" aria-label={t('Üst klasör')} disabled={!s.path || s.path === '/'} onclick={() => s.go(parent(s.path))}><Icon n="up" /></button>
  <div class="path" class:editing>
    {#if editing}
      <input class="mono" bind:this={input} bind:value={text} oninput={suggest} onkeydown={key} onblur={() => (editing = false)} aria-label={t('Klasör yolu')} spellcheck="false" autocapitalize="off" autocomplete="off" />
      {#if hints.length}
        <ul bind:this={menu}>{#each hints as h, i}<li class:pick={i === pick} onpointerdown={(e) => e.preventDefault()} onclick={() => submit(h)} role="option" tabindex="-1" onkeydown={() => {}} aria-selected={i === pick} class="mono cut">{h}</li>{/each}</ul>
      {/if}
    {:else}
      {#if s.remote}<span class="host"><Icon n="remote" s={14} />{s.remote.host}{#if s.system}<small>{s.system}</small>{/if}</span>{/if}
      <div class="crumbs">
        {#each crumbs as c, i (c.path)}
          {#if i > (crumbs[0].path === '/' ? 1 : 0)}<i>/</i>{/if}<button class="cut" data-drop="dir" data-key={s.key} data-path={c.path} onclick={() => s.go(c.path)}>{c.name}</button>
        {/each}
      </div>
      <button class="rest" aria-label={t('Yol yaz')} data-tip={t('Yol yaz')} data-kbd={mac ? '⌘L' : 'Ctrl+Shift+L'} onclick={edit}></button>
    {/if}
  </div>
  <div class="status">
    {#if s.ask && !s.ask.open}<button class="btn sm ask" onclick={() => (s.ask!.open = true)}>{s.ask.kind === 'secret' ? t('Terminal parolanı bekliyor') : t('Terminal yanıtını bekliyor')}</button>{/if}
    {#if s.last && s.state !== 'closed'}
      <span class="mark" class:run={s.state === 'running'} class:bad={s.state !== 'running' && !!s.last.code}></span>
      <code class="cut" title={s.last.cmd}>{s.last.cmd}</code>
      {#if s.state !== 'running' && s.last.denied}<button class="btn sm" onclick={() => s.retryAsAdmin()}>{t('Yönetici olarak yinele')}</button>
      {:else if s.state !== 'running' && s.last.code}<span class="code">{t('hata {0}', s.last.code)}</span>{/if}
    {/if}
    {#if s.state === 'running'}<button class="btn sm stop" class:force={s.stubborn} data-kbd={s.stubborn ? 'Ctrl+\\' : 'Ctrl+C'} data-tip={s.stubborn ? t('Komut durma isteğine uymadı. Kaydedilmemiş işi kaybolabilir.') : t('Terminalde çalışan komutu durdurur')} onclick={() => s.stop()}><Icon n="stop" s={13} />{s.stubborn ? t('Zorla durdur') : t('Durdur')}</button>{/if}
  </div>
  <button class="btn sm key" class:on={s.admin} aria-pressed={s.admin} data-tip={s.admin ? t('Yetkiyi hemen bırakır (sudo -k).') : t('Dosya işlemlerini sudo ile çalıştırır. Parolayı terminal sorar.')} disabled={!s.admin && !s.canRun} onclick={() => s.setAdmin(!s.admin)}>
    <Icon n={s.admin ? 'unlock' : 'lock'} s={15} />{s.admin ? t('Yönetici modundan çık') : t('Yönetici')}
  </button>
  <div class="views" role="group" aria-label={t('Görünüm')}>
    {#each views as [v, name], i}<button class="ico" class:on={s.view === v} aria-label={t(name)} data-kbd={mac ? `⌘${i + 1}` : `Ctrl+Shift+${i + 1}`} aria-pressed={s.view === v} onclick={() => (s.view = v)}><Icon n={v} /></button>{/each}
  </div>
</header>

<style>
  header { display: flex; align-items: center; gap: 2px; height: 44px; padding: 0 8px; background: var(--bar); flex: none; position: relative; z-index: 10; }
  header.admin { background: var(--bad-bg); box-shadow: inset 0 -2px var(--bad); }
  .path { flex: 1 1 320px; display: flex; align-items: center; height: 32px; margin: 0 6px; padding: 0 4px; border-radius: 6px; background: var(--desk); position: relative; }
  .path.editing { outline: 2px solid var(--act); }
  .path input { flex: 1; height: 100%; border: 0; background: none; padding: 0 6px; user-select: text; -webkit-user-select: text; }
  .path input:focus-visible { outline: none; }
  .crumbs { display: flex; align-items: center; overflow: hidden; justify-content: flex-end; }
  .crumbs button { padding: 3px 6px; border-radius: 4px; flex: 0 1 auto; }
  .crumbs button:last-child { font-weight: 600; flex-shrink: 0; max-width: 240px; }
  .crumbs button:hover { background: var(--hover); }
  .crumbs i { color: var(--ink-2); opacity: .6; font-style: normal; }
  .rest { flex: 1; height: 100%; min-width: 28px; cursor: text; }
  .host small { font-size: inherit; font-weight: 400; }
  .narrow .host small { display: none; }
  .host { display: flex; align-items: center; gap: 5px; padding: 2px 8px; margin-right: 4px; border-radius: 4px; background: var(--remote); color: var(--desk); font-weight: 600; white-space: nowrap; flex: none; }
  ul { max-height: min(420px, 60vh); overflow-y: auto; overscroll-behavior: contain; position: absolute; top: 36px; left: 0; right: 0; margin: 0; padding: 4px; list-style: none; border-radius: 8px; background: var(--pop); box-shadow: 0 8px 28px #0005; }
  li { padding: 6px 8px; border-radius: 5px; }
  li:hover { background: var(--hover); }
  li.pick { background: var(--sel); color: var(--sel-ink); }
  .status { flex: 0 1 300px; display: flex; align-items: center; gap: 7px; justify-content: flex-end; padding: 0 6px; color: var(--ink-2); }
  .mark { width: 8px; height: 8px; border-radius: 2px; background: var(--good); flex: none; }
  .mark.run { background: var(--mark); }
  .mark.bad { background: var(--bad); }
  .code { color: var(--bad); white-space: nowrap; }
  .btn.sm { height: 28px; padding: 0 9px; flex: none; }
  .stop { display: flex; align-items: center; gap: 5px; color: var(--ink); border-color: var(--bad); }
  .stop.force { background: var(--bad); color: var(--desk); }
  .key { background: none; border-color: transparent; }
  .key.on { background: var(--bad) !important; color: var(--desk); font-weight: 600; }
  .narrow .status code, .narrow .status .code { display: none; }
  .narrow .status { flex: 0 0 auto; }
  .narrow .path { flex-basis: 160px; }
  .ask { background: var(--sel); border-color: var(--mark-2); color: var(--sel-ink); }
  .views { display: flex; flex: none; margin-left: 4px; }
</style>
