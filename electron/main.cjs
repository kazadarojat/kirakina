'use strict';
const { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, nativeTheme, protocol, screen, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { Readable } = require('node:stream');
const { keepResponsive } = require('./keep-responsive.cjs');

const ROOT = path.join(__dirname, '..', 'dist');
const { ARCHIVES, findTextures, openArchive, readFromZip } = require('./archive.cjs');

const MODEL_EXT = ['vrm', 'vroid', 'fbx', 'glb', 'gltf'];
const MOTION_EXT = ['vrma', 'fbx', 'glb', 'gltf'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v', 'mkv'];
const OBS_CLSID = '{A3FCE0F5-3493-419F-958A-ABA1250EC20B}';

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
};

// Avatar harus tetap bergerak ketika jendela tertutup aplikasi lain (OBS, Zoom, game).
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,UseEcoQoSForBackgroundProcess');
app.commandLine.appendSwitch('disable-background-media-suspend'); // latar video
app.commandLine.appendSwitch('force_high_performance_gpu');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

let mainWindow = null;
/** Folder yang boleh dibaca renderer: hanya folder dari berkas yang dipilih pengguna. */
const shares = new Map();
let shareSeq = 0;

function share(file, root = path.dirname(file)) {
  let id = [...shares].find(([, dir]) => dir === root)?.[0];
  if (!id) shares.set(id = String(++shareSeq), root);
  const name = path.basename(file);
  return {
    url: `app://kina/files/${id}/${path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/')}`,
    name, path: file, ext: path.extname(name).slice(1).toLowerCase(),
  };
}

const inside = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

function resolveUrl(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'files') {
    const dir = shares.get(parts[1]);
    if (!dir) return null;
    const file = path.join(dir, ...parts.slice(2));
    return inside(dir, file) ? file : null;
  }
  const file = path.join(ROOT, ...(parts.length ? parts : ['index.html']));
  return inside(ROOT, file) ? file : null;
}

/** Video dikirim per bagian, supaya berkas besar tidak dimuat seluruhnya ke memori dan bisa diulang dari awal. */
async function serveVideo(file, request) {
  const { size } = await fsp.stat(file);
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  let [start, end] = [0, size - 1];
  if (m?.[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else if (m?.[2]) start = Math.max(0, size - Number(m[2]));
  if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const headers = { 'content-type': MIME[path.extname(file).toLowerCase()], 'accept-ranges': 'bytes', 'content-length': String(end - start + 1), 'cache-control': 'no-store' };
  if (m) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: m ? 206 : 200, headers });
}

async function serve(request) {
  try {
    const file = resolveUrl(request.url);
    if (!file) return new Response('Tidak ditemukan', { status: 404 });
    if (VIDEO_EXT.includes(path.extname(file).slice(1).toLowerCase())) return await serveVideo(file, request);
    const data = await fsp.readFile(file);
    return new Response(data, {
      headers: {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store',
      },
    });
  } catch {
    return new Response('Tidak ditemukan', { status: 404 });
  }
}

/* ---------- Proyek VRoid ---------- */

/** Tempat orang biasa menyimpan hasil ekspor. */
const exportDirs = (file) => [...new Set([path.dirname(file), ...['documents', 'downloads', 'desktop'].map((k) => app.getPath(k))])];

/** Judul dan pembuat VRM, dibaca dari kepala berkasnya saja. */
async function vrmHeader(file) {
  const h = await fsp.open(file, 'r');
  try {
    const head = Buffer.alloc(20);
    await h.read(head, 0, 20, 0);
    const n = head.readUInt32LE(12);
    if (head.toString('latin1', 0, 4) !== 'glTF' || n > 5e7) return null;
    const json = Buffer.alloc(n);
    await h.read(json, 0, n, 20);
    const g = JSON.parse(json.toString('utf8'));
    const x = g.extensions ?? {};
    return {
      title: x.VRMC_vrm?.meta?.name || x.VRM?.meta?.title || '',
      vroid: /vroid/i.test(`${g.asset?.generator} ${x.VRM?.exporterVersion}`) || (g.nodes ?? []).some((b) => b.name === 'J_Bip_C_Hips'),
    };
  } finally { await h.close(); }
}

/** VRM yang kemungkinan hasil ekspor proyek ini: yang bernama sama dulu, lalu yang terbaru. */
async function findExports(file) {
  const want = path.basename(file).replace(/\.vroid$/i, '').toLowerCase();
  const found = [];
  for (const dir of exportDirs(file)) {
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (!/\.vrm$/i.test(name)) continue;
      const full = path.join(dir, name);
      const [st, head] = [await fsp.stat(full).catch(() => null), await vrmHeader(full).catch(() => null)];
      if (st && head?.vroid) found.push({ path: full, name, title: head.title, folder: path.basename(dir), at: st.mtimeMs, same: name.slice(0, -4).toLowerCase() === want });
    }
  }
  return found.sort((a, b) => b.same - a.same || b.at - a.at).slice(0, 6);
}

