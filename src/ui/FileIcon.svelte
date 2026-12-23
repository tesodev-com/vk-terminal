<script lang="ts">
  import type { Entry } from '../lib/probe'
  let { f, s = 20 }: { f: Entry; s?: number } = $props()
  const kinds: [RegExp, string][] = [
    [/^(png|jpe?g|gif|webp|svg|heic|ico|bmp|avif)$/, '#3d8f7c'], [/^(mp4|mov|mkv|webm|mp3|wav|flac|m4a|ogg)$/, '#9a5aa8'],
    [/^(zip|tar|gz|tgz|bz2|xz|7z|rar|dmg|deb|rpm)$/, '#8a6a3c'], [/^(ts|tsx|js|jsx|mjs|py|go|rs|c|h|cpp|java|rb|php|swift|kt|svelte|vue|css|html|sql)$/, '#2f6fb3'],
    [/^(sh|bash|zsh|fish)$/, '#1c7a4d'], [/^(json|ya?ml|toml|ini|conf|env|xml|lock|plist)$/, '#7a7f3a'], [/^(pdf)$/, '#b3301c'],
  ]
  const ext = $derived(f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '')
  const tint = $derived(kinds.find(([r]) => r.test(ext))?.[1] ?? '#8b9a91')
</script>
<svg width={s} height={s} viewBox="0 0 48 48" aria-hidden="true">
  {#if f.dir}
    <path d="M4 12a3 3 0 0 1 3-3h11l5 5h18a3 3 0 0 1 3 3v6H4z" fill="var(--mark-2)" /><rect x="4" y="18" width="40" height="22" rx="3" fill="var(--mark)" />
  {:else}
    <path d="M10 4h19l10 10v27a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" fill="#fff" stroke="#b9c5bd" stroke-width="1.500" />
    <path d="M29 4l10 10H29z" fill="#cfd8d1" /><path d="M7 30h32v11a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z" fill={tint} />
    {#if s > 30}<text x="23" y="40.500" text-anchor="middle" font-size="9.500" font-weight="700" fill="#fff" font-family="inherit">{ext.slice(0, 5)}</text>{/if}
  {/if}
  {#if f.link}<path d="M30 40l8-8M32 32h6v6" stroke="var(--ink)" stroke-width="3" fill="none" />{/if}
</svg>
