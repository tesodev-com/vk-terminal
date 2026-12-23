import { invoke, Channel } from '@tauri-apps/api/core'
import type { Entry } from './probe'

export interface Output { code: number; stdout: string; stderr: string }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Remote { host: string; port?: number }

export const ipc = {
  open: (opts: { shell?: string; cwd?: string; cols: number; rows: number; remote?: Remote }, on: (m: ArrayBuffer | { exit: number }) => void) => {
    const out = new Channel<ArrayBuffer | { exit: number }>()
    out.onmessage = on
    return invoke<number>('pty_open', { opts, out })
  },
  write: (id: number, data: string) => invoke('pty_write', { id, data }),
  resize: (id: number, cols: number, rows: number) => invoke('pty_resize', { id, cols, rows }),
  ack: (id: number, bytes: number) => invoke('pty_ack', { id, bytes }),
  close: (id: number) => invoke('pty_close', { id }),
  reset: () => invoke('pty_reset'),
  run: (id: number, cmd: string, widget: boolean) => invoke('pty_run', { id, cmd, widget }),
  probe: (id: number) => invoke<[string | null, boolean]>('pty_probe', { id }),
  shells: () => invoke<string[]>('shells'),
  home: () => invoke<string>('home'),
  list: (path: string) => invoke<Entry[]>('list_dir', { path }),
  read: (id: number, path: string) => invoke<ArrayBuffer>('read_file', { id, path }),
  save: (id: number, path: string, text: string, staged = false) => invoke<string>('write_file', { id, path, text, staged }),
  exec: (id: number, script: string) => invoke<Output>('exec', { id, script }),
  trash: (paths: string[]) => invoke('trash_paths', { paths }),
  watch: (id: number, path: string | null) => invoke('watch_dir', { id, path }),
  transfer: (id: number, upload: boolean, paths: string[], dest: string) => invoke('transfer', { id, upload, paths, dest }),
  relay: (from: number, to: number, paths: string[], dest: string) => invoke('relay', { from, to, paths, dest }),
  downloads: () => invoke<string>('downloads'),
  /** id: uzak sekmenin oturumu; yerelde boş */
  dragOut: (id: number | undefined, items: { path: string; dir: boolean }[]) => invoke('drag_out', { id, items }),
  forward: (id: number, port: number) => invoke<number>('forward', { id, port }),
  webOpen: (id: number, url: string, rect: Rect) => invoke('browser_open', { id, url, rect }),
  webBounds: (id: number, rect: Rect) => invoke('browser_bounds', { id, rect }),
  webVisible: (id: number, visible: boolean) => invoke('browser_visible', { id, visible }),
  webGo: (id: number, to: string) => invoke('browser_go', { id, to }),
  webReply: (n: number, value: string | null, secret?: string) => invoke('browser_reply', { n, value, secret }),
  webTrust: (id: number) => invoke('browser_trust', { id }),
  webExternal: (url: string) => invoke('browser_external', { url }),
  webClose: (id: number) => invoke('browser_close', { id }),
  menu: (labels: Record<string, string>) => invoke('set_menu', { labels }),
  mcpServe: (on: boolean) => invoke('mcp_serve', { on }),
  mcpReply: (id: number, text: string, error: boolean) => invoke('mcp_reply', { id, text, error }),
  mcpExe: () => invoke<string>('mcp_exe'),
  notify: (title: string, body: string) => invoke('notify', { title, body }),
  toFront: () => invoke('to_front'),
  historyLoad: () => invoke<string>('history_load'),
  historySave: (text: string, replace: boolean) => invoke('history_save', { text, replace }),
  quit: () => invoke('quit'),
}
