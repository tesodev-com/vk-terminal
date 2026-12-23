/**
 * Uygulama kataloğu. Yeni uygulama eklemek için bir satır yaz:
 *   ad, grup, brew, apt, dnf, pacman, apk, zypper
 * Paketin olmadığı yerde '' bırak; uygulama o sistemde listelenmez. Homebrew'da masaüstü uygulamaları "cask:" ile başlar.
 */
type Row = [name: string, group: string, brew: string, apt: string, dnf: string, pacman: string, apk: string, zypper: string]
const all = (p: string): [string, string, string, string, string, string] => [p, p, p, p, p, p]

const rows: Row[] = [
  ['Firefox', 'Günlük', 'cask:firefox', '', 'firefox', 'firefox', 'firefox', 'MozillaFirefox'],
  ['Google Chrome', 'Günlük', 'cask:google-chrome', '', '', '', '', ''],
  ['VLC', 'Günlük', 'cask:vlc', 'vlc', '', 'vlc', 'vlc', 'vlc'],
  ['LibreOffice', 'Günlük', 'cask:libreoffice', 'libreoffice', 'libreoffice', 'libreoffice-fresh', 'libreoffice', 'libreoffice'],
  ['GIMP', 'Günlük', 'cask:gimp', 'gimp', 'gimp', 'gimp', 'gimp', 'gimp'],
  ['Spotify', 'Günlük', 'cask:spotify', '', '', '', '', ''],
  ['WhatsApp', 'Günlük', 'cask:whatsapp', '', '', '', '', ''],
  ['Telegram', 'Günlük', 'cask:telegram', 'telegram-desktop', '', 'telegram-desktop', '', 'telegram-desktop'],
  ['Slack', 'Günlük', 'cask:slack', '', '', '', '', ''],
  ['Zoom', 'Günlük', 'cask:zoom', '', '', '', '', ''],
  ['Obsidian', 'Günlük', 'cask:obsidian', '', '', 'obsidian', '', ''],
  ['Rectangle', 'Günlük', 'cask:rectangle', '', '', '', '', ''],
  ['Visual Studio Code', 'Geliştirme', 'cask:visual-studio-code', '', '', 'code', '', ''],
  ['Docker', 'Geliştirme', 'cask:docker-desktop', 'docker.io', 'moby-engine', 'docker', 'docker', 'docker'],
  ['Git', 'Geliştirme', ...all('git')],
  ['GitHub CLI', 'Geliştirme', 'gh', 'gh', 'gh', 'github-cli', 'github-cli', 'gh'],
  ['Node.js', 'Geliştirme', 'node', 'nodejs', 'nodejs', 'nodejs', 'nodejs', ''],
  ['Python', 'Geliştirme', 'python@3.13', 'python3', 'python3', 'python', 'python3', 'python3'],
  ['Go', 'Geliştirme', 'go', 'golang-go', 'golang', 'go', 'go', 'go'],
  ['Neovim', 'Geliştirme', ...all('neovim')],
  ['nginx', 'Sunucular', ...all('nginx')],
  ['Caddy', 'Sunucular', ...all('caddy')],
  ['PostgreSQL', 'Sunucular', 'postgresql@17', 'postgresql', 'postgresql-server', 'postgresql', '', 'postgresql-server'],
  ['MariaDB', 'Sunucular', 'mariadb', 'mariadb-server', 'mariadb-server', 'mariadb', 'mariadb', 'mariadb'],
  ['Redis', 'Sunucular', 'redis', 'redis-server', '', '', 'redis', 'redis'],
  ['Fail2ban', 'Sunucular', '', 'fail2ban', 'fail2ban', 'fail2ban', 'fail2ban', 'fail2ban'],
  ['htop', 'Araçlar', ...all('htop')],
  ['btop', 'Araçlar', ...all('btop')],
  ['tmux', 'Araçlar', ...all('tmux')],
  ['ripgrep', 'Araçlar', ...all('ripgrep')],
  ['fzf', 'Araçlar', ...all('fzf')],
  ['jq', 'Araçlar', ...all('jq')],
  ['curl', 'Araçlar', ...all('curl')],
  ['wget', 'Araçlar', ...all('wget')],
  ['tree', 'Araçlar', ...all('tree')],
  ['rsync', 'Araçlar', ...all('rsync')],
  ['FFmpeg', 'Araçlar', 'ffmpeg', 'ffmpeg', 'ffmpeg-free', 'ffmpeg', 'ffmpeg', ''],
]

/** Yeni bir paket yöneticisi de buraya bir girişle eklenir. {0} yerine paket adı gelir. */
export interface Manager { name: string; root: boolean; add: string; del: string; find: string; up: string; col: number }
export const managers: Record<string, Manager> = {
  brew: { name: 'Homebrew', root: false, col: 2, add: 'brew install {0}', del: 'brew uninstall {0}', find: 'brew search {0}', up: 'brew upgrade' },
  apt: { name: 'APT', root: true, col: 3, add: 'apt-get install {0}', del: 'apt-get remove {0}', find: 'apt-cache search {0}', up: 'apt-get update && {sudo}apt-get upgrade' },
  dnf: { name: 'DNF', root: true, col: 4, add: 'dnf install {0}', del: 'dnf remove {0}', find: 'dnf search {0}', up: 'dnf upgrade' },
  pacman: { name: 'pacman', root: true, col: 5, add: 'pacman -S {0}', del: 'pacman -R {0}', find: 'pacman -Ss {0}', up: 'pacman -Syu' },
  apk: { name: 'apk', root: true, col: 6, add: 'apk add {0}', del: 'apk del {0}', find: 'apk search {0}', up: 'apk upgrade -U' },
  zypper: { name: 'Zypper', root: true, col: 7, add: 'zypper install {0}', del: 'zypper remove {0}', find: 'zypper search {0}', up: 'zypper update' },
}
export interface AppRow { name: string; group: string; pkg: string }
export const appsFor = (pm: string): AppRow[] =>
  rows.filter((r) => r[managers[pm].col]).map((r) => ({ name: r[0], group: r[1], pkg: r[managers[pm].col] }))
export const groups = ['Günlük', 'Geliştirme', 'Sunucular', 'Araçlar']

/** Resmi kurulum betiği, ardından bu sekmede brew'u kullanıma açar */
export const brewSetup = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" && eval "$(/opt/homebrew/bin/brew shellenv 2>/dev/null || /usr/local/bin/brew shellenv)"'

export function packageCommand(kind: 'add' | 'del' | 'find' | 'up', pm: string, pkg: string, env: { root: boolean; bin: string }): string {
  const m = managers[pm]
  const sudo = m.root && !env.root && kind !== 'find' ? 'sudo ' : ''
  const cask = pkg.startsWith('cask:')
  let c = m[kind].replace('{0}', (cask ? '--cask ' : '') + pkg.replace(/^cask:/, '')).replace('{sudo}', sudo)
  if (pm === 'brew' && env.bin) c = c.replace(/^brew/, env.bin)
  return sudo + c
}
/** Elle yazılan paket adı komuta olduğu gibi girer; yalnız paket adı karakterleri geçer */
export const validPackage = (s: string) => /^[A-Za-z0-9][A-Za-z0-9@._+/-]{0,100}$/.test(s)
