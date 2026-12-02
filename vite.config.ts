import { defineConfig, loadEnv } from 'vite'
// @ts-expect-error shared Node middleware is plain JavaScript
import { cmsMiddleware } from './cms-proxy.mjs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const cmsEnv = { ...loadEnv(mode, process.cwd(), 'ESHOBE_'), ...process.env }
  const port = Number(process.env.PORT || 3000)
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'eshobe-cms-gateway',
        configureServer(server) {
          server.middlewares.use(cmsMiddleware(cmsEnv))
        },
        configurePreviewServer(server) {
          server.middlewares.use(cmsMiddleware(cmsEnv))
        },
      },
    ],
    resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
    server: { host: '0.0.0.0', port, allowedHosts: true },
    preview: { host: '0.0.0.0', port, allowedHosts: true },
  }
})
