import { defineConfig } from 'vite';

// В режиме разработки фронт крутится на :5173, а /ws и /api проксируются на Python-сервер :8000
export default defineConfig({
  build: { chunkSizeWarningLimit: 1000 }, // three.js сам по себе ~600 КБ
  server: {
    proxy: {
      '/ws': { target: 'ws://localhost:8000', ws: true },
      '/api': 'http://localhost:8000',
    },
  },
});
