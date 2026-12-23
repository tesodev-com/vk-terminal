<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import Help from './Help.svelte'
  import { ipc } from '../lib/ipc'
  import type { Entry } from '../lib/probe'
  import { fromOctal, octal, parsePerms, permCommands, permsScript, validName, type Bit, type Perms } from '../lib/perms'
  import type { Session } from '../lib/session.svelte'
  import { join } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  let { s, dir, items, close }: { s: Session; dir: string; items: Entry[]; close: () => void } = $props()
  const paths = untrack(() => items.map((x) => join(dir, x.name)))
  const dirs = $derived(items.some((x) => x.dir))
  const files = $derived(items.some((x) => !x.dir))
  let p = $state.raw<Perms | null>(null)
  let bits = $state<Bit[]>([])
  let owner = $state('')
  let group = $state('')
  let deep = $state(false)
  let card = $state<HTMLElement>()
  const tips = {
    who: ['Dosyanın ait olduğu kullanıcı. İzinleri yalnız sahibi ya da yönetici değiştirebilir.', 'Dosyayı birlikte kullanan kullanıcılar topluluğu. Bu gruptaki herkes Grup satırındaki izinleri alır.', 'Sahibi olmayan ve grupta bulunmayan, bu makinedeki bütün diğer kullanıcılar ve programlar.'],
    what: ['Dosyanın içeriğini görebilir. Klasörde içindekilerin adlarını listeleyebilir.', 'Dosyayı değiştirebilir. Klasörde içine öğe ekleyebilir, silebilir, ad değiştirebilir.', 'Dosyayı program ya da betik olarak başlatabilir. Klasörde içine girebilir.'],
  }
  const who = $derived([t('Sahip'), t('Grup'), t('Diğerleri')])
  const what = $derived([t('Okuma'), t('Yazma'), !files ? t('İçine girme') : t('Çalıştırma')])
  const bad = $derived((!!owner.trim() && !validName(owner.trim())) || (!!group.trim() && !validName(group.trim())))
  const cmds = $derived(p && !bad ? permCommands(p, { bits, owner, group, deep }, paths.map(s.rel).join(' '), s.q).map((c) => (s.admin && !c.startsWith('sudo ') ? 'sudo ' + c : c)) : [])

  onMount(() => {
    ipc.exec(s.pid, permsScript(paths)).then((o) => {
      if (o.code !== 0) throw o.stderr
      p = parsePerms(o.stdout)
      bits = [...p.bits]
      owner = p.owner
      group = p.group
    }).catch((x) => (ui.fail(x), close()))
    card?.focus()
  })
  async function apply() {
    const run = cmds
    // Kök ya da ev klasörünün tamamı: geri dönüşü zor
    const wide = deep && paths.find((x) => x === s.home || x.split('/').filter(Boolean).length < 2)
    if (wide && !(await ui.confirm(t('{0} ve içindeki her şey değişsin mi?', wide), t('Sistem ya da uygulamalar bu klasördeki dosyalara erişemez hale gelebilir. Eski izinler geri alınamaz.'), t('Uygula')))) return
    close()
    try {
      for (const c of run) if ((await s.run(c, true)) !== 0) return ui.toast(t('İşlem tamamlanamadı; ayrıntısı terminalde.'), true)
      ui.toast(t('İzinler güncellendi.'))
    } catch (x) {
      ui.fail(x)
    }
  }
</script>

<div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && close()}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form class="card" role="dialog" aria-modal="true" aria-label={t('İzinler')} tabindex="-1" bind:this={card} onkeydown={(e) => (e.stopPropagation(), e.key === 'Escape' && close())} onsubmit={(e) => (e.preventDefault(), cmds.length && s.canRun && apply())}>
    <div><h1>{t('İzinler')}</h1><p class="sub cut">{items.length === 1 ? items[0].name : t('{0} öğe', items.length)}</p></div>
    {#if p}
      <div class="grid">
        <span></span>{#each what as w, c}<span class="sub">{w}<Help text={t(tips.what[c])} /></span>{/each}
        {#each who as w, r}
          <span>{w}<Help text={t(tips.who[r])} /></span>
          {#each what as k, c}
            {@const i = r * 3 + c}
            <label class="tick"><input type="checkbox" aria-label="{w}: {k}" checked={bits[i] === true} indeterminate={bits[i] === null} onchange={(e) => (bits[i] = e.currentTarget.checked)} /></label>
          {/each}
        {/each}
      </div>
      {#if files}
        <button type="button" class="btn" onclick={() => { const v = !(bits[2] && bits[5] && bits[8]); bits[2] = bits[5] = bits[8] = v }}>{bits[2] && bits[5] && bits[8] ? t('Çalıştırılabilirliği kaldır') : t('Çalıştırılabilir yap')}</button>
      {/if}
      <label class="line"><span>{t('Sayısal değer')}<Help text={t('Aynı izinlerin kısa yazımı. Haneler sırayla sahip, grup ve diğerleridir; okuma 4, yazma 2, çalıştırma 1 toplanır. 755: sahibi her şeyi yapar, herkes okuyup çalıştırır.')} /></span><input class="field" inputmode="numeric" maxlength="3" value={octal(bits)} placeholder={t('Farklı')} oninput={(e) => { const b = fromOctal(e.currentTarget.value); if (b) bits = b }} /></label>
      <label class="line"><span>{t('Sahip')}<Help text={t(tips.who[0])} /></span><input class="field" bind:value={owner} placeholder={t('Farklı')} list="perm-u" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
      <label class="line"><span>{t('Grup')}<Help text={t(tips.who[1])} /></span><input class="field" bind:value={group} placeholder={t('Farklı')} list="perm-g" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
      <datalist id="perm-u">{#each p.allUsers as u}<option value={u}></option>{/each}</datalist>
      <datalist id="perm-g">{#each p.allGroups as g}<option value={g}></option>{/each}</datalist>
      {#if dirs}<label class="deep"><input type="checkbox" bind:checked={deep} /><span>{t('İçindekilere de uygula')}<Help text={t('Klasörün içindeki bütün dosya ve alt klasörler de aynı ayarı alır. Sıradan dosyalar çalıştırılabilir yapılmaz.')} /></span></label>{/if}
      {#if cmds.length}<pre>{cmds.join('\n')}</pre>{/if}
      {#if !s.canRun}<p class="sub">{t('Terminal şu an başka bir iş yapıyor. Bitince yeniden dene.')}</p>{/if}
    {/if}
    <footer><button type="button" class="btn" onclick={close}>{t('Vazgeç')}</button><button class="btn go" disabled={!cmds.length || !s.canRun}>{t('Uygula')}</button></footer>
  </form>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; background: #08140f80; }
  .card { display: grid; gap: 11px; width: min(420px, 90vw); max-height: 92vh; overflow: auto; padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; }
  .card:focus-visible { outline: none; }
  .grid { display: grid; grid-template-columns: 1.2fr 1fr 1fr 1fr; align-items: center; text-align: center; }
  .grid > :nth-child(4n + 1) { text-align: left; }
  .grid > span { padding: 5px 0; font-size: 13px; }
  .tick { display: grid; place-items: center; height: 32px; border-radius: 6px; }
  .tick:hover { background: var(--hover); }
  input[type='checkbox'] { width: 16px; height: 16px; margin: 0; accent-color: var(--act); }
  .line { display: grid; grid-template-columns: 1fr 180px; align-items: center; }
  .deep { display: flex; align-items: center; gap: 8px; }
  pre { margin: 0; padding: 9px 11px; max-height: 120px; overflow: auto; border-radius: 6px; background: var(--hover); font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
