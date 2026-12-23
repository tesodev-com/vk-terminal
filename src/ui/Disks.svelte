<script lang="ts">
  import { untrack } from 'svelte'
  import { t, pct, size } from '../lib/i18n.svelte'
  import { disksScript, parseDisks, parseUsage, parseVolumes, usageScript, volumesScript, type Hardware, type Usage, type Volume } from '../lib/disks'
  import { ipc } from '../lib/ipc'
  import type { Session } from '../lib/session.svelte'
  import { join, parent } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  import Reload from './Reload.svelte'
  let { s }: { s: Session } = $props()
  let all = $state.raw<Volume[] | null>(null)
  let hw = $state.raw<Hardware | null>(null)
  let system = $state(false)
  let sel = $state('/')
  /** Ölçülen klasör; boşsa henüz istenmedi */
  let at = $state('')
  let use = $state.raw<Usage | null>(null)
  let busy = $state(false)
  let n = 0

  const list = $derived((all ?? []).filter((v) => system || !v.system))
  const on = $derived(list.find((v) => v.mount === sel) ?? list[0])
  const disk = $derived(on && hw?.parent(on.dev))
  const name = (v: Volume) => (v.mount === '/' ? t('Ana disk') : hw?.names.get(v.mount) || v.mount.split('/').pop() || v.mount)
  const part = (a: number, b: number) => (b ? Math.min(100, (a / b) * 100) : 0)
  /** Kullanıcının bildiği yol: macOS veri biriminin öneki görünmesin */
  const real = (p: string) => (on && on.scan !== on.mount ? p.replace(on.scan, '') || '/' : p)
  const kind = (v: Volume) => {
    const d = hw?.parent(v.dev)
    return v.network ? t('Ağ') : d?.image ? t('Disk görüntüsü') : d ? [d.external ? t('Harici') : t('Dahili'), d.ssd ? 'SSD' : d.ssd === false ? 'HDD' : ''].filter(Boolean).join(' ') : ''
  }

  function load() {
    const a = ipc.exec(s.pid, volumesScript).then((o) => ((all = parseVolumes(o.stdout)), true)).catch((x) => (ui.fail(x), false))
    const b = ipc.exec(s.pid, disksScript).then((o) => (hw = parseDisks(o.stdout))).catch(() => {})
    return Promise.all([a, b]).then(([ok]) => ok)
  }
  $effect(() => {
    s.rev
    untrack(() => void load())
  })
  function pick(v: Volume) {
    if (v.mount === on?.mount) return
    sel = v.mount
    at = ''
    use = null
    n++
    busy = false
  }
  async function measure(path: string) {
    const me = ++n
    at = path
    use = null
    busy = true
    try {
      const o = await ipc.exec(s.pid, usageScript(path))
      if (me !== n) return
      if (o.code !== 0) throw o.stderr
      use = parseUsage(o.stdout)
    } catch (x) {
      if (me === n) ui.fail(x)
    } finally {
      if (me === n) busy = false
    }
  }
  function show(path: string) {
    s.show('files')
    s.go(real(path))
  }
  function eject(v: Volume) {
    s.run(s.mac ? `diskutil eject ${s.q(v.mount)}` : `sudo umount ${s.q(v.mount)}`, true).catch(ui.fail)
  }
</script>

