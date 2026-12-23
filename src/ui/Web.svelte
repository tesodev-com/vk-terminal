<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import Help from './Help.svelte'
  import { onMount, untrack } from 'svelte'
  import { listen } from '@tauri-apps/api/event'
  import { ipc, type Rect } from '../lib/ipc'
  import { networkScript, parseNetwork, type Listener } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { isLocal, toUrl } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  let slot: HTMLElement
  let text = $state('')
  let opened = $state(false)
  let loading = $state(false)
  interface Failure { tab: number; url: string; kind: 'dns' | 'refused' | 'timeout' | 'offline' | 'cert' | 'plain' | 'other'; text: string }
  interface PageAsk { tab: number; n: number; kind: 'alert' | 'confirm' | 'prompt' | 'login'; host: string; text: string; value: string; again: boolean; open: boolean }
  let failed = $state.raw<Failure | null>(null)
  const why: Record<Failure['kind'], string> = {
    dns: 'Bu adres bulunamadı. Yazımını kontrol et.', refused: 'Sunucu bağlantıyı kabul etmedi. Çalışıyor mu, port doğru mu?',
    timeout: 'Sunucu yanıt vermedi.', offline: 'İnternet bağlantısı yok.', plain: 'Sistem şifresiz (http) bağlantıya izin vermedi.', other: '',
    cert: 'Sitenin kimliği doğrulanamadı. Kendi kurduğun cihaz ve sunucularda bu normaldir; tanımadığın bir sitede devam etme.',
  }
  let ports = $state<Listener[]>([])
  const rect = (): Rect => {
    const r = slot.getBoundingClientRect()
    return { x: r.x, y: r.y, w: Math.max(1, r.width), h: Math.max(1, r.height) }
  }
  onMount(() => {
    const ro = new ResizeObserver(() => opened && active && ipc.webBounds(s.pid, rect()).catch(() => {}))
    ro.observe(slot)
    const off = listen<[number, string, boolean]>('web', ({ payload: [id, url, done] }) => {
      if (id !== s.pid) return
      loading = !done
      if (!done) failed = null
      if (/^https?:/.test(url)) text = s.webUrl = url
    })
    const more = [
      listen<PageAsk>('web-ask', ({ payload: a }) => a.tab === s.pid && answer(a)),
      listen<Failure>('web-fail', ({ payload: f }) => {
        if (f.tab !== s.pid) return
        loading = false
        failed = f
        if (f.url) text = s.webUrl = f.url
      }),
      listen<[number, string, string]>('web-file', ({ payload: [id, name, st] }) => {
        if (id !== s.pid) return
        loading = false
        ui.toast(t(st === 'start' ? '{0} indiriliyor' : st === 'done' ? '{0}, İndirilenler klasörüne kaydedildi' : '{0} indirilemedi', name), st === 'fail')
      }),
    ]
    return () => (ro.disconnect(), [off, ...more].forEach((p) => p.then((f) => f())))
  })
  $effect(() => {
    // Kabuk yeniden başlayınca eski görünüm kapanmıştır
    s.pid
    untrack(() => ((opened = false), (failed = null)))
  })
  $effect(() => {
    const to = s.webTo
    if (to && active) untrack(() => { s.webTo = null; go(to.url) })
  })
  $effect(() => {
    const show = active && !ui.covered && !failed
    if (!opened) return
    if (show) ipc.webBounds(s.pid, rect()).catch(() => {})
    ipc.webVisible(s.pid, show).catch(() => {})
  })
  $effect(() => {
    if (active && !opened) untrack(() => ipc.exec(s.pid, networkScript).then((o) => (ports = parseNetwork(o.stdout).listen)).catch(() => {}))
  })
  /** Sayfanın kendi soruları (alert, confirm, prompt) ve parola isteyen siteler */
  async function answer(a: PageAsk) {
    const title = a.host || t('Açılan sayfa')
    if (a.kind === 'alert') return void (await ui.ask({ title, body: a.text, ok: t('Tamam'), alone: true }), ipc.webReply(a.n, null))
    if (a.kind === 'confirm') return void ipc.webReply(a.n, await ui.ask({ title, body: a.text, ok: t('Onayla') }))
    if (a.kind === 'prompt') return void ipc.webReply(a.n, await ui.ask({ title, body: a.text, ok: t('Onayla'), input: { value: a.value, empty: true } }))
    let pass = ''
    const body = [a.again && t('Kullanıcı adı ya da parola yanlış.'), a.text, a.open && t('Bu site şifreli bağlantı kullanmıyor; parolan ağda okunabilir.')].filter(Boolean).join('\n')
    const user = await ui.ask({ title: t('{0} giriş istiyor', title), body, ok: t('Giriş yap'), input: { value: '', hint: t('Kullanıcı adı') }, secret: { hint: t('Parola'), set: (v) => (pass = v) } })
    ipc.webReply(a.n, user, pass)
  }
  async function trust() {
    const f = failed!
    if (!(await ui.confirm(t('Bu siteye güvenilsin mi?'), `${f.url}\n${t('Araya giren biri yazdıklarını görebilir. Yalnız tanıdığın bir cihaz ya da sunucuysa devam et. Uygulama kapanınca unutulur.')}`, t('Yine de aç')))) return
    await ipc.webTrust(s.pid)
    go(f.url)
  }
  // Uzak sekmenin sitesi sunucunun ağındadır; kendi tarayıcın oraya ulaşamaz
  const outside = $derived(/^https?:/.test(s.webUrl) && (!s.remote || isLocal(s.webUrl)))
  async function go(v: string) {
    const url = toUrl(v)
    if (!url) return
    text = url
    failed = null
    try {
      loading = true
      await ipc.webOpen(s.pid, url, rect())
      opened = true
    } catch (x) {
      loading = false
      ui.fail(x)
    }
  }
  // Uzak sekmede localhost sunucunun kendisidir; browse onu tünelle açar
  const submit = () => (s.remote && isLocal(toUrl(text)) ? s.browse(toUrl(text)) : go(text))
