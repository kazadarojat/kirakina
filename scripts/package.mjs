import { packager } from '@electron/packager';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const keep = ['/package.json', '/electron', '/dist', '/node_modules'];

const [out] = await packager({
  dir: root,
  out: path.join(root, 'release'),
  name: 'KiraKina',
  icon: path.join(root, 'electron', 'icon.ico'),
  win32metadata: { ProductName: 'KiraKina: 3D Character Studio', FileDescription: 'KiraKina: 3D Character Studio' },
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  prune: true, // pustaka lain sudah dibundel ke dist; yang ikut hanya koffi
  asar: false, // koffi memuat berkas native langsung dari disk
  ignore: (p) => p !== '' && (!keep.some((k) => p === k || p.startsWith(`${k}/`)) || p.endsWith('.map')),
});
// Lisensi MIT dan Apache mewajibkan teksnya ikut dibagikan.
const notices = ['KiraKina memakai pustaka berikut. Lisensi Electron dan Chromium ada di LICENSE dan LICENSES.chromium.html.'];
for (const [name, file] of [['three', 'LICENSE'], ['@pixiv/three-vrm', 'LICENSE'], ['@mediapipe/tasks-vision', 'LICENSE'], ['koffi', 'LICENSE.txt']]) {
  const dir = path.join(root, 'node_modules', name);
  const { version, license } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  notices.push(`===== ${name} ${version} (${license}) =====`, await readFile(path.join(dir, file), 'utf8'));
}
await writeFile(path.join(out, 'THIRD-PARTY-LICENSES.txt'), notices.join('\n\n'));
await copyFile(path.join(root, 'LICENSE'), path.join(out, 'LICENSE-KiraKina.txt'));
console.log('Aplikasi siap ->', path.join(out, 'KiraKina.exe'));
