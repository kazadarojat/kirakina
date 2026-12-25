import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { guessBones } from '../src/bone-map.js';
import { matchTexture } from '../src/texture-match.js';

const { openArchive, readFromZip, findTextures, safePath } = createRequire(import.meta.url)('../electron/archive.cjs');

/** ZIP kecil buatan sendiri; `name` boleh Buffer agar bisa menguji nama lama non-UTF-8. */
function zip(files, { flag = 0 } = {}) {
  const parts = [];
  const dir = [];
  let at = 0;
  for (const [name, content, method = 8] of files) {
    const n = Buffer.from(name);
    const raw = Buffer.from(content);
    const data = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(flag, 6); h.writeUInt16LE(method, 8);
    h.writeUInt32LE(zlib.crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flag, 8); c.writeUInt16LE(method, 10); c.writeUInt32LE(zlib.crc32(raw), 16);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data);
    dir.push(c, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kina-uji-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let seq = 0;
const open = (bytes, ext = 'zip') => {
  const f = path.join(tmp, `a${++seq}.${ext}`);
  fs.writeFileSync(f, bytes);
  return openArchive(f, path.join(tmp, 'cache'));
};

test('ZIP: model ditemukan di folder mana pun, berkas lain dilewati', async () => {
  const a = await open(zip([['source/tokoh.fbx', 'FBX'], ['textures/', '', 0], ['textures/badan.png', 'PNG', 0], ['baca.txt', 'x'], ['jahat.exe', 'x'], ['__MACOSX/._tokoh.fbx', 'x']]));
  assert.deepEqual(a.models.map((m) => m.member), ['source/tokoh.fbx']);
  assert.equal(fs.readFileSync(a.models[0].file, 'utf8'), 'FBX');
  assert.deepEqual((await findTextures(a.models[0].file, a.root)).map((f) => path.basename(f)), ['badan.png']);
  assert.ok(!fs.existsSync(path.join(a.root, 'jahat.exe')));
});

test('ZIP di dalam ZIP, dan VRM didahulukan', async () => {
  const inner = zip([['a.vrm', 'V'], ['b.fbx', 'F']]);
  const a = await open(zip([['source/isi.zip', inner, 0], ['c.vroid', 'P']]));
  assert.deepEqual(a.models.map((m) => path.basename(m.file)), ['a.vrm', 'b.fbx']);
  const only = await open(zip([['c.vroid', 'P']]));
  assert.equal(only.models.length, 1);
});

test('nama berkas Jepang (Shift-JIS) dan UTF-8 terbaca', async () => {
  const sjis = Buffer.from([0x83, 0x7e, 0x83, 0x4e, 0x2e, 0x76, 0x72, 0x6d]); // ミク.vrm
  assert.equal((await open(zip([[sjis, 'V']]))).models[0].member, 'ミク.vrm');
  assert.equal((await open(zip([['ミク.vrm', 'V']], { flag: 0x800 }))).models[0].member, 'ミク.vrm');
});

test('arsip berbahaya, rusak, terkunci, atau kosong ditolak dengan pesan jelas', async () => {
  for (const n of ['../../luar.vrm', '/akar.vrm', 'C:\\x\\y.vrm', 'a/../../b.vrm']) assert.equal(safePath(n), null, n);
  assert.equal(safePath('a\\b?.vrm'), 'a/b_.vrm');
  await assert.rejects(open(zip([['../../luar.vrm', 'x']])), /Tidak ada karakter/);
  assert.ok(!fs.existsSync(path.join(tmp, 'luar.vrm')));
  await assert.rejects(open(zip([['a.vrm', 'x']], { flag: 1 })), /kata sandi/);
  await assert.rejects(open(zip([['a.txt', 'x']])), /Tidak ada karakter/);
  await assert.rejects(open(zip([['a.obj', 'x'], ['a.png', 'x']])), /hanya berisi \.obj/);
  await assert.rejects(open(zip([['a.vrm', 'x'.repeat(500), 0]]).subarray(0, 300)), /rusak/);
  await assert.rejects(open(Buffer.from('bukan rar'), 'rar'), /Ekstrak dulu/);
  assert.equal(String(await readFromZip(path.join(tmp, 'a1.zip'), (n) => n.endsWith('.txt'))), 'x');
});

test('tekstur FBX dicocokkan walau nama atau foldernya berubah', () => {
  const files = (...n) => n.map((name) => ({ name, url: name }));
  const pick = (w, list, opt) => matchTexture(w, list, opt)?.name ?? null;
  const s = files('Tokoh_Uji_Contoh_Tex_Body_.png', 'Tokoh_Uji_Contoh_Tex_Face_.png', 'Tokoh_Uji_Contoh_Tex_Hair_.png');
  assert.equal(pick('D:\\kerja\\Tokoh_Uji_Contoh_Tex_Hair_Diffuse.png', s), s[2].name);
  assert.equal(pick('Tokoh_Uji_Contoh_Mat_Face', s), s[1].name);
  assert.equal(pick('Tokoh_Uji_Contoh_Tex_Hair_Normalmap.png', s), null, 'peta normal tidak ditebak');
  assert.equal(pick('Avatar_Default_Mat', s), null);
  assert.equal(pick('kulit.TGA', files('Kulit.png', 'rambut.png')), 'Kulit.png', 'beda format dan huruf besar');
  assert.equal(pick('100%.png', files('100%.png')), '100%.png');
  assert.equal(pick('BodyColor.png', files('body.png', 'hair.png')), 'body.png');
  assert.equal(pick('tokoh_Hair.png', files('liburan_hair.jpg', 'struk.jpg'), { loose: true }), null, 'folder campuran: jangan asal tebak');
});

test('jari 3ds Max Biped dikenali', () => {
  const names = ['Bip001_Pelvis', 'Bip001_L_Hand', 'Bip001_L_Finger0', 'Bip001_L_Finger01', 'Bip001_L_Finger1', 'Bip001_L_Finger12', 'Bip001 R Finger42', 'Bip001_L_Finger3Nub', 'Bip001_R_Finger21_0103'];
  const map = guessBones(names.map((name, depth) => ({ name, depth })));
  assert.deepEqual(Object.fromEntries(Object.entries(map).map(([b, i]) => [b, names[i]])), {
    hips: 'Bip001_Pelvis', leftHand: 'Bip001_L_Hand', leftThumbMetacarpal: 'Bip001_L_Finger0', leftThumbProximal: 'Bip001_L_Finger01',
    leftIndexProximal: 'Bip001_L_Finger1', leftIndexDistal: 'Bip001_L_Finger12', rightLittleDistal: 'Bip001 R Finger42', rightMiddleIntermediate: 'Bip001_R_Finger21_0103',
  });
});
