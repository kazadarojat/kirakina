import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(dist, ...p);

await rm(dist, { recursive: true, force: true });
await mkdir(out('wasm'), { recursive: true });

const common = { bundle: true, minify: true, sourcemap: true, target: 'chrome130', logLevel: 'warning' };
await Promise.all([
  build({ ...common, entryPoints: [path.join(root, 'src/main.js')], outfile: out('main.js'), format: 'esm' }),
  // Worker klasik: pemuat WASM MediaPipe memakai importScripts.
  build({ ...common, entryPoints: [path.join(root, 'src/tracking-worker.js')], outfile: out('tracking-worker.js'), format: 'iife' }),
  cp(path.join(root, 'src/index.html'), out('index.html')),
  cp(path.join(root, 'src/style.css'), out('style.css')),
  cp(path.join(root, 'src/logo.svg'), out('logo.svg')),
  cp(path.join(root, 'public/models'), out('models'), { recursive: true }),
  cp(nm('three/examples/jsm/libs/draco/gltf'), out('draco'), { recursive: true }),
  cp(nm('three/examples/jsm/libs/basis'), out('basis'), { recursive: true }),
  ...['vision_wasm_internal.js', 'vision_wasm_internal.wasm'].map((f) =>
    cp(nm('@mediapipe/tasks-vision/wasm', f), out('wasm', f))),
]);
console.log('Build selesai ->', dist);
