import { packager } from '@electron/packager';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const keep = ['/package.json', '/electron', '/dist', '/node_modules'];

const [out] = await packager({
  dir: root,
  out: path.join(root, 'release'),
  name: 'KiraKina',
  win32metadata: { ProductName: 'KiraKina: 3D Character Studio', FileDescription: 'KiraKina: 3D Character Studio' },
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  prune: true, // pustaka lain sudah dibundel ke dist; yang ikut hanya koffi
  asar: false, // koffi memuat berkas native langsung dari disk
  ignore: (p) => p !== '' && (!keep.some((k) => p === k || p.startsWith(`${k}/`)) || p.endsWith('.map')),
});
console.log('Aplikasi siap ->', path.join(out, 'KiraKina.exe'));
