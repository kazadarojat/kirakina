/** Membaca ZIP di browser, tanpa pustaka tambahan: daftar isi, lalu dibuka dengan DecompressionStream. */
const MAX_BYTES = 1024 ** 3;
const MAX_FILES = 5000;
const BROKEN = 'Berkas ZIP rusak atau belum selesai diunduh';

/** Nama dalam ZIP lama dari Jepang memakai Shift-JIS, bukan UTF-8. */
function decodeName(bytes) {
  for (const enc of ['utf-8', 'shift_jis']) {
    try { return new TextDecoder(enc, { fatal: true }).decode(bytes); } catch { /* coba berikutnya */ }
  }
  return new TextDecoder('latin1').decode(bytes);
}

const view = async (blob, from, to) => new DataView(await blob.slice(from, to).arrayBuffer());

async function entries(blob) {
  const from = Math.max(0, blob.size - 65557);
  const tail = await view(blob, from, blob.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error(BROKEN);
  const [count, length, start] = [tail.getUint16(e + 10, true), tail.getUint32(e + 12, true), tail.getUint32(e + 16, true)];
  if (count === 0xffff || start === 0xffffffff) throw new Error('ZIP sebesar ini (ZIP64) belum didukung di web. Ekstrak dulu, lalu buka berkas karakternya');
  if (start + length > blob.size) throw new Error(BROKEN);
  const dir = await view(blob, start, start + length);
  const out = [];
  for (let i = 0, p = 0; i < count && p + 46 <= length && dir.getUint32(p, true) === 0x02014b50; i++) {
    const [n, x, c] = [28, 30, 32].map((o) => dir.getUint16(p + o, true));
    out.push({
      name: decodeName(new Uint8Array(dir.buffer, p + 46, n)).replaceAll('\\', '/'),
      locked: Boolean(dir.getUint16(p + 8, true) & 1), method: dir.getUint16(p + 10, true),
      packed: dir.getUint32(p + 20, true), size: dir.getUint32(p + 24, true), at: dir.getUint32(p + 42, true),
    });
    p += 46 + n + x + c;
  }
  return out;
}

async function readEntry(blob, f) {
  if (f.locked) throw new Error('Arsip ini dikunci kata sandi. Ekstrak dulu, lalu buka berkas karakternya');
  if (f.method !== 0 && f.method !== 8) throw new Error('Jenis kompresi ZIP ini belum didukung di web. Ekstrak dulu, lalu buka berkas karakternya');
  const head = await view(blob, f.at, f.at + 30);
  if (head.getUint32(0, true) !== 0x04034b50) throw new Error(BROKEN);
  const start = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + f.packed);
  if (data.size < f.packed) throw new Error(BROKEN);
  if (f.method === 0) return data;
  try { return await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); } catch { throw new Error(BROKEN); }
}

/**
 * @param {Blob} blob isi ZIP
 * @param {(name:string) => boolean} wanted berkas mana yang dibuka
 * @returns {Promise<Map<string, Blob>>} jalur di dalam arsip -> isinya; arsip .zip di dalamnya ikut dibuka
 */
export async function unzip(blob, wanted, depth = 0, budget = { bytes: MAX_BYTES, files: MAX_FILES }) {
  const out = new Map();
  for (const f of await entries(blob)) {
    const name = f.name.split('/').filter((p) => p && p !== '.' && p !== '..').join('/');
    const inner = /\.zip$/i.test(name) && depth < 2;
    if (!name || f.name.endsWith('/') || /(^|\/)(__MACOSX|\._)/.test(name) || !(inner || wanted(name))) continue;
    budget.bytes -= f.size;
    budget.files -= 1;
    if (budget.bytes < 0 || budget.files < 0) throw new Error('Isi arsip terlalu besar');
    const data = await readEntry(blob, f);
    // Situs model sering membungkus arsip di dalam arsip.
    if (inner) for (const [n, b] of await unzip(data, wanted, depth + 1, budget)) out.set(`${name} isi/${n}`, b);
    else out.set(name, data);
  }
  return out;
}
