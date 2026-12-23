<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../lib/i18n.svelte'
  import { ipc } from '../lib/ipc'
  import { label, servers } from '../lib/saved.svelte'
  import { tabs, type Session } from '../lib/session.svelte'
  import { join, parseHost, posix } from '../lib/shell'
  import { editHosts, parseHosts, parseSsh, sshScript, validHost, validKey, validPub, verdict, type Guest, type Host, type Key, type Ssh } from '../lib/ssh'
  import { ui } from '../lib/ui.svelte'
  import Help from './Help.svelte'
  import Icon from './Icon.svelte'
  let { s }: { s: Session } = $props()
  const empty = (): Host => ({ name: '', address: '', user: '', port: '', key: '', jump: '' })
  let d = $state.raw<Ssh | null>(null)
  let text = $state.raw('')
  let form = $state<'' | 'key' | 'host' | 'guest'>('')
  let key = $state({ name: 'id_ed25519', type: 'ed25519', note: '', lock: true })
  let host = $state<Host>(empty())
  let old = $state('')
  let guest = $state('')
  let forget = $state('')
  let tried = $state<Record<string, string>>({})
  const dir = $derived(join(s.home, '.ssh'))
  const file = (n: string) => join(dir, n)
  const hosts = $derived(parseHosts(text))
  const says: Record<string, string> = { ok: 'Anahtarla giriliyor', password: 'Parola istiyor', changed: 'Kimliği değişmiş', unknown: 'İlk bağlantı; kimliği henüz tanınmıyor', down: 'Ulaşılamıyor', wait: 'Deneniyor' }

  async function load() {
    try {
      d = parseSsh((await ipc.exec(s.pid, sshScript)).stdout)
      if (d.keys.some((k) => k.name === key.name)) key.name = ''
      text = await read('config')
    } catch (x) {
      ui.fail(x)
    }
  }
  const read = (n: string) => ipc.read(s.pid, file(n)).then((b) => new TextDecoder().decode(b)).catch(() => '')
  $effect(() => {
    s.rev
    s.pid
    untrack(load)
  })
  const run = (cmd: string) => s.run(cmd, true).then((c) => (load(), c)).catch((x) => (ui.fail(x), -1))
  /** Dosya ilk kez oluşuyorsa klasör ve izinler ssh'ın istediği gibi olmalı */
  async function write(n: string, v: string) {
    const o = await ipc.exec(s.pid, `umask 077; mkdir -p ${posix(dir)} && { [ -e ${posix(file(n))} ] || : > ${posix(file(n))}; }`)
    if (o.code !== 0) throw o.stderr
    await ipc.save(s.pid, file(n), v)
    await load()
  }

  // ---- anahtarlar
  const newKey = $derived(`ssh-keygen -t ${key.type}${key.type === 'rsa' ? ' -b 4096' : ''} -f ${s.rel(file(key.name || t('ad')))}${key.note.trim() ? ` -C ${s.q(key.note.trim())}` : ''}${key.lock ? '' : " -N ''"}`)
  async function create() {
    if (!validKey(key.name)) return ui.toast(t('Ad yalnız harf, rakam, nokta, tire ve alt çizgi içerebilir.'), true)
    if (d?.keys.some((k) => k.name === key.name)) return ui.toast(t('Bu adda bir öğe zaten var.'), true)
    if (!d?.dir) await ipc.exec(s.pid, `mkdir -p -m 700 ${posix(dir)}`)
    if ((await run(newKey)) === 0) (form = ''), ui.toast(t('Anahtar hazır. Girmek istediğin sunucuya "Sunucuya kur" ile ekle.'))
  }
  async function install(k: Key) {
    const list = [...new Set([...hosts.map((h) => h.name), ...servers.list.map(label)])]
    const v = await ui.ask({ title: t('Hangi sunucuya kurulsun?'), body: t('Son kez sunucunun parolası sorulur. Sonrasında bu anahtarla parolasız girersin.'), ok: t('Kur'), input: { value: '', hint: t('kullanici@sunucu'), list } })
    if (!v) return
    const h = parseHost(v)
    if (!h || h.host.startsWith('-')) return ui.toast('Adres anlaşılmadı. Örnek: kullanici@sunucu ya da kullanici@sunucu:2222', true)
    const p = h.port ? `-p ${h.port} ` : ''
    const pub = s.rel(file(k.name + '.pub'))
    const code = await run(d?.copyId ? `ssh-copy-id -i ${pub} ${p}${s.q(h.host)}` : `cat ${pub} | ssh ${p}${s.q(h.host)} 'umask 077; mkdir -p .ssh; cat >> .ssh/authorized_keys'`)
    if (code === 0) ui.toast(t('Anahtar {0} sunucusuna kuruldu.', h.host))
  }
  async function remove(k: Key) {
    if (!(await ui.confirm(t('{0} anahtarı silinsin mi?', k.name), t('Bu anahtarla girdiğin sunuculara başka bir yolun yoksa bir daha giremezsin.'), t('Sil')))) return
    const files = [...(k.secret ? [file(k.name)] : []), file(k.name + '.pub')]
    if (s.remote || s.admin) await s.op((p) => `rm ${files.map(p).join(' ')}`)
    else await ipc.trash(files).catch(ui.fail)
    load()
  }
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => ui.toast('Kopyalandı.')).catch(ui.fail)
  function more(e: MouseEvent, k: Key) {
    const f = s.rel(file(k.name))
    const off = !s.canRun
    ui.menu = { x: e.clientX, y: e.clientY, items: [
      ...(k.secret ? [
        { label: t(k.lock ? 'Parolasını değiştir' : 'Parola koy'), off, act: () => void run(`ssh-keygen -p -f ${f}`) },
        k.loaded ? { label: t('Hafızadan çıkar'), off, act: () => void run(`ssh-add -d ${f}`) } : { label: t('Parolasını bir kez sor, sonra hatırla'), off: off || !d?.agent, act: () => void run(`ssh-add ${s.mac ? '--apple-use-keychain ' : ''}${f}`) },
        null] : []),
      { label: t('Sil…'), danger: true, act: () => void remove(k) },
    ] }
  }

  // ---- kayıtlı sunucular
  function edit(h?: Host) {
    host = h ? { ...h } : empty()
    old = h?.name ?? ''
    form = 'host'
  }
  async function saveHost() {
    const h = { ...host, name: host.name.trim(), address: host.address.trim(), user: host.user.trim(), port: host.port.trim(), jump: host.jump.trim() }
    if (!validHost(h)) return ui.toast(t('Bilgilerde ssh ayarına yazılamayacak bir şey var. Ad ve adreste boşluk olmamalı, port sayı olmalı.'), true)
    if (h.name !== old && hosts.some((x) => x.name === h.name)) return ui.toast(t('Bu adda bir öğe zaten var.'), true)
    // Ekran açıkken dosya elle değişmiş olabilir: güncel hali üstünden yazılır
    await write('config', editHosts(await read('config'), old, h)).then(() => (form = '')).catch(ui.fail)
  }
  async function dropHost(h: Host) {
    if (await ui.confirm(t('{0} kayıtlardan silinsin mi?', h.name), t('Sunucuya bir şey olmaz, yalnız buradaki kısayolu silinir.'), t('Sil'))) await write('config', editHosts(await read('config'), h.name, null)).catch(ui.fail)
  }
  async function attempt(h: Host) {
    tried[h.name] = 'wait'
    const o = await ipc.exec(s.pid, `ssh -o BatchMode=yes -o ConnectTimeout=6 -- ${posix(h.name)} true </dev/null`).catch((x) => ({ code: 1, stderr: String(x) }))
    tried[h.name] = verdict(o.code, o.stderr)
  }
  function connect(h: Host) {
    servers.used(h.name)
    tabs.add({ host: h.name })
  }
  async function drop() {
    const h = parseHost(forget)
    if (!h || h.host.startsWith('-')) return
    const name = h.host.replace(/^.*@/, '')
    if ((await run(`ssh-keygen -R ${s.q(h.port && h.port !== 22 ? `[${name}]:${h.port}` : name)}`)) === 0) forget = ''
  }

  // ---- bu makineye girebilenler
  async function allow() {
    const l = guest.trim()
    if (!validPub(l)) return ui.toast(t('Bu bir açık anahtar değil. "ssh-ed25519" ya da "ssh-rsa" ile başlayan tek satırı yapıştır; gizli anahtarı asla paylaşma.'), true)
    if (d?.guests.some((g) => g.line.includes(l.split(' ')[1]))) return ui.toast(t('Bu anahtar zaten ekli.'), true)
    const v = await read('authorized_keys')
    await write('authorized_keys', (v && !v.endsWith('\n') ? v + '\n' : v) + l + '\n').then(() => ((guest = ''), (form = ''))).catch(ui.fail)
  }
  async function deny(g: Guest) {
    if (!(await ui.confirm(t('{0} artık giremesin mi?', g.note || g.print), t('Bu anahtarın sahibi bu makineye anahtarla giremez. Kendi anahtarınsa ve parola girişi kapalıysa dışarıda kalırsın.'), t('Sil')))) return
    const v = (await read('authorized_keys')).split('\n')
    const i = v.indexOf(g.line)
    if (i >= 0) await write('authorized_keys', v.toSpliced(i, 1).join('\n')).catch(ui.fail)
  }
  const open = (f: typeof form) => (form = form === f ? '' : f)
