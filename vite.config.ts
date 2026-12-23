import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 5317, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'safari15', chunkSizeWarningLimit: 1500 },
})
