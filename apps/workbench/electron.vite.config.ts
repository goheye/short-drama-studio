import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'
export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve('desktop/main.ts') } } } },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('desktop/preload.ts') },
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: { root: '.', base: '/', build: { rollupOptions: { input: resolve('index.html') } } },
})
