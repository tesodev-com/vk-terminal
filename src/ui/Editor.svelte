<script lang="ts">
  import { t } from '../lib/i18n.svelte'
  import { onMount, untrack } from 'svelte'
  import { basicSetup, EditorView } from 'codemirror'
  import { EditorState } from '@codemirror/state'
  import { keymap } from '@codemirror/view'
  import { indentWithTab } from '@codemirror/commands'
  import { openSearchPanel } from '@codemirror/search'
  import { Compartment, ink, language, look } from '../lib/cm'
  import { ipc } from '../lib/ipc'
  import { stampScript } from '../lib/probe'
  import type { Session } from '../lib/session.svelte'
  import { base } from '../lib/shell'
  import { mac } from '../lib/term'
  import { explain, ui } from '../lib/ui.svelte'
  import Icon from './Icon.svelte'
  let { s, active }: { s: Session; active: boolean } = $props()

  interface Doc { path: string; kind: 'text' | 'image' | 'none'; state?: EditorState; saved?: string; crlf?: boolean; stamp?: string; url?: string; why?: string; dirty: boolean }
  let docs = $state.raw<Doc[]>([])
  let cur = $state.raw<Doc | null>(null)
  let host: HTMLElement
  let view: EditorView
  const touch = () => ((docs = [...docs]), (s.docs = docs.length), (s.dirty = docs.some((d) => d.dirty)))

  onMount(() => {
    view = new EditorView({ parent: host })
    return () => (view.destroy(), docs.forEach((d) => d.url && URL.revokeObjectURL(d.url)))
  })
  $effect(() => {
    const f = s.openFile
    if (f) untrack(() => open(f.path).then(() => f.line && cur?.path === f.path && jump(f.line)))
  })
  function show(d: Doc | null) {
    if (cur?.state) cur.state = view.state
    cur = d
    if (d?.state) (view.setState(d.state), queueMicrotask(() => active && view.focus()))
  }
  function jump(n: number) {
    const { from } = view.state.doc.line(Math.min(n, view.state.doc.lines))
    view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
  }
  const stamp = async (p: string) => (await ipc.exec(s.pid, stampScript(p))).stdout.trim()

  async function open(path: string) {
    const old = docs.find((d) => d.path === path)
    if (old && (old.dirty || old.kind !== 'text')) return show(old)
    if (old) docs = docs.filter((d) => d !== old)
    const d: Doc = { path, kind: 'none', dirty: false }
    try {
      d.stamp = await stamp(path)
      const b = new Uint8Array(await ipc.read(s.pid, path))
      const type = path.match(/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i)?.[1].toLowerCase()
      if (type) {
        d.kind = 'image'
        d.url = URL.createObjectURL(new Blob([b], { type: type === 'svg' ? 'image/svg+xml' : `image/${type.replace('jpg', 'jpeg')}` }))
      } else if (b.subarray(0, 8000).includes(0)) d.why = t('Bu bir metin dosyası değil.')
      else {
        try {
          const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b)
          d.kind = 'text'
          d.crlf = text.includes('\r\n')
          const lang = new Compartment()
          d.state = EditorState.create({
            doc: text,
            extensions: [
              basicSetup, keymap.of([indentWithTab]), look, ink, lang.of([]),
              EditorView.updateListener.of((u) => {
                if (!u.docChanged || !cur) return
                const dirty = u.state.doc.toString() !== cur.saved
                if (dirty !== cur.dirty) (cur.dirty = dirty), touch()
              }),
            ],
          })
          d.saved = d.state.doc.toString()
          language(base(path), (l) => {
            const effects = lang.reconfigure(l)
            if (cur === d) view.dispatch({ effects })
            else if (d.state) d.state = d.state.update({ effects }).state
          })
        } catch {
          d.why = t('Dosya UTF-8 değil. Bozmamak için burada açmıyorum.')
        }
      }
    } catch (x) {
      d.why = explain(String(x))
    }
    docs = [...docs, d]
    touch()
    show(d)
  }
  async function save() {
    const d = cur
    if (!d || d.kind !== 'text') return
    const doc = view.state.doc.toString()
    const text = d.crlf ? doc.replaceAll('\n', '\r\n') : doc
    try {
      const now = await stamp(d.path)
      if (now && d.stamp && now !== d.stamp && !(await ui.confirm(t('Dosya bu arada değişmiş'), t('Sen açtıktan sonra başka bir program bu dosyayı değiştirdi. Kaydedersen o değişiklikler silinir.'), t('Üzerine yaz')))) return
      await s.save(d.path, text)
      d.saved = doc
      d.stamp = await stamp(d.path)
      d.dirty = cur === d ? view.state.doc.toString() !== doc : false
      touch()
    } catch (x) {
      ui.fail(x || t('Kaydedilemedi.'))
    }
  }
  async function close(d: Doc) {
    if (d.dirty && !(await ui.confirm(t('"{0}" kaydedilmedi', base(d.path)), t('Kapatırsan değişikliklerin kaybolur.'), t('Kaydetmeden kapat')))) return
    if (d.url) URL.revokeObjectURL(d.url)
    const i = docs.indexOf(d)
    docs = docs.filter((x) => x !== d)
    if (cur === d) (cur = null), show(docs[Math.min(i, docs.length - 1)] ?? null)
    touch()
    if (!docs.length) s.leaveEditor()
  }
