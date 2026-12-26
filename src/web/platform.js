/**
 * Pengganti bagian Windows untuk versi web, dengan bentuk yang sama seperti electron/preload.cjs.
 * Berkas yang dipilih disimpan di browser (IndexedDB) supaya karakter dan latar terakhir bisa dibuka lagi.
 * Tidak ada berkas yang dikirim ke mana pun.
 */
import { IMAGES, WANTED, extOf, baseName, linkGltf, modelsIn } from './files.js';
import { unzip } from './zip.js';

const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v', 'mkv'];
const phone = matchMedia('(pointer: coarse)').matches;

/* ---------- Penyimpanan ---------- */

const records = new Map(); // id -> { id, name, files: Map<jalur, Blob>, urls, zip }
const db = new Promise((resolve) => {
  const open = indexedDB.open('kirakina', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id' });
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => resolve(null); // mode penyamaran: berkas hanya bertahan selama halaman terbuka
});
const ask = async (mode, run) => {
  const d = await db;
  if (!d) return undefined;
  return new Promise((resolve) => {
    const tx = d.transaction('files', mode);
    const req = run(tx.objectStore('files'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => resolve(undefined); // penuh: tetap jalan dari memori
  });
};

/** @returns {string} jalur semu "web:<id>/<nama>" */
function keep(list) {
  const id = crypto.randomUUID();
  const files = new Map(list.map((f) => [f.name, f]));
  const record = { id, name: list[0].name, files };
  records.set(id, record);
  ask('readwrite', (s) => s.put({ id, name: record.name, files: [...files] }));
  return `web:${id}/${record.name}`;
}

async function load(path) {
  const [, id] = /^web:([^/]+)\//.exec(path) ?? [];
  let r = records.get(id);
  if (!r && id) {
    const saved = await ask('readonly', (s) => s.get(id));
    if (saved) records.set(id, r = { id, name: saved.name, files: new Map(saved.files) });
  }
  if (!r) throw new Error('ENOENT: berkas tidak tersimpan di browser ini');
  return r;
}

/** Buang berkas yang tidak lagi disebut di pengaturan. */
async function prune() {
  const settings = localStorage.getItem('settings') ?? '';
  for (const id of (await ask('readonly', (s) => s.getAllKeys())) ?? []) {
    if (!settings.includes(id) && !records.has(id)) await ask('readwrite', (s) => s.delete(id));
  }
}

const urls = new Map();
function urlOf(key, blob) {
  if (!urls.has(key)) {
    const type = VIDEO_EXT.includes(extOf(key)) ? `video/${extOf(key) === 'webm' ? 'webm' : 'mp4'}` : blob.type;
    urls.set(key, URL.createObjectURL(type === blob.type ? blob : new Blob([blob], { type })));
  }
  return urls.get(key);
}

/* ---------- Memilih berkas ---------- */

function pick(extensions, multiple = false) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple });
    // Android tidak mengenal .vrm dan kawan-kawan; dengan saringan, berkasnya jadi tidak bisa dipilih.
    if (!phone) input.accept = extensions.map((e) => `.${e}`).join(',');
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Karakter atau arsip di depan, sisanya (tekstur, .bin) ikut sebagai pendamping. */
const lead = (files) => {
  const rank = (f) => (['zip', 'rar', '7z'].includes(extOf(f.name)) ? 0 : modelsIn([[f.name, f]]).length ? 1 : 2);
  return [...files].sort((a, b) => rank(a) - rank(b));
};

/** @param {string} target "web:id/nama", atau "web:id/arsip.zip|folder/model.fbx" */
async function describeModel(target) {
  const [source, member] = target.split('|');
  const r = await load(source);
  const ext = extOf(r.name);
  if (ext === 'rar' || ext === '7z') throw new Error(`Arsip .${ext} belum didukung di web. Ubah ke .zip, atau ekstrak dulu`);
  let files = r.files;
  let file = r.name;
  if (ext === 'zip') {
    files = r.zip ??= await unzip(r.files.get(r.name), (n) => WANTED.has(extOf(n)));
    const models = modelsIn(files);
    if (!models.length) throw new Error('Tidak ada karakter .vrm, .glb, .gltf, .fbx, atau .vroid di dalam arsip ini');
    if (!member && models.length > 1) return { archive: r.name, choices: models.map((m) => ({ path: `${source}|${m.member}`, ...m })) };
    file = member ?? models[0].member;
    if (!files.has(file)) throw new Error('Karakter itu sudah tidak ada di dalam arsip');
  }
  const kind = extOf(file);
  if (kind === 'vroid') throw new Error('Berkas .vroid perlu diekspor ke VRM dulu dari VRoid Studio, lalu buka berkas .vrm-nya');
  if (!WANTED.has(kind) || IMAGES.includes(kind)) throw new Error(`Format .${kind} belum didukung`);
  const link = (n) => urlOf(`${r.id}/${n}`, files.get(n));
  const blob = kind === 'gltf' ? await linkGltf(files.get(file), file, files, link) : files.get(file);
  const info = { url: urlOf(`${r.id}/${file}#main`, blob), name: baseName(file), path: ext === 'zip' ? `${source}|${file}` : source, ext: kind };
  if (kind === 'fbx') {
    info.textures = [...files.keys()].filter((n) => IMAGES.includes(extOf(n))).map((n) => ({ name: baseName(n), url: link(n) }));
    info.loose = false;
  }
  return info;
}

/** Berkas tunggal: gerakan atau latar. */
async function single(path, extensions, message) {
  if (!extensions.includes(extOf(path))) throw new Error(message);
  const r = await load(path);
  return { url: urlOf(`${r.id}/${r.name}`, r.files.get(r.name)), name: r.name, path, ext: extOf(path) };
}

/* ---------- Menyimpan ---------- */

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
};
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return name;
}
const recordings = new Map();
let recSeq = 0;

