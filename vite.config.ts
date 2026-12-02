import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const api = `http://127.0.0.1:${process.env.SONATELLE_PORT ?? 8787}`

// base: './' keeps asset paths relative, so the build can live at any path.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    // In development the API runs separately; Vite forwards to it.
    proxy: {
      '/api': { target: api, changeOrigin: false },
      '/mcp': { target: api },
      '/metrics': { target: api },
    },
  },
  // The editor (ProseMirror) is most of the bundle; one chunk is fine for a notes app.
  // print.html is the page the server prints notes from for PDF export.
  build: { chunkSizeWarningLimit: 1100, rollupOptions: { input: { main: 'index.html', print: 'print.html' } } },
})