</script>

<svelte:window onvk-save={() => active && save()} onvk-find={() => active && cur?.state && !document.activeElement?.closest('.term') && openSearchPanel(view)} />
<div class="app">
  {#if docs.length}
    <header>
      <div class="docs">
        {#each docs as d (d)}
          <div class="doc" class:on={d === cur}><button class="cut" title={d.path} onclick={() => show(d)}>{base(d.path)}{d.dirty ? ' •' : ''}</button><button class="ico" aria-label={t('Dosyayı kapat')} onclick={() => close(d)}><Icon n="x" s={11} /></button></div>
        {/each}
      </div>
      <button class="btn go" data-tip={t('Kaydet')} data-kbd={mac ? '⌘S' : 'Ctrl+Shift+S'} disabled={!docs.find((d) => d === cur)?.dirty} onclick={save}>{t('Kaydet')}</button>
    </header>
  {/if}
  <div class="host" bind:this={host} hidden={cur?.kind !== 'text'}></div>
  {#if cur?.kind === 'image'}<div class="img"><img src={cur.url} alt={base(cur.path)} /></div>
  {:else if cur?.kind === 'none'}<div class="empty"><h1>{base(cur.path)}</h1><p class="sub">{cur.why}</p>{#if !s.remote}<button class="btn go" onclick={() => s.op((p) => `${mac ? 'open' : 'xdg-open'} ${p(cur!.path)}`)}>{t('Varsayılan uygulamayla aç')}</button>{/if}</div>
  {:else if !cur}<div class="empty"><h1>{t('Açık dosya yok')}</h1><p class="sub">{t("Dosyalar'da bir dosyaya çift tıkla ya da terminale şunu yaz:")} <code>vk selam.txt</code></p><button class="btn go" onclick={() => (s.app = 'files')}>{t('Dosyalara git')}</button></div>{/if}
</div>

<style>
  .docs { flex: 1; display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; }
  .doc { display: flex; align-items: center; gap: 2px; height: 32px; padding: 0 4px 0 10px; border-radius: 6px; color: var(--ink-2); flex: 0 0 auto; max-width: 200px; }
  .doc.on { background: var(--bar); color: var(--ink); font-weight: 600; }
  .doc .ico { width: 20px; height: 20px; }
  .host { flex: 1; min-height: 0; }
  .img { flex: 1; display: grid; place-items: center; padding: 20px; overflow: auto; }
  img { max-width: 100%; max-height: 100%; object-fit: contain; }
</style>
