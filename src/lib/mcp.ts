/** MCP isteğindeki komutu tanıma: bildiğimiz işler kendi ekranı ve kendi düğmesiyle sorulur. */
import type { AppId } from './session.svelte'

export interface Card { title: string; verb: string; app?: AppId; danger: boolean; known: boolean }
const verbs: Record<string, string> = { start: 'Başlat', stop: 'Durdur', restart: 'Yeniden başlat', reload: 'Yeniden yükle', enable: 'Açılışta başlat', disable: 'Açılışta başlatma' }

/** Geri dönüşü zor ya da makineyi etkileyen işler */
export const risky = (c: string) =>
  /(^|[\s;|&(/])(rm|dd|mkfs[.\w]*|shred|fdisk|parted|wipefs|shutdown|reboot|halt|poweroff|killall|pkill|kill)\s|>\s*\/dev\/(sd|nvme|disk)|\|\s*(sudo\s+)?(ba|z|da)?sh\b|\bgit\s+(reset\s+--hard|clean|push\s+.*(-f\b|--force))|\bdrop\s+(table|database)\b|\bdiskutil\s+(erase|partition)|\bchmod\s+(-R\s+)?777|\bdocker\s+(system\s+prune|rm|volume\s+rm)|\bfind\b.*-delete/i.test(c + ' ')

export function classify(command: string): Card {
  const c = command.trim()
  const raw: Card = { title: 'Şu komutu çalıştırmak istiyor', verb: 'Çalıştır', danger: risky(c), known: false }
  // Birleşik komutun yalnız ilk parçasına bakıp yanıltıcı bir düğme gösterme
  if (/[|&;<>()$`\n\\]/.test(c)) return raw
  const w = c.replace(/^sudo\s+/, '').split(/\s+/)
  const args = w.filter((x) => !x.startsWith('-'))
  const [a, b, d] = args
  const service = (v: string | undefined, what: string | undefined): Card | null =>
    v && what && verbs[v] ? { title: 'Bir servisi yönetmek istiyor', verb: verbs[v], app: 'services', danger: v === 'stop' || v === 'disable', known: true } : null
  if (a === 'systemctl' || a === 'docker') return service(b, d) ?? raw
  if (a === 'brew' && b === 'services') return service(d, args[3]) ?? raw
  if (a === 'service') return service(d, b) ?? raw
  if (['apt', 'apt-get', 'dnf', 'yum', 'zypper', 'brew', 'apk', 'pacman'].includes(a)) {
    const op = a === 'pacman' ? (/^-S[yu]*$/.test(w[1]) ? 'install' : /^-R/.test(w[1]) ? 'remove' : '') : b
    const pkg = a === 'pacman' ? b : d
    if (pkg && ['install', 'add'].includes(op)) return { title: 'Uygulama kurmak istiyor', verb: 'Kur', app: 'apps', danger: false, known: true }
    if (pkg && ['remove', 'uninstall', 'purge', 'del', 'autoremove'].includes(op)) return { title: 'Uygulama kaldırmak istiyor', verb: 'Kaldır', app: 'apps', danger: true, known: true }
    return raw
  }
  if (['chmod', 'chown', 'chgrp'].includes(a)) return { title: 'Dosya izinlerini değiştirmek istiyor', verb: 'Uygula', app: 'files', danger: /(^|\s)-\w*R|777/.test(c), known: true }
  if (['kill', 'killall', 'pkill'].includes(a)) return { title: 'Bir programı kapatmak istiyor', verb: 'Sonlandır', app: 'system', danger: true, known: true }
  if (a === 'rm') return { title: 'Dosya silmek istiyor', verb: 'Kalıcı olarak sil', app: 'files', danger: true, known: true }
  return raw
}

/** Tam birer kez geçen parçaları değiştirir; tutmayan parça hatadır (yanlış yere yazmamak için). */
export function applyEdits(text: string, edits: { old_text: string; new_text: string }[]): string {
  for (const [i, x] of edits.entries()) {
    const old = String(x.old_text ?? '').replaceAll('\r\n', '\n')
    const at = old ? text.indexOf(old) : -1
    if (at < 0) throw `edits[${i}].old_text was not found in the file.`
    if (text.indexOf(old, at + 1) >= 0) throw `edits[${i}].old_text occurs more than once; include more surrounding text.`
    text = text.slice(0, at) + String(x.new_text ?? '').replaceAll('\r\n', '\n') + text.slice(at + old.length)
  }
  return text
}
