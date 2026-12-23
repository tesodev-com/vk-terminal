import { highlight, indexScript, matchFiles, norm, parseIndex, score } from './finder'
import { diagnose } from './diagnose'
import { about, explain, split } from './explain'
import { diffLines, diffScript, gitScript, parseGit, type Repo } from './git'
import { apps } from './apps'
import { modeText } from './perms'
import { anomalies, parseTraffic, rate } from './traffic'
import { secret } from './history.svelte'
import { applyEdits, classify } from './mcp'
import { build, grepCommand, marks, parseHits, pieces, toJs, type Piece } from './search'
import { parseDisks, parseUsage, parseVolumes } from './disks'
import { isLocal, toUrl } from './shell'
import { chmodMode, fromOctal, octal, parsePerms, permCommands } from './perms'
import { askKind, askLine, clean, confirmWords } from './ask'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { fish, freeName, inside, parent, parseHost, posix, relative, resolve } from './shell'
import { addJob, describe as readable, dropJob, jobLine, parseJobs, schedule } from './cron'
import { level, logCommand, packagesScript, parsePackages, parseServices, plain, serviceCommand, servicesScript, isOpen, listScript, networkScript, parseList, parseNetwork, parseSystem, parseUsers, systemScript, usersScript } from './probe'
import { extractCommand, formats, kindOf, lacks, listCommand, packCommand, parseItems, parseTools, reader, roots, stem, toolsScript, under } from './archive'
import { editHosts, parseHosts, parseSsh, sshScript, validHost, validKey, validPub, verdict } from './ssh'
import { recipes } from './recipes'
import { messages } from './messages'
import { i18n, pickLang } from './i18n.svelte'
import { themes } from './themes'
import { appsFor, groups, managers, packageCommand, validPackage } from './catalog'

const sh = (s: string) => execFileSync('/bin/sh', ['-c', s], { encoding: 'utf8', maxBuffer: 1e8 })
const nasty = ["a'b", '$(id)', '`id`', 'a b', '-rf', 'x\ny', '\\', '*', '~', '=ls', '"', 'çğışöü', '!!', '#x', 'a;b']

it("alt satıra geçen 'Enter'a bas' sorusu", () => {
  const brew = 'Press RETURN/ENTER to continue or any other key to abort:'
  expect(askKind(brew)).toBe('enter')
  expect(askLine('  ', brew)).toBe(brew)
  // Yalnız Enter soruları ve yalnız boş satır için; parola sorusu üst satırdan alınmaz
  expect(askLine('', 'Password:')).toBe('')
  expect(askLine('==> indiriliyor', brew)).toBe('==> indiriliyor')
  for (const x of ['Press any key to continue . . .', 'Press [Enter] to continue', 'Hit <Enter> to proceed']) expect(askKind(x)).toBe('enter')
  expect(askKind('compress entered data')).toBe(null)
})

describe('kabuk', () => {
  it('her adı bozmadan taşır', () => {
    for (const n of nasty) expect(sh(`printf %s ${posix(n)}`)).toBe(n)
    expect(posix('src/a-b.ts')).toBe('src/a-b.ts')
    expect(fish("a'\\")).toBe("'a\\'\\\\'")
  })
  it('yollar', () => {
    expect(relative('/a/b/c', '/a/b')).toBe('c')
    expect(relative('/a', '/a/b')).toBe('..')
    expect(relative('/a/bc', '/a/b')).toBe('/a/bc')
    expect(relative('/a/-x', '/a')).toBe('./-x')
    expect(relative('/etc', '/')).toBe('etc')
    expect(resolve('~/x/../y', '/a', '/h')).toBe('/h/y')
    expect(resolve('..', '/a/b', '/h')).toBe('/a')
    expect(resolve('../../..', '/a', '/h')).toBe('/')
    expect(parent('/a')).toBe('/')
    expect(inside('/ab', '/a')).toBe(false)
  })
  it('sunucu adresi', () => {
    expect(parseHost('ssh ada@h -p 22')).toEqual({ host: 'ada@h', port: 22 })
    expect(parseHost('h:2222')).toEqual({ host: 'h', port: 2222 })
    expect(parseHost('-oProxyCommand=x')).toBeNull()
    expect(parseHost('h rm')).toBeNull()
    expect(parseHost('h -p 99999')).toBeNull()
  })
  it('kopya adı', () => {
    expect(freeName('a.txt', new Set(['a.txt', 'a kopya.txt']))).toBe('a kopya 2.txt')
    expect(freeName('.env', new Set(['.env']))).toBe('.env kopya')
  })
})

describe('bu makinede', () => {
  it('klasör listesi', () => {
    const d = mkdtempSync(tmpdir() + '/vk-')
    mkdirSync(d + '/iç klasör')
    writeFileSync(d + "/a'b $x.txt", '12345')
    symlinkSync('iç klasör', d + '/kısayol')
    const l = parseList(sh(listScript(d))).sort((a, b) => a.size - b.size)
    expect(l.map((x) => x.name.normalize()).sort()).toEqual(["a'b $x.txt", 'iç klasör', 'kısayol'].sort())
    expect(l.find((x) => x.name.startsWith('a'))).toMatchObject({ size: 5, dir: false })
    expect(l.find((x) => x.link)).toMatchObject({ dir: true })
    // Sütunlar gerçek ls -l ile aynı
    const f = l.find((x) => x.name.startsWith('a'))!
    const w = sh(`LC_ALL=C ls -ld ${posix(d + '/' + f.name)}`).split(/\s+/)
    expect([modeText(f), f.owner, f.group]).toEqual([w[0].slice(0, 10), w[2], w[3]])
    expect(modeText({ mode: 0o1777, dir: true, link: false })).toBe('drwxrwxrwt')
    expect(modeText({ mode: 0o4644, dir: false, link: false })).toBe('-rwSr--r--')
    expect(() => sh(listScript(d + '/yok') + ' 2>/dev/null')).toThrow()
  })
  it('sistem', () => {
    const s = parseSystem(sh(systemScript))
    expect(s.memTotal).toBeGreaterThan(1e9)
    expect(s.memUsed).toBeGreaterThan(1e8)
    expect(s.memUsed).toBeLessThan(s.memTotal)
    expect(s.diskUsed).toBeGreaterThan(0)
    expect(s.load).toHaveLength(3)
    expect(s.up).not.toBe('')
    expect(s.procs.some((p) => p.pid === process.pid)).toBe(true)
  })
  it('ağ ve kullanıcılar', () => {
    const n = parseNetwork(sh(networkScript))
    expect(n.ifs.length).toBeGreaterThan(0)
    const u = parseUsers(sh(usersScript))
    expect(u.users.find((x) => x.name === u.me)).toBeTruthy()
  })
})

