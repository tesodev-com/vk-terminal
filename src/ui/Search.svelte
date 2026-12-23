<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { build, flags, grepCommand, grepScript, marks, parseHits, pieces, repeats, toJs, type Find, type Hit, type Piece } from '../lib/search'
  import type { Session } from '../lib/session.svelte'
  import { join, resolve } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  let { s }: { s: Session } = $props()
  type Where = 'files' | 'term' | 'cmd' | 'out'
  /** Terminaldeki bir komut işaretinden gelen çıktı */
  let input = $state<HTMLInputElement>()
  let given = $state.raw<{ cmd: string; text: string } | null>(null)
  let where = $state<Where>('files')
  let f = $state<Find>({ text: '', regex: false, anyCase: true, word: false })
  let dir = $state('')
  let only = $state('')
  let skip = $state(true)
  let cmd = $state('')
  let hits = $state.raw<Hit[] | null>(null)
  /** Sonuçların ait olduğu arama; kutu değişse de vurgular tutarlı kalsın */
  let done = $state.raw<{ find: Find; dir: string } | null>(null)
  let busy = $state(false)
  let building = $state(false)
  let list = $state<Piece[]>([{ kind: 'text', value: '', times: 'one', n: 2 }])
  let sample = $state('2026-01-31 14:05 ERROR 10.0.0.5 ali@ornek.com')
  let n = 0

  const folder = $derived(resolve(dir || '.', s.path, s.home))
  const re = $derived(toJs(f))
  const shown = $derived(done ? toJs(done.find) : null)
  const trial = $derived(marks(sample, toJs({ ...f, text: build(list), regex: true })))
  const command = $derived(where === 'files' ? grepCommand(f, dir ? s.rel(folder) : '.', only, skip, s.q) : `${cmd.trim() || '…'} 2>&1 | grep -n${flags(f)} -e ${s.q(f.text)}`)
  const groups = $derived.by(() => {
    const m = new Map<string, Hit[]>()
    for (const h of (hits ?? []).slice(0, 2000)) m.get(h.file)?.push(h) ?? m.set(h.file, [h])
    return [...m]
  })
  $effect(() => {
    if (building) f.text = build(list), (f.regex = true)
  })

  $effect(() => s.takeSeed('search', (v, out) => {
    building = false
    given = out ?? null
    where = out ? 'out' : 'files'
    hits = done = null
    dir = ''
    f = { text: v, regex: false, anyCase: true, word: false }
    if (v) go()
    // Menü kapanırken odağı geri verir; ondan sonra al
    else setTimeout(() => input?.focus(), 60)
  }))

  async function go() {
    if (!f.text) return
    if (f.regex && !re) return ui.toast('Desen geçerli değil. Parantez ve köşeli parantezleri kontrol et.', true)
    const me = ++n
    const find = { ...f }
    busy = true
    hits = null
    done = { find, dir: folder }
    try {
      let v: Hit[]
      if (where === 'files') v = parseHits((await ipc.exec(s.pid, grepScript(find, folder, only, skip))).stdout)
      else if (where === 'out') v = given!.text.split('\n').flatMap((text, i) => ((re!.lastIndex = 0), re!.test(text) ? [{ file: '', line: i + 1, text }] : []))
      else if (where === 'term') v = s.term.lines().filter((l) => (re!.lastIndex = 0, re!.test(l.text))).map((l) => ({ file: '', line: l.row, text: l.text }))
      else {
        if (!cmd.trim()) return
        await s.run(command, true)
        v = s.output.split('\n').flatMap((l) => { const m = /^(\d+):(.*)$/.exec(l); return m ? [{ file: '', line: +m[1], text: m[2] }] : [] })
      }
      if (me === n) hits = v
    } catch (x) {
      ui.fail(x)
    } finally {
      if (me === n) busy = false
    }
  }
  function open(h: Hit) {
    if (where === 'files') return s.edit(join(done!.dir, h.file), h.line)
    if (where === 'term') {
      if (s.view === 'desk') s.view = 'split'
      s.term.x.scrollToLine(Math.max(0, h.line - 3))
      s.term.x.selectLines(h.line, h.line)
    }
  }
  const pick = (w: Where) => ((where = w), (hits = done = null))
