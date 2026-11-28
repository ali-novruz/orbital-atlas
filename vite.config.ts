import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { handleApi } from './server/api';

/**
 * three's DRACOLoader / KTX2Loader name their default decoders with `new URL('../libs/…', import.meta.url)`, which
 * makes Vite emit hashed copies (~1.9 MB) that are never fetched: spacecraft.ts loads the decoders from
 * /assets/draco/ and /assets/basis/ (public/). Point the defaults there too, and fail the build if three changes them.
 */
function threeDecodersFromPublic(): Plugin {
  const files: Record<string, number> = { 'DRACOLoader.js': 5, 'KTX2Loader.js': 2 };
  return {
    name: 'three-decoders-from-public',
    enforce: 'pre',
    transform(code, id) {
      const file = Object.keys(files).find((f) => id.replace(/\\/g, '/').endsWith(`three/examples/jsm/loaders/${f}`));
      if (!file) return null;
      let n = 0;
      const out = code.replace(/new URL\(\s*'\.\.\/libs\/(draco|basis)\/(?:gltf\/)?([\w.]+)',\s*import\.meta\.url\s*\)\.toString\(\)/g, (_m, dir: string, name: string) => {
        n++;
        return JSON.stringify(`/assets/${dir}/${name}`);
      });
      if (n !== files[file]) throw new Error(`three-decoders-from-public: expected ${files[file]} decoder URLs in ${file}, found ${n}`);
      return { code: out, map: null };
    },
  };
}

// Local-only by default; HOST=0.0.0.0 (or a LAN address) opts in to serving the network.
const HOST = process.env.HOST || '127.0.0.1';

export default defineConfig({
  resolve: {
    alias: [
      // The Solar System chunk's own instance of astronomy-engine (`?solar` = a separate module id). Its extra
      // functions (JupiterMoons, RotationAxis...) then ship with that lazy chunk instead of growing the shared
      // `astro` vendor chunk every Earth boot downloads.
      {
        find: /^astronomy-engine-solar$/,
        replacement: `${fileURLToPath(new URL('./node_modules/astronomy-engine/esm/astronomy.js', import.meta.url))}?solar`,
      },
    ],
  },
  server: { port: 5173, host: HOST },
  preview: { host: HOST },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    // dist/.vite/manifest.json lists the content-hashed files the production server caches as immutable.
    manifest: true,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks (cacheable across app deploys, fetched in parallel with the app code).
        // Feature code (Broadcast, Snapshot, Lessons & Quiz, procedural craft, GLTF/Draco/KTX2 loaders) is split by dynamic import().
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 30 },
            { name: 'three-fx', test: /node_modules[\\/]three[\\/]examples[\\/]jsm[\\/](postprocessing|shaders|lines)[\\/]/, priority: 20 },
            { name: 'astro', test: /node_modules[\\/](astronomy-engine|satellite\.js)[\\/][^?]*$/, priority: 20 },
          ],
        },
      },
    },
  },
  worker: { format: 'es' },
  plugins: [
    threeDecodersFromPublic(),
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
