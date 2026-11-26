import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  base: './',
  // safari15 keeps older phones such as the iPhone 7 Plus working.
  build: { target: 'safari15', chunkSizeWarningLimit: 1500 },
});
