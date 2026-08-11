import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  optimizeDeps: { exclude: ['@jsquash/webp'] },
  worker: { format: 'es' },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Cortex',
        short_name: 'Cortex',
        description: 'A local-first visual board for linked ideas.',
        theme_color: '#f6f8fc',
        background_color: '#f6f8fc',
        display: 'standalone',
        start_url: '/',
        icons: []
      }
    })
  ]
})
