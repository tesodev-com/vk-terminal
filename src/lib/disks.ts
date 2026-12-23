/** Diskler: bağlı birimler, fiziksel diskler ve klasör boyutları. */
import { posix } from './shell'

export interface Volume {
  dev: string; mount: string; fs: string; name: string
  /** Bayt */
  total: number; used: number; free: number
  readOnly: boolean; network: boolean
  /** İşletim sisteminin kendi birimleri; varsayılan olarak gizli */
  system: boolean
  /** Boyutu ölçülecek yol; macOS'ta "/" salt okunur sistemdir, veri ayrı birimdedir */
  scan: string
  inodes?: { used: number; free: number }
}
export interface Disk {
  id: string; name: string; size: number; bus: string
  ssd: boolean | null; external: boolean; image: boolean
  health: '' | 'ok' | 'bad'
}
export interface Hardware { disks: Disk[]; names: Map<string, string>; parent: (dev: string) => Disk | undefined }

export const volumesScript = `LC_ALL=C; export LC_ALL
echo '#@df'; df -kP 2>/dev/null
echo '#@mount'; if [ -r /proc/mounts ]; then cat /proc/mounts; else mount; fi
echo '#@inodes'; if [ -r /proc/mounts ]; then df -iP 2>/dev/null; else df -i 2>/dev/null; fi
exit 0`

const PSEUDO = /^(tmpfs|devtmpfs|devfs|autofs|squashfs|efivarfs|ramfs|proc|sysfs|cgroup2?|fuse\.(lxcfs|portal|gvfsd-fuse)|nsfs|erofs|overlay)$/
const NET = /^(nfs4?|smbfs|cifs|afpfs|webdav|fuse\.sshfs|sshfs|9p|ceph|glusterfs)$/

function split(out: string) {
  const r: Record<string, string[]> = {}
  let cur: string[] = []
  for (const l of out.split('\n')) l.startsWith('#@') ? (r[l.slice(2)] = cur = []) : l.trim() && cur.push(l)
  return r
}

export function parseVolumes(out: string): Volume[] {
  const s = split(out)
  const info = new Map<string, { fs: string; opts: string[] }>()
  const mac = !!s.mount?.some((l) => / on \/ \(/.test(l))
  for (const l of s.mount ?? []) {
    const m = /^.+? on (\/.*) \((.*)\)$/.exec(l)
    if (m) {
      const [fs, ...opts] = m[2].split(', ')
      info.set(m[1], { fs, opts })
      continue
    }
    const f = l.split(' ')
    if (f[1]?.startsWith('/')) info.set(f[1].replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))), { fs: f[2], opts: f[3].split(',') })
  }
  const inodes = new Map<string, { used: number; free: number }>()
  for (const l of s.inodes ?? []) {
    // macOS: boyut sütunlarından sonra iused ifree %iused; Linux: Inodes IUsed IFree %
    const m = /(\d+)\s+(\d+)\s+\d+%\s+(\/.*)$/.exec(l)
    if (m && +m[1] + +m[2]) inodes.set(m[3], { used: +m[1], free: +m[2] })
  }
  const list: Volume[] = []
  for (const l of s.df ?? []) {
    const m = /^(.*?)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+\d+%\s+(\/.*)$/.exec(l)
    if (!m || !+m[2]) continue
    const mount = m[5]
    const { fs, opts } = info.get(mount) ?? { fs: '', opts: [] }
    const total = +m[2] * 1024
    const free = Math.max(0, +m[4]) * 1024
    list.push({
      dev: m[1], mount, fs, name: '', total, free,
      // APFS birimleri aynı alanı paylaşır: dolu olan, boş olmayanın hepsidir
      used: fs === 'apfs' ? total - free : +m[3] * 1024,
      readOnly: opts.includes('ro') || opts.includes('read-only'), network: NET.test(fs),
      system: mount !== '/' && (PSEUDO.test(fs) || opts.includes('nobrowse') || /^\/(System|proc|sys|dev|run|snap)\//.test(mount)),
      scan: mount, inodes: inodes.get(mount),
    })
  }
  const root = list.find((v) => v.mount === '/')
  const data = list.find((v) => v.mount === '/System/Volumes/Data')
  if (mac && root && data) Object.assign(root, { scan: data.mount, readOnly: false, inodes: data.inodes, dev: data.dev })
  // Aynı aygıtın ikinci bağlanışı (konteynerlerdeki /etc/hosts gibi) ayrı disk değildir
  const seen = new Set<string>()
  for (const v of [...list].sort((a, b) => a.mount.length - b.mount.length)) {
    if (!v.dev.startsWith('/dev/') || v.system) continue
    if (seen.has(v.dev)) v.system = true
    seen.add(v.dev)
  }
  return list
}

