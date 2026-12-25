'use strict';
/** Membaca arsip karakter (.zip, dan .rar/.7z lewat tar bawaan Windows) dan mencari model di dalamnya. */
const { execFile } = require('node:child_process');
const fsp = require('node:fs').promises;
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const inflate = promisify(zlib.inflateRaw);
const run = promisify(execFile);

const ARCHIVES = ['zip', 'rar', '7z'];
const MODELS = ['vrm', 'glb', 'gltf', 'fbx', 'vroid'];
const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga', 'psd', 'dds', 'tif', 'tiff'];
const WANTED = new Set([...ARCHIVES, ...MODELS, ...IMAGES, 'bin', 'ktx2']);
/** Format 3D lain yang sering ada di arsip unduhan, untuk pesan yang jelas. */
const FOREIGN = ['obj', 'pmx', 'pmd', 'dae', 'blend', 'unitypackage', 'max', 'ma', 'mb', 'stl'];
const MAX_BYTES = 2 * 1024 ** 3;
const MAX_FILES = 5000;

const extOf = (n) => path.extname(n).slice(1).toLowerCase();
class Unsupported extends Error {}

/** Nama dalam ZIP lama dari Jepang memakai Shift-JIS, bukan UTF-8. */
function decodeName(bytes, utf8) {
  if (utf8 || bytes.every((b) => b < 128)) return bytes.toString('utf8');
  for (const enc of ['utf-8', 'shift_jis']) {
    try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { /* coba berikutnya */ }
  }
  return bytes.toString('latin1');
}

/** Jalur aman di dalam folder tujuan, atau null bila mencoba keluar. */
function safePath(name) {
  const parts = name.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.');
  if (!parts.length || parts.includes('..') || /^[a-z]:/i.test(name) || /^[\\/]/.test(name)) return null;
  // eslint-disable-next-line no-control-regex
  return parts.map((p) => p.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1')).join('/');
}

/** Daftar isi ZIP. */
async function entries(handle) {
  const { size } = await handle.stat();
  const tail = Buffer.alloc(Math.min(size, 65557));
  await handle.read(tail, 0, tail.length, size - tail.length);
  let e = tail.length - 22;
  while (e >= 0 && tail.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Berkas ZIP rusak atau belum selesai diunduh');
  const [count, length, start] = [tail.readUInt16LE(e + 10), tail.readUInt32LE(e + 12), tail.readUInt32LE(e + 16)];
  if (count === 0xffff || start === 0xffffffff) throw new Unsupported('ZIP64');
  if (start + length > size) throw new Error('Berkas ZIP rusak atau belum selesai diunduh');
  const dir = Buffer.alloc(length);
  await handle.read(dir, 0, length, start);
  const out = [];
  for (let i = 0, p = 0; i < count && p + 46 <= length && dir.readUInt32LE(p) === 0x02014b50; i++) {
    const [n, x, c] = [dir.readUInt16LE(p + 28), dir.readUInt16LE(p + 30), dir.readUInt16LE(p + 32)];
    const flag = dir.readUInt16LE(p + 8);
    out.push({
      name: decodeName(dir.subarray(p + 46, p + 46 + n), Boolean(flag & 0x800)),
      locked: Boolean(flag & 1), method: dir.readUInt16LE(p + 10),
      packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42),
    });
    p += 46 + n + x + c;
  }
  return out;
}

async function readEntry(handle, f) {
  if (f.locked) throw new Error('Arsip ini dikunci kata sandi. Ekstrak dulu, lalu buka berkas karakternya');
  if (f.method !== 0 && f.method !== 8) throw new Unsupported('metode kompresi');
  const head = Buffer.alloc(30);
  await handle.read(head, 0, 30, f.at);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error('Berkas ZIP rusak atau belum selesai diunduh');
  const data = Buffer.alloc(f.packed);
  const { bytesRead } = await handle.read(data, 0, f.packed, f.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
  if (bytesRead < f.packed) throw new Error('Berkas ZIP rusak atau belum selesai diunduh');
  if (f.method === 0) return data;
  try { return await inflate(data, { maxOutputLength: Math.max(1, f.size) }); } catch { throw new Error('Berkas ZIP rusak atau belum selesai diunduh'); }
}

async function unzip(file, dest, budget) {
  const handle = await fsp.open(file, 'r');
  try {
    for (const f of await entries(handle)) {
      const name = safePath(f.name);
      if (name && FOREIGN.includes(extOf(name))) budget.foreign.add(extOf(name));
      if (!name || /\/$/.test(f.name) || /(^|\/)(__MACOSX|\._)/.test(name) || !WANTED.has(extOf(name))) continue;
      budget.bytes -= f.size;
      budget.files -= 1;
      if (budget.bytes < 0 || budget.files < 0) throw new Error('Isi arsip terlalu besar');
      const target = path.join(dest, name);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, await readEntry(handle, f));
    }
  } finally { await handle.close(); }
}

/** RAR, 7z, dan ZIP jenis langka: Windows 10/11 punya tar yang bisa membacanya. */
async function untar(file, dest, budget) {
  await fsp.mkdir(dest, { recursive: true });
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  try {
    await run(tar, ['-xf', file, '-C', dest], { windowsHide: true, timeout: 90000 });
  } catch {
    throw new Error(`Arsip .${extOf(file)} ini tidak bisa dibuka. Ekstrak dulu, lalu buka berkas karakternya`);
  }
  for (const f of await walk(dest)) {
    if (FOREIGN.includes(extOf(f.file))) budget.foreign.add(extOf(f.file));
    budget.bytes -= f.size;
    budget.files -= 1;
  }
  if (budget.bytes < 0 || budget.files < 0) throw new Error('Isi arsip terlalu besar');
}

/** Semua berkas biasa di bawah folder; tautan dibuang supaya tidak menunjuk ke luar. */
async function walk(dir, depth = 8) {
  const out = [];
  for (const d of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    if (d.isSymbolicLink()) await fsp.rm(full, { force: true });
    else if (d.isDirectory()) { if (depth > 0) out.push(...await walk(full, depth - 1)); } else if (d.isFile()) out.push({ file: full, size: (await fsp.stat(full)).size });
  }
  return out;
}

async function unpack(file, dest, budget, depth = 0) {
  try {
    if (extOf(file) === 'zip') await unzip(file, dest, budget);
    else await untar(file, dest, budget);
  } catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    await untar(file, dest, budget);
  }
  if (depth >= 2) return;
  // Situs model sering membungkus arsip di dalam arsip.
  let failed = null;
  for (const f of await walk(dest).catch(() => [])) {
    if (!ARCHIVES.includes(extOf(f.file))) continue;
    try { await unpack(f.file, `${f.file} isi`, budget, depth + 1); } catch (e) { failed = e; }
    await fsp.rm(f.file, { force: true });
  }
  if (failed && !(await walk(dest)).some((f) => MODELS.includes(extOf(f.file)))) throw failed;
}

