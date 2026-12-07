import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        musteri: resolve(__dirname, 'musteri.html'),
        yonetim: resolve(__dirname, 'yonetim.html'),
        kameralar: resolve(__dirname, 'kameralar.html'),
      },
    },
  },
});