/** macOS'ta birkaç saniye sürebilir; birimlerden ayrı okunur. */
export const disksScript = `LC_ALL=C; export LC_ALL
if command -v diskutil >/dev/null 2>&1; then echo '#@mac'; diskutil info -all
elif [ -d /sys/block ]; then echo '#@linux'
for d in /sys/block/*; do n=\${d##*/}; z=$(cat "$d/size" 2>/dev/null); [ "\${z:-0}" -gt 0 ] || continue
case $n in loop*|ram*|zram*|nbd*) continue;; esac
if [ -d "$d/dm" ]; then for p in "$d"/slaves/*; do echo "M|$n|$(cat "$d/dm/name")|\${p##*/}"; done; continue; fi
echo "D|$n|$z|$(cat "$d/queue/rotational" 2>/dev/null)|$(cat "$d/removable" 2>/dev/null)|$(cat "$d/device/model" 2>/dev/null)|$(readlink "$d")"
for p in "$d/$n"*; do [ -e "$p" ] && echo "P|\${p##*/}|$n"; done
done; fi
exit 0`

export function parseDisks(out: string): Hardware {
  const s = split(out)
  const disks: Disk[] = []
  const names = new Map<string, string>()
  const up = new Map<string, string>()
  if (s.mac) {
    let f: Record<string, string> = {}
    const flush = () => {
      const id = f['Device Identifier']
      if (!id) return
      const mount = f['Mount Point']
      if (mount && f['Volume Name'] && !/^Not applicable/.test(f['Volume Name'])) names.set(mount, f['Volume Name'])
      const store = f['APFS Physical Store']
      if (f.Whole === 'No') up.set(id, f['Part of Whole'])
      else if (store) up.set(id, store)
      else if (f.Virtual !== 'Yes' || /Disk Image/i.test(f.Protocol ?? ''))
        disks.push({
          id, name: f['Device / Media Name'] ?? id, size: +(/\((\d+) Bytes\)/.exec(f['Disk Size'] ?? '')?.[1] ?? 0), bus: f.Protocol ?? '',
          ssd: f['Solid State'] === 'Yes' ? true : f['Solid State'] === 'No' ? false : null, external: f['Device Location'] === 'External',
          image: /Disk Image/i.test(f.Protocol ?? ''), health: f['SMART Status'] === 'Verified' ? 'ok' : /fail/i.test(f['SMART Status'] ?? '') ? 'bad' : '',
        })
    }
    for (const l of s.mac) {
      if (l.startsWith('***')) (flush(), (f = {}))
      const m = /^\s+([^:]+):\s+(.+?)\s*$/.exec(l)
      if (m) f[m[1]] ??= m[2]
    }
    flush()
  }
  for (const l of s.linux ?? []) {
    const f = l.split('|')
    if (f[0] === 'P') up.set(f[1], f[2])
    else if (f[0] === 'M') (up.set(f[1], f[3]), up.set('mapper/' + f[2], f[3]))
    else if (f[0] === 'D') {
      const path = f[6] ?? ''
      const bus = /\/usb\d/.test(path) ? 'USB' : /nvme/.test(path) ? 'NVMe' : /virtio/.test(path) ? 'VirtIO' : /\/ata\d/.test(path) ? 'SATA' : /mmc/.test(path) ? 'SD/eMMC' : ''
      disks.push({ id: f[1], name: f[5].trim() || f[1], size: +f[2] * 512, bus, ssd: bus === 'VirtIO' ? null : f[3] === '0', external: bus === 'USB' || f[4] === '1', image: false, health: '' })
    }
  }
  return {
    disks, names,
    parent(dev) {
      let id = dev.replace(/^\/dev\//, '')
      for (let i = 0; i < 8; i++) {
        const d = disks.find((x) => x.id === id)
        if (d) return d
        const next = up.get(id)
        if (!next) return
        id = next
      }
    },
  }
}

/** Bir klasörün doğrudan içindekilerin boyutu. 90 saniyede durur; o ana kadar bulunanlar yine çıkar. */
export const usageScript = (path: string) => `cd ${posix(path)} || exit 1
du -xk -d 1 . 2>/dev/null & p=$!
(sleep 90; kill $p) >/dev/null 2>&1 & w=$!
wait $p; r=$?; kill $w 2>/dev/null
echo "#@end $r"`

export interface Usage { items: { name: string; size: number }[]; files: number; total: number; partial: boolean; denied: boolean }
export function parseUsage(out: string): Usage {
  const items: Usage['items'] = []
  let total = 0
  let code = 0
  for (const l of out.split('\n')) {
    const end = /^#@end (\d+)/.exec(l)
    if (end) code = +end[1]
    const m = /^(\d+)\s+(\..*)$/.exec(l)
    if (!m) continue
    if (m[2] === '.') total = +m[1] * 1024
    else items.push({ name: m[2].slice(2), size: +m[1] * 1024 })
  }
  const sum = items.reduce((a, x) => a + x.size, 0)
  return { items: items.sort((a, b) => b.size - a.size), total: total || sum, files: Math.max(0, total - sum), partial: code > 128, denied: code > 0 && code <= 128 }
}
