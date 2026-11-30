import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5178,
    proxy: {
      '/admin': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      },
      '/assets': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      },
      '/dev-storage': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      }
    }
  }
});
