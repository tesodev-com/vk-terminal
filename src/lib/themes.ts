/** Tema terminalin paletini verir; arayüzün renkleri app.css'te aynı paletten türetilir. */
import type { ITheme } from '@xterm/xterm'
export interface Theme {
  id: string; name: string
  /** Terminal ve pencere çerçevesi */
  frame: string; text: string
  /** Yazı ve çizgilerin türetildiği koyu ton */
  tint: string
  /** Klasörler, imleç, seçim */
  mark: string
  /** Düğmeler: açık ve koyu görünümde */
  act: [string, string]
  ansi: string[]
}
export const themes: Theme[] = [
  { id: 'pine', name: 'Çam', frame: '#12241e', text: '#dfe8e1', tint: '#12241e', mark: '#f0b429', act: ['#14664c', '#6cc79f'],
    ansi: ['#24382f', '#ef7d6b', '#83c582', '#f0b429', '#79aee0', '#d59ac8', '#6fc7bb', '#cdd8d0', '#7d9388', '#ff9c8a', '#a5dda0', '#ffd16b', '#a1c9f0', '#ebb9e0', '#97e0d5', '#ffffff'] },
  { id: 'nord', name: 'Nord', frame: '#2e3440', text: '#d8dee9', tint: '#2e3440', mark: '#ebcb8b', act: ['#46648c', '#88c0d0'],
    ansi: ['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0', '#7b88a1', '#d08770', '#b4d09c', '#f2d8a0', '#94b5d6', '#c8a2c2', '#8fbcbb', '#eceff4'] },
  { id: 'gruvbox', name: 'Gruvbox', frame: '#282828', text: '#ebdbb2', tint: '#32302f', mark: '#d79921', act: ['#5d6410', '#b8bb26'],
    ansi: ['#3c3836', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'] },
  { id: 'solarized', name: 'Solarized', frame: '#002b36', text: '#93a1a1', tint: '#073642', mark: '#b58900', act: ['#1c6aa3', '#4aa8e0'],
    ansi: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#657b83', '#cb4b16', '#9fb31a', '#d1a520', '#5fb0e8', '#6c71c4', '#5cc4bb', '#fdf6e3'] },
  { id: 'paper', name: 'Kâğıt', frame: '#f3f4f6', text: '#23293a', tint: '#23293a', mark: '#4f7fd9', act: ['#2d57ab', '#9dbcf7'],
    ansi: ['#23293a', '#b3261e', '#2c6e33', '#8a5a00', '#2d57ab', '#8a3a86', '#0f6b72', '#7d8494', '#5c6374', '#cc3a30', '#3a8442', '#a36c08', '#3f6fcb', '#a34e9f', '#1c838b', '#4a5060'] },
  { id: 'contrast', name: 'Yüksek karşıtlık', frame: '#000000', text: '#ffffff', tint: '#000000', mark: '#ffd400', act: ['#0033a0', '#8ab8ff'],
    ansi: ['#4a4a4a', '#ff6b6b', '#5cff5c', '#ffff55', '#8ab8ff', '#ff8aff', '#55ffff', '#ffffff', '#a8a8a8', '#ff9a9a', '#9aff9a', '#ffff9a', '#b8d4ff', '#ffb8ff', '#9affff', '#ffffff'] },
]
export const themeOf = (id: string) => themes.find((x) => x.id === id) ?? themes[0]

const names = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite']
export const xtermTheme = (x: Theme): ITheme => ({
  background: x.frame, foreground: x.text, cursor: x.mark, cursorAccent: x.frame, selectionBackground: x.mark + '55',
  ...Object.fromEntries(names.map((n, i) => [n, x.ansi[i]])),
})
