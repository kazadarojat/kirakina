import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = process.argv.includes('--web'); // npm run build:web
const dist = path.join(root, web ? 'dist-web' : 'dist');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(dist, ...p);

await rm(dist, { recursive: true, force: true });
await mkdir(out('wasm'), { recursive: true });

const common = { bundle: true, minify: true, sourcemap: true, target: 'chrome130', logLevel: 'warning' };
await Promise.all([
  build({ ...common, entryPoints: [path.join(root, web ? 'src/web/entry.js' : 'src/main.js')], outfile: out('main.js'), format: 'esm' }),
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
if (web) {
  const version = Date.now().toString(36);
  const html = (await readFile(out('index.html'), 'utf8'))
    .replace('<meta charset="utf-8">', `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#17141c">
<meta name="description" content="KiraKina: live tracking avatar 3D di browser. Gambar kamera diproses di perangkat Anda sendiri.">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="logo.svg">`)
    .replace('</head>', '<link rel="stylesheet" href="web.css">\n</head>');
  await writeFile(out('index.html'), html);
  await writeFile(out('sw.js'), (await readFile(path.join(root, 'src/web/sw.js'), 'utf8')).replace('__VERSION__', version));
  await writeFile(out('manifest.webmanifest'), JSON.stringify({
    name: 'KiraKina: 3D Character Studio', short_name: 'KiraKina', start_url: './', scope: './', display: 'standalone',
    background_color: '#17141c', theme_color: '#17141c', icons: [{ src: 'icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
  }));
  await cp(path.join(root, 'src/web/web.css'), out('web.css'));
  await cp(path.join(root, 'docs/logo.png'), out('icon.png'));
  await cp(path.join(root, 'LICENSE'), out('LICENSE.txt'));
}
console.log('Build selesai ->', dist);