</script>

<div class="app">
  <header>
    <button class="ico" aria-label={t('Geri')} disabled={!opened} onclick={() => ipc.webGo(s.pid, 'back')}><Icon n="back" /></button>
    <button class="ico" aria-label={t('İleri')} disabled={!opened} onclick={() => ipc.webGo(s.pid, 'forward')}><Icon n="fwd" /></button>
    <button class="ico" aria-label={t('Yenile')} disabled={!opened} onclick={() => ipc.webGo(s.pid, 'reload')}><Icon n="reload" s={16} /></button>
    <form onsubmit={(e) => (e.preventDefault(), submit())}><input class="field" class:loading bind:value={text} placeholder={t('Adres, arama ya da port')} aria-label={t('Adres')} spellcheck="false" autocapitalize="off" onfocus={(e) => e.currentTarget.select()} /><button class="btn" disabled={!text.trim()}>{t('Adrese git')}</button></form>
    <button class="ico" aria-label={t('Kendi tarayıcında aç')} disabled={!outside} onclick={() => ipc.webExternal(s.webUrl).catch(ui.fail)}><Icon n="outside" s={16} /></button>
    {#if s.remote}<span class="via cut">{t('{0} üzerinden', s.remote.host.replace(/^.*@/, ''))}<Help text={t('Bu sekmede açtığın siteler sunucunun ağından açılır; yalnız sunucunun erişebildiği adresleri de yazabilirsin. Çerezler sekme kapanınca silinir.')} /></span>{/if}
  </header>
  <div class="slot" bind:this={slot}>
    {#if failed}
      <div class="empty">
        <h1>{t('Sayfa açılamadı')}</h1>
        <p>{why[failed.kind] ? t(why[failed.kind]) : failed.text}</p>
        {#if failed.url}<code class="sub">{failed.url}</code>{/if}
        <div class="ports"><button class="btn go" onclick={() => go(failed!.url || text)}>{t('Yeniden dene')}</button>{#if failed.kind === 'cert'}<button class="btn" onclick={trust}>{t('Yine de aç')}</button>{/if}{#if outside}<button class="btn" onclick={() => ipc.webExternal(s.webUrl).catch(ui.fail)}>{t('Kendi tarayıcında aç')}</button>{/if}</div>
      </div>
    {:else if !opened}
      <div class="empty">
        <h1>{ports.length ? t('Bu makinede çalışan sunucular') : t('Bir adres yaz')}</h1>
        <p class="sub">{ports.length ? t('Birini seç ya da yukarıya bir adres yaz.') : t('Terminaldeki bağlantıları {0} ile tıklayıp burada açabilirsin.', /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl')}</p>
        <div class="ports">{#each ports.slice(0, 12) as p}<button class="btn" onclick={() => s.browse(`http://localhost:${p.port}`)}><b>{p.port}</b>{p.name}</button>{/each}</div>
      </div>
    {/if}
  </div>
</div>

<style>
  form { flex: 1; display: flex; gap: 6px; min-width: 0; }
  .field { flex: 1; min-width: 0; }
  form .btn { flex: none; }
  .field.loading { box-shadow: inset 0 -2px var(--mark); }
  .via { max-width: 40%; font-size: 13px; color: var(--remote); font-weight: 600; }
  .slot { flex: 1; min-height: 0; }
  .slot code { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .ports { display: flex; flex-wrap: wrap; gap: 6px; }
</style>
