import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000',
      '/calendar': 'http://localhost:5000',
      '/whatsapp': 'http://localhost:5000',
      '/admin': 'http://localhost:5000',
      '/voxlayer': 'http://localhost:5000',
    },
  },
});

