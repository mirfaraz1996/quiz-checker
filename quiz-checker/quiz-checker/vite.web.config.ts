// The timetable reader used by the class page in cloudflare/. Run `npm run build:web`
// after changing it, and keep the files it writes with the project.
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'cloudflare/public/lib',
    emptyOutDir: true,
    target: 'es2020',
    modulePreload: false,
    lib: { entry: 'src/web/classpage.ts', formats: ['es'], fileName: () => 'classpage.js' },
    rollupOptions: { output: { chunkFileNames: '[name].js' } },
  },
});
