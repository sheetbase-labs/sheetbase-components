import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Relative, so the SQL worker is found beside the library and not at the root
  // of the app that installs it.
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist-lib',
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: 'sheetbase-explorer', cssFileName: 'style' },
    rollupOptions: { external: ['react', 'react-dom', 'react/jsx-runtime', '@sheetbase-labs/sheetbase-shared', '@sheetbase-labs/sheetbase-table'] },
  },
})
