import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [svelte(), tailwindcss()],
  server: { port: 5173, proxy: { '/arena-status': 'http://127.0.0.1:1234' } },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
