import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { musicLibraryPlugin } from './plugins/vite-plugin-music-library';

export default defineConfig({
  plugins: [
    react(),
    musicLibraryPlugin({
      // Scans ./music by default, or set MUSIC_DIR in your environment / .env
      musicDir: process.env.MUSIC_DIR || './music',
    }),
  ],
  server: {
    port: 5173,
  },
});