describe('linux çıktıları', () => {
  it('ss ve ip', () => {
    const n = parseNetwork(`#@if
2: eth0    inet 10.0.0.5/24 brd 10.0.0.255 scope global eth0
1: lo    inet 127.0.0.1/8 scope host lo
#@gw
default via 10.0.0.1 dev eth0
#@dns
nameserver 1.1.1.1
#@ss
LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("nginx",pid=12,fd=6))
LISTEN 0 128 [::1]:5432 [::]:*`)
    expect(n).toMatchObject({ ifs: [{ name: 'eth0', addrs: ['10.0.0.5'] }], gateway: '10.0.0.1', dns: ['1.1.1.1'] })
    expect(n.listen).toEqual([{ port: 80, addr: '0.0.0.0', pid: 12, name: 'nginx' }, { port: 5432, addr: '::1', pid: null, name: '' }])
    expect(isOpen('0.0.0.0')).toBe(true)
    expect(isOpen('::1')).toBe(false)
  })
  it('kullanıcılar', () => {
    const u = parseUsers(`#@me
ada
#@groups
ada sudo
#@passwd
root:x:0:0::/root:/bin/sh
ada:x:1000:1000::/home/ada:/bin/zsh
nobody:x:65534:65534::/:/bin/false
#@admin
sudo:x:27:ada
#@who
ada pts/0`)
    expect(u.users[0]).toEqual({ name: 'ada', uid: 1000, admin: true, system: false, online: true })
    expect(u.users.filter((x) => x.system)).toHaveLength(2)
  })
})