let vroidWatch = null;
/** .vroid tidak bisa dirender langsung, jadi tunggu hasil ekspor VRM di folder yang biasa dipakai. */
function watchVroid(file) {
  if (vroidWatch) clearInterval(vroidWatch);
  const dirs = exportDirs(file);
  // Bandingkan dengan isi folder saat ini: berkas hasil salinan bisa bertanggal lama.
  const before = new Map();
  for (const dir of dirs) {
    try {
      for (const n of fs.readdirSync(dir)) if (/\.vrm$/i.test(n)) before.set(path.join(dir, n), fs.statSync(path.join(dir, n)).mtimeMs);
    } catch { /* folder tidak ada */ }
  }
  let pending = null;
  vroidWatch = setInterval(async () => {
    try {
      const all = (await Promise.all(dirs.map((d) => fsp.readdir(d).then((l) => l.map((n) => path.join(d, n)), () => [])))).flat();
      for (const full of all) {
        if (!/\.vrm$/i.test(full)) continue;
        const st = await fsp.stat(full);
        if (before.get(full) === st.mtimeMs || st.size === 0) continue;
        // Tunggu ukuran stabil agar berkas yang masih ditulis tidak ikut dimuat.
        if (pending && pending.full === full && pending.size === st.size) {
          clearInterval(vroidWatch);
          vroidWatch = null;
          mainWindow?.webContents.send('vroid:exported', share(full));
          return;
        }
        pending = { full, size: st.size };
        return;
      }
    } catch { /* folder sedang tidak bisa dibaca; coba lagi */ }
  }, 1500);
}

const archiveCache = () => path.join(app.getPath('userData'), 'Arsip');

/**
 * @param {string} target jalur berkas, atau "arsip.zip|folder/model.fbx" untuk model di dalam arsip
 * @returns info model, atau {choices} bila arsip berisi beberapa karakter
 */
async function describeModel(target) {
  const [source, member] = target.split('|');
  let file = source;
  let root;
  await fsp.access(source);
  if (ARCHIVES.includes(path.extname(source).slice(1).toLowerCase())) {
    const a = await openArchive(source, archiveCache());
    if (!member && a.models.length > 1) {
      return { archive: path.basename(source), choices: a.models.map((m) => ({ path: `${source}|${m.member}`, member: m.member, size: m.size })) };
    }
    const m = member ? a.models.find((x) => x.member === member) : a.models[0];
    if (!m) throw new Error('Karakter itu sudah tidak ada di dalam arsip');
    file = m.file;
    root = a.root;
  }
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!MODEL_EXT.includes(ext)) throw new Error(`Format .${ext} belum didukung`);
  const info = { ...share(file, root), file };
  if (root) info.path = `${source}|${path.relative(root, file).replaceAll('\\', '/')}`;
  if (ext === 'fbx') {
    info.textures = (await findTextures(file, root)).map((f) => { const s = share(f, root); return { name: s.name, url: s.url }; });
    info.loose = !root && info.textures.length > 30;
  }
  if (ext === 'vroid') {
    const thumb = await readFromZip(file, (n) => /thumbnail\.(jpe?g|png)$/i.test(n)).catch(() => null);
    info.thumbnail = thumb && `data:image/${thumb[0] === 0x89 ? 'png' : 'jpeg'};base64,${thumb.toString('base64')}`;
    info.exports = await findExports(root ? source : file);
    watchVroid(root ? source : file);
  }
  return info;
}

/* ---------- IPC ---------- */

const pick = async (name, extensions) => {
  const r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'], filters: [{ name, extensions }],
  });
  return r.canceled ? null : r.filePaths[0];
};

ipcMain.handle('model:open', async (_e, name) => {
  const f = await pick(String(name ?? 'Karakter 3D'), [...MODEL_EXT, ...ARCHIVES]);
  return f && describeModel(f);
});
ipcMain.handle('model:register', (_e, f) => describeModel(String(f)));
ipcMain.handle('motion:open', async (_e, name) => {
  const f = await pick(String(name ?? 'Gerakan'), MOTION_EXT);
  return f && share(f);
});
ipcMain.handle('motion:register', async (_e, f) => {
  const file = String(f);
  if (!MOTION_EXT.includes(path.extname(file).slice(1).toLowerCase())) throw new Error('Format gerakan belum didukung');
  await fsp.access(file);
  return share(file);
});
ipcMain.handle('backdrop:open', async (_e, name) => {
  const f = await pick(String(name ?? 'Gambar atau video'), [...IMAGE_EXT, ...VIDEO_EXT]);
  return f && share(f);
});
ipcMain.handle('backdrop:register', async (_e, f) => {
  const file = String(f);
  if (![...IMAGE_EXT, ...VIDEO_EXT].includes(path.extname(file).slice(1).toLowerCase())) throw new Error('Format latar belum didukung');
  await fsp.access(file);
  return share(file);
});

