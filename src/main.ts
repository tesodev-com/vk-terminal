import '@fontsource-variable/atkinson-hyperlegible-next/index.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/700.css'
import '@xterm/xterm/css/xterm.css'
import './app.css'
import { mount } from 'svelte'
import App from './ui/App.svelte'

// Sayfanın kendi sağ tık menüsü yerine uygulamanınki
// Yakalama aşamasında: bileşenler olayı durdursa da sistem menüsü bizimkinin üstüne açılmasın
addEventListener('contextmenu', (e) => {
  const el = e.target as HTMLElement
  // Yazı alanları sistem menüsünü korur (kes, yapıştır); terminalin gizli yazı alanı hariç, onun kendi menüsü var
  if (el.closest('.xterm') || !el.closest('input, textarea, .cm-editor')) e.preventDefault()
}, true)
document.fonts.ready.then(() => mount(App, { target: document.getElementById('app')! }))
