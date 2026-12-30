import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [svelte()],
  server: {
    port: Number(process.env.VITE_PORT ?? 5174),
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:8788', changeOrigin: false },
      '/ws': { target: 'http://localhost:8788', changeOrigin: false, ws: true },
    },
  },
});