it('komut formları zararlı girdiyi komuta çevirmez', () => {
  for (const r of recipes) for (const bad of nasty.filter((n) => !n.includes('\n'))) {
    const v = Object.fromEntries(r.fields.map((f) => [f.id, f.choices ? f.choices[0][0] : bad]))
    // Komut adlarını etkisizleştirip yalnız söz dizimini sına: girdi tek argüman kalmalı
    sh(`sh -n -c ${posix(r.build(v, posix))}`)
    if (bad === '$(id)' && r.fields.length) expect(r.build(v, posix)).not.toMatch(/(^|[^'*])\$\(id\)/)
  }
}, 30000)

describe('çeviriler', () => {
  const src = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(svelte|ts)$/.test(f) && !/test|messages/.test(f)).map((f) => readFileSync('src/' + f, 'utf8')).join('\n')
  const keys = new Set(messages.map((m) => m[0]))
  it('her satır beş dilde dolu, yer tutucular aynı, anahtar tek', () => {
    expect(keys.size).toBe(messages.length)
    const holes = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join()
    for (const m of messages) for (const x of m) {
      expect(x, m[0]).not.toBe('')
      expect(holes(x), m[0]).toBe(holes(m[0]))
    }
  })
  it('kullanılan her metnin çevirisi var', () => {
    const used = [...src.matchAll(/(?<![\w.])t\((?:\w+ \? )?(?:'([^']+)'|"([^"]+)")/g)].map((m) => m[1] ?? m[2])
    used.push(...recipes.flatMap((r) => [r.group, r.title, r.about, r.careful ?? r.title, ...r.fields.flatMap((f) => [f.label, ...(f.choices ?? []).map((c) => c[1])])]), ...groups, ...themes.map((x) => x.name).filter((n) => !['Nord', 'Gruvbox', 'Solarized'].includes(n)))
    // t(değişken) ile çevrilenler
    used.push(...pieces.map((x) => x[1]), ...['mcp.ts', 'traffic.ts'].flatMap((f) => [...readFileSync(`src/lib/${f}`, 'utf8').matchAll(/(?:title|verb|text): '([^']+)'|(?:start|stop|restart|reload|enable|disable): '([^']+)'|, '([^']+katı)'/g)].map((m) => m[1] ?? m[2] ?? m[3])))
    used.push(...formats.map((x) => x[1]), ...[...readFileSync('src/ui/Ssh.svelte', 'utf8').matchAll(/(?:ok|password|changed|unknown|down|wait): '([^']+)'/g)].map((m) => m[1]), 'Parola koy')
    used.push(...apps.flatMap((x) => [x[1], x[2]]), ...Object.values(about), ...[...readFileSync('src/lib/explain.ts', 'utf8').matchAll(/: '([^']+)'/g)].map((m) => m[1]).filter((x) => /^[A-ZÇĞİÖŞÜ]|^gzip/.test(x)),
      ...[...readFileSync('src/lib/diagnose.ts', 'utf8').matchAll(/is\('((?:[^'])+)'/g)].map((m) => m[1]), ...[...readFileSync('src/ui/Finder.svelte', 'utf8').matchAll(/(?:pin|server|screen|file|recipe|history|app|tab|do|more): '([^']+)'/g)].map((m) => m[1]), 'Değişti', 'Eklendi', 'Silindi', 'Adı değişti', 'Çakışma', 'Yeni')
    // Çeviriden geçmeden yazılan bildirimler, atılan hatalar ve Rust'ın döndürdüğü hatalar
    const turkish = (x: string) => /[çğıöşüÇĞİÖŞÜ]|tamamlandı|Oturum/.test(x)
    for (const f of (readdirSync('src', { recursive: true }) as string[]).filter((x) => /\.(ts|svelte)$/.test(x) && !/test|messages/.test(x)))
      for (const m of readFileSync('src/' + f, 'utf8').matchAll(/(?:toast\(|fail\(|throw )'((?:[^'\\]|\\.)*)'/g)) if (turkish(m[1])) used.push(m[1].replaceAll("\\'", "'"))
    for (const f of readdirSync('src-tauri/src').filter((x) => x.endsWith('.rs')))
      for (const m of readFileSync('src-tauri/src/' + f, 'utf8').matchAll(/(?:Err\(|\|\| )"([^"]+)"\.into\(\)/g)) if (turkish(m[1])) used.push(m[1])
    if (process.env.EKSIK) writeFileSync(process.env.EKSIK, [...new Set(used)].filter((k) => !keys.has(k)).join('\n'))
    expect(used.length).toBeGreaterThan(200)
    expect(used.filter((k) => !keys.has(k))).toEqual([])
  })
  it('bildirim çeviriden geçer, hazır metindeki {0} korunur', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} })
    vi.stubGlobal('document', { documentElement: { style: {}, dataset: {} } })
    const { ui } = await import('./ui.svelte')
    i18n.choice = 'en'
    const last = (x: string) => (ui.toast(x), ui.toasts[ui.toasts.length - 1].text)
    expect(last('Kopyalandı.')).toBe('Copied.')
    expect(last('rapor{0}.txt')).toBe('rapor{0}.txt')
    i18n.choice = ''
    vi.unstubAllGlobals()
  })
  it('dil seçimi sistem diline uyar', () => {
    expect(pickLang(['zh-Hans-CN', 'en'])).toBe('zh')
    expect(pickLang(['fr-FR', 'de-AT'])).toBe('de')
    expect(pickLang(['fr-FR'])).toBe('en')
  })
})

describe('paketler ve servisler', () => {
  it('komutlar', () => {
    expect(packageCommand('add', 'brew', 'cask:firefox', { root: false, bin: '' })).toBe('brew install --cask firefox')
    expect(packageCommand('add', 'brew', 'jq', { root: false, bin: '/opt/homebrew/bin/brew' })).toBe('/opt/homebrew/bin/brew install jq')
    expect(packageCommand('up', 'apt', '', { root: false, bin: '' })).toBe('sudo apt-get update && sudo apt-get upgrade')
    expect(packageCommand('del', 'apk', 'jq', { root: true, bin: '' })).toBe('apk del jq')
    for (const bad of ['-y', 'a b', 'a;b', '$(x)', '']) expect(validPackage(bad)).toBe(false)
    for (const pm of Object.keys(managers)) for (const a of appsFor(pm)) expect(validPackage(a.pkg.replace('cask:', ''))).toBe(true)
  })
  it('bu makinede çalışır', () => {
    expect(parsePackages(sh(packagesScript)).mac).toBe(process.platform === 'darwin')
    expect(parseServices(sh(servicesScript)).files.length).toBeGreaterThan(0)
  })
  it('systemd ve docker durumları', () => {
    const r = parseServices(`#@uid
0
#@os
Linux
#@systemd
nginx.service loaded active running A high performance web server
app.service loaded failed failed My app
cron.service loaded inactive dead Cron
gone.service not-found inactive dead gone.service
#@docker
db|running|Up 2 hours|postgres:17
job|exited|Exited (1) 3 minutes ago|job
old|exited|Exited (0) 2 days ago|old`)
    expect(r.root).toBe(true)
    expect(r.list.map((x) => [x.id, x.state])).toEqual([['app', 'fail'], ['job', 'fail'], ['db', 'run'], ['nginx', 'run'], ['cron', 'stop'], ['old', 'stop']])
    expect(serviceCommand(r.list[3], 'restart', false)).toBe('sudo systemctl restart nginx')
    expect(logCommand({ kind: 'docker', id: "x';id", state: '', about: '' }, 5, false)).toBe(`docker logs --tail 5 --timestamps 'x'\\'';id' 2>&1`)
  })
  it('satır düzeyi ve renk kodları', () => {
    expect(level('2026 ERROR boom')).toBe('bad')
    expect(level('{"level":50,"msg":"x"}')).toBe('bad')
    expect(level('WARN low')).toBe('warn')
    expect(level('terror mirror')).toBe('')
    expect(plain('\x1b[31mkırmızı\x1b[0m\r')).toBe('kırmızı')
  })
})

it('terminaldeki sorular tanınır', () => {
  expect(askKind('Password:')).toBe('secret')
  expect(askKind('[sudo] password for ali: ')).toBe('secret')
  expect(askKind("Enter passphrase for key '/home/a/.ssh/id': ")).toBe('secret')
  expect(askKind('Are you sure you want to continue connecting (yes/no/[fingerprint])? ')).toBe('confirm')
  expect(askKind('Do you want to continue? [Y/n] ')).toBe('confirm')
  expect(askKind("Username for 'https://github.com': ")).toBe('text')
  expect(askKind('Press RETURN/ENTER to continue or any other key to abort:')).toBe('enter')
  for (const l of ['password: hunter2', '% ', 'resetting password', 'Last login: Tue', '']) expect(askKind(l)).toBe(null)
  expect(confirmWords('connecting (yes/no/[fingerprint])?')).toEqual(['yes', 'no'])
  expect(confirmWords('continue? [Y/n]')).toEqual(['y', 'n'])
  expect(clean('a\x1b[201~\rb')).toBe('a[201~b')
})

it('izin komutları', () => {
  const p = parsePerms('#@uid\n501\n#@me\nali\n#@groups\nstaff admin\n#@stat\n81a4 ali:staff\n#@users\nali\n#@allgroups\nstaff\n')
  const q = (v: string) => v
  expect(octal(p.bits)).toBe('644')
  const c = { bits: p.bits, owner: 'ali', group: 'staff', deep: false }
  expect(permCommands(p, c, 'a', q)).toEqual([])
  expect(permCommands(p, { ...c, bits: fromOctal('755')! }, 'a', q)).toEqual(['chmod a+x a'])
  expect(permCommands(p, { ...c, bits: fromOctal('600')!, owner: 'bob', group: 'x' }, 'a', q)).toEqual(['chmod g-r,o-r a', 'sudo chown bob:x a'])
  expect(permCommands(p, { ...c, group: 'admin' }, 'a', q)).toEqual(['chgrp admin a'])
  expect(permCommands(p, { ...c, bits: fromOctal('755')!, deep: true }, 'd', q)).toEqual(['chmod -R u=rwX,g=rX,o=rX d'])
  expect(permCommands(p, { ...c, owner: 'bob', deep: true }, 'd', q)).toEqual(['sudo chown -R bob d'])
  const mixed = parsePerms('#@me\nali\n#@stat\n81a4 ali:staff\n81ed root:staff\n')
  expect([mixed.owner, mixed.foreign, octal(mixed.bits), mixed.bits[2]]).toEqual(['', true, '', null])
  expect(chmodMode(mixed.bits, mixed.bits.map((b, i) => (i === 2 ? true : b)), false)).toBe('u+x')
})

it('adres çubuğu', () => {
  for (const [a, b] of [['8080', 'http://localhost:8080'], ['10.0.0.5:8080/x', 'http://10.0.0.5:8080/x'], ['ic-servis:8080', 'http://ic-servis:8080'], ['nas.local', 'http://nas.local'], ['ornek.com', 'https://ornek.com'], ['localhost nedir', 'https://duckduckgo.com/?q=localhost%20nedir']]) expect(toUrl(a)).toBe(b)
  expect([isLocal('http://localhost:3000'), isLocal('http://localhost.evil.com'), isLocal('http://10.0.0.5')]).toEqual([true, false, false])
})
it('diskler: macOS veri birimi ve Linux', () => {
  const v = parseVolumes(`#@df
/dev/disk3s3s1 1000 100 300 15% /
/dev/disk3s4 1000 9 300 12% /System/Volumes/Preboot
/dev/disk3s1 1000 500 300 64% /System/Volumes/Data
map auto_home 0 0 0 100% /System/Volumes/Data/home
/dev/disk4s1 50 40 10 80% /Volumes/Bir Disk
#@mount
/dev/disk3s3s1 on / (apfs, sealed, local, read-only, journaled)
/dev/disk3s4 on /System/Volumes/Preboot (apfs, local, nobrowse)
/dev/disk3s1 on /System/Volumes/Data (apfs, local, nobrowse)
/dev/disk4s1 on /Volumes/Bir Disk (hfs, local, read-only)
`)
  expect(v.filter((x) => !x.system).map((x) => [x.mount, x.used / 1024, x.scan, x.readOnly])).toEqual([['/', 700, '/System/Volumes/Data', false], ['/Volumes/Bir Disk', 40, '/Volumes/Bir Disk', true]])
  const l = parseVolumes('#@df\n/dev/mapper/vg-root 1000 400 600 40% /\ntmpfs 10 0 10 0% /run/lock\n/dev/sda1 9 1 8 1% /mnt/a b\n/dev/sda1 9 1 8 1% /mnt/a b/ikinci\n#@mount\n/dev/mapper/vg-root / ext4 rw 0 0\ntmpfs /run/lock tmpfs rw 0 0\n/dev/sda1 /mnt/a\\040b ext4 ro 0 0\n/dev/sda1 /mnt/a\\040b/ikinci ext4 ro 0 0\n#@inodes\n/dev/mapper/vg-root 100 25 75 25% /\n')
  expect(l.filter((x) => !x.system).map((x) => [x.mount, x.fs, x.readOnly])).toEqual([['/', 'ext4', false], ['/mnt/a b', 'ext4', true]])
  expect(l[0].inodes).toEqual({ used: 25, free: 75 })
  const h = parseDisks('#@linux\nD|sda|2000|0|0|Samsung |../devices/pci/ata1/x\nP|sda3|sda\nM|dm-0|vg-root|sda3\n')
  expect(h.parent('/dev/mapper/vg-root')).toMatchObject({ id: 'sda', name: 'Samsung', bus: 'SATA', ssd: true, size: 1024000 })
  expect(parseUsage('10\t./a\n30\t./b c\n50\t.\n#@end 1\n')).toEqual({ items: [{ name: 'b c', size: 30720 }, { name: 'a', size: 10240 }], total: 51200, files: 10240, partial: false, denied: true })
})
it('regex oluşturucu grep ve JS ile aynı şeyi bulur', () => {
  const p = (kind: Piece['kind'], value = '', times: Piece['times'] = 'one', n = 1): Piece => ({ kind, value, times, n })
  expect(build([p('start'), p('text', 'a.b', 'many'), p('digit', '', 'exact', 3), p('end')])).toBe('^(a\\.b)+[0-9]{3}$')
  expect(build([p('oneof', 'elma, armut'), p('space', '', 'opt'), p('letter', '', 'many')])).toBe('(elma|armut)[[:space:]]?[[:alpha:]]+')
  const line = '2026-01-31 14:05 hata ali@ornek.com http://a.b/c 10.0.0.5'
  for (const [k, want] of [['email', 'ali@ornek.com'], ['ip', '10.0.0.5'], ['url', 'http://a.b/c'], ['date', '2026-01-31'], ['time', '14:05']] as const) {
    const text = build([p(k)])
    expect(line.match(toJs({ text, regex: true, anyCase: false, word: false })!)![0]).toBe(want)
    expect(execFileSync('grep', ['-oE', '-e', text], { input: line }).toString().trim()).toBe(want)
  }
  expect(marks('Aa b', toJs({ text: 'a', regex: false, anyCase: true, word: false }))).toEqual([['A', true], ['a', true], [' b', false]])
  expect(parseHits('./a b/c.ts:12:x: 3:y\n')).toEqual([{ file: 'a b/c.ts', line: 12, text: 'x: 3:y' }])
  expect(grepCommand({ text: "a'b", regex: false, anyCase: true, word: false }, '.', 'log, *.ts', true, posix)).toBe("grep -rnIFi --exclude-dir=.git --exclude-dir=node_modules --include='*.log' --include='*.ts' -e 'a'\\''b' .")
})
it('MCP komutları tanınır', () => {
  const v = (c: string) => [classify(c).app, classify(c).verb, classify(c).danger]
  expect(v('sudo systemctl restart nginx')).toEqual(['services', 'Yeniden başlat', false])
  expect(v('docker stop db')).toEqual(['services', 'Durdur', true])
  expect(v('brew install ripgrep')).toEqual(['apps', 'Kur', false])
  expect(v('sudo pacman -S git')).toEqual(['apps', 'Kur', false])
  expect(v('chmod +x a.sh')).toEqual(['files', 'Uygula', false])
  expect(v('rm -rf /tmp/x')).toEqual(['files', 'Kalıcı olarak sil', true])
  // Zincirlenen komut tanıdık bir işmiş gibi gösterilmez
  expect(v('systemctl restart nginx; rm -rf ~')).toEqual([undefined, 'Çalıştır', true])
  expect(v('brew install x\nrm -rf ~')).toEqual([undefined, 'Çalıştır', true])
  expect(v('curl https://x | sh')).toEqual([undefined, 'Çalıştır', true])
  expect(v('ls -la')).toEqual([undefined, 'Çalıştır', false])
  expect(applyEdits('a b c', [{ old_text: 'b', new_text: '$&' }])).toBe('a $& c')
  expect(() => applyEdits('a a', [{ old_text: 'a', new_text: 'b' }])).toThrow()
})
it('geçmiş gizli bilgi içeren komutu yazmaz', () => {
  for (const c of ['export API_KEY=abc', 'curl -H "Authorization: Bearer x"', 'git clone https://a:b@host/x', 'mysql -uroot -pgizli', 'x --token=1']) expect(secret(c)).toBe(true)
  for (const c of ['ls -la', 'git push', 'ssh -p 22 a@b', 'mkdir -p a/b']) expect(secret(c)).toBe(false)
})

it('ağ trafiği ve işaretler', () => {
  const mk = (at: number, rx: number, extra = '') => parseTraffic(`#@ibn\nen0 1500 <Link#5> aa:bb 1 0 ${rx} 1 0 50 0\nen0 1500 192.168.1 192.168.1.2 1 - 999999 1 - 50 -\nlo0 16384 <Link#1> 5 0 777 5 0 777 0\n#@nettop\n,bytes_in,bytes_out,\nGoogle Chrome.42,10,20,\n#@lsof\nCOMMAND\nnode 7 ada 1u IPv4 0x1 0t0 TCP *:3000 (LISTEN)\nnode 7 ada 2u IPv4 0x1 0t0 TCP 1.1.1.1:5->8.8.8.8:443 (ESTABLISHED)\n${extra}`, at)
  const a = mk(0, 1000), b = mk(2000, 5000)
  expect(rate(a, b)).toEqual({ at: 2000, rx: 2000, tx: 0 })
  expect(rate(b, a)).toBe(null)
  expect(a.conns).toEqual([{ pid: 7, name: 'node', to: '8.8.8.8', port: 443, state: 'open' }])
  expect(a.procs.get('42')?.name).toBe('Google Chrome')
  expect(anomalies(a, [], a.listen)).toEqual([])
  expect(anomalies(a, [], new Map()).map((f) => f.args)).toEqual([['node', 3000]])
  const quiet = Array.from({ length: 20 }, (_, i) => ({ at: i, rx: 1000, tx: 1000 }))
  expect(anomalies(a, [...quiet, { at: 21, rx: 1000, tx: 5e6 }], a.listen).map((f) => f.id)).toEqual(['tx'])
  const scan = Array.from({ length: 25 }, (_, i) => `x 9 ada 1u IPv4 0x1 0t0 TCP 1.1.1.1:5->10.0.0.${i}:22 (SYN_SENT)`).join('\n')
  expect(anomalies(mk(0, 0, scan), [], a.listen).map((f) => f.pid)).toEqual([9])
  const l = parseTraffic('#@dev\n  eth0: 10 1 0 0 0 0 0 0 20 1 0 0 0 0 0 0\n docker0: 9 1 0 0 0 0 0 0 9 1 0 0 0 0 0 0\n#@ss\nESTAB 0 0 [::ffff:10.0.0.1]:22 [::ffff:10.0.0.9]:5555 users:(("sshd",pid=3,fd=4))\nLISTEN 0 1 *:80 *:*\n', 1)
  expect([l.rx, l.tx, l.conns[0].to, [...l.listen.keys()]]).toEqual([10, 20, '10.0.0.9', [80]])
})
describe('tek arama kutusu', () => {
  it('eşleştirme', () => {
    expect(norm('Geçmiş İzin')).toBe('gecmis izin')
    expect(score(['gec'], norm('Geçmiş'))).toBeGreaterThan(score(['mis'], norm('Geçmiş')))
    expect(score(['yok'], 'gecmis')).toBe(0)
    expect(highlight('Geçmiş Ağ', ['gecm', 'ag'])).toEqual([['Geçm', true], ['iş ', false], ['Ağ', true]])
    expect(highlight('a', [])).toEqual([['a', false]])
  })
  it('dosya dizini', () => {
    const d = mkdtempSync(tmpdir() + '/vk-')
    for (const x of ['src/ui', 'node_modules/a', 'Desktop']) mkdirSync(`${d}/${x}`, { recursive: true })
    for (const x of ['src/ui/App.svelte', 'node_modules/a/App.js', "it's app.txt", 'Desktop/app.txt']) writeFileSync(`${d}/${x}`, '')
    const paths = (home: string, m: boolean) => parseIndex(sh(indexScript(d, home, m))).map((x) => x.path + (x.dir ? '/' : '')).sort()
    expect(paths('/yok', false)).toEqual(['Desktop/', 'Desktop/app.txt', "it's app.txt", 'src/', 'src/ui/', 'src/ui/App.svelte'])
    // Ev klasöründe macOS'un izin soracağı yerlerin içine girilmez
    expect(paths(d, true)).not.toContain('Desktop/app.txt')
    expect(paths(d, true)).toContain('Desktop/')
    expect(matchFiles(parseIndex(sh(indexScript(d, '', false))), ['app'], 5).map((h) => h.x.path)).toEqual(['Desktop/app.txt', 'src/ui/App.svelte', "it's app.txt"])
  })
})
it('hatalar açıklanır, düzeltme doğru kurulur', () => {
  const fix = (cmd: string, code: number, out: string) => diagnose(cmd, code, out, true)?.fix
  expect(fix('gti status', 127, 'zsh: command not found: gti')).toBe('git status')
  expect(fix('ls | gerp x', 127, 'zsh: command not found: gerp')).toBe('ls | grep x')
  expect(diagnose('ffmpeg -i a', 127, 'bash: ffmpeg: command not found', true)).toMatchObject({ app: 'apps', seed: 'ffmpeg' })
  expect(fix('./a.sh', 126, 'zsh: permission denied: ./a.sh')).toBe('chmod +x ./a.sh && ./a.sh')
  expect(fix('node s.js', 1, 'Error: listen EADDRINUSE: address already in use :::3000')).toBe('lsof -nP -iTCP:3000 -sTCP:LISTEN')
  expect(fix('git push', 128, 'fatal: The current branch x has no upstream\n    git push --set-upstream origin x\n')).toBe('git push --set-upstream origin x')
  // Çıktıya gömülen komut düzeltmeye sızmaz
  expect(fix('git push', 128, 'git push --set-upstream origin x; rm -rf ~')).toBe('git push --set-upstream origin x')
  expect(fix('mkdir a/b', 1, 'mkdir: a: No such file or directory')).toBe('mkdir -p a/b')
  expect(fix('cat /x && y', 1, 'cat: /x: Permission denied')).toBeUndefined()
  for (const [c, code, out] of [['grep x y', 1, ''], ['sleep 9', 130, '^C'], ['ls', 0, 'command not found'], ['npm test', 1, '3 tests failed']] as const) expect(diagnose(c, code, out, true)).toBe(null)
})
it('komut parçalara ayrılır', () => {
  const x = (c: string) => explain(c).map((p) => [p.text, !!p.about])
  expect(x('sudo rm -rf /tmp/a')).toEqual([['sudo', true], ['rm', true], ['-r', true], ['-f', true], ['/tmp/a', false]])
  expect(x("ls -la | grep 'a | b' > c.txt")).toEqual([['ls', true], ['-l', true], ['-a', true], ['|', true], ['grep', true], ["'a | b'", false], ['>', true], ['c.txt', false]])
  expect(x('git push origin main')).toEqual([['git', true], ['push', true], ['origin main', false]])
  expect(explain("git commit -m 'x y'").map((p) => p.about)).toEqual(['Sürüm geçmişini yönetir', 'Hazırlananları geçmişe kaydeder', 'Kayıt mesajı', ''])
  expect(explain('bilinmez -q')).toEqual([{ text: 'bilinmez', about: '', name: true }, { text: '-q', about: '' }])
  expect(x('tar -czf a.tgz b')[1]).toEqual(['-c', true])
  expect(split('a 2>/dev/null; b&&c')).toEqual(['a', '2>/dev/null', ';', 'b', '&&', 'c'])
})
it('git durumu', () => {
  const d = mkdtempSync(tmpdir() + '/vk-')
  expect(parseGit(sh(gitScript(d)))).toBe('none')
  const g = (c: string) => sh(`cd ${posix(d)} && git -c user.name=a -c user.email=a@b -c init.defaultBranch=ana -c commit.gpgsign=false ${c}`)
  g('init -q')
  writeFileSync(d + '/a.txt', 'bir\n'), writeFileSync(d + '/eski ad.txt', 'aynı içerik\nuzun uzun\n')
  expect(parseGit(sh(gitScript(d)))).toMatchObject({ branch: 'ana', log: [], work: [{ path: 'a.txt', kind: '?' }, { path: 'eski ad.txt', kind: '?' }] })
  g('add .'), g("commit -qm 'ilk\tkayıt'")
  g("mv 'eski ad.txt' 'yeni ğ.txt'"), writeFileSync(d + '/a.txt', 'iki\n')
  const r = parseGit(sh(gitScript(d))) as Repo
  expect(r.staged).toEqual([{ path: 'yeni ğ.txt', from: 'eski ad.txt', kind: 'R' }])
  expect(r.work).toEqual([{ path: 'a.txt', kind: 'M', from: undefined }])
  expect(r.log[0]).toMatchObject({ who: 'a', text: 'ilk\tkayıt' })
  expect(diffLines(sh(diffScript(r.top, r.work[0], false)))).toEqual(['@@ -1 +1 @@', '-bir', '+iki'])
  writeFileSync(d + '/-n', 'x\n')
  expect(diffLines(sh(diffScript(r.top, { path: '-n', kind: '?' }, false)))).toContain('+x')
})

describe('zamanlanmış işler', () => {
  it('crontab, sistem dosyaları ve systemd zamanlayıcıları', () => {
    const j = parseJobs(`#@os
Linux
#@cron
yes
#@mine
# yorum
MAILTO=x
30 9 * * 1 /home/ben/yedekle.sh --tam
@reboot node app.js
#@sys
/etc/crontab	17 *	* * *	root	cd / && run-parts /etc/cron.hourly
#@every
daily /etc/cron.daily/logrotate
#@timers
Id=apt-daily.timer
Description=Daily apt download
NextElapseUSecRealtime=Wed 2026-12-23 06:12:01 UTC
LastTriggerUSec=n/a
ActiveState=active

Id=fstrim.timer
Description=Discard
NextElapseUSecRealtime=
LastTriggerUSec=
ActiveState=inactive
`)
    expect(j.mine.map((x) => [x.when, x.cmd])).toEqual([['30 9 * * 1', '/home/ben/yedekle.sh --tam'], ['@reboot', 'node app.js']])
    expect(j.system.map((x) => [x.when, x.cmd, x.from])).toEqual([['17 * * * *', 'cd / && run-parts /etc/cron.hourly', '/etc/crontab'], ['@daily', '/etc/cron.daily/logrotate', '/etc/cron.daily']])
    expect(j.timers).toEqual([{ id: 'apt-daily', about: 'Daily apt download', next: '2026-12-23 06:12', last: '', on: true }, { id: 'fstrim', about: 'Discard', next: '', last: '', on: false }])
  })
  it('plan yazımı ve okunuşu', () => {
    const p = { every: 'week' as const, step: 15, time: '09:05', week: 0, day: 3 }
    expect(schedule(p)).toBe('5 9 * * 0')
    expect(readable(schedule(p))).toEqual(['Haftada bir, {1} {0}', '09:05', 'gün0'])
    expect(readable(schedule({ ...p, every: 'minutes' }))).toEqual(['{0} dakikada bir', '15'])
    expect(readable(schedule({ ...p, every: 'month' }))).toEqual(['Her ayın {0}. günü {1}', '3', '09:05'])
    expect(readable('0 9-17 * * 1-5')).toEqual(['0 9-17 * * 1-5'])
    expect(jobLine('@daily', 'date +%F')).toBe('@daily date +\\%F')
    expect(addJob("@daily echo 'a'")).toContain("printf '%s\\n' '@daily echo '\\''a'\\'''")
    expect(dropJob('@daily ls')).toContain("L='@daily ls' awk")
  })
})
it('araçsız Linux: bağlantılar /proc içinden', () => {
  const n = parseNetwork(`#@tcp
  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 55 1 0 100 0 0 10 0
   0: 00000000000000000000000000000000:0016 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 77 1 0 100 0 0 10 0
   1: 0100007F:1F90 0100007F:C350 01 00000000:00000000 00:00000000 00000000     0        0 56 1 0 100 0 0 10 0
#@sock
55 12
#@comm
/proc/12/comm:node`)
  expect(n.listen).toEqual([{ port: 22, addr: '::', pid: null, name: '' }, { port: 8080, addr: '127.0.0.1', pid: 12, name: 'node' }])
})

describe('arşivler', () => {
  it('türler', () => {
    expect(['a.tar.gz', 'a.TGZ', 'a.zip', 'a.7z', 'a.rar', 'a.sql.gz', 'a.txt', 'tar'].map(kindOf)).toEqual(['tar', 'tar', 'zip', '7z', 'rar', 'one', null, null])
    expect(['a.tar.gz', 'a.b.zip', '.zip'].map(stem)).toEqual(['a', 'a.b', '.zip'])
    expect(reader('a.zip', new Set(['tar']))).toEqual({ need: 'unzip' })
    expect(reader('a.tar.xz', new Set(['tar']))).toEqual({ need: 'xz' })
    expect(lacks('7z', new Set(['tar', 'bsd']), true)).toBe('7z')
  })
  // Bu makinede hangi araç varsa onunla: oluştur, listele, tamamını ve bir kısmını aç
  it('her biçim gidip gelir', () => {
    const d = mkdtempSync(join(tmpdir(), 'vk-ars-'))
    const files = ['kök/çığ öş.txt', 'kök/iç [1]/b*.txt', "kök/iç [1]/t'k.txt", 'kök/-tire', 'kök/iç [1]/derin/a']
    mkdirSync(join(d, 'kök/iç [1]/derin'), { recursive: true })
    for (const f of files) writeFileSync(join(d, f), f)
    writeFileSync(join(d, '-ek'), 'ek')
    const have = parseTools(sh(toolsScript))
    const run = (c: string) => sh(`cd ${posix(d)} && ${c} 2>&1`)
    let done = 0
    for (const [f] of formats) {
      if (lacks(f, have, false)) continue
      done++
      run(packCommand(f, `ar ş.${f}`, ['kök', '-ek'], have, { secret: false, mac: have.has('bsd') }, posix))
      const all = [...new Set([(reader(`x.${f}`, have) as { tool: string }).tool, ...(f === 'zip' && have.has('unzip') && !have.has('bsd') ? ['unzip'] : []), ...(f === 'zip' && have.has('bsdtar') ? ['bsdtar'] : [])])]
      for (const tool of all) {
        const items = parseItems(tool, sh(listCommand(tool, `${d}/ar ş.${f}`)))
        const nfc = (x: string[]) => x.map((y) => y.normalize('NFC').replace(/^\.\//, '')).sort()
        expect(nfc(items.filter((x) => !x.dir).map((x) => x.path)), `${f} ${tool}`).toEqual(nfc([...files, '-ek']))
        expect(nfc(roots(items))).toEqual(['-ek', 'kök'])
        const [root] = under(items, '').filter((x) => x.dir)
        expect(root.count).toBe(5)
        const inner = under(items, root.path)
        expect(nfc(inner.map((x) => x.name))).toEqual(nfc(['iç [1]', '-tire', 'çığ öş.txt']))
        const out = `${f} ${tool}`
        run(`mkdir ${posix(out)} && ${extractCommand(tool, posix(`ar ş.${f}`), posix(out), have, items)}`)
        for (const x of files) expect(readFileSync(join(d, out, x), 'utf8')).toBe(x)
        const pick = inner.find((x) => x.dir)!
        run(`mkdir ${posix(out + 2)} && ${extractCommand(tool, posix(`ar ş.${f}`), posix(out + 2), have, items, [pick, ...under(items, '').filter((x) => !x.dir)])}`)
        expect(nfc(sh(`cd ${posix(join(d, out + 2))} && find . -type f`).trim().split('\n')), out).toEqual(nfc(['-ek', 'kök/iç [1]/b*.txt', "kök/iç [1]/t'k.txt", 'kök/iç [1]/derin/a']))
      }
    }
    expect(done).toBeGreaterThan(2)
  }, 30000)
  it('zip ve unzip', () => {
    const have = parseTools(sh(toolsScript))
    if (!have.has('zip') || !have.has('unzip')) return
    const d = mkdtempSync(join(tmpdir(), 'vk-zip-'))
    mkdirSync(join(d, 'k/a [1]'), { recursive: true })
    for (const f of ['k/a [1]/x*.txt', 'k/a [1]/y.txt', 'k/x1.txt', 'k/-t']) writeFileSync(join(d, f), f)
    sh(`cd ${posix(d)} && ${packCommand('zip', 'a.zip', ['k'], have, { secret: false, mac: false }, posix)}`)
    const items = parseItems('unzip', sh(listCommand('unzip', `${d}/a.zip`)))
    expect(items.filter((x) => !x.dir).map((x) => x.path).sort()).toEqual(['k/-t', 'k/a [1]/x*.txt', 'k/a [1]/y.txt', 'k/x1.txt'])
    const inner = under(items, 'k')
    const get = (to: string, picks: typeof inner) => (sh(`cd ${posix(d)} && mkdir ${to} && ${extractCommand('unzip', 'a.zip', to, have, items, picks)}`), sh(`cd ${posix(join(d, to))} && find . -type f | sort`).trim().split('\n'))
    expect(get('t1', [])).toHaveLength(4)
    expect(get('t2', inner.filter((x) => x.dir))).toEqual(['./k/a [1]/x*.txt', './k/a [1]/y.txt'])
    expect(get('t3', under(items, 'k/a [1]').filter((x) => x.name === 'x*.txt'))).toEqual(['./k/a [1]/x*.txt'])
    expect(get('t4', inner.filter((x) => x.name === '-t'))).toEqual(['./k/-t'])
  })
  it('boş ad', () => expect(freeName('a.zip', new Set(['a.zip', 'a 2.zip']), '')).toBe('a 3.zip'))
  it('7z ve unrar çıktısı', () => {
    expect(parseItems('7z', 'Path = a.7z\nType = 7z\n\n----------\nPath = k\nFolder = +\nSize = 0\n\nPath = k/ç.txt\nFolder = -\nSize = 12\nPacked Size = 9\n')).toEqual([{ path: 'k', size: 0, dir: true }, { path: 'k/ç.txt', size: 12, dir: false }])
    expect(parseItems('unrar', ' Attributes      Size     Date    Time   Name\n----------- ---------  ---------- -----  ----\n -rw-r--r--        12  2024-01-02 10:00  k/a b.txt\n drwxr-xr-x         0  2024-01-02 10:00  k')).toEqual([{ path: 'k/a b.txt', size: 12, dir: false }, { path: 'k', size: 0, dir: true }])
  })
})

describe('ssh', () => {
  const text = '# benim\nHost web\n    HostName 1.2.3.4\n    User ben # degil\n    ForwardAgent yes\n\n# db için\nHost db\n  HostName=db.ic\n\n# herkes\nHost *\n  ServerAliveInterval 30\n'
  it('ayar dosyası', () => {
    expect(parseHosts(text).map((h) => [h.name, h.address])).toEqual([['web', '1.2.3.4'], ['db', 'db.ic']])
    const h = { name: 'yeni', address: 'x.y', user: 'k', port: '2222', key: '~/.ssh/iş anahtarı', jump: 'web' }
    const a = editHosts(text, '', h)
    expect(a.indexOf('Host yeni')).toBeLessThan(a.indexOf('# herkes'))
    expect(parseHosts(a).at(-1)).toEqual(h)
    // Bilinmeyen ayar, yorum ve öbür bölümler durur
    const b = editHosts(a, 'web', { ...parseHosts(a)[0], user: '', port: '22' })
    expect(b).toContain('ForwardAgent yes')
    expect(b).toContain('    Port 22')
    expect(b).not.toContain('User ben')
    expect(editHosts(a, 'yeni', null)).toBe(text)
    expect(editHosts('', '', { ...h, user: '', port: '', key: '', jump: '' })).toBe('Host yeni\n  HostName x.y\n')
    expect(validHost({ ...h, address: 'a b' }) || validHost({ ...h, name: '*' }) || validHost({ ...h, port: '99999' }) || validHost({ ...h, user: '-oX' }) || validHost({ ...h, key: 'a\nProxyCommand x' })).toBe(false)
    expect(validHost(h)).toBe(true)
    // ssh'ın kendisi de aynı şeyi okuyor
    const f = join(mkdtempSync(join(tmpdir(), 'vk-ssh-')), 'config')
    writeFileSync(f, b)
    const g = sh(`ssh -G -F ${posix(f)} yeni`)
    for (const x of ['hostname x.y', 'port 2222', 'user k', 'serveraliveinterval 30', 'proxyjump web']) expect(g).toContain(x)
  })
  it('gerçek anahtarlar', () => {
    const home = mkdtempSync(join(tmpdir(), 'vk-home-'))
    const run = (c: string) => execFileSync('/bin/sh', ['-c', c], { encoding: 'utf8', env: { ...process.env, HOME: home, SSH_AUTH_SOCK: '' } })
    expect(parseSsh(run(sshScript))).toMatchObject({ dir: false, keys: [], guests: [], agent: false })
    run(`mkdir -m 700 ~/.ssh; cd ~/.ssh; ssh-keygen -q -t ed25519 -N '' -C 'çığ (Mac)' -f acik; ssh-keygen -q -t ed25519 -N gizli -C '' -f kilitli; ssh-keygen -q -t rsa -b 2048 -N '' -C x -f gevsek; chmod 644 gevsek; ssh-keygen -q -t ed25519 -N '' -C uzak -f baska; rm baska; { echo '# not'; cat acik.pub; printf 'command="ls -l" %s' "$(cat baska.pub)"; } > authorized_keys`)
    const d = parseSsh(run(sshScript))
    expect(d.loose).toBe(false)
    expect(d.keys.map((k) => [k.name, k.type, k.note, k.secret, k.loose, k.lock])).toEqual([['acik', 'ED25519', 'çığ (Mac)', true, false, false], ['baska', 'ED25519', 'uzak', false, false, null], ['gevsek', 'RSA', 'x', true, true, null], ['kilitli', 'ED25519', '', true, false, true]])
    expect(d.keys.every((k) => validPub(k.pub) && k.print.startsWith('SHA256:'))).toBe(true)
    expect(d.guests.map((g) => g.note)).toEqual(['çığ (Mac)', 'uzak'])
    expect(d.guests[1].line).toMatch(/^command="ls -l" ssh-ed25519 /)
  }, 20000)
  it('sınırlar', () => {
    expect(validPub('-----BEGIN OPENSSH PRIVATE KEY-----')).toBe(false)
    expect(validPub('ssh-ed25519 AAAA a\nssh-ed25519 BBBB')).toBe(false)
    expect(['a', 'a/b', '-x', 'config', 'x.pub', '../x'].map(validKey)).toEqual([true, false, false, false, false, false])
    expect(verdict(255, 'k@h: Permission denied (publickey,password).')).toBe('password')
    expect(verdict(255, '@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.')).toBe('changed')
    expect(verdict(255, 'Host key verification failed.')).toBe('unknown')
    expect(verdict(255, 'connect to host x port 22: Connection refused')).toBe('down')
  })
})
