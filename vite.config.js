import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PUBLIC_PAGES, renderPageHtml, renderPrivateHtml, renderSitemap } from './src/lib/seo/pages.js'

/**
 * One HTML file per public page, so each reaches a crawler with its own title
 * and canonical link. Vercel serves a file that exists before it applies the
 * vercel.json rewrite; every other address falls through to app.html.
 */
function searchPages() {
  let outDir
  return {
    name: 'search-pages',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle() {
      const html = readFileSync(join(outDir, 'index.html'), 'utf8')
      const write = (file, body) => {
        mkdirSync(dirname(join(outDir, file)), { recursive: true })
        writeFileSync(join(outDir, file), body)
      }
      for (const page of PUBLIC_PAGES) {
        write(join(page.path, 'index.html'), renderPageHtml(html, page))
      }
      write('app.html', renderPrivateHtml(html))
      write('sitemap.xml', renderSitemap())
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), searchPages()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          reactVendor: ['react', 'react-dom', 'react-router-dom'],
          supabaseVendor: ['@supabase/supabase-js'],
          chartsVendor: ['chart.js', 'react-chartjs-2'],
          telemetryVendor: ['@sentry/react', 'posthog-js'],
          jspdfVendor: ['jspdf'],
          html2canvasVendor: ['html2canvas'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    globals: true,
    restoreMocks: true,
    clearMocks: true,
    exclude: [
      'tests/e2e/**',
      'playwright-report/**',
      'test-results/**',
      'node_modules/**',
      '.claude/**',
    ],
  },
})
