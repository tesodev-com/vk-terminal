/** Hata veren komutu sade dille açıklar, varsa düzeltme önerir. Çıktı güvenilmezdir: ondan alınan her parça dar bir kalıpla süzülür. */
import { about } from './explain'
import type { AppId } from './session.svelte'

export interface Issue { why: string; args: (string | number)[]; fix?: string; app?: AppId; seed?: string }
const common = [...Object.keys(about), 'screen', 'tmux', 'htop', 'ifconfig', 'traceroute', 'nslookup', 'dig', 'java', 'ruby', 'go', 'php', 'composer', 'kubectl', 'terraform', 'code', 'source', 'alias']

/** Harf yer değiştirmesini tek hata sayan uzaklık */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  return d[a.length][b.length]
}
function similar(w: string): string | undefined {
  const max = w.length <= 4 ? 1 : 2
  return w.length < 2 ? undefined : common.map((c) => [distance(w, c), c] as const).filter(([n]) => n <= max).sort((a, b) => a[0] - b[0])[0]?.[1]
}

export function diagnose(cmd: string, code: number, output: string, mac: boolean): Issue | null {
  // Ctrl+C, ya da "bulunamadı" anlamına gelen 1: hata değil
  if (!code || code === 130 || code === 141 || (code === 1 && !output.trim())) return null
  const c = cmd.trim()
  const out = output.slice(-6000)
  const has = (re: RegExp) => re.exec(out)
  const is = (why: string, args: (string | number)[] = [], more: Partial<Issue> = {}): Issue => ({ why, args, ...more })
  const simple = !/[|&;<>()$`\n]/.test(c)
  let m: RegExpExecArray | null

  if (code === 127 || has(/command not found|Unknown command/)) {
    const w = (/command not found: ([\w.+-]+)/.exec(out) ?? /([\w.+-]+): (?:command )?not found/.exec(out) ?? /Unknown command:? '?([\w.+-]+)/.exec(out))?.[1]
    if (!w) return is('Bu komut bulunamadı.')
    const s = similar(w)
    const at = s ? c.search(new RegExp(`(^|[\\s;|&])${w.replace(/[.+-]/g, '\\$&')}(?=$|\\s)`)) : -1
    if (s && at >= 0) return is('"{0}" diye bir komut yok. "{1}" mi demek istedin?', [w, s], { fix: c.slice(0, at) + c.slice(at).replace(w, s) })
    return is('"{0}" bu makinede kurulu değil ya da adı yanlış yazılmış.', [w], { app: 'apps', seed: w })
  }
  if (has(/REMOTE HOST IDENTIFICATION HAS CHANGED/)) return is('Sunucunun kimliği son bağlantıdan beri değişmiş. Sunucu yeniden kurulmuş olabilir; emin değilsen bağlanma, araya biri girmiş olabilir.')
  if (has(/Permission denied \((publickey|password)/)) return is('Sunucu girişi reddetti. Kullanıcı adını, parolayı ya da SSH anahtarını kontrol et.')
  if (code === 126 && (m = /^(\.{0,2}\/[\w./-]+)/.exec(c))) return is('Dosya çalıştırılabilir değil.', [], { fix: `chmod +x ${m[1]} && ${c}` })
  if (has(/Cannot connect to the Docker daemon|docker daemon running/i)) return is('Docker çalışmıyor.', [], { fix: mac ? 'open -a Docker' : 'sudo systemctl start docker' })
  if ((m = has(/(?:EADDRINUSE|[Aa]ddress already in use|port is already allocated)/))) {
    const p = /(?:EADDRINUSE|already in use|bind|listen)[^\n]{0,80}?:(\d{2,5})\b/.exec(out)?.[1]
    return p ? is('{0} portunu başka bir program kullanıyor.', [p], { fix: `lsof -nP -iTCP:${p} -sTCP:LISTEN`, app: 'network' }) : is('Bu portu başka bir program kullanıyor.', [], { app: 'network' })
  }
  if (has(/No space left on device/i)) return is('Diskte yer kalmadı.', [], { app: 'disks' })
  if (/^git\b/.test(c)) {
    if (has(/not a git repository/i)) return is('Bu klasör bir Git deposu değil. Projenin klasörüne geç.')
    if ((m = has(/git push --set-upstream ([\w.-]+) ([\w./-]+)/))) return is('Bu dal sunucuda henüz yok.', [], { fix: `git push --set-upstream ${m[1]} ${m[2]}` })
    if (has(/non-fast-forward|fetch first|tip of your current branch is behind/)) return is('Sunucuda sende olmayan kayıtlar var. Önce onları al.', [], { fix: 'git pull' })
    if (has(/Please commit your changes or stash them/)) return is('Kaydedilmemiş değişikliklerin bu işlemle çakışıyor. Önce onları kaydet.', [], { app: 'git' })
    if (has(/CONFLICT|Automatic merge failed/)) return is('Aynı satırlar iki tarafta da değişmiş. Çakışan dosyaları düzeltip kaydet.', [], { app: 'git' })
    if (has(/did not match any file\(s\) known to git|invalid reference/)) return is('Bu adda bir dal ya da dosya yok.', [], { app: 'git' })
    if (has(/unable to auto-detect email address|Please tell me who you are/)) return is('Git adını ve e-postanı bilmiyor. Terminaldeki iki komutla bir kez tanıtman gerekiyor.')
  }
  if ((m = has(/Missing script: "?([\w:.-]+)/))) return is('Projede "{0}" adlı betik yok. Olanları listeleyebilirsin.', [m[1]], { fix: 'npm run' })
  if (has(/(ENOENT|Could not read)[^\n]*package\.json|No package\.json/i)) return is('Bu klasörde package.json yok. Projenin klasörüne geç.')
  if (/^(node|npm|pnpm|yarn|npx)\b/.test(c) && has(/Cannot find (module|package)|ERR_MODULE_NOT_FOUND/)) return is('Projenin paketleri eksik.', [], { fix: /^(pnpm|yarn)/.exec(c)?.[0] === 'pnpm' ? 'pnpm install' : /^yarn/.test(c) ? 'yarn install' : 'npm install' })
  if ((m = has(/No module named '?([A-Za-z_]\w*)/))) return is('Python "{0}" modülünü bulamadı. Kurulu olmayabilir; paket adı modül adından farklı olabilir.', [m[1]])
  if (has(/no matches found:/)) return is('Kabuk * ? [ ] işaretlerini dosya adı sandı ve eşleşen bulamadı. O parçayı tırnak içine al.', [], simple ? { fix: `noglob ${c}` } : {})
  if (has(/Could not resolve host|Name or service not known|nodename nor servname|Temporary failure in name resolution/i)) return is('Sunucu adı bulunamadı. Adresi ya da internet bağlantını kontrol et.', [], { app: 'network' })
  if (has(/Connection refused/i)) return is('Makineye ulaşıldı ama o portta dinleyen bir program yok.', [], { app: 'network' })
  if (has(/(Operation|Connection) timed out/i)) return is('Sunucu yanıt vermedi. Kapalı olabilir ya da bir güvenlik duvarı engelliyor olabilir.', [], { app: 'network' })
  if (/^rmdir\b/.test(c) && has(/not empty/i)) return is('Klasör boş değil, bu yüzden silinmedi.')
  if (simple && /^cp\s/.test(c) && has(/is a directory|omitting directory/i)) return is('Klasör kopyalamak için -R gerekir.', [], { fix: c.replace(/^cp/, 'cp -R') })
  if (simple && /^rm\s/.test(c) && has(/is a directory/i)) return is('Bu bir klasör. İçindekilerle birlikte silmek için -r gerekir.', [], { fix: c.replace(/^rm/, 'rm -r') })
  if (simple && /^mkdir\s/.test(c) && has(/No such file or directory/)) return is('Üst klasör yok. -p onu da oluşturur.', [], { fix: c.replace(/^mkdir/, 'mkdir -p') })
  if (has(/permission denied|operation not permitted|must be root|are you root/i) && !/^sudo\b/.test(c)) return is('Buna yetkin yok. Yönetici olarak yinelemek işe yarayabilir; komuta güveniyorsan dene.', [], simple ? { fix: `sudo ${c}` } : {})
  if ((m = has(/([^\s:'"][^:'"\n]{0,120}): No such file or directory|no such file or directory: ([^\n]{1,120})/i))) return is('"{0}" bulunamadı. Adı ya da bulunduğun klasörü kontrol et.', [(m[1] ?? m[2]).trim()])
  if (code === 137) return is('Program zorla kapatıldı. Bellek yetmemiş olabilir.', [], { app: 'system' })
  if (code === 139) return is('Program kendi içindeki bir hatayla çöktü.')
  if (has(/syntax error|parse error|unexpected (end of file|token)/i) && (code === 2 || code === 1) && !/^(python|node|ruby)/.test(c)) return is('Komutun yazımında bir hata var. Kapanmamış tırnak ya da parantez olabilir.')
  if ((m = has(/(?:unrecognized|illegal|invalid|unknown) option:?(?: --)? ?['"`]?([\w-]+)/i))) return is('Bu komut "{0}" seçeneğini tanımıyor. macOS ve Linux sürümleri farklı olabilir.', [m[1]])
  return null
}
