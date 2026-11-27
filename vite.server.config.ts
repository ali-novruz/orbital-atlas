import { builtinModules } from 'node:module';
import { defineConfig } from 'vite';

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
]);

/** Builds the production Node gateway/server (server/serve.ts → dist-server/serve.js) so production needs no tsx. */
export default defineConfig({
  publicDir: false,
  build: {
    target: 'node20',
    outDir: 'dist-server',
    emptyOutDir: true,
    ssr: 'server/serve.ts',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      external: (id) => id === 'sharp' || id.startsWith('sharp/') || NODE_BUILTINS.has(id),
      output: {
        entryFileNames: 'serve.js',
        format: 'es',
      },
    },
  },
});
