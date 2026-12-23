<script lang="ts">
  /** Yapay zekânın isteği: dosyaysa fark, tanıdık bir işse kendi düğmesi, değilse komutun kendisi. */
  import { onMount } from 'svelte'
  import { basicSetup, EditorView } from 'codemirror'
  import { unifiedMergeView } from '@codemirror/merge'
  import { Compartment, ink, language, look } from '../lib/cm'
  import { t } from '../lib/i18n.svelte'
  import { classify } from '../lib/mcp'
  import { mcp, type Req } from '../lib/mcp.svelte'
  import { base } from '../lib/shell'
  import { ui } from '../lib/ui.svelte'
  import Explain from './Explain.svelte'
  import Icon from './Icon.svelte'
  let { req }: { req: Req } = $props()
  // Kart tek bir isteğe bağlıdır. Prop canlı okunsaydı istek sıradan çıkınca bir sonrakini gösterir, yanıt yanlış isteğe giderdi.
  // svelte-ignore state_referenced_locally
  const r = req
  // svelte-ignore state_referenced_locally
  let command = $state(r.command)
  let then = $state(true)
  let why = $state('')
  let refusing = $state(false)
  let busy = $state(false)
  /** Pencere birden öne gelince basılan Enter ya da tıklama onay sayılmasın */
  let armed = $state(false)
  let host = $state<HTMLElement>()
  let card: HTMLElement
  let view: EditorView | undefined
  const c = $derived(classify(command))
  const title = $derived(r.kind === 'file' ? (r.isNew ? t('Yeni dosya oluşturmak istiyor') : t('Bir dosyayı değiştirmek istiyor')) : r.kind === 'read' ? (r.path ? t('Bir dosyayı okumak istiyor') : t('Terminaldeki yazıları okumak istiyor')) : t(c.title))
  const verb = $derived(r.kind === 'file' ? (r.command && then ? t('Uygula ve komutu çalıştır') : t('Uygula')) : r.kind === 'read' ? t('İzin ver') : t(c.verb))
  const danger = $derived(r.kind !== 'read' && !!command && (r.kind === 'run' || then) && c.danger)
  const needsTerm = $derived(r.kind === 'run' || (r.kind === 'file' && !!r.command && then) || r.s.admin)

  onMount(() => {
    const timer = setTimeout(() => (armed = true), 700)
    card.focus()
    if (host) {
      const lang = new Compartment()
      view = new EditorView({
        parent: host, doc: r.after,
        extensions: [basicSetup, look, ink, lang.of([]), unifiedMergeView({ original: r.before, mergeControls: (kind, act) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'mc ' + kind
          b.textContent = kind === 'accept' ? t('Kalsın') : t('Geri al')
          b.onmousedown = act
          return b
        }, collapseUnchanged: { margin: 3, minSize: 6 } })],
      })
      language(base(r.path), (l) => view?.dispatch({ effects: lang.reconfigure(l) }))
    }
    return () => (clearTimeout(timer), view?.destroy())
  })

  async function accept() {
    if (!armed || busy) return
    if (r.kind === 'read') return mcp.reply(r.id, r.text), mcp.done(r)
    busy = true
    let out = ''
    try {
      if (r.kind === 'file') {
        const text = view!.state.doc.toString()
        if (text === r.before) return mcp.reject(r, 'All proposed changes were undone; the file was not modified.')
        await mcp.write(r, text)
        ui.toast(t('{0} kaydedildi.', base(r.path)))
        out = text === r.after ? `The user applied the change to ${r.path}.\n` : `The user edited your proposal before applying it to ${r.path}. The file now contains:\n${text}\n`
        if (r.command && !then) out += `The user chose not to run: ${r.command}\n`
      }
      const cmd = command.trim()
      if (!cmd || (r.kind === 'file' && !then)) return mcp.reply(r.id, out), mcp.done(r)
      mcp.done(r)
      if (cmd !== r.command) out += 'The user edited the command before running it.\n'
      try {
        mcp.reply(r.id, out + mcp.report(cmd, await mcp.exec(r, cmd)))
      } catch (x) {
        mcp.reply(r.id, `${out}The command could not be started: ${x}`, true)
        ui.fail(x)
      }
    } catch (x) {
      ui.fail(x)
    } finally {
      busy = false
    }
  }
</script>

