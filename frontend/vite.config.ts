import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Set API_TARGET to use a FastAPI backend running elsewhere.
    proxy: {
      '^/(api|v1|mcp)(/|$)': {
        target: process.env.API_TARGET ?? 'http://127.0.0.1:8000',
        // Keep this page's Host for the local API, or its origin check refuses writes when ASKBASE_PUBLIC_URL is set.
        changeOrigin: Boolean(process.env.API_TARGET),
      },
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
