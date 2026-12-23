/** Komutu parçalarına ayırıp her parçayı sade dille açıklar. Bilinmeyen parça boş açıklamayla döner. */
export const about: Record<string, string> = {
  ls: 'Klasörün içindekileri listeler', cd: 'Klasör değiştirir', pwd: 'Bulunduğun klasörü yazar', cat: 'Dosyanın içeriğini yazar', less: 'Dosyayı sayfa sayfa gösterir', head: 'Baştan ilk satırları gösterir', tail: 'Sondan son satırları gösterir',
  cp: 'Kopyalar', mv: 'Taşır ya da yeniden adlandırır', rm: 'Kalıcı olarak siler, çöp kutusuna gitmez', mkdir: 'Klasör oluşturur', touch: 'Boş dosya oluşturur ya da tarihini yeniler', ln: 'Kısayol oluşturur', chmod: 'Dosya izinlerini değiştirir', chown: 'Dosyanın sahibini değiştirir',
  grep: 'Metin arar, eşleşen satırları gösterir', find: 'Dosya ve klasör arar', sed: 'Metni kurala göre değiştirir', awk: 'Metni sütunlara ayırıp işler', sort: 'Satırları sıralar', uniq: 'Art arda gelen aynı satırları teke indirir', wc: 'Satır, kelime ve harf sayar', xargs: 'Gelen satırları başka bir komuta verir', echo: 'Yazıyı ekrana basar', tee: 'Çıktıyı hem gösterir hem dosyaya yazar',
  tar: 'Arşiv oluşturur ya da açar', zip: 'Zip arşivi oluşturur', unzip: 'Zip arşivini açar', du: 'Klasörlerin kapladığı yeri ölçer', df: 'Disklerdeki boş yeri gösterir', ps: 'Çalışan programları listeler', top: 'Çalışan programları canlı gösterir', kill: 'Programı sonlandırır', killall: 'Bu addaki bütün programları sonlandırır', pkill: 'Adı eşleşen programları sonlandırır',
  curl: 'İnternetten veri alır ya da gönderir', wget: 'İnternetten dosya indirir', ssh: 'Uzak makineye bağlanır', scp: 'Uzak makineyle dosya kopyalar', rsync: 'Klasörleri eşitler, yalnız değişeni aktarır', ping: 'Sunucuya ulaşılıp ulaşılmadığını ölçer', lsof: 'Açık dosya ve portları listeler',
  sudo: 'Sonraki komutu yönetici yetkisiyle çalıştırır', systemctl: 'Sistem servislerini yönetir', journalctl: 'Sistem günlüğünü gösterir', docker: 'Konteynerleri yönetir', git: 'Sürüm geçmişini yönetir', npm: 'Node.js paketlerini yönetir', pnpm: 'Node.js paketlerini yönetir', yarn: 'Node.js paketlerini yönetir', npx: 'Node.js paketini indirip çalıştırır', node: 'JavaScript çalıştırır', python: 'Python çalıştırır', python3: 'Python çalıştırır', pip: 'Python paketlerini yönetir', pip3: 'Python paketlerini yönetir', cargo: 'Rust projesini derler ve yönetir', make: 'Projedeki derleme kurallarını çalıştırır',
  brew: 'Paket yöneticisi: program kurar ve günceller', apt: 'Paket yöneticisi: program kurar ve günceller', 'apt-get': 'Paket yöneticisi: program kurar ve günceller', dnf: 'Paket yöneticisi: program kurar ve günceller', pacman: 'Paket yöneticisi: program kurar ve günceller', apk: 'Paket yöneticisi: program kurar ve günceller', zypper: 'Paket yöneticisi: program kurar ve günceller',
  dd: 'Diske ham veri yazar, yanlış hedef diski siler', sh: 'Verilen betiği çalıştırır', bash: 'Verilen betiği çalıştırır', zsh: 'Verilen betiği çalıştırır', vim: 'Terminalde metin düzenler', nano: 'Terminalde metin düzenler', clear: 'Ekranı temizler', exit: 'Kabuğu kapatır', history: 'Eski komutları listeler', which: 'Komutun hangi dosya olduğunu gösterir', man: 'Komutun kılavuzunu açar', export: 'Ortam değişkeni tanımlar', open: 'Varsayılan uygulamayla açar', diff: 'İki dosyanın farkını gösterir', date: 'Tarih ve saati yazar', whoami: 'Kullanıcı adını yazar', nohup: 'Terminal kapansa da çalışmayı sürdürür',
}
const flagText: Record<string, Record<string, string>> = {
  rm: { r: 'Klasörleri içindekilerle birlikte', R: 'Klasörleri içindekilerle birlikte', f: 'Hiç sormadan', i: 'Her birini sorarak' },
  cp: { r: 'Klasörleri içindekilerle birlikte', R: 'Klasörleri içindekilerle birlikte', a: 'İzin ve tarihleri koruyarak', f: 'Hiç sormadan', p: 'İzin ve tarihleri koruyarak' },
  mv: { f: 'Hiç sormadan', n: 'Var olanın üzerine yazmadan' }, mkdir: { p: 'Eksik üst klasörleri de oluşturur' },
  ls: { l: 'Ayrıntılı liste', a: 'Gizli dosyalar dahil', h: 'Boyutları okunur birimle yazar', t: 'En yeni en üstte', R: 'Alt klasörler dahil' },
  chmod: { R: 'Alt klasörler dahil' }, chown: { R: 'Alt klasörler dahil' },
  grep: { r: 'Alt klasörler dahil', R: 'Alt klasörler dahil', i: 'Büyük/küçük harf ayırmadan', n: 'Satır numarasıyla', v: 'Eşleşmeyenleri gösterir', E: 'Gelişmiş desen yazımıyla', F: 'Deseni düz metin sayar', w: 'Yalnız tam kelime', c: 'Yalnız sayısını yazar', l: 'Yalnız dosya adlarını yazar', I: 'Metin olmayan dosyaları atlar', e: 'Aranan desen' },
  tar: { c: 'Yeni arşiv oluşturur', x: 'Arşivi açar', t: 'Arşivin içindekileri listeler', z: 'gzip ile sıkıştırır', f: 'Arşiv dosyası', v: 'Yaptığını satır satır yazar', C: 'Şu klasörde çalışır' },
  du: { s: 'Yalnız toplamı yazar', h: 'Boyutları okunur birimle yazar' }, df: { h: 'Boyutları okunur birimle yazar' },
  tail: { f: 'Yeni satırları beklemeye devam eder', n: 'Satır sayısı' }, head: { n: 'Satır sayısı' }, sort: { r: 'Tersten', n: 'Sayı değerine göre', h: 'Boyut birimlerini anlayarak', u: 'Tekrarları atar' },
  kill: { '9': 'Zorla, programa kapanma fırsatı vermeden' }, curl: { L: 'Yönlendirmeleri izler', O: 'Uzaktaki adıyla kaydeder', o: 'Şu adla kaydeder', f: 'Hata sayfasını çıktı saymaz', s: 'Sessiz', S: 'Yalnız hataları gösterir', X: 'İstek türü', H: 'Ek başlık', d: 'Gönderilen veri', I: 'Yalnız başlıkları ister', k: 'Sertifikayı denetlemez, güvensizdir' },
  ssh: { p: 'Port', i: 'Anahtar dosyası', L: 'Port yönlendirir' }, rsync: { a: 'İzin ve tarihleri koruyarak', v: 'Yaptığını satır satır yazar', z: 'Sıkıştırarak aktarır' },
}
/** Yalnız bu alt komutta geçerli seçenekler */
const subFlags: Record<string, Record<string, string>> = {
  'git commit': { '-m': 'Kayıt mesajı', '-a': 'Değişen dosyaları kendiliğinden ekler', '--amend': 'Son kaydı değiştirir' },
  'git push': { '--force': 'Sunucudaki geçmişin üzerine yazar', '-f': 'Sunucudaki geçmişin üzerine yazar', '-u': 'Dalı sunucudakine bağlar' },
  'git reset': { '--hard': 'Kaydedilmemiş değişiklikleri siler' }, 'git add': { '-A': 'Bütün değişiklikler' },
  'docker run': { '-d': 'Arka planda çalışır', '-p': 'Port yönlendirir', '-v': 'Klasör bağlar', '--rm': 'Durunca siler', '-e': 'Ortam değişkeni tanımlar', '--name': 'Konteynerin adı' }, 'docker logs': { '-f': 'Yeni satırları beklemeye devam eder' },
}
const subText: Record<string, Record<string, string>> = {
  git: { status: 'Neyin değiştiğini gösterir', add: 'Değişikliği kayda hazırlar', commit: 'Hazırlananları geçmişe kaydeder', push: 'Kayıtları sunucuya gönderir', pull: 'Sunucudaki kayıtları alıp birleştirir', clone: 'Depoyu indirir', checkout: 'Dal değiştirir ya da dosyayı geri alır', switch: 'Dal değiştirir', branch: 'Dalları listeler ya da oluşturur', merge: 'Başka bir dalı birleştirir', rebase: 'Kayıtları başka bir dalın üstüne taşır', reset: 'Geçmişi ya da hazırlananları geri alır', stash: 'Değişiklikleri kenara koyar', log: 'Kayıt geçmişini gösterir', diff: 'Değişen satırları gösterir', fetch: 'Sunucudaki kayıtları indirir, birleştirmez', restore: 'Dosyayı son kayıttaki haline döndürür' },
  docker: { ps: 'Çalışanları listeler', run: 'Yeni konteyner başlatır', exec: 'Çalışan konteynerde komut çalıştırır', logs: 'Günlüğü gösterir', stop: 'Durdurur', start: 'Başlatır', restart: 'Yeniden başlatır', rm: 'Siler', pull: 'İndirir', build: 'Derler', compose: 'Birden çok konteyneri birlikte yönetir', images: 'İmajları listeler' },
  '*': { install: 'Kurar', remove: 'Kaldırır', uninstall: 'Kaldırır', update: 'Listeyi ya da paketleri günceller', upgrade: 'Kurulu programları günceller', restart: 'Yeniden başlatır', start: 'Başlatır', stop: 'Durdurur', status: 'Durumunu gösterir', enable: 'Açılışta kendiliğinden başlatır', disable: 'Açılışta başlamasını kapatır', run: 'Projede tanımlı betiği çalıştırır', build: 'Derler', test: 'Testleri çalıştırır' },
}
const ops: Record<string, string> = {
  '|': 'Çıktıyı sonraki komuta verir', '||': 'Önceki başarısız olursa çalışır', '&&': 'Önceki başarılı olursa çalışır', ';': 'Ardından, sonuca bakmadan çalışır', '&': 'Arka planda çalışır',
  '>': 'Çıktıyı dosyaya yazar, eskisini siler', '>>': 'Çıktıyı dosyanın sonuna ekler', '<': 'Girdiyi dosyadan alır', '2>': 'Hataları dosyaya yazar', '2>&1': 'Hataları da aynı yere yollar', '2>/dev/null': 'Hataları gizler',
}
/** Kabuk gibi böler: tırnaklar bütün kalır, işleçler ayrı parçadır */
export const split = (cmd: string): string[] =>
  cmd.match(/2>&1|2>\s*\/dev\/null|\d?>>?|<|\|\||&&|[|;&\n]|(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s'"\\|;&<>])+/g) ?? []

export interface Part { text: string; about: string; op?: boolean; name?: boolean }
export function explain(cmd: string): Part[] {
  const out: Part[] = []
  let name = ''
  let sub = ''
  for (const w of split(cmd)) {
    const op = ops[w.replace(/\s+/g, '')] ?? (w === '\n' ? ops[';'] : undefined)
    if (op) {
      out.push({ text: w === '\n' ? '↵' : w, about: op, op: true })
      if (!/[<>]/.test(w)) name = ''
      continue
    }
    if (!name) {
      if (/^\w+=/.test(w)) {
        out.push({ text: w, about: 'Yalnız bu komut için ortam değişkeni' })
        continue
      }
      const n = w.replace(/^.*\//, '')
      out.push({ text: w, about: about[n] ?? '', name: true })
      name = n === 'sudo' || n === 'nohup' ? '' : n
      sub = ''
      continue
    }
    const f = flagText[name]
    if (/^-[A-Za-z0-9]+$/.test(w) || (name === 'tar' && out.length === 1 && /^[a-zA-Z]+$/.test(w))) {
      const each = [...w.replace(/^-/, '')].map((c) => f?.[c] ?? '')
      if (each.some(Boolean)) {
        ;[...w.replace(/^-/, '')].forEach((c, i) => out.push({ text: '-' + c, about: each[i] }))
        continue
      }
    }
    const v = sub && w.startsWith('-') ? subFlags[sub]?.[w] : !sub && !w.startsWith('-') ? (subText[name] ?? (flagText[name] || !/^(npm|pnpm|yarn|pip3?|cargo|brew|apt|apt-get|dnf|zypper|systemctl|make)$/.test(name) ? {} : subText['*']))[w] : undefined
    if (!w.startsWith('-')) sub ||= `${name} ${w}`
    const last = out[out.length - 1]
    if (v) out.push({ text: w, about: v })
    // Açıklaması olmayan ardışık parçalar tek satırda dursun
    else if (last && !last.about && !last.op && !last.name) last.text += ' ' + w
    else out.push({ text: w, about: '' })
  }
  return out
}
