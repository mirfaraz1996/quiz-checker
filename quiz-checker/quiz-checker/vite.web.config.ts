// What the class page in cloudflare/ shares with the app: the timetable reader,
// and the sheet reader that runs in the browser. Run `npm run build:web` after
// changing either, and keep the files it writes with the project.
import { defineConfig } from 'vite';

const outDir = 'cloudflare/public/lib';

export default defineConfig(({ mode }) => {
  // The two workers are plain scripts, so that older phones can run them.
  if (mode === 'check' || mode === 'read')
    return {
      publicDir: false as const,
      build: {
        outDir,
        emptyOutDir: false,
        target: 'es2017',
        lib: { entry: `src/web/${mode}-worker.ts`, formats: ['iife' as const], name: 'sheet', fileName: () => `${mode}-worker.js` },
      },
    };
  return {
    publicDir: false as const,
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2020',
      modulePreload: false as const,
      lib: { entry: 'src/web/classpage.ts', formats: ['es' as const], fileName: () => 'classpage.js' },
      rollupOptions: { output: { chunkFileNames: '[name].js' } },
    },
  };
});
