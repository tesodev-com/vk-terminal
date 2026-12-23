<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import Help from './Help.svelte'
  import { untrack } from 'svelte'
  import { ipc } from '../lib/ipc'
  import { parseUsers, usersScript, type User, type Users } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { ui } from '../lib/ui.svelte'
  let { s }: { s: Session } = $props()
  let d = $state.raw<Users | null>(null)
  let system = $state(false)
  $effect(() => {
    s.rev
    untrack(() => ipc.exec(s.pid, usersScript).then((o) => (d = parseUsers(o.stdout))).catch(ui.fail))
  })
  const list = $derived(d?.users.filter((u) => system || !u.system) ?? [])
  // Parolaları hep terminal sorar; bu ekran hiçbirini görmez.
  const sudo = (c: string) => (s.run(`sudo ${c}`, true).catch(ui.fail), s.term.x.focus())
  async function add() {
    const n = (await ui.ask({ title: t('Yeni kullanıcı'), body: t('Parolayı terminalde belirleyeceksin.'), ok: t('Oluştur'), input: { value: '', hint: t('kullanici') } }))?.trim()
    if (!n) return
    if (!/^[a-z_][a-z0-9_-]{0,30}$/.test(n)) return ui.toast('Kullanıcı adı küçük harfle başlar; harf, rakam, - ve _ içerebilir.', true)
    sudo(d!.mac ? `sysadminctl -addUser ${n} -password -` : `sh -c ${s.q(`useradd -m ${n} && passwd ${n}`)}`)
  }
  async function remove(u: User) {
    if (await ui.confirm(t('{0} silinsin mi?', u.name), t('Hesap kaldırılır. Ev klasöründeki dosyalar yerinde kalır.'), t('Kullanıcıyı sil'))) sudo(d!.mac ? `sysadminctl -deleteUser ${s.q(u.name)} -keepHome` : `userdel ${s.q(u.name)}`)
  }
  async function admin(u: User) {
    if (!u.admin && !(await ui.confirm(t('{0} yönetici olsun mu?', u.name), t('Yöneticiler sudo ile bu makinede her şeyi değiştirebilir.'), t('Yönetici yap')))) return
    if (d!.mac) return sudo(`dseditgroup -o edit -${u.admin ? 'd' : 'a'} ${s.q(u.name)} -t user admin`)
    const g = `$(getent group sudo >/dev/null && echo sudo || echo wheel)`
    sudo(u.admin ? `gpasswd -d ${s.q(u.name)} ${g}` : `usermod -aG ${g} ${s.q(u.name)}`)
  }
  function menu(e: MouseEvent, u: User) {
    ui.menu = { x: e.clientX, y: e.clientY, items: [
      { label: t('Parolasını değiştir'), act: () => (u.name === d!.me ? (s.run('passwd', true).catch(ui.fail), s.term.x.focus()) : sudo(`passwd ${s.q(u.name)}`)) },
      { label: u.admin ? t('Yöneticilikten çıkar') : t('Yönetici yap…'), off: u.uid === 0 || (u.admin && u.name === d!.me), act: () => admin(u) }, null,
      { label: t('Kullanıcıyı sil…'), danger: true, off: u.uid === 0 || u.name === d!.me || u.system, act: () => remove(u) },
    ] }
  }
</script>

<div class="app">
  <header><button class="btn" disabled={!d || !s.canRun} onclick={add}>{t('Kullanıcı ekle')}</button><label><input type="checkbox" bind:checked={system} /><span>{t('Sistem hesapları')}<Help text={t('İnsanların değil, servislerin kullandığı hesaplar. Silmek ya da değiştirmek servisleri bozabilir.')} /></span></label></header>
  <div class="scroll">
    {#if d}
      <table>
        <thead><tr><th>{t('Kullanıcı')}</th><th>{t('Yetki')}<Help text={t('Yönetici: sudo ile makinenin her ayarını değiştirebilir. Standart: yalnız kendi dosyalarını yönetir.')} /></th><th class="n">UID<Help text={t('Kullanıcının sistemdeki numarası. 0 her zaman root, yani tam yetkili hesaptır.')} /></th><th></th></tr></thead>
        <tbody>{#each list as u (u.name)}<tr oncontextmenu={(e) => menu(e, u)}><td><b>{u.name}</b>{#if u.name === d.me}&nbsp;<span class="sub">{t('(sen)')}</span>{:else if u.online}&nbsp;<span class="sub">{t('oturumu açık')}</span>{/if}</td><td>{u.admin ? t('Yönetici') : u.system ? t('Sistem') : t('Standart')}</td><td class="n sub">{u.uid}</td><td class="n"><button class="btn sm" disabled={!s.canRun} onclick={(e) => menu(e, u)}>{t('Düzenle')}</button></td></tr>{/each}</tbody>
      </table>
      <p class="sub">{t('Üyesi olduğun gruplar: {0}', d.groups.join(', '))}</p>
    {/if}
  </div>
</div>

<style>
  label { display: flex; gap: 6px; align-items: center; }
  p { padding: 14px; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .sm { height: 26px; padding: 0 8px; font-size: 13px; }
</style>
