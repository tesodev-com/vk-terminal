<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { recipes, type Recipe } from '../lib/recipes'
  import { pinIt, type Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  import { fold } from '../lib/shell'
  import { i18n } from '../lib/i18n.svelte'
  let { s }: { s: Session } = $props()
  let find = $state('')
  const on = $derived<Recipe>(recipes.find((r) => r.id === s.recipe) ?? recipes[0])
  $effect(() => s.takeSeed('commands', (id) => ((s.recipe = id), (find = ''))))
  let v = $state<Record<string, string>>({})
  const list = $derived(recipes.filter((r) => fold(`${t(r.title)} ${t(r.about)} ${t(r.group)}`).includes(fold(find))))
  const groups = $derived([...new Set(list.map((r) => r.group))])
  const vals = $derived(Object.fromEntries(on.fields.map((f) => [f.id, v[on.id + f.id] ?? f.value ?? f.choices?.[0][0] ?? ''])))
  const ready = $derived(on.fields.every((f) => f.choices || vals[f.id].trim()))
  const cmd = $derived(on.build(Object.fromEntries(on.fields.map((f) => [f.id, vals[f.id] || (f.choices ? '' : t(f.label).toLocaleUpperCase(i18n.lang).replace(/\s+/g, '_'))])), s.q))
  async function run() {
    if (!ready || (on.careful && !(await ui.confirm(t(on.title), `${t(on.careful)}\n${cmd}`, t('Çalıştır'))))) return
    s.run(cmd, true).catch(ui.fail)
  }
</script>

<div class="app two">
  <div class="list">
    <input class="field" placeholder={t('Ne yapmak istiyorsun?')} bind:value={find} aria-label={t('Ne yapmak istiyorsun?')} />
    {#each groups as g}
      <h2>{t(g)}</h2>
      {#each list.filter((r) => r.group === g) as r}<button class:on={r === on} onclick={() => (s.recipe = r.id)}>{t(r.title)}</button>{/each}
    {/each}
    {#if !list.length}<p class="sub">{t('Eşleşen komut yok. Terminale doğrudan yazabilirsin.')}</p>{/if}
  </div>
  <form onsubmit={(e) => (e.preventDefault(), run())}>
    <h1>{t(on.title)}</h1>
    <p class="sub">{t(on.about)}</p>
    {#each on.fields as f (on.id + f.id)}
      <label>{t(f.label)}
        {#if f.choices}<select class="field" value={vals[f.id]} onchange={(e) => (v[on.id + f.id] = e.currentTarget.value)}>{#each f.choices as [k, name]}<option value={k}>{t(name)}</option>{/each}</select>
        {:else}<input class="field" value={vals[f.id]} placeholder={f.hint} oninput={(e) => (v[on.id + f.id] = e.currentTarget.value)} spellcheck="false" autocapitalize="off" />{/if}
      </label>
    {/each}
    <div class="cmd"><code>{cmd}</code></div>
    <button class="btn go" disabled={!ready || !s.canRun}>{s.canRun ? t('Terminalde çalıştır') : t('Terminal meşgul')}</button>
    <span class="more"><button type="button" class="btn" disabled={!ready} onclick={() => pinIt(cmd)}>{t('Düğme yap…')}</button><button type="button" class="btn" onclick={() => (ui.explain = cmd)}>{t('Ne yaptığını açıkla')}</button></span>
  </form>
</div>

<style>
  .two { flex-direction: row; }
  .list { display: flex; flex-direction: column; width: 42%; max-width: 270px; padding: 12px 10px; overflow: auto; border-right: 1px solid var(--line); }
  .list .field { margin: 0 2px 4px; flex: none; }
  .list h2 { padding: 12px 8px 3px; font-size: 13px; color: var(--ink-2); }
  .list button { padding: 6px 8px; border-radius: 6px; }
  .list button:hover { background: var(--hover); }
  .list button.on { background: var(--sel); color: var(--sel-ink); }
  form { flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 20px; overflow: auto; }
  label { display: grid; gap: 4px; width: 100%; max-width: 420px; }
  .cmd { width: 100%; padding: 12px 14px; border-radius: 8px; background: var(--frame); color: var(--on-frame); user-select: text; -webkit-user-select: text; }
  .more { display: flex; gap: 8px; }
  code { overflow-wrap: anywhere; font-size: 13px; }
</style>
