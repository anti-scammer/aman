import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Test configuration lives in vitest.config.ts, which extends this.
export default defineConfig({
  plugins: [react()],
  // The app calls /api on its own origin. In development that is this
  // server, so hand those requests to `wrangler dev` in ../backend.
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
})