<div class="app">
  <header><h1>{t('Diskler')}</h1><label><input type="checkbox" bind:checked={system} /><span>{t('Sistem birimleri')}<Help text={t('İşletim sisteminin kendisi için ayırdığı küçük ya da geçici alanlar. Genelde bakman gerekmez.')} /></span></label><Reload run={load} /></header>
  <div class="scroll">
    <div class="vols">
      {#each list as v (v.mount)}
        {@const p = part(v.used, v.total)}
        <button class="vol" class:on={v === on} aria-pressed={v === on} onclick={() => pick(v)}>
          <Icon n="disks" s={26} />
          <span class="mid"><span class="top"><b class="cut">{name(v)}</b><span class="sub cut">{[v.mount, kind(v)].filter(Boolean).join(', ')}</span></span>
            <i><u style:width="{p}%" class:hot={p > 90 && !v.readOnly}></u></i>
            <span class="sub">{t('{0} boş, toplam {1}', size(v.free), size(v.total))}</span></span>
          <strong>{pct(p)}</strong>
        </button>
      {/each}
    </div>
    {#if on}
      <section>
        <dl>
          <div><dt>{t('Dolu')}</dt><dd>{size(on.used)}</dd></div>
          <div><dt>{t('Bağlama noktası')}<Help text={t('Diskin içeriğinin göründüğü klasör. Diske bu klasörden ulaşırsın.')} /></dt><dd><code>{on.mount}</code></dd></div>
          <div><dt>{t('Aygıt')}<Help text={t('Sistemin diske ya da bölümüne verdiği ad. Terminal komutlarında bu ad kullanılır.')} /></dt><dd><code>{on.dev}</code></dd></div>
          <div><dt>{t('Dosya sistemi')}<Help text={t('Dosyaların diskte nasıl saklandığını belirleyen düzen. APFS Mac, ext4 Linux, NTFS Windows, exFAT hepsi için uygundur.')} /></dt><dd>{on.fs || t('Bilinmiyor')}{on.readOnly ? `, ${t('salt okunur')}` : ''}</dd></div>
          {#if on.inodes}<div><dt>{t('Dosya kaydı (inode)')}<Help text={t('Her dosya ve klasör bir kayıt kullanır. Kayıtlar biterse diskte yer olsa bile yeni dosya oluşturulamaz.')} /></dt><dd>{t('{0} kullanılıyor', pct(part(on.inodes.used, on.inodes.used + on.inodes.free), 1))}</dd></div>{/if}
          {#if disk}
            <div><dt>{t('Fiziksel disk')}</dt><dd>{disk.name}, {size(disk.size)}</dd></div>
            {#if disk.bus}<div><dt>{t('Bağlantı')}</dt><dd>{disk.image ? t('Disk görüntüsü') : disk.bus}</dd></div>{/if}
            {#if disk.health}<div><dt>{t('Sağlık (SMART)')}<Help text={t('Diskin kendi yaptığı arıza denetimi. Sorun bildiriyorsa verilerini hemen yedekle.')} /></dt><dd class:hurt={disk.health === 'bad'}>{disk.health === 'ok' ? t('Sorun yok') : t('Arıza bildiriyor, yedek al')}</dd></div>{/if}
          {/if}
        </dl>
        <div class="acts">
          <button class="btn" onclick={() => show(on.scan)}>{t('Klasörü aç')}</button>
          {#if on.mount !== '/' && !on.system && !on.network && (disk?.external || disk?.image)}<button class="btn" disabled={!s.canRun} onclick={() => eject(on)}>{t('Diski çıkar')}</button>{/if}
        </div>
        <h2>{t('Yerimi ne kaplıyor?')}</h2>
        {#if !at}
          <p class="sub">{t('Klasörlerin boyutu tek tek toplanır, büyük disklerde bir dakikayı bulabilir.')}{#if s.mac && !s.remote}{' '}{t('macOS bazı klasörler için izin isteyebilir.')}{/if}</p>
          <div class="acts"><button class="btn go" onclick={() => measure(on.scan)}>{t('Bu diski ölç')}</button>{#if s.home && on.mount === '/'}<button class="btn" onclick={() => measure(s.home)}>{t('Ev klasörümü ölç')}</button>{/if}</div>
        {:else}
          <div class="path"><button class="ico" aria-label={t('Üst klasör')} disabled={at === on.scan || at === '/'} onclick={() => measure(at === s.home && on.scan !== on.mount ? on.scan + parent(at) : parent(at))}><Icon n="up" s={16} /></button><code class="cut">{real(at)}</code>{#if use}<b>{size(use.total)}</b>{/if}</div>
          {#if busy}<p class="sub">{t('Ölçülüyor')}</p>
          {:else if use}
            {#if use.partial}<p class="sub">{t('Süre doldu; şimdiye kadar ölçülenler gösteriliyor.')}</p>{:else if use.denied}<p class="sub">{t('Bazı klasörler okunamadı, boyutları eksik olabilir.')}</p>{/if}
            <ul>
              {#each use.items.slice(0, 40) as x (x.name)}
                <li><button onclick={() => measure(join(at, x.name))}><Icon n="files" s={16} /><span class="cut">{x.name}</span><i><u style:width="{part(x.size, use.total)}%"></u></i><span class="n">{size(x.size)}</span></button><button class="btn sm" onclick={() => show(join(at, x.name))}>{t('Aç')}</button></li>
              {/each}
              {#if use.files}<li class="loose"><span>{t('Bu klasördeki dosyalar')}</span><span class="n">{size(use.files)}</span></li>{/if}
            </ul>
          {/if}
        {/if}
      </section>
    {/if}
  </div>
</div>

<style>
  header h1 { flex: 1; font-size: 17px; }
  label { display: flex; gap: 6px; align-items: center; }
  .vols { padding: 8px; border-bottom: 1px solid var(--line); }
  .vol { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 10px; border-radius: 8px; }
  .vol:hover { background: var(--hover); }
  .vol.on { background: var(--sel); color: var(--sel-ink); }
  .vol.on .sub { color: inherit; }
  .mid { flex: 1; display: grid; gap: 4px; }
  .top { display: flex; align-items: baseline; gap: 8px; }
  .top b { flex: none; max-width: 60%; }
  .vol .sub { font-size: 13px; }
  strong { font-size: 18px; font-variant-numeric: tabular-nums; }
  i { display: block; height: 6px; border-radius: 3px; background: color-mix(in oklab, var(--ink) 16%, transparent); overflow: hidden; }
  u { display: block; height: 100%; border-radius: 3px; background: var(--act); }
  u.hot { background: var(--bad); }
  section { display: grid; gap: 10px; padding: 14px; }
  dl { display: grid; gap: 6px; margin: 0; }
  dl div { display: grid; grid-template-columns: minmax(130px, 190px) 1fr; }
  dt { color: var(--ink-2); }
  dd { margin: 0; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .hurt { color: var(--bad); font-weight: 600; }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  h2 { margin-top: 10px; }
  .path { display: flex; align-items: center; gap: 6px; }
  .path code { flex: 1; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 6px; }
  li > button:first-child { flex: 1; display: grid; grid-template-columns: 16px 1.2fr 1fr 80px; align-items: center; gap: 9px; padding: 6px 8px; border-radius: 6px; }
  li > button:first-child:hover { background: var(--hover); }
  .n { text-align: right; font-variant-numeric: tabular-nums; }
  .loose { justify-content: space-between; padding: 6px 70px 6px 33px; color: var(--ink-2); }
  .sm { height: 26px; padding: 0 8px; font-size: 13px; }
</style>
