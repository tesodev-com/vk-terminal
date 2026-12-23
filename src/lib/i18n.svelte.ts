import { messages } from './messages'
import { bytes } from './shell'

export const languages = [['tr', 'Türkçe'], ['en', 'English'], ['zh', '中文'], ['es', 'Español'], ['de', 'Deutsch']] as const
export type Lang = (typeof languages)[number][0]
const index = new Map(messages.map((m) => [m[0], m]))

/** Sistemin tercih sırasındaki ilk desteklenen dil; yoksa İngilizce */
export function pickLang(prefs: readonly string[]): Lang {
  for (const p of prefs) {
    const hit = languages.find(([l]) => p.toLowerCase().split('-')[0] === l)
    if (hit) return hit[0]
  }
  return 'en'
}

class I18n {
  choice = $state<Lang | ''>((globalThis.localStorage?.getItem('lang') ?? '') as Lang | '')
  lang = $derived<Lang>(this.choice || pickLang(navigator.languages))
  set(v: Lang | '') {
    this.choice = v
    localStorage.setItem('lang', v)
  }
}
export const i18n = new I18n()

export function t(key: string, ...args: (string | number)[]): string {
  const col = languages.findIndex(([l]) => l === i18n.lang)
  const text = index.get(key)?.[col] ?? key
  // Zaten çevrilmiş ya da kullanıcıdan gelen metindeki {0} silinmesin
  return !args.length ? text : text.replace(/\{(\d)\}/g, (_, i) => String(args[+i] ?? ''))
}
export const num = (n: number, digits = 1) => new Intl.NumberFormat(i18n.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)
export const pct = (n: number, digits = 0) => new Intl.NumberFormat(i18n.lang, { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n / 100)
export const size = (n: number) => bytes(n, num)