const MOTION_EXT = ['vrma', 'fbx', 'glb', 'gltf'];
const BACKDROP_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', ...VIDEO_EXT];

window.kina = {
  web: true,
  reload: () => location.reload(),
  async openModel() {
    const files = await pick(['vrm', 'vroid', 'fbx', 'glb', 'gltf', 'zip', 'bin', 'png', 'jpg', 'jpeg', 'tga'], true);
    return files.length ? describeModel(keep(lead(files))) : null;
  },
  registerModel: describeModel,
  pathForFile: (file) => keep([file]),
  async openMotion() {
    const [f] = await pick(MOTION_EXT);
    return f ? single(keep([f]), MOTION_EXT, 'Format gerakan belum didukung') : null;
  },
  registerMotion: (p) => single(p, MOTION_EXT, 'Format gerakan belum didukung'),
  async openBackdrop() {
    const [f] = await pick(BACKDROP_EXT);
    return f ? single(keep([f]), BACKDROP_EXT, 'Format latar belum didukung') : null;
  },
  registerBackdrop: (p) => single(p, BACKDROP_EXT, 'Format latar belum didukung'),
  openVroid: async () => 'Tidak tersedia di web',
  onVroidExport: () => {},

  vcamInstalled: async () => false,
  vcamStart: async () => { throw new Error('Tidak tersedia di web'); },
  vcamSend: () => false,
  vcamStop: () => {},

  async recStart(ext) {
    const id = ++recSeq;
    recordings.set(id, { ext, parts: [] });
    return { id };
  },
  recChunk: async (id, bytes) => { recordings.get(id)?.parts.push(bytes); },
  async recStop(id) {
    const r = recordings.get(id);
    if (!r) return null;
    recordings.delete(id);
    return download(new Blob(r.parts, { type: `video/${r.ext}` }), `KiraKina ${stamp()}.${r.ext}`);
  },
  saveImage: async (bytes) => download(new Blob([bytes], { type: 'image/png' }), `KiraKina ${stamp()}.png`),
  setScheme: (s) => document.querySelector('meta[name=theme-color]')?.setAttribute('content', s === 'light' ? '#f4f4f8' : '#17141c'),
  screenSource: async () => '',
  setKeys: async () => [],
  onKey: () => {},
  reveal: () => {},
};

document.documentElement.classList.add('web');
// HP: bingkai tegak dan model badan ringan, hanya saat pertama kali dibuka.
if (phone && !localStorage.getItem('settings') && matchMedia('(orientation: portrait)').matches) {
  localStorage.setItem('settings', JSON.stringify({ resolution: '720x1280', poseModel: 'lite', version: 2 }));
}
prune();
if (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') navigator.serviceWorker?.register('sw.js').catch(() => {});
