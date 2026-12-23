declare namespace svelteHTML {
  interface SvelteWindowAttributes { 'onvk-save'?: () => void; 'onvk-find'?: () => void; 'onvk-path'?: () => void }
}
declare module 'svelte/elements' {
  interface SvelteWindowAttributes { 'onvk-save'?: () => void; 'onvk-find'?: () => void; 'onvk-path'?: () => void }
}
declare module '*.css'
declare module '@fontsource-variable/atkinson-hyperlegible-next/index.css'
export {}