</script>

<div class="app">
  <form onsubmit={(e) => (e.preventDefault(), go())}>
    <div class="tabs" role="radiogroup" aria-label={t('Nerede aransın?')}>
      {#each [...(given ? [['out', t('{0} çıktısında', given.cmd.length > 28 ? given.cmd.slice(0, 27) + '…' : given.cmd)]] : []), ['files', t('Dosyalarda')], ['term', t('Terminaldeki yazılarda')], ['cmd', t('Komutun çıktısında')]] as [k, name]}<button type="button" role="radio" aria-checked={where === k} class={{ on: where === k }} onclick={() => pick(k as Where)}>{name}</button>{/each}
    </div>
    {#if where === 'cmd'}<input class="field mono" bind:value={cmd} placeholder={t('Komut, örneğin: docker ps -a')} spellcheck="false" autocapitalize="off" />{/if}
    <div class="line"><input bind:this={input} class="field big" class:bad={f.regex && !!f.text && !re} bind:value={f.text} readonly={building} placeholder={t('Aranacak metin')} spellcheck="false" autocapitalize="off" /><button class="btn go" disabled={!f.text || busy || (where === 'cmd' && (!cmd.trim() || !s.canRun))}>{busy ? t('Aranıyor') : t('Ara')}</button></div>
    <div class="opts">
      <label><input type="checkbox" bind:checked={f.anyCase} />{t('Büyük/küçük harf fark etmesin')}</label>
      <label><input type="checkbox" bind:checked={f.word} />{t('Tam kelime')}</label>
      <label><input type="checkbox" bind:checked={f.regex} disabled={building} /><span>{t('Desen (regex)')}<Help text={t('Tek bir metin yerine bir kalıp aramanı sağlar. Örneğin [0-9]+ bütün sayıları bulur. Yazımını bilmiyorsan desen oluşturucuyu kullan.')} /></span></label>
      <button type="button" class="link" aria-expanded={building} onclick={() => (building = !building)}>{building ? t('Oluşturucuyu kapat') : t('Desen oluştur')}</button>
    </div>
    {#if building}
      <div class="builder">
        {#each list as p, i (p)}
          <div class="piece">
            <span class="sub">{i ? t('sonra') : t('önce')}</span>
            <select class="field" bind:value={p.kind} aria-label={t('Parça')}>{#each pieces as [k, name]}<option value={k}>{t(name)}</option>{/each}</select>
            {#if p.kind === 'text' || p.kind === 'oneof'}<input class="field" bind:value={p.value} placeholder={p.kind === 'text' ? t('metin') : t('elma, armut')} spellcheck="false" autocapitalize="off" />{/if}
            {#if repeats(p.kind)}<select class="field" bind:value={p.times} aria-label={t('Kaç kez')}><option value="one">{t('bir kez')}</option><option value="many">{t('bir ya da daha çok')}</option><option value="opt">{t('olabilir de olmayabilir de')}</option><option value="exact">{t('tam şu kadar')}</option></select>{#if p.times === 'exact'}<input class="field num" type="number" min="1" max="999" bind:value={p.n} />{/if}{/if}
            <button type="button" class="ico" aria-label={t('Parçayı sil')} disabled={list.length === 1} onclick={() => list.splice(i, 1)}><Icon n="x" s={13} /></button>
          </div>
        {/each}
        <button type="button" class="btn" onclick={() => list.push({ kind: 'digit', value: '', times: 'many', n: 2 })}><Icon n="plus" s={14} />{t('Parça ekle')}</button>
        <label class="try">{t('Örnek metinde dene')}<input class="field mono" bind:value={sample} spellcheck="false" /></label>
        <p class="mono result">{#each trial as [x, hit]}{#if hit}<mark>{x}</mark>{:else}{x}{/if}{/each}</p>
      </div>
    {/if}
    {#if where === 'files'}
      <div class="line"><label class="in">{t('Klasör')}<input class="field" bind:value={dir} placeholder={s.path} spellcheck="false" autocapitalize="off" /></label><label class="in">{t('Yalnız şu türler')}<input class="field" bind:value={only} placeholder="log, conf, *.ts" spellcheck="false" autocapitalize="off" /></label></div>
      <label class="opts"><input type="checkbox" bind:checked={skip} />{t('.git ve node_modules klasörlerini atla')}</label>
    {/if}
    {#if (where === 'files' || where === 'cmd') && f.text}<div class="cmd"><code>{command}</code>{#if where === 'files'}<button type="button" class="link" disabled={!s.canRun} onclick={() => s.run(command, true).catch(ui.fail)}>{t('Terminalde çalıştır')}</button>{/if}</div>{/if}
  </form>
  <div class="scroll">
    {#if hits}
      <p class="sum">{hits.length > 2000 ? t('İlk 2000 satır gösteriliyor. Aramayı daraltabilirsin.') : hits.length ? (where === 'files' ? t('{0} satır, {1} dosya', hits.length, groups.length) : t('{0} satır', hits.length)) : t('Eşleşme yok')}</p>
      {#each groups as [file, xs] (file)}
        {#if file}<h3 class="cut">{file} <span class="sub">{xs.length}</span></h3>{/if}
        {#each xs as h}<button class="hit" disabled={where === 'cmd' || where === 'out'} onclick={() => open(h)}><span class="sub">{where === 'term' ? '' : h.line}</span><code>{#each marks(h.text, shown) as [x, hit]}{#if hit}<mark>{x}</mark>{:else}{x}{/if}{/each}</code></button>{/each}
      {/each}
    {/if}
  </div>
</div>

<style>
  form { display: grid; gap: 9px; padding: 12px 14px; border-bottom: 1px solid var(--line); max-height: 75%; overflow: auto; flex: none; }
  .tabs { display: flex; flex-wrap: wrap; gap: 4px; }
  .tabs button { padding: 5px 11px; border-radius: 6px; color: var(--ink-2); }
  .tabs button:hover { background: var(--hover); }
  .tabs .on { background: var(--sel); color: var(--sel-ink); font-weight: 600; }
  .line { display: flex; gap: 8px; }
  .big { flex: 1; height: 38px; font: 14px var(--mono); }
  .line .btn { height: 38px; padding: 0 20px; }
  .bad { border-color: var(--bad); }
  .opts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
  .opts label, label.opts { display: flex; align-items: center; gap: 5px; }
  .in, .try { flex: 1; display: grid; gap: 3px; font-size: 13px; color: var(--ink-2); }
  .link { text-decoration: underline; text-underline-offset: 2px; }
  .builder { display: grid; gap: 7px; justify-items: start; padding: 11px; border-radius: 8px; background: var(--hover); }
  .piece { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .piece .sub { width: 44px; font-size: 13px; }
  .piece input:not(.num) { width: 150px; }
  .num { width: 66px; }
  .try, .result { width: 100%; }
  .result { padding: 7px 10px; border-radius: 6px; background: var(--desk); overflow-wrap: anywhere; white-space: pre-wrap; }
  .cmd { display: flex; align-items: center; gap: 12px; padding: 8px 11px; border-radius: 7px; background: var(--frame); color: var(--on-frame); }
  .cmd code { flex: 1; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .cmd .link { flex: none; font-size: 13px; }
  .sum { padding: 9px 14px 3px; color: var(--ink-2); font-size: 13px; }
  h3 { padding: 9px 14px 3px; font-size: 13px; }
  .hit { display: grid; grid-template-columns: 46px 1fr; gap: 10px; width: 100%; padding: 2px 14px; content-visibility: auto; contain-intrinsic-size: auto 20px; }
  .hit:hover:not(:disabled) { background: var(--hover); }
  .hit .sub { text-align: right; font: 12px/1.5 var(--mono); }
  .hit code { overflow-wrap: anywhere; white-space: pre-wrap; line-height: 1.5; }
  mark { background: var(--mark); color: #1a1405; border-radius: 2px; }
</style>
