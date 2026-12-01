import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist-electron',
    emptyOutDir: true,
    copyPublicDir: false,
    lib: {
      entry: { main: 'electron/main.ts', mcp: 'src/mcp/server.ts' },
      formats: ['es'],
    },
    rollupOptions: {
      external: ['electron', 'electron-updater', 'module', /^node:/],
      output: { entryFileNames: '[name].js' },
    },
  },
})
