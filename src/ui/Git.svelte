<script lang="ts">
  import { untrack } from 'svelte'
  import { diffLines, diffScript, gitScript, parseGit, type Change, type Repo } from '../lib/git'
  import { i18n, t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import type { Session } from '../lib/session.svelte'
  import { join } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  import Reload from './Reload.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  let d = $state.raw<Repo | 'nogit' | 'none' | null>(null)
  let msg = $state('')
  let open = $state.raw<{ c: Change; staged: boolean } | null>(null)
  let diff = $state.raw<string[]>([])
  let n = 0
  const r = $derived(d && typeof d === 'object' ? d : null)
  const names: Record<Change['kind'], string> = { M: 'Değişti', A: 'Eklendi', D: 'Silindi', R: 'Adı değişti', U: 'Çakışma', '?': 'Yeni' }
  const day = $derived(new Intl.DateTimeFormat(i18n.lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))

  $effect(() => {
    s.rev, s.path
    if (active) untrack(load)
  })
  async function load() {
    const me = ++n
    try {
      const o = await ipc.exec(s.pid, gitScript(s.path))
      if (me !== n) return
      d = parseGit(o.stdout)
      const c = open
      if (c) {
        const now = r && (c.staged ? r.staged : r.work).find((x) => x.path === c.c.path)
        now ? show(now, c.staged) : ((open = null), (diff = []))
      }
    } catch (x) {
      ui.fail(x)
      return false
    }
  }
  async function show(c: Change, staged: boolean) {
    open = { c, staged }
    const o = await ipc.exec(s.pid, diffScript(r!.top, c, staged)).catch(() => null)
    if (open?.c === c) diff = diffLines(o?.stdout ?? '')
  }
  const p = (c: Change) => s.rel(join(r!.top, c.path))
  const run = (cmd: string) => s.run(cmd, true).catch((x) => (ui.fail(x), 1))
  const stage = (v: Change[]) => run(`git add -- ${v.map(p).join(' ')}`)
  const unstage = (v: Change[]) => run(r!.log.length ? `git restore --staged -- ${v.flatMap((c) => [c.from ? s.rel(join(r!.top, c.from)) : '', p(c)]).filter(Boolean).join(' ')}` : `git rm --cached -- ${v.map(p).join(' ')}`)
  async function discard(c: Change) {
    if (await ui.confirm(t('{0} son kayıttaki haline dönsün mü?', c.path), t('Bu dosyadaki kaydedilmemiş değişiklikler kaybolur. Bu işlem geri alınamaz.'), t('Değişiklikleri at'))) run(`git restore -- ${p(c)}`)
  }
  async function commit() {
    if (msg.trim() && r?.staged.length && (await run(`git commit -m ${s.q(msg.trim())}`)) === 0) msg = ''
  }
  const push = () => run(r!.upstream || !r!.remotes.length ? 'git push' : `git push -u ${s.q(r!.remotes.includes('origin') ? 'origin' : r!.remotes[0])} ${s.q(r!.branch)}`)
  const detached = $derived(r?.branch === '(detached)')
</script>

{#snippet files(v: Change[], staged: boolean)}
  <ul>{#each v as c (c.path)}
    <li class:on={open?.c.path === c.path && open.staged === staged}>
      <button class="name" onclick={() => show(c, staged)}><i class="k{c.kind === '?' ? 'A' : c.kind}">{t(names[c.kind])}</i><span class="cut" title={c.path}>{c.path}</span></button>
      <button class="ico" aria-label={t('Editörde aç')} disabled={c.kind === 'D'} onclick={() => s.edit(join(r!.top, c.path))}><Icon n="editor" s={15} /></button>
      {#if !staged && c.kind !== '?' && c.kind !== 'U'}<button class="ico" aria-label={t('Değişiklikleri at')} disabled={!s.canRun} onclick={() => discard(c)}><Icon n="undo" s={15} /></button>{/if}
      <button class="ico" aria-label={staged ? t('Kayıttan çıkar') : t('Kayda ekle')} disabled={!s.canRun} onclick={() => (staged ? unstage([c]) : stage([c]))}><Icon n={staged ? 'minus' : 'plus'} s={15} /></button>
    </li>{/each}</ul>
{/snippet}

<div class="app">
  {#if d === 'nogit'}<div class="empty"><h1>{t('Git kurulu değil')}</h1><button class="btn go" onclick={() => ((s.seed = { app: 'apps', text: 'git' }), s.show('apps'))}>{t('Uygulamalarda göster')}</button></div>
  {:else if d === 'none'}<div class="empty"><h1>{t('Bu klasörde Git yok')}</h1><p class="sub">{t('Git, dosyalarının eski hallerini saklar; istediğin kayda dönebilirsin. Projenin klasörüne geç ya da burada başlat.')}</p><button class="btn" disabled={!s.canRun} onclick={() => run('git init')}>{t('Bu klasörde başlat')}</button></div>
  {:else if r}
    <header>
      <label class="branch"><span>{t('Dal')}<Help text={t('Dal, kayıtların ayrı bir koludur. Yeni bir işi ana daldan ayrı yürütmeye yarar.')} /></span>
        <select class="field" value={r.branch} disabled={!s.canRun} onchange={async (e) => { const x = e.currentTarget; await run(`git switch ${s.q(x.value)}`); x.value = r!.branch }}>{#if detached || !r.branches.includes(r.branch)}<option value={r.branch}>{detached ? t('Dalsız') : r.branch}</option>{/if}{#each r.branches as b}<option value={b}>{b}</option>{/each}</select></label>
      <span class="gap"></span>
      {#if r.remotes.length}
        <button class="btn" disabled={!s.canRun || !r.upstream} data-tip={t('Sunucudaki kayıtları alıp birleştirir')} onclick={() => run('git pull')}>{t('Al')}{r.behind ? ` ${r.behind}` : ''}</button>
        <button class="btn" class:go={!!r.ahead} disabled={!s.canRun || detached || !r.log.length} data-tip={t('Kayıtları sunucuya gönderir')} onclick={push}>{t('Gönder')}{r.ahead ? ` ${r.ahead}` : ''}</button>
      {/if}
      <Reload run={load} />
    </header>
    <div class="scroll">
      {#if r.staged.length}
        <div class="head"><h2>{t('Kayda girecekler')}</h2><button class="btn sm" disabled={!s.canRun} onclick={() => unstage(r!.staged)}>{t('Hepsini çıkar')}</button></div>
        {@render files(r.staged, true)}
        <form onsubmit={(e) => (e.preventDefault(), commit())}><input class="field" bind:value={msg} placeholder={t('Ne değişti? Kısaca yaz')} aria-label={t('Kayıt mesajı')} /><button class="btn go" disabled={!msg.trim() || !s.canRun}>{t('Kaydet (commit)')}</button></form>
      {/if}
      <div class="head"><h2>{t('Değişenler')}</h2>{#if r.work.length}<button class="btn sm" disabled={!s.canRun} onclick={() => stage(r!.work)}>{t('Hepsini ekle')}</button>{/if}</div>
      {#if r.work.length}{@render files(r.work, false)}{:else}<p class="sub none">{r.staged.length ? t('Başka değişiklik yok.') : t('Son kayıttan beri değişiklik yok.')}</p>{/if}
      {#if open}
        <div class="head"><h2 class="cut">{open.c.path}</h2><button class="ico" aria-label={t('Kapat')} onclick={() => (open = null)}><Icon n="x" s={13} /></button></div>
        {#if diff.length}<pre>{#each diff as l}<span class:add={l[0] === '+'} class:del={l[0] === '-'} class:at={l.startsWith('@@')}>{l || ' '}</span>{/each}</pre>{:else}<p class="sub none">{t('Gösterilecek satır farkı yok.')}</p>{/if}
      {/if}
      {#if r.log.length}
        <h2 class="log">{t('Son kayıtlar')}</h2>
        <table><tbody>{#each r.log as x (x.id)}<tr><td class="msg cut" title={x.text}>{x.text}</td><td class="sub who cut">{x.who}</td><td class="sub when">{day.format(x.at * 1000)}</td><td class="id"><code>{x.id}</code></td></tr>{/each}</tbody></table>
      {/if}
    </div>
  {/if}
</div>

<style>
  .branch { display: flex; align-items: center; gap: 8px; }
  .branch select { max-width: 220px; }
  .gap { flex: 1; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 40px; padding: 8px 14px 2px; }
  .sm { height: 26px; padding: 0 9px; font-size: 13px; }
  .log { padding: 16px 14px 5px; }
  .none { padding: 2px 14px 8px; }
  ul { margin: 0; padding: 2px 8px; list-style: none; }
  li { display: flex; align-items: center; border-radius: 6px; padding-right: 4px; }
  li:hover { background: var(--hover); }
  li.on { background: var(--sel); color: var(--sel-ink); }
  .name { display: flex; gap: 10px; align-items: baseline; flex: 1; padding: 5px 6px; }
  .name i { flex: none; width: 78px; font-style: normal; font-size: 13px; color: var(--ink-2); }
  .on .name i { color: inherit !important; }
  .name .kA { color: var(--good); } .name .kD, .name .kU { color: var(--bad); }
  form { display: flex; gap: 8px; padding: 6px 14px 8px; }
  form .field { flex: 1; }
  pre { margin: 4px 14px; padding: 8px 0; border: 1px solid var(--line); border-radius: 7px; overflow: auto; max-height: 420px; font: 12px/1.5 var(--mono); user-select: text; -webkit-user-select: text; }
  pre span { display: block; width: max-content; min-width: 100%; padding: 0 12px; white-space: pre; }
  .add { background: color-mix(in oklab, var(--good) 16%, transparent); }
  .del { background: color-mix(in oklab, var(--bad) 15%, transparent); }
  .at { color: var(--ink-2); }
  table { table-layout: fixed; }
  .who { width: 130px; } .when { width: 160px; } .id { width: 92px; }
</style>