<div class="veil">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="card" class:wide={r.kind === 'file'} role="dialog" aria-modal="true" aria-label={title} tabindex="-1" bind:this={card} onkeydown={(e) => e.stopPropagation()}>
    <header><span class="who"><Icon n="spark" s={15} />{r.client}</span>{#if mcp.queue.length > 1}<span class="sub">{t('{0} istek daha bekliyor', mcp.queue.length - 1)}</span>{/if}<span class="sub cut at">{r.s.remote ? r.s.remote.host : t('Bu bilgisayar')}{r.kind === 'run' ? `, ${r.s.cwd}` : ''}</span></header>
    <h1>{title}</h1>
    {#if r.reason}<p class="reason">{r.reason}</p>{/if}
    {#if r.path}<code class="path">{r.path}</code>{/if}
    {#if r.kind === 'file'}
      <div class="diff" bind:this={host}></div>
      {#if r.command}<label class="then"><input type="checkbox" bind:checked={then} /><span>{t('Ardından şunu çalıştır:')}</span></label>{/if}
    {:else if r.kind === 'read'}
      <p class="sub">{t('İzin verirsen aşağıdaki yazılar yapay zekâya gönderilir.')}</p>
      <pre class="peek">{r.text.slice(0, 20000)}</pre>
    {/if}
    {#if r.kind !== 'read' && r.command}
      <textarea class="cmd" rows={Math.min(8, command.split('\n').length)} bind:value={command} disabled={r.kind === 'file' && !then} aria-label={t('Çalışacak komut')} spellcheck="false" autocapitalize="off"></textarea>
    {/if}
    {#if r.kind !== 'read' && command.trim() && (r.kind === 'run' || then)}<details><summary>{t('Bu komut ne yapar?')}</summary><Explain cmd={command} /></details>{/if}
    {#if danger}<p class="warn">{t('Dikkat: bu işlem geri alınamayabilir. Komutu anlamadıysan reddet.')}</p>{/if}
    {#if needsTerm && !r.s.canRun}<p class="sub">{t('Terminal şu an başka bir iş yapıyor. Bitince onaylayabilirsin.')}</p>{/if}
    {#if refusing}
      <form class="refuse" onsubmit={(e) => (e.preventDefault(), mcp.reject(r, why))}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="field" autofocus bind:value={why} placeholder={t('İstersen nedenini yaz, yapay zekâya iletilir')} /><button class="btn">{t('Reddet')}</button>
      </form>
    {:else}
      <footer><button class="btn" disabled={busy} onclick={() => (refusing = true)}>{t('Reddet')}</button><button class="btn {danger ? 'bad' : 'go'}" disabled={!armed || busy || (needsTerm && !r.s.canRun) || (r.kind === 'run' && !command.trim())} onclick={accept}>{verb}</button></footer>
    {/if}
  </div>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 45; display: grid; place-items: center; background: #08140f80; }
  .card { display: flex; flex-direction: column; gap: 11px; width: min(560px, 92vw); max-height: 90vh; overflow: auto; padding: 20px; border-radius: 12px; background: var(--pop); box-shadow: 0 18px 60px #0007; }
  .card.wide { width: min(980px, 94vw); }
  .card:focus-visible { outline: none; }
  header { display: flex; align-items: center; gap: 10px; }
  .who { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 5px; background: var(--sel); color: var(--sel-ink); font-weight: 600; font-size: 13px; }
  header > :not(.at) { flex: none; white-space: nowrap; }
  .at { min-width: 0; margin-left: auto; font-size: 13px; }
  .reason { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
  .path { overflow-wrap: anywhere; color: var(--ink-2); }
  .diff { flex: 1 1 340px; min-height: 160px; height: 46vh; overflow: hidden; border: 1px solid var(--line); border-radius: 7px; }
  .diff :global(.cm-editor) { height: 100%; }
  .diff :global(.cm-changedLine) { background: color-mix(in oklab, var(--good) 15%, transparent) !important; }
  .diff :global(.cm-deletedChunk) { background: color-mix(in oklab, var(--bad) 13%, transparent) !important; }
  .diff :global(.cm-changedText) { background: color-mix(in oklab, var(--good) 28%, transparent) !important; }
  .diff :global(.cm-deletedChunk .cm-deletedText) { background: color-mix(in oklab, var(--bad) 26%, transparent) !important; }
  .diff :global(.cm-collapsedLines) { background: var(--hover) !important; color: var(--ink-2) !important; }
  .diff :global(.mc) { margin-left: 4px; padding: 1px 9px; border-radius: 4px; font: 12px 'Atkinson Hyperlegible Next Variable', sans-serif; background: var(--desk); border: 1px solid var(--line); color: var(--ink); cursor: default; }
  .diff :global(.mc:hover) { background: var(--hover); }
  .then { display: flex; align-items: center; gap: 7px; }
  .cmd { width: 100%; padding: 11px 13px; border: 0; border-radius: 7px; resize: vertical; background: var(--frame); color: var(--on-frame); font: 13px/1.5 var(--mono); flex: none; }
  .cmd:disabled { opacity: .5; }
  .peek { margin: 0; max-height: 40vh; overflow: auto; padding: 10px 12px; border-radius: 7px; background: var(--hover); font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
  summary { margin-bottom: 7px; color: var(--ink-2); }
  .warn { padding: 8px 11px; border-radius: 6px; background: var(--bad-bg); color: var(--bad); font-weight: 600; }
  footer, .refuse { display: flex; justify-content: flex-end; gap: 8px; }
  .refuse .field { flex: 1; }
</style>
