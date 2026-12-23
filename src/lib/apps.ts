/** Yan çubuktaki ekranlar: kimlik, ad, içinde ne olduğu (tek arama kutusu bununla da bulur) */
import type { AppId } from './session.svelte'
export const apps: [AppId, string, string][] = [
  ['files', 'Dosyalar', 'Klasörler, taşıma, izinler'],
  ['editor', 'Editör', 'Metin ve ayar dosyalarını düzenle'],
  ['web', 'Tarayıcı', 'Site ve yerel sunucu aç'],
  ['commands', 'Komutlar', 'Form doldurarak komut çalıştır'],
  ['search', 'Ara', 'Dosya içinde ve komut çıktısında ara'],
  ['history', 'Geçmiş', 'Çalıştırılan komutlar'],
  ['git', 'Git', 'Değişiklikler, kayıtlar, dallar'],
  ['apps', 'Uygulamalar', 'Program kur, kaldır, güncelle'],
  ['services', 'Servisler', 'Çalışan servisler ve günlükler'],
  ['system', 'Sistem', 'İşlemci, bellek, çalışan programlar'],
  ['disks', 'Diskler', 'Boş yer, büyük klasörler'],
  ['network', 'Ağ', 'Canlı trafik, bağlantılar, portlar'],
  ['users', 'Kullanıcılar', 'Hesaplar ve gruplar'],
  ['jobs', 'Zamanlanmış', 'Belirli saatte çalışan komutlar, cron'],
  ['ssh', 'SSH', 'Anahtarlar, kayıtlı sunucular, giriş izinleri'],
]
/** Tek yan çubuk düğmesinde toplanan ekranlar: ilki düğmenin kendisi, ikinci değer sekmedeki adı */
export const groups: [AppId, string][][] = [
  [['commands', 'Komutlar'], ['history', 'Geçmiş']],
  [['system', 'Genel'], ['services', 'Servisler'], ['jobs', 'Zamanlanmış'], ['disks', 'Diskler'], ['network', 'Ağ'], ['users', 'Kullanıcılar'], ['ssh', 'SSH']],
]
export const groupOf = (id: AppId): AppId[] | undefined => groups.map((g) => g.map((x) => x[0])).find((g) => g.includes(id))
/** Yan çubukta kendi düğmesi olanlar */
export const inBar = (id: AppId) => (groupOf(id)?.[0] ?? id) === id
