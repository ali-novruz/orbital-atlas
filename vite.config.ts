import { defineConfig } from 'vite';
import { handleApi } from './server/api';

export default defineConfig({
  server: { port: 5173, host: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    // dist/.vite/manifest.json lists the content-hashed files the production server caches as immutable.
    manifest: true,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks (cacheable across app deploys, fetched in parallel with the app code).
        // Feature code (Broadcast, Snapshot, procedural craft, GLTF/Draco/KTX2 loaders) is split by dynamic import().
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 30 },
            { name: 'three-fx', test: /node_modules[\\/]three[\\/]examples[\\/]jsm[\\/](postprocessing|shaders|lines)[\\/]/, priority: 20 },
            { name: 'astro', test: /node_modules[\\/](astronomy-engine|satellite\.js)[\\/]/, priority: 20 },
            { name: 'studio', test: /src[\\/]studio[\\/]/, priority: 15 },
          ],
        },
      },
    },
  },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'orbital-atlas-api',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!(await handleApi(req, res))) next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!(await handleApi(req, res))) next();
        });
      },
    },
  ],
});
