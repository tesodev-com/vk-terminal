/** Uygulama gibi kullanılan komutlar: form alanları -> gerçek komut. */
import type { Quote } from './shell'

export interface Field { id: string; label: string; value?: string; hint?: string; choices?: [string, string][]; optional?: boolean }
export interface Recipe {
  id: string; group: string; title: string; about: string; fields: Field[]
  /** Geri alınamaz ya da sistemi etkileyen komutlar onay ister. */
  careful?: string
  build: (v: Record<string, string>, q: Quote) => string
}
const num = (s: string, d: number) => (/^\d+$/.test(s) ? s : String(d))
/** '-' ile başlayan değer seçenek sanılmasın */
const file = (s: string, q: Quote) => q(s.startsWith('-') ? './' + s : s)

export const recipes: Recipe[] = [
  { id: 'grep', group: 'Bul', title: 'Dosyaların içinde metin ara', about: 'Bu klasördeki ve altındaki bütün dosyalara bakar.',
    fields: [{ id: 't', label: 'Aranan metin' }, { id: 'c', label: 'Büyük/küçük harf', choices: [['-i ', 'Fark etmesin'], ['', 'Aynen eşleşsin']] }],
    build: (v, q) => `grep -rnI ${v.c}-F -e ${q(v.t)} .` },
  { id: 'find', group: 'Bul', title: 'Ada göre dosya bul', about: 'Adının bir parçasını yazman yeterli.',
    fields: [{ id: 'n', label: 'Adında geçen' }],
    build: (v, q) => `find . -iname ${q(`*${v.n.replace(/[\\*?[]/g, '\\$&')}*`)}` },
  { id: 'recent', group: 'Bul', title: 'Son değişen dosyalar', about: 'Belirlediğin süre içinde dokunulan dosyalar.',
    fields: [{ id: 'd', label: 'Son kaç gün', value: '1' }],
    build: (v) => `find . -type f -mtime -${num(v.d, 1)} -not -path '*/node_modules/*' -not -path '*/.git/*'` },
  { id: 'big', group: 'Yer aç', title: 'En çok yer kaplayanlar', about: 'Bu klasördeki öğeleri boyuta göre sıralar.', fields: [],
    build: () => `du -sh -- * | sort -rh | head -20` },
  { id: 'df', group: 'Yer aç', title: 'Disklerde kalan yer', about: 'Bağlı bütün diskler ve doluluk oranları.', fields: [], build: () => 'df -h' },
  { id: 'zip', group: 'Arşiv', title: 'Klasörü sıkıştır', about: 'Seçtiğin öğeyi tek bir .tar.gz dosyası yapar.',
    fields: [{ id: 's', label: 'Sıkıştırılacak öğe' }],
    build: (v, q) => { const s = v.s.replace(/\/+$/, ''); return `tar -czf ${file(s.split('/').pop() + '.tar.gz', q)} ${file(s, q)}` } },
  { id: 'unzip', group: 'Arşiv', title: 'Arşivi aç', about: '.zip ve .tar dosyalarını bu klasöre çıkarır.',
    fields: [{ id: 's', label: 'Arşiv dosyası' }], build: (v, q) => extract(v.s, q) },
  { id: 'get', group: 'İnternet', title: 'Dosya indir', about: 'Adresteki dosyayı bu klasöre kaydeder.',
    fields: [{ id: 'u', label: 'Adres', hint: 'https://' }], build: (v, q) => `curl -fL -O --url ${q(v.u)}` },
  { id: 'ping', group: 'İnternet', title: 'Bağlantıyı sına', about: 'Bir sunucuya ulaşılıyor mu, ne kadar sürede?',
    fields: [{ id: 'h', label: 'Sunucu', value: '1.1.1.1' }], build: (v, q) => `ping -c 5 ${q(v.h.replace(/^-+/, ''))}` },
  { id: 'tun', group: 'Uzak makine', title: 'Sunucudaki portu buraya getir', about: 'Sunucuda dışarıya kapalı bir servis (veritabanı, yönetim paneli) bu makinede localhost gibi açılır. Komut çalıştıkça açık kalır.',
    fields: [{ id: 'h', label: 'Sunucu', hint: 'kullanici@sunucu' }, { id: 'r', label: 'Sunucudaki port', value: '5432' }, { id: 'l', label: 'Buradaki port', value: '5432' }],
    build: (v, q) => `ssh -N -L 127.0.0.1:${num(v.l, 5432)}:localhost:${num(v.r, 5432)} ${q(v.h.replace(/^-+/, ''))}` },
  { id: 'tunr', group: 'Uzak makine', title: 'Buradaki portu sunucuda aç', about: 'Bu makinede çalışan bir servise sunucunun içinden ulaşılır. Komut çalıştıkça açık kalır.',
    fields: [{ id: 'h', label: 'Sunucu', hint: 'kullanici@sunucu' }, { id: 'l', label: 'Buradaki port', value: '3000' }, { id: 'r', label: 'Sunucudaki port', value: '8080' }],
    build: (v, q) => `ssh -N -R ${num(v.r, 8080)}:localhost:${num(v.l, 3000)} ${q(v.h.replace(/^-+/, ''))}` },
  { id: 'socks', group: 'Uzak makine', title: 'İnternete sunucu üzerinden çık', about: 'Tarayıcında SOCKS5 vekili olarak 127.0.0.1 ve bu portu yazınca siteler sunucunun ağından açılır.',
    fields: [{ id: 'h', label: 'Sunucu', hint: 'kullanici@sunucu' }, { id: 'l', label: 'Buradaki port', value: '1080' }],
    build: (v, q) => `ssh -N -D 127.0.0.1:${num(v.l, 1080)} ${q(v.h.replace(/^-+/, ''))}` },
  { id: 'clone', group: 'Git', title: 'Projeyi kopyala', about: 'Uzaktaki bir git deposunu bu klasöre indirir.',
    fields: [{ id: 'u', label: 'Depo adresi' }], build: (v, q) => `git clone -- ${q(v.u)}` },
  { id: 'gst', group: 'Git', title: 'Ne değişti?', about: 'Değişen, eklenen ve silinen dosyalar.', fields: [], build: () => 'git status' },
  { id: 'glog', group: 'Git', title: 'Geçmiş', about: 'Son kayıtlar, dallarıyla birlikte.', fields: [], build: () => 'git --no-pager log --oneline --graph --decorate -20' },
  { id: 'commit', group: 'Git', title: 'Değişiklikleri kaydet', about: 'Bütün değişiklikleri ekler ve yeni bir kayıt oluşturur.',
    fields: [{ id: 'm', label: 'Ne yaptın?' }], build: (v, q) => `git add -A && git commit -m ${q(v.m)}` },
  { id: 'exec', group: 'İzinler', title: 'Çalıştırılabilir yap', about: 'Bir betiğe çalışma izni verir.',
    fields: [{ id: 'f', label: 'Dosya' }], build: (v, q) => `chmod +x ${file(v.f, q)}` },
  { id: 'chown', group: 'İzinler', title: 'Sahibini değiştir', about: 'Öğeyi ve içindekileri başka bir kullanıcıya verir.',
    careful: 'İçindeki her şeyin sahibi değişir.',
    fields: [{ id: 'u', label: 'Yeni sahip' }, { id: 'f', label: 'Dosya ya da klasör' }],
    build: (v, q) => `sudo chown -R ${q(v.u.replace(/^-+/, ''))} ${file(v.f, q)}` },
]

export function extract(f: string, q: Quote): string {
  return /\.zip$/i.test(f) ? `unzip ${file(f, q)}` : `tar -xf ${file(f, q)}`
}
