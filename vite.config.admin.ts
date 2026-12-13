import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

/**
 * Isolated build configuration for the owner-only AURIX Admin Dashboard.
 * Outputs into dist-admin/ (completely outside dist/) so ZERO admin code,
 * routes, or API strings exist in the public client bundle or PWA precache.
 */
export default defineConfig({
  base: '/api/console-assets/',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'src/admin/consoleEntry.tsx'),
      preserveEntrySignatures: 'strict',
      output: {
        format: 'es',
        entryFileNames: 'bundle.js',
        chunkFileNames: 'chunk-[name]-[hash].js',
        assetFileNames: (assetInfo) =>
          assetInfo.name && assetInfo.name.endsWith('.css')
            ? 'bundle.css'
            : 'asset-[name]-[hash][extname]',
      },
    },
  },
});
