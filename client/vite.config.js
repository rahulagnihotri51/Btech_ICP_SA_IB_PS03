import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true, // the server only allows this origin by default
    fs: { allow: ['..'] }, // lets the client import ../shared
  },
});
