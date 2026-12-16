import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/proxy/toobit': {
        target: 'https://api.toobit.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/toobit/, ''),
      },
      '/proxy/binance-data': {
        target: 'https://data-api.binance.vision',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/binance-data/, ''),
      },
      '/proxy/binance': {
        target: 'https://api.binance.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/binance/, ''),
      },
      '/proxy/binance-futures': {
        target: 'https://fapi.binance.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/binance-futures/, ''),
      },
      '/proxy/binance-testnet': {
        target: 'https://testnet.binance.vision',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/binance-testnet/, ''),
      },
      '/proxy/binance-futures-testnet': {
        target: 'https://testnet.binancefuture.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/binance-futures-testnet/, ''),
      },
      '/proxy/bybit': {
        target: 'https://api.bybit.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/bybit/, ''),
      },
      '/proxy/bybit-testnet': {
        target: 'https://api-testnet.bybit.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/bybit-testnet/, ''),
      },
      '/proxy/okx': {
        target: 'https://www.okx.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/okx/, ''),
      },
      '/proxy/kucoin': {
        target: 'https://api.kucoin.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/kucoin/, ''),
      },
      '/proxy/mexc': {
        target: 'https://api.mexc.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/mexc/, ''),
      },
      '/proxy/telegram': {
        target: 'https://api.telegram.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/telegram/, ''),
      },
      '/proxy/bale': {
        target: 'https://tapi.bale.ai',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/bale/, ''),
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ['lightweight-charts'],
          vendor: ['react', 'react-dom', 'lucide-react'],
        },
      },
    },
  },
});
