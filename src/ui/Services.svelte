<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { level, logCommand, logScript, parseServices, plain, serviceCommand, servicesScript, type Service, type Services } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { base, fold } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()
  const system: Service = { kind: 'system', id: 'system', state: '', about: '' }
  const same = (a: Service | null, b: Service) => a?.kind === b.kind && a.id === b.id
  let d = $state.raw<Services | null>(null)
  let on = $state.raw<Service | null>(null)
  let find = $state('')
  let needle = $state('')
  let errors = $state(false)
  let live = $state(true)
  let lines = $state(500)
  let log = $state.raw<{ text: string; level: string }[] | null>(null)
  let denied = $state(false)
  let box = $state<HTMLElement>()
  /** Kullanıcı yukarı çıkıp okumuyorsa en yeni satırda kal */
  let stick = true
  function toEnd() {
    if (!stick || !box) return
    box.scrollTop = box.scrollHeight
    // Satırların gerçek yüksekliği çizilince belli oluyor
    requestAnimationFrame(() => stick && box && (box.scrollTop = box.scrollHeight))
  }

  /** Aynı adlı dosyaları üst klasörüyle ayırt et */
  const parent = (x: Service) => (d!.files.filter((y) => base(y.id) === base(x.id)).length > 1 ? (x.id.split('/').at(-2) ?? '') : '')
  const hit = (x: Service) => fold(x.id + ' ' + x.about).includes(fold(find))
  const parts = $derived(d ? ([['Hatalı', 'fail'], ['Çalışan', 'run'], ['Duran', 'stop']] as const).map(([name, st]) => [name, d!.list.filter((x) => x.state === st && hit(x))] as const) : [])
  const now = $derived(on && (d?.list.find((x) => same(on, x)) ?? on))
  const shown = $derived((log ?? []).filter((l) => (!errors || l.level === 'bad') && (!needle || fold(l.text).includes(fold(needle)))))

  $effect(() => {
    s.rev
    if (!active) return
    let stop = false
    const loop = async () => {
      const o = await ipc.exec(s.pid, servicesScript).catch(() => null)
      if (stop) return
      if (o) d = parseServices(o.stdout)
      setTimeout(() => !stop && loop(), 8000)
    }
    untrack(loop)
    return () => (stop = true)
  })
  $effect(() => {
    const [x, n, again] = [on, lines, live]
    if (!active || !x || !d) return
    const mac = untrack(() => d!.mac)
    let stop = false
    const loop = async () => {
      const o = await ipc.exec(s.pid, logScript(x, n, mac)).catch(() => null)
      if (stop) return
      if (o) {
        const text = plain(o.stdout).trimEnd()
        denied = !text && /permission|not permitted|insufficient|No journal files/i.test(o.stderr)
        log = text ? text.split('\n').map((l) => ({ text: l, level: level(l) })) : []
        tick().then(toEnd)
      }
      if (again) setTimeout(() => !stop && loop(), x.kind === 'system' && mac ? 15000 : 2000)
    }
    untrack(loop)
    return () => (stop = true)
  })
  function pick(x: Service) {
    on = x
    log = null
    denied = false
    lines = 500
    stick = true
  }
  async function act(a: 'start' | 'stop' | 'restart') {
    const x = now!
    if (a === 'stop' && !(await ui.confirm(t('{0} durdurulsun mu?', x.id), t('Bu servise bağlı olanlar da erişimini kaybeder.'), t('Durdur')))) return
    s.run(serviceCommand(x, a, d!.root), true).catch(ui.fail)
  }
  const follow = (sudo = '') => void (s.run(sudo + logCommand(on!, 100, d!.mac, true), true).catch(ui.fail), s.term.x.focus())
  const following = $derived(s.state === 'running' && !!on && !!d && s.last?.cmd.replace(/^sudo /, '') === logCommand(on, 100, d.mac, true))
  /** Aranan metni işaretlemek için satırı böler */
  function split(l: string): string[] {
    const i = needle ? fold(l).indexOf(fold(needle)) : -1
    return i < 0 || fold(l).length !== l.length ? [l] : [l.slice(0, i), l.slice(i, i + needle.length), l.slice(i + needle.length)]
  }
</script>

