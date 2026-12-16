import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      // پروکسی وب‌سوکت سرور چندنفره در حالت توسعه
      '/ws': { target: 'ws://localhost:8787', ws: true, changeOrigin: true },
    },
  },
  build: { target: 'es2020' },
});
