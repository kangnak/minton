import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // `swa start` fronts both apps in production-like fashion; this proxy is
    // only used when running `vite` on its own against a local Functions host.
    proxy: {
      '/api': 'http://localhost:7071',
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});