{#snippet row(x: Service, name: string, dir = '')}
  <button class="row" class:on={same(on, x)} onclick={() => pick(x)} title={x.about}><i class={x.state}></i><span class="cut">{name}{#if dir}<span class="sub">{` ${dir}`}</span>{/if}</span></button>
{/snippet}
<div class="app two">
  <div class="list">
    <input class="field" placeholder={t('Servis ya da günlük ara')} bind:value={find} spellcheck="false" autocapitalize="off" />
    {@render row(system, t('Sistem günlüğü'))}
    {#each parts as [name, xs]}{#if xs.length}<h2>{t(name)}</h2>{#each xs as x (x.kind + x.id)}{@render row(x, x.id)}{/each}{/if}{/each}
    {#if d?.files.some(hit)}<h2>{t('Günlük dosyaları')}</h2>{#each d.files.filter(hit) as x (x.id)}{@render row(x, base(x.id), parent(x))}{/each}{/if}
  </div>
  <div class="log">
    {#if now}
      <header>
        <div class="name"><h1 class="cut">{now.kind === 'system' ? t('Sistem günlüğü') : now.kind === 'file' ? base(now.id) : now.id}</h1><span class="sub cut">{now.about}</span></div>
        {#if now.state}
          {#if now.state === 'stop' || now.state === 'fail'}<button class="btn" disabled={!s.canRun} onclick={() => act('start')}>{t('Başlat')}</button>{/if}
          {#if now.state !== 'stop'}<button class="btn" disabled={!s.canRun} onclick={() => act('restart')}>{t('Yeniden başlat')}</button>{/if}
          {#if now.kind === 'docker' && now.state === 'run'}<button class="btn" disabled={!s.canRun} data-tip={t('Konteynerin içinde bir kabuk açar. Çıkmak için exit yaz.')} onclick={() => (s.run(`docker exec -it ${s.q(now.id)} sh`, true).catch(ui.fail), s.focusTerm())}>{t('Terminalini aç')}</button>{/if}
          {#if now.state === 'run'}<button class="btn" disabled={!s.canRun} onclick={() => act('stop')}>{t('Durdur')}</button>{/if}
        {/if}
        {#if now.boot !== undefined}<label><input type="checkbox" checked={now.boot} disabled={!s.canRun} onclick={(e) => (e.preventDefault(), s.run(serviceCommand(now, now.boot ? 'disable' : 'enable', d!.root), true).catch(ui.fail))} />{t('Açılışta başlat')}</label>{/if}
      </header>
      <div class="tools">
        <input class="field" placeholder={t('Günlükte ara')} bind:value={needle} spellcheck="false" autocapitalize="off" />
        <label><input type="checkbox" bind:checked={errors} />{t('Yalnız hatalar')}</label><label><input type="checkbox" bind:checked={live} />{t('Canlı')}</label>
        {#if following}<button class="btn bad" onclick={() => s.stop()}>{t('İzlemeyi durdur')}</button>{:else}<button class="btn" disabled={!s.canRun} onclick={() => follow()}>{t('Terminalde izle')}</button>{/if}
      </div>
      <div class="scroll" bind:this={box} onscroll={() => box && (stick = box.scrollHeight - box.scrollTop - box.clientHeight < 40)}>
        {#if denied}<div class="empty"><p>{t('Bu günlüğü okumak yönetici yetkisi istiyor.')}</p><button class="btn go" disabled={!s.canRun} onclick={() => follow('sudo ')}>{t('sudo ile terminalde aç')}</button></div>
        {:else if !log || !log.length}<div class="empty"><p class="sub">{log ? t('Günlük boş') : t('Günlük okunuyor')}</p></div>
        {:else}
          {#if log.length >= lines && lines < 5000}<button class="btn older" onclick={() => (lines = 5000)}>{t('Daha eskileri yükle')}</button>{/if}
          <pre>{#each shown as l}{@const p = split(l.text)}<div class={l.level}>{p[0]}{#if p[1]}<mark>{p[1]}</mark>{p[2]}{/if}</div>{/each}</pre>
        {/if}
      </div>
      <footer class="sub">{shown.length === (log?.length ?? 0) ? t('{0} satır', shown.length) : t('{0} / {1} satır', shown.length, log!.length)}</footer>
    {:else}<div class="empty"><p class="sub">{t('Soldan bir servis ya da günlük seç.')}</p></div>{/if}
  </div>
</div>

<style>
  .two { flex-direction: row; }
  .list { display: flex; flex-direction: column; width: 34%; max-width: 250px; padding: 10px 8px; overflow: auto; border-right: 1px solid var(--line); flex: none; }
  .list .field { flex: none; margin-bottom: 6px; }
  h2 { padding: 12px 8px 3px; font-size: 13px; color: var(--ink-2); }
  .row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 6px; flex: none; }
  .row:hover { background: var(--hover); }
  .row.on { background: var(--sel); color: var(--sel-ink); }
  .row i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
  .row i:not([class='']) { box-shadow: inset 0 0 0 1.5px var(--ink-2); }
  i.run { background: var(--good); box-shadow: none !important; }
  i.fail { background: var(--bad); box-shadow: none !important; }
  .log { flex: 1; display: flex; flex-direction: column; container-type: inline-size; }
  .log header, .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px 0; }
  .tools { padding-bottom: 10px; border-bottom: 1px solid var(--line); }
  .name { flex: 1 1 160px; display: grid; }
  .tools .field { flex: 1 1 140px; }
  label { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
  pre { margin: 0; padding: 8px 0; font: 12px/1.5 var(--mono); user-select: text; -webkit-user-select: text; cursor: text; }
  pre div { padding: 0 14px; white-space: pre-wrap; overflow-wrap: anywhere; content-visibility: auto; contain-intrinsic-size: auto 18px; }
  pre .bad { background: var(--bad-bg); color: var(--bad); }
  pre .warn { background: color-mix(in oklab, var(--mark) 16%, transparent); }
  mark { background: var(--mark); color: #1a1405; border-radius: 2px; }
  .older { margin: 10px 14px 0; }
  footer { padding: 5px 14px; border-top: 1px solid var(--line); font-size: 13px; }
</style>