/* Pintasan global: hanya kombinasi dengan Ctrl/Alt, atau tombol F, supaya mengetik di aplikasi lain tidak terganggu. */
const COMBO = /^(?=.*(Ctrl|Alt)\+|F\d|Shift\+F\d)((Ctrl|Alt|Shift)\+)*([A-Z0-9]|F\d{1,2}|num\d|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete)$/;
/** @returns {string[]} aksi yang tombolnya tidak bisa dipasang karena sudah dipakai aplikasi lain */
ipcMain.handle('keys:set', (_e, keys) => {
  globalShortcut.unregisterAll();
  const failed = [];
  for (const [id, combo] of Object.entries(keys ?? {})) {
    if (!combo) continue;
    let ok = false;
    try { ok = COMBO.test(combo) && globalShortcut.register(combo, () => mainWindow?.webContents.send('keys:fired', id)); } catch { /* nama tombol tidak dikenal */ }
    if (!ok) failed.push(id);
  }
  return failed;
});
ipcMain.handle('vroid:open', async (_e, f) => {
  if (path.extname(String(f)).toLowerCase() !== '.vroid') return 'Bukan berkas VRoid';
  return shell.openPath(String(f)); // string kosong berarti berhasil
});

ipcMain.handle('vcam:installed', () => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve(false);
  execFile('reg', ['query', `HKCR\\CLSID\\${OBS_CLSID}\\InprocServer32`, '/ve'], { windowsHide: true },
    (err) => resolve(!err));
}));

const recordings = new Map();
let recSeq = 0;
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
};
async function outputPath(kind, ext) {
  const dir = path.join(app.getPath(kind), 'KiraKina');
  await fsp.mkdir(dir, { recursive: true });
  return path.join(dir, `KiraKina ${stamp()}.${ext}`);
}

ipcMain.handle('rec:start', async (_e, ext) => {
  const file = await outputPath('videos', ext === 'mp4' ? 'mp4' : 'webm');
  const id = ++recSeq;
  recordings.set(id, { file, handle: await fsp.open(file, 'wx') });
  return { id, file };
});
ipcMain.handle('rec:chunk', (_e, id, bytes) => recordings.get(id)?.handle.appendFile(Buffer.from(bytes)));
ipcMain.handle('rec:stop', async (_e, id) => {
  const r = recordings.get(id);
  if (!r) return null;
  recordings.delete(id);
  await r.handle.close();
  return r.file;
});
ipcMain.handle('image:save', async (_e, bytes) => {
  const file = await outputPath('pictures', 'png');
  await fsp.writeFile(file, Buffer.from(bytes), { flag: 'wx' });
  return file;
});
ipcMain.on('window:reload', (e) => { if (e.sender === mainWindow?.webContents) mainWindow.webContents.reload(); });
/** Layar utama untuk lampu yang mengikuti warna layar. */
ipcMain.handle('screen:source', async () => {
  const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const id = String(screen.getPrimaryDisplay().id);
  const s = list.find((x) => x.display_id === id) ?? list[0];
  if (!s) throw new Error('Layar tidak ditemukan');
  return s.id;
});
ipcMain.on('ui:scheme', (_e, scheme) => { nativeTheme.themeSource = scheme === 'light' ? 'light' : 'dark'; }); // warna bilah judul
ipcMain.handle('file:reveal', (_e, f) => shell.showItemInFolder(String(f)));

/* ---------- Jendela ---------- */

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360, height: 840, minWidth: 980, minHeight: 620,
    backgroundColor: '#15171c', title: 'KiraKina: 3D Character Studio', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // preload memuat koffi untuk kamera virtual
      backgroundThrottling: false,
    },
  });
  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (e) => e.preventDefault());
  mainWindow.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') mainWindow.webContents.toggleDevTools();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL('app://kina/index.html');
}

/** Aplikasi ini dulu bernama "Kina Avatar Live"; salin pengaturannya sekali, folder lama dibiarkan. */
function adoptOldSettings() {
  const now = app.getPath('userData');
  const store = path.join(now, 'Local Storage');
  const old = path.join(path.dirname(now), 'Kina Avatar Live', 'Local Storage');
  if (fs.existsSync(store) || !fs.existsSync(old)) return;
  const temp = `${store}.salin`;
  try {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.cpSync(old, temp, { recursive: true, filter: (f) => path.basename(f) !== 'LOCK' });
    fs.renameSync(temp, store);
  } catch (e) { console.warn('Pengaturan lama tidak tersalin:', e.message); }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  adoptOldSettings();
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.whenReady().then(() => {
    fsp.rm(archiveCache(), { recursive: true, force: true }).catch(() => {}); // sisa sesi lalu
    protocol.handle('app', serve);
    const allowed = (p) => p === 'media' || p === 'fullscreen' || p === 'display-capture';
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(allowed(p)));
    session.defaultSession.setPermissionCheckHandler((_w, p) => allowed(p));
    createWindow();
    keepResponsive(app);
  });
  app.on('window-all-closed', () => app.quit());
}