/**
 * Ekstrak arsip ke folder sementara dan daftar modelnya.
 * @returns {Promise<{root:string, models:{member:string, file:string, size:number}[]}>}
 */
async function openArchive(file, cache) {
  const st = await fsp.stat(file);
  const key = require('node:crypto').createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
  const root = path.join(cache, key);
  const done = path.join(root, 'selesai');
  if (!await fsp.access(done).then(() => true, () => false)) {
    await fsp.rm(root, { recursive: true, force: true });
    await fsp.mkdir(root, { recursive: true });
    const budget = { bytes: MAX_BYTES, files: MAX_FILES, foreign: new Set() };
    try {
      await unpack(file, path.join(root, 'isi'), budget);
      if (budget.foreign.size && !(await walk(path.join(root, 'isi')).catch(() => [])).some((f) => MODELS.includes(extOf(f.file)))) {
        const list = [...budget.foreign].map((x) => `.${x}`).join(', ');
        throw new Error(`Arsip ini hanya berisi ${list}, yang belum didukung. Ubah dulu ke .fbx, .glb, atau .vrm yang punya tulang`);
      }
    } catch (e) {
      await fsp.rm(root, { recursive: true, force: true });
      throw e;
    }
    await fsp.writeFile(done, '');
  }
  const base = path.join(root, 'isi');
  let models = (await walk(base).catch(() => [])).filter((f) => MODELS.includes(extOf(f.file)))
    .map((f) => ({ ...f, member: path.relative(base, f.file).replaceAll('\\', '/') }));
  // Proyek VRoid hanya ditawarkan bila tidak ada model jadi.
  if (models.some((m) => extOf(m.file) !== 'vroid')) models = models.filter((m) => extOf(m.file) !== 'vroid');
  models.sort((a, b) => MODELS.indexOf(extOf(a.file)) - MODELS.indexOf(extOf(b.file)) || b.size - a.size);
  if (!models.length) throw new Error('Tidak ada karakter .vrm, .glb, .gltf, .fbx, atau .vroid di dalam arsip ini');
  return { root: base, models };
}

/** Baca satu berkas kecil dari ZIP tanpa mengekstrak semuanya; null bila tidak ada. */
async function readFromZip(file, test) {
  const handle = await fsp.open(file, 'r');
  try {
    const f = (await entries(handle)).find((x) => test(x.name) && x.size < 5e6);
    return f ? await readEntry(handle, f) : null;
  } finally { await handle.close(); }
}

const TEXTURE_DIR = /tex|image|img|map|material|\.fbm$/i;
/** Gambar yang mungkin tekstur sebuah model: di foldernya, dan di folder tekstur di sekitarnya. */
async function findTextures(model, root) {
  const images = (list) => list.map((f) => f.file ?? f).filter((f) => IMAGES.includes(extOf(f)));
  if (root) return images(await walk(root));
  const dir = path.dirname(model);
  const out = [];
  const scan = async (d, everything, depth) => {
    const list = await fsp.readdir(d, { withFileTypes: true }).catch(() => []);
    for (const x of list) {
      if (out.length > 600) return;
      const full = path.join(d, x.name);
      if (x.isFile() && everything) out.push(full);
      else if (x.isDirectory() && depth > 0 && TEXTURE_DIR.test(x.name)) await scan(full, true, depth - 1);
    }
  };
  await scan(dir, true, 2);
  if (path.dirname(dir) !== dir) await scan(path.dirname(dir), false, 2);
  return images([...new Set(out)]);
}

module.exports = { ARCHIVES, openArchive, readFromZip, findTextures, safePath };
