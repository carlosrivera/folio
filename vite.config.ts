import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react()],
  base: './',
  // Mermaid dynamically imports KaTeX for equations in diagram labels.
  resolve: {
    alias: [{ find: /^katex$/, replacement: fileURLToPath(new URL('./src/lib/math/mermaid.ts', import.meta.url)) }],
  },
  build: { outDir: 'dist' },
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '**/dist-electron/**', '**/landing/**'],
  },
})
