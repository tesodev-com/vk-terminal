/** Terminaldeki programın kullanıcıya sorduğu soru: parola, evet/hayır, kullanıcı adı, "Enter'a bas". */
export type AskKind = 'secret' | 'confirm' | 'text' | 'enter'

const SECRET = /(password|passphrase|passcode|parola|şifre|contraseña|passwort|kennwort|密码|口令|verification code|one-time|\botp\b|\bpin\b).{0,80}[:：]\s*$/i
const CONFIRM = /[([](yes|y)\/(no|n)\b.{0,20}[)\]]\s*[?:]?\s*$/i
const TEXT = /^(username|user name|login|kullanıcı adı|usuario|benutzername|用户名)\b.{0,80}[:：]\s*$/i
const ENTER = /\b(press|hit) (the )?[[<]?(return|enter|any key)\b.{0,60}$/i

export function askKind(line: string): AskKind | null {
  return CONFIRM.test(line) ? 'confirm' : ENTER.test(line) ? 'enter' : SECRET.test(line) ? 'secret' : TEXT.test(line) ? 'text' : null
}
/** Soru satırı. Bazı programlar (Homebrew kurulumu) "Enter'a bas" yazıp alt satıra geçer; o zaman soru hemen üsttedir. */
export const askLine = (line: string, prev = '') => (!line.trim() && askKind(prev.trimEnd()) === 'enter' ? prev.trimEnd() : line)
/** Evet/hayır sorusunun beklediği yazım: ssh "yes", apt "y" ister. */
export function confirmWords(line: string): [string, string] {
  const m = CONFIRM.exec(line)
  return [m?.[1].toLowerCase() ?? 'y', m?.[2].toLowerCase() ?? 'n']
}
/** Tek satırlık yanıt; denetim karakterleri terminale komut gibi gitmesin. */
export const clean = (v: string) => v.replace(/[\x00-\x1f\x7f-\x9f]/g, '')
