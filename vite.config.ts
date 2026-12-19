import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        watch: {
          ignored: ['**/DesignCraft-QP/**', '**/server/**', '**/scratch/**', '**/dist/**'],
        },
        proxy: {
          '/api': {
            target: 'http://localhost:5001',
            changeOrigin: true,
            timeout: 180000,
            proxyTimeout: 180000,
            rewrite: (path) => path.replace(/^\/api/, ''),
          },
        },
      },
      plugins: [react(), tailwindcss()],
      build: {
        chunkSizeWarningLimit: 1000,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (id.includes('node_modules')) {
                if (id.includes('@tiptap')) return 'editor';
                if (id.includes('lucide-react')) return 'ui-icons';
                if (id.includes('sweetalert2')) return 'ui-alerts';
                return 'vendor';
              }
            }
          }
        }
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
