import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    exclude: ['pdfjs-dist']
  },
  build: {
    chunkSizeWarningLimit: 3000
  }
});
