<script lang="ts">
  import { onMount } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { label, reachScript, servers } from '../lib/saved.svelte'
  import { tabs } from '../lib/session.svelte'
  import { fold, parseHost } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  let q = $state('')
  let known = $state.raw<string[]>([])
  let up = $state.raw<Record<string, boolean>>({})
  let input: HTMLInputElement
  const local = tabs.list.find((s) => !s.remote && s.pid)
  const all = $derived([...servers.list.map((x) => ({ host: x.host, port: x.port, mine: true })), ...known.filter((h) => !servers.list.some((x) => x.host === h)).map((host) => ({ host, port: undefined, mine: false }))])
  const list = $derived(all.filter((x) => fold(label(x)).includes(fold(q.trim()))))
  onMount(async () => {
    input.focus()
    if (!local) return
    try {
      const v = new TextDecoder().decode(await ipc.read(local.pid, local.home + '/.ssh/config'))
      known = [...v.matchAll(/^\s*Host\s+(.+)$/gim)].flatMap((m) => m[1].trim().split(/\s+/)).filter((h) => !/[*?!]/.test(h) && !h.startsWith('-'))
    } catch {}
    const ask = all.slice(0, 40)
    if (!ask.length) return
    const o = await ipc.exec(local.pid, reachScript(ask)).catch(() => null)
    up = Object.fromEntries((o?.stdout ?? '').split('\n').flatMap((l) => { const m = /^(\d+) (up|down)$/.exec(l); return m ? [[label(ask[+m[1]]), m[2] === 'up']] : [] }))
  })
  function connect(x: { host: string; port?: number }) {
    ui.servers = false
    const { host, port } = x
    servers.used(host, port)
    tabs.add({ host, port })
  }
  function submit() {
    const h = parseHost(q)
    if (h && !h.host.startsWith('-')) connect(h)
    else ui.toast('Adres anlaşılmadı. Örnek: kullanici@sunucu ya da kullanici@sunucu:2222', true)
  }
</script>

<div class="veil" role="presentation" onpointerdown={(e) => e.target === e.currentTarget && (ui.servers = false)}>
  <div class="card" role="dialog" aria-modal="true" aria-label={t('Uzak makineye bağlan')}>
    <h1>{t('Uzak makineye bağlan')}</h1>
    <form onsubmit={(e) => (e.preventDefault(), submit())}><input class="field" bind:this={input} bind:value={q} placeholder={t('kullanici@sunucu')} aria-label={t('Adres')} spellcheck="false" autocapitalize="off" autocomplete="off" /><button class="btn go" disabled={!q.trim()}>{t('Bağlan')}</button></form>
    {#if list.length}
      <ul>{#each list as x (label(x))}{@const st = up[label(x)]}<li><button class="row" onclick={() => connect(x)}><i class:up={st} class:down={st === false}></i><b class="cut">{label(x)}</b><span class="sub">{st === undefined ? '' : st ? t('Yanıt veriyor') : t('Ulaşılamıyor')}</span></button>{#if x.mine}<button class="ico" aria-label={t('Listeden çıkar')} onclick={() => servers.remove(label(x))}><Icon n="x" s={13} /></button>{/if}</li>{/each}</ul>
    {:else if !all.length}<p class="sub">{t('Bağlandığın sunucular burada kalır, sonra tek tıkla açılır.')}</p>{/if}
    {#if local}<button class="btn tools" onclick={() => { ui.servers = false; tabs.key = local.key; if (local.view === 'term') local.view = 'split'; local.show('ssh') }}>{t('SSH anahtarları ve kayıtlı sunucular')}</button>{/if}
    <p class="sub">{t('Yeni sekmede açılır. Parola istenirse orada sorulur; dosyalar ve diğer araçlar aynı bağlantıyı kullanır.')}</p>
  </div>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 49; display: grid; justify-items: center; align-items: start; padding-top: 10vh; background: #08140f80; }
  .card { display: grid; gap: 13px; width: min(480px, 92vw); max-height: 78vh; padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; overflow: auto; }
  .tools { justify-self: start; }
  form { display: flex; gap: 8px; }
  form .field { flex: 1; }
  ul { margin: 0 -8px; padding: 0; list-style: none; max-height: 46vh; overflow: auto; }
  li { display: flex; align-items: center; border-radius: 7px; }
  li:hover { background: var(--hover); }
  .row { display: flex; align-items: center; gap: 10px; flex: 1; padding: 9px 8px; }
  .row b { flex: 1; }
  i { width: 9px; height: 9px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--ink-2); flex: none; }
  i.up { background: var(--good); box-shadow: none; }
  i.down { background: var(--bad); box-shadow: none; }
</style>
