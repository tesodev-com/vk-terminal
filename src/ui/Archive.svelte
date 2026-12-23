<script lang="ts">
  import { onMount } from 'svelte'
  import { extractCommand, kindOf, listCommand, MAX_LIST, parseItems, parseTools, reader, roots, stem, toolsScript, under, type Item, type Row, type Tools } from '../lib/archive'
  import { size, t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import type { Session } from '../lib/session.svelte'
  import { base, fold, freeName, join, parent, posix } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import FileIcon from './FileIcon.svelte'
  import Icon from './Icon.svelte'
  import Need from './Need.svelte'
  let { s, path: given, taken, close }: { s: Session; path: string; taken: string[]; close: () => void } = $props()
  // Pencere kapanınca prop boşalır; iş ondan sonra da sürer
  // svelte-ignore state_referenced_locally
  const path = given
  const [name, dir, one] = [base(path), parent(path), kindOf(path) === 'one']
  // svelte-ignore state_referenced_locally
  const folder = freeName(stem(name), new Set(taken), '')
  let have = $state.raw<Tools>(new Set())
  let tool = $state('')
  let need = $state('')
  let items = $state.raw<Item[] | null>(null)
  let error = $state('')
  let at = $state('')
  let find = $state('')
  let picks = $state.raw<Row[]>([])
  let into = $state(false)
  let card = $state<HTMLElement>()
  const rows = $derived(items ? (find.trim() ? items.filter((x) => !x.dir && fold(x.path.normalize('NFC')).includes(fold(find.trim()))).slice(0, 500).map((x) => ({ name: x.path, path: x.path.replace(/^(\.?\/)+/, ''), dir: false, size: x.size, count: 1 })) : under(items, at)) : [])
  const total = $derived(items?.reduce((a, x) => a + x.size, 0) ?? 0)
  const crumbs = $derived(at ? at.split('/') : [])

  async function load() {
    need = error = ''
    try {
      have = parseTools((await ipc.exec(s.pid, toolsScript)).stdout)
      const r = reader(name, have)
      if ('need' in r) return void (need = r.need)
      tool = r.tool
      if (one) return
      const o = await ipc.exec(s.pid, listCommand(tool, path))
      const v = parseItems(tool, o.stdout)
      if (!v.length && o.stderr.trim()) {
        error = /pass(phrase|word)|encrypted/i.test(o.stderr) ? t('Dosya adları da şifreli. Açınca parola sorulur, içindekiler o zaman görünür.') : o.stderr.trim().split('\n')[0]
        into = true
        return
      }
      items = v
      into = roots(v).length > 1
    } catch (x) {
      ui.fail(x)
      close()
    }
  }
  onMount(() => (load(), card?.focus()))
  const toggle = (r: Row) => (picks = picks.some((x) => x.path === r.path) ? picks.filter((x) => x.path !== r.path) : [...picks, r])

  async function open() {
    const chosen = picks
    let over = false
    if (one || !into) {
      const tops = one ? [stem(name)] : chosen.length ? [...new Set(chosen.map((x) => x.path.split('/')[0]))] : roots(items ?? [])
      const clash = tops.filter((x) => taken.some((y) => y.normalize('NFC') === x.normalize('NFC')))
      if (clash.length && !(await ui.confirm(clash.length > 1 ? t('{0} öğe hedefte zaten var', clash.length) : t('"{0}" hedefte zaten var', clash[0]), t('Devam edersen aynı adlı dosyaların üzerine yazılır.'), t('Üzerine yaz')))) return
      over = clash.length > 0
    }
    close()
    const to = into && !one ? join(dir, folder) : dir
    if (to !== dir && !(await s.op((p) => `mkdir -p ${p(to)}`))) return
    if (await s.op((p) => extractCommand(tool, p(path), p(to), have, items ?? [], chosen, s.canRun ? s.q : posix, over))) ui.toast(t('Arşiv açıldı.'))
  }
</script>

<div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form class="card" role="dialog" aria-modal="true" aria-label={name} tabindex="-1" bind:this={card} onkeydown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())} onsubmit={(e) => (e.preventDefault(), tool && open())}>
    <header><Icon n="archive" s={22} /><h1 class="cut" title={name}>{name}</h1>{#if items}<span class="sub">{t('{0} öğe', items.filter((x) => !x.dir).length)}, {size(total)}</span>{/if}</header>
    {#if need}<Need {s} tool={need} done={load} />
    {:else if one}<p class="sub">{t('İçinde tek bir dosya var. Açınca yanına konur, sıkıştırılmış hali de durur.')}</p>
    {:else if error}<p>{error}</p>
    {:else if items}
      <div class="bar">
        <div class="crumbs"><button type="button" onclick={() => (at = '')}>{name}</button>{#each crumbs as c, i}<span class="sub">/</span><button type="button" onclick={() => (at = crumbs.slice(0, i + 1).join('/'))}>{c.normalize('NFC')}</button>{/each}</div>
        <input class="field" placeholder={t('Arşivde ara')} aria-label={t('Arşivde ara')} bind:value={find} spellcheck="false" />
      </div>
      <ul>
        {#each rows as r (r.path)}
          <li><input type="checkbox" aria-label={r.name} checked={picks.some((x) => x.path === r.path)} onchange={() => toggle(r)} />
            <button type="button" class="row" onclick={() => (r.dir ? ((at = r.path), (find = '')) : toggle(r))}><FileIcon f={{ name: r.name, dir: r.dir } as any} /><span class="cut">{r.name.normalize('NFC')}</span><span class="sub">{size(r.size)}</span></button></li>
        {:else}<li class="sub none">{t('Eşleşen öğe yok')}</li>{/each}
      </ul>
      {#if items.length >= MAX_LIST}<p class="sub">{t('Arşiv çok büyük; ilk {0} öğe gösteriliyor. Açınca hepsi çıkar.', MAX_LIST)}</p>{/if}
    {:else}<p class="sub">{t('Arşiv okunuyor')}</p>{/if}
    <footer>
      {#if !one && tool}<label><span>{t('Nereye')}</span><select class="field" value={into ? 'new' : 'here'} onchange={(e) => (into = e.currentTarget.value === 'new')}><option value="here">{t('Bu klasöre')}</option><option value="new">{t('Yeni klasöre: {0}', folder)}</option></select></label>{/if}
      <span class="gap"></span>
      <button type="button" class="btn" onclick={close}>{t('Vazgeç')}</button><button class="btn go" disabled={!tool || (!one && !items && !error)}>{picks.length ? t('Seçilen {0} öğeyi aç', picks.length) : t('Hepsini aç')}</button>
    </footer>
  </form>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: #08140f80; }
  .card { display: flex; flex-direction: column; gap: 12px; width: min(620px, 92vw); max-height: 86vh; padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; }
  .card:focus-visible { outline: none; }
  header { display: flex; align-items: center; gap: 9px; }
  header h1 { flex: 1; min-width: 0; }
  .bar { display: flex; align-items: center; gap: 10px; }
  .bar .field { width: 170px; }
  .crumbs { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 3px; }
  .crumbs button { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .crumbs button:hover { text-decoration: underline; }
  .crumbs button:last-child { font-weight: 600; }
  ul { flex: 1; min-height: 120px; margin: 0 -8px; padding: 0; overflow: auto; list-style: none; border-block: 1px solid var(--line); }
  li { display: flex; align-items: center; gap: 9px; padding: 0 8px; border-radius: 6px; content-visibility: auto; contain-intrinsic-size: 100px 34px; }
  li:hover { background: var(--hover); }
  .row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 9px; padding: 7px 0; text-align: left; }
  .row .cut { flex: 1; }
  .none { padding: 14px 8px; }
  input[type='checkbox'] { width: 16px; height: 16px; margin: 0; accent-color: var(--act); flex: none; }
  footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  footer label { display: flex; align-items: center; gap: 8px; min-width: 0; }
  footer select { max-width: 230px; }
  .gap { flex: 1; }
</style>