</script>

{#snippet foot(ok: string, off: boolean)}<div class="line end"><button type="button" class="btn" onclick={() => (form = '')}>{t('Vazgeç')}</button><button class="btn go" disabled={off}>{ok}</button></div>{/snippet}
<div class="app">
  <div class="scroll">
    {#if d}
      {#if d.loose || d.keys.some((k) => k.loose)}
        <div class="warn"><p>{t('Anahtar dosyalarını başkaları da okuyabiliyor. ssh böyle anahtarları kullanmaz.')}</p><button class="btn" disabled={!s.canRun} onclick={() => run(`chmod 700 ${s.rel(dir)} && chmod 600 ${d!.keys.filter((k) => k.secret).map((k) => s.rel(file(k.name))).join(' ')}`)}>{t('İzinleri düzelt')}</button></div>
      {/if}
      <section>
        <h2>{t('Anahtarların')}<Help text={t('Anahtar iki parçadır. Gizli olan sende kalır, açık olanı sunucuya koyarsın; sunucu seni parola sormadan tanır.')} /><button class="btn sm" aria-expanded={form === 'key'} onclick={() => open('key')}>{t('Yeni anahtar')}</button></h2>
        {#if form === 'key'}
          <form onsubmit={(e) => (e.preventDefault(), create())}>
            <div class="cols">
              <label>{t('Ad')}<input class="field" bind:value={key.name} placeholder="is_sunucusu" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
              <label>{t('Tür')}<select class="field" bind:value={key.type}><option value="ed25519">Ed25519</option><option value="rsa">RSA 4096</option></select></label>
              <label>{t('Not')}<input class="field" bind:value={key.note} placeholder={t('hangi bilgisayar, kim')} autocomplete="off" /></label>
            </div>
            <label class="tick"><input type="checkbox" bind:checked={key.lock} /><span>{t('Anahtara parola koy')}<Help text={t('Anahtar dosyası çalınırsa parola olmadan kullanılamaz. Parola terminalde sorulur.')} /></span></label>
            <code>{newKey}</code>
            {@render foot(t('Oluştur'), !key.name || !s.canRun)}
          </form>
        {/if}
        <ul>
          {#each d.keys as k (k.name)}
            <li><div class="what"><b>{k.name}</b><span class="sub">{[`${k.type} ${k.bits}`, k.note, !k.secret ? t('gizli parçası burada yok') : k.lock === false ? t('parolasız') : '', k.loaded ? t('hafızada') : ''].filter(Boolean).join(', ')}</span><code class="sub cut" title={k.print}>{k.print}</code></div>
              <button class="btn sm" onclick={() => copy(k.pub)}>{t('Açık anahtarı kopyala')}</button>{#if k.secret}<button class="btn sm" disabled={!s.canRun} onclick={() => install(k)}>{t('Sunucuya kur…')}</button>{/if}
              <button class="ico" aria-label={t('Diğer işlemler')} onclick={(e) => more(e, k)}><Icon n="down" s={15} /></button></li>
          {:else}<li class="sub">{t('Henüz anahtarın yok. Bir tane oluşturup sunucularına kurarsan parola yazmadan girersin.')}</li>{/each}
        </ul>
      </section>
      <section>
        <h2>{t('Kayıtlı sunucular')}<Help text={t('~/.ssh/config dosyasındaki kısayollar. Buradaki ad terminalde de çalışır: ssh ad')} /><button class="btn sm" onclick={() => (form === 'host' && !old ? (form = '') : edit())}>{t('Sunucu ekle')}</button></h2>
        {#if form === 'host'}
          <form onsubmit={(e) => (e.preventDefault(), saveHost())}>
            <div class="cols">
              <label>{t('Kısa ad')}<input class="field" bind:value={host.name} placeholder="web" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
              <label>{t('Adres')}<input class="field" bind:value={host.address} placeholder="203.0.113.7" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
              <label>{t('Kullanıcı')}<input class="field" bind:value={host.user} spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
              <label>{t('Port')}<input class="field" bind:value={host.port} placeholder="22" inputmode="numeric" autocomplete="off" /></label>
              <label>{t('Anahtar')}<input class="field" bind:value={host.key} placeholder={t('kendiliğinden')} list="ssh-keys" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
              <label><span>{t('Aracı sunucu')}<Help text={t('Sunucuya doğrudan ulaşılamıyorsa önce buraya bağlanılır, oradan geçilir.')} /></span><input class="field" bind:value={host.jump} list="ssh-hosts" spellcheck="false" autocapitalize="off" autocomplete="off" /></label>
            </div>
            <datalist id="ssh-keys">{#each d.keys.filter((k) => k.secret) as k}<option value="~/.ssh/{k.name}"></option>{/each}</datalist>
            <datalist id="ssh-hosts">{#each hosts.filter((h) => h.name !== old) as h}<option value={h.name}></option>{/each}</datalist>
            {@render foot(t('Kaydet'), !host.name.trim())}
          </form>
        {/if}
        <ul>
          {#each hosts as h (h.name)}
            <li><div class="what"><b>{h.name}</b><span class="sub">{[`${h.user ? h.user + '@' : ''}${h.address || h.name}${h.port ? ':' + h.port : ''}`, h.key, h.jump && t('{0} üzerinden', h.jump)].filter(Boolean).join(', ')}{#if tried[h.name]}, <span class:good={tried[h.name] === 'ok'} class:bad={['down', 'changed'].includes(tried[h.name])}>{t(says[tried[h.name]])}</span>{/if}</span></div>
              {#if !s.remote}<button class="btn sm" onclick={() => connect(h)}>{t('Bağlan')}</button>{/if}<button class="btn sm" disabled={tried[h.name] === 'wait'} onclick={() => attempt(h)}>{t('Girişi dene')}</button>
              <button class="ico" aria-label={t('Düzenle')} onclick={() => edit(h)}><Icon n="editor" s={15} /></button><button class="ico" aria-label={t('Sil')} onclick={() => dropHost(h)}><Icon n="x" s={14} /></button></li>
          {:else}<li class="sub">{t('Kayıtlı sunucu yok.')}</li>{/each}
        </ul>
        <form class="line" onsubmit={(e) => (e.preventDefault(), drop())}><span>{t('Tanınan kimliği unut')}<Help text={t('Sunucu yeniden kurulduysa ssh "kimliği değişti" deyip bağlanmaz. Sebebini biliyorsan eski kimliği sil; sonraki bağlantıda yenisi sorulur.')} /></span><input class="field grow" bind:value={forget} placeholder={t('sunucu ya da sunucu:port')} spellcheck="false" autocapitalize="off" autocomplete="off" /><button class="btn" disabled={!forget.trim() || !s.canRun}>{t('Unut')}</button></form>
      </section>
      <section>
        <h2>{t('Bu makineye girebilen anahtarlar')}<Help text={t('Listedeki açık anahtarların sahipleri {0} kullanıcısı olarak parolasız girebilir. Tanımadığın bir anahtar varsa kaldır.', s.home.split('/').pop() || 'root')} /><button class="btn sm" aria-expanded={form === 'guest'} onclick={() => open('guest')}>{t('Anahtar ekle')}</button></h2>
        {#if form === 'guest'}
          <form onsubmit={(e) => (e.preventDefault(), allow())}><label>{t('Açık anahtar')}<textarea class="field mono" rows="3" bind:value={guest} placeholder="ssh-ed25519 AAAA…" spellcheck="false" autocapitalize="off"></textarea></label>{@render foot(t('Ekle'), !guest.trim())}</form>
        {/if}
        <ul>
          {#each d.guests as g, i (i)}
            <li><div class="what"><b>{g.note || t('Adsız')}</b><span class="sub">{g.type}</span><code class="sub cut" title={g.print}>{g.print}</code></div><button class="ico" aria-label={t('Sil')} onclick={() => deny(g)}><Icon n="x" s={14} /></button></li>
          {:else}<li class="sub">{t('Kimse anahtarla giremiyor.')}</li>{/each}
        </ul>
      </section>
    {/if}
  </div>
</div>

<style>
  section { padding-bottom: 10px; }
  section + section { border-top: 1px solid var(--line); }
  h2 { display: flex; align-items: center; gap: 4px; padding: 14px 14px 8px; font-size: 15px; }
  h2 .btn { margin-left: auto; }
  form { display: grid; gap: 10px; padding: 4px 14px 14px; }
  form.line { display: flex; padding-top: 10px; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
  label { display: grid; gap: 4px; align-content: end; }
  .tick { display: flex; align-items: center; gap: 8px; }
  .tick input { width: 16px; height: 16px; margin: 0; accent-color: var(--act); }
  form code { padding: 9px 11px; border-radius: 6px; background: var(--hover); font-size: 12px; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  textarea { height: auto; padding: 8px 10px; resize: vertical; font: 12px/1.5 var(--mono); }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .end { justify-content: flex-end; }
  .grow { flex: 1; min-width: 120px; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 14px; }
  li + li { border-top: 1px solid var(--line); }
  .what { flex: 1 1 190px; min-width: 0; display: grid; gap: 2px; font-size: 13px; }
  .what b { font-size: 14px; }
  .what code { font-size: 12px; }
  .sm { height: 26px; padding: 0 8px; font-size: 13px; font-weight: 400; flex: none; }
  .good { color: var(--good); } .bad { color: var(--bad); }
  .warn { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 14px 0; padding: 10px 12px; border: 1px solid var(--bad); border-radius: 8px; }
  .warn p { flex: 1 1 220px; }
</style>
