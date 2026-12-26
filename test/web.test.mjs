import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { linkGltf, modelsIn } from '../src/web/files.js';
import { unzip } from '../src/web/zip.js';

/** ZIP sederhana untuk pengujian: [nama, isi, dikompres?]. */
function makeZip(files) {
  const local = [];
  const central = [];
  let at = 0;
  for (const [name, content, packed = true] of files) {
    const n = Buffer.from(name);
    const raw = Buffer.from(content);
    const data = packed ? zlib.deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(packed ? 8 : 0, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(0x800, 8); dir.writeUInt16LE(packed ? 8 : 0, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(at, 42);
    local.push(head, n, data);
    central.push(dir, n);
    at += 30 + n.length + data.length;
  }
  const list = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return new Blob([...local, list, end]);
}

test('web: ZIP dibuka, termasuk arsip di dalam arsip, dan jalur keluar folder dibuang', async () => {
  const inner = Buffer.from(await makeZip([['b.vrm', 'dalam']]).arrayBuffer());
  const out = await unzip(makeZip([['model/a.fbx', 'x'.repeat(500)], ['../../jahat.png', 'y', false], ['catatan.txt', 'z'], ['paket.zip', inner]]), (n) => !n.endsWith('.txt'));
  assert.deepEqual([...out.keys()].sort(), ['jahat.png', 'model/a.fbx', 'paket.zip isi/b.vrm']);
  assert.equal(await out.get('model/a.fbx').text(), 'x'.repeat(500));
  await assert.rejects(unzip(new Blob(['bukan zip sama sekali']), () => true), /rusak/);
});

test('web: urutan model dan .gltf dengan berkas pendamping', async () => {
  const files = new Map([['m/a.gltf', new Blob([JSON.stringify({ buffers: [{ uri: 'a%20b.bin' }], images: [{ uri: '../tex/kulit.png' }] })])], ['m/a b.bin', new Blob(['1'])], ['tex/kulit.png', new Blob(['2'])], ['p.vroid', new Blob(['3'])], ['k.vrm', new Blob(['4'])]]);
  assert.deepEqual(modelsIn(files).map((m) => m.member), ['k.vrm', 'm/a.gltf']);
  const linked = JSON.parse(await (await linkGltf(files.get('m/a.gltf'), 'm/a.gltf', files, (n) => `blob:${n}`)).text());
  assert.deepEqual([linked.buffers[0].uri, linked.images[0].uri], ['blob:m/a b.bin', 'blob:tex/kulit.png']);
  files.delete('m/a b.bin');
  await assert.rejects(linkGltf(files.get('m/a.gltf'), 'm/a.gltf', files, (n) => n), /a b\.bin/);
});
