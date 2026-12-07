import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Lets the dev server be opened through a free tunnel (ngrok / Cloudflare quick tunnel).
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app'],
    // All data goes through our own server so API keys never reach the browser.
    // changeOrigin: false keeps the browser's Host header, which the server compares with Origin
    // to refuse changes sent from other websites.
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: false },
      '/uploads': { target: 'http://localhost:8787', changeOrigin: false },
    },
  },
})
