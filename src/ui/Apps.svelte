<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { appsFor, brewSetup, groups, managers, packageCommand, validPackage, type AppRow } from '../lib/catalog'
  import { packagesScript, parsePackages, type Packages } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { fold } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  let { s }: { s: Session } = $props()
  let d = $state.raw<Packages | null>(null)
  let find = $state('')
  $effect(() => s.takeSeed('apps', (v) => (find = v)))
  $effect(() => {
    s.rev
    untrack(() => ipc.exec(s.pid, packagesScript).then((o) => (d = parsePackages(o.stdout))).catch(ui.fail))
  })
  const list = $derived(d?.pm ? appsFor(d.pm).filter((x) => fold(`${x.name} ${x.pkg} ${t(x.group)}`).includes(fold(find.trim()))) : [])
  const free = $derived(validPackage(find.trim()) ? find.trim() : '')
  const run = (kind: 'add' | 'del' | 'find' | 'up', pkg = '') => void s.run(packageCommand(kind, d!.pm, pkg, d!), true).then(() => s.rev++).catch(ui.fail)
  /** Paket yöneticisiyle kurulu mu, yoksa Mac'e elle mi konmuş? */
  const has = (x: AppRow) => (d!.installed.has(x.pkg) ? 'pm' : d!.installed.has('app:' + x.name) ? 'app' : '')
  async function remove(x: AppRow) {
    if (await ui.confirm(t('{0} kaldırılsın mı?', x.name), packageCommand('del', d!.pm, x.pkg, d!), t('Kaldır'))) run('del', x.pkg)
  }
  async function setup() {
    if (await ui.confirm(t("Homebrew'u kur"), t('Resmi kurulum betiği brew.sh adresinden indirilip çalıştırılır.'), t('Kur'), false)) s.run(brewSetup, true).catch(ui.fail)
  }
</script>

<div class="app">
  {#if d && !d.pm}
    {#if d.mac}<div class="empty"><h1>{t('Homebrew kurulu değil')}</h1><p class="sub">{t("Mac'e uygulama kurmanın en kolay yolu Homebrew. Kurulum terminalde çalışır ve Mac parolanı orada sorar.")}</p><button class="btn go" disabled={!s.canRun} onclick={setup}>{t("Homebrew'u kur")}</button></div>
    {:else}<div class="empty"><h1>{t('Bu sistemde tanıdığım bir paket yöneticisi yok')}</h1><p class="sub">{t('Desteklenenler: {0}', Object.values(managers).map((m) => m.name).join(', '))}</p></div>{/if}
  {:else if d}
    <header><input class="field" placeholder={t('Uygulama ara ya da paket adı yaz')} bind:value={find} spellcheck="false" autocapitalize="off" /><span class="sub">{managers[d.pm].name}</span><button class="btn" disabled={!s.canRun} onclick={() => run('up')}>{t('Hepsini güncelle')}</button></header>
    <div class="scroll">
      {#each groups.filter((g) => list.some((x) => x.group === g)) as g}
        <h2>{t(g)}</h2>
        <ul>
          {#each list.filter((x) => x.group === g) as x (x.name)}
            {@const st = has(x)}
            <li><b class="cut">{x.name}</b><code class="sub cut">{x.pkg.replace('cask:', '')}</code>
              {#if st === 'pm'}<button class="btn sm" disabled={!s.canRun} onclick={() => remove(x)}>{t('Kaldır')}</button>
              {:else if st}<span class="sub">{t('Yüklü')}</span>
              {:else}<button class="btn sm go" disabled={!s.canRun} onclick={() => run('add', x.pkg)}>{t('Kur')}</button>{/if}</li>
          {/each}
        </ul>
      {/each}
      {#if free && !list.some((x) => x.pkg.replace('cask:', '') === free)}
        <div class="free"><p>{t('"{0}" listede yok', free)}</p><button class="btn" disabled={!s.canRun} onclick={() => run('find', free)}>{t('{0} içinde ara', managers[d.pm].name)}</button><button class="btn" disabled={!s.canRun} onclick={() => run('add', free)}>{t('{0} paketini kur', free)}</button></div>
      {/if}
    </div>
  {/if}
</div>

<style>
  header .field { flex: 1; }
  h2 { padding: 14px 14px 4px; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); column-gap: 20px; margin: 0; padding: 0 14px 6px; list-style: none; }
  li { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--line); }
  li code { grid-row: 2; }
  li button, li span { grid-column: 2; grid-row: 1 / 3; }
  .sm { height: 28px; }
  .free { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 16px 14px; }
  .free p { flex-basis: 100%; }
</style>
