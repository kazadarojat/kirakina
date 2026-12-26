import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Backdrop, IMAGES, VIDEOS, cover, extOf } from './backdrop.js';
import { IdleBlend, idlePose } from './idle.js';
import { MAX_SCENES, captureScene, freeName, lookOf } from './scenes.js';
import { ACTIONS, KEY_DEFAULTS, assign, comboLabel, comboOf, mergeKeys } from './shortcuts.js';
import { GESTURES, GESTURE_DEFAULTS, GestureGate, raisedHand } from './gestures.js';
import { analyse, stepsFor } from './guide.js';
import { LANG, LANGS, LOCALE, tr, trError, translate, translatePage } from './i18n.js';
import { Plate, bodyFit, drawPerson, placeCamera, sizeRatio, toFrame } from './swap.js';
import { BUILTIN, MotionPlayer, builtinSource, fold } from './motions.js';
import { MAX_PROPS, PLACES, PROP_ZERO, PropRig, captureAnchors } from './props.js';
import { AvatarLoader } from './avatar.js';
import { MAIN_BONES } from './bone-map.js';
import { EMOTIONS, mirrorShapes, solveFace } from './face-map.js';
import { Breather, applyBreath } from './breath.js';
import { Facing, shoulderYaw } from './facing.js';
import { EyeTracker } from './eyes.js';
import { LandmarkFilter, QuatFilter, RecordFilter, settle } from './filters.js';
import { LIGHT_DEFAULTS, LightRig, PRESETS } from './lighting.js';
import { Nv12Reader } from './nv12.js';
import { drawBody, drawFace, drawHand } from './overlay.js';
import { UI_DEFAULTS, initUi, lightTiles, syncRange } from './ui.js';
import { PoseSolver, locateBody, mirrorPoints, mirrorPose, mirrorQuat, swapPose, torsoPitch } from './pose-solver.js';

const $ = (id) => document.getElementById(id);
const kina = window.kina;
translatePage();

/* ---------- Pengaturan ---------- */

const DEFAULTS = {
  camera: '', mirror: true, pose: true, hands: true, legs: true, move: true, solid: true, 'pip-on': true, faceZoom: true, pipSize: 300, hairTouch: true, hairSoft: 1, clothSway: true, clothSoft: 1, idlePose: 'relax', poseModel: 'full',
  smoothing: 0.45, steady: 0.5, breath: true, breathRate: 14, breathDepth: 1, headGain: 1, mouthSource: 'camera', mic: '', mouthGain: 1, blinkGain: 1, browGain: 1, smileGain: 1, fingerGain: 1, linkBlink: false,
  autoSmile: false, bg: 'color', bgColor: '#3b4a5c', light: 1, lightAngle: 25, resolution: '1280x720', fps: '30',
  lang: LANG, motionLoop: false, motionHead: true, motions: [], props: [], propsOn: [], gestures: false, gestureMap: GESTURE_DEFAULTS,
  swapSize: 1, swapY: 0, swapStrict: true, swapLight: true, swapShadow: true,
  grid: false, bgFiles: [], bgCamera: '', bgMirror: false, scenes: [], globalKeys: true, keys: KEY_DEFAULTS, bgImage: '', recent: [], boneMaps: {}, vroidLinks: {}, calibration: null, version: 2,
  ...LIGHT_DEFAULTS, ...UI_DEFAULTS,
};
const load = () => {
  try {
    const old = JSON.parse(localStorage.getItem('settings') || '{}');
    // Versi 1 belum punya pelacakan seluruh tubuh, dan kalibrasinya belum menyimpan wajah santai.
    if ((old.version ?? 1) < 2) for (const k of ['hands', 'legs', 'poseModel', 'calibration']) delete old[k];
    return { ...DEFAULTS, ...old, lang: LANG, keys: mergeKeys(old.keys), gestureMap: { ...GESTURE_DEFAULTS, ...old.gestureMap }, version: 2 };
  } catch { return { ...DEFAULTS }; }
};
const S = load();
let saveTimer = 0;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem('settings', JSON.stringify(S)), 200);
};

const ui = initUi(S, save);
const paintTiles = lightTiles(PRESETS, $('vlPreset'));
/** Ganti teks tombol tanpa menghapus ikonnya. */
const setLabel = (id, text) => { $(id).querySelector('.t').textContent = text; };

let toastTimer = 0;
function toast(text, { error = false, action = null } = {}) {
  const t = $('toast');
  t.firstElementChild.textContent = text;
  t.classList.toggle('error', error);
  const b = $('toastAction');
  b.hidden = !action;
  if (action) { b.textContent = action.label; b.onclick = action.run; }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, error || action ? 9000 : 3500);
}
/** Pesan dari proses utama diawali "Error invoking remote method ...". */
const clean = (e) => trError(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

/* ---------- Panggung 3D ---------- */

const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 16 / 9, 0.05, 50);
camera.position.set(0, 1.4, 2);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 0.25;
controls.maxDistance = 12;
const lights = new LightRig(scene);

const loader = new AvatarLoader(renderer);
let avatar = null;
let current = null;
let out = { w: 1280, h: 720 };

/** Lampu dihitung tiap frame karena efeknya bergerak. Layar hijau dan transparan tidak pernah ikut berubah. */
function updateLights(dt) {
  const changed = lights.update(S, dt, S.vlight && S.vlEffect === 'sound' ? audio.level() / Math.max(0.1, S.mouthGain) : 0);
  if (!changed || swap.on) return;
  const on = S.vlight && S.vlBg;
  if (S.bg === 'color' && scene.background?.isColor) { if (on) lights.tint(scene.background, S.bgColor); else scene.background.set(S.bgColor); }
  scene.backgroundIntensity = on && MEDIA.includes(S.bg) ? lights.dim : 1;
}

/** Efek yang butuh mikrofon atau warna layar membukanya hanya selama dipakai. */
async function applyLightSource() {
  paintTiles();
  $('vlPanel').hidden = !S.vlight;
  $('vlSpeedRow').hidden = ['none', 'sound', 'screen'].includes(S.vlEffect);
  $('vlHint').textContent = { storm: tr`Kilat dibatasi agar tetap aman bagi penonton yang peka cahaya.`, sound: tr`Lampu mengikuti suara dari mikrofon.`, screen: tr`Lampu mengikuti warna layar utama. Gambar layar hanya dibaca di komputer ini, tidak disimpan atau dikirim.` }[S.vlight && S.vlEffect] ?? '';
  $('vlHint').hidden = !$('vlHint').textContent;
  applyMouthSource();
  const want = S.vlight && S.vlEffect === 'screen';
  if (!want) lights.screen.stop();
  else if (!lights.screen.stream) {
    try { await lights.screen.start(await kina.screenSource()); } catch (e) {
      console.warn('Warna layar:', e);
      setLight({ vlEffect: 'none' });
      toast(tr`Warna layar tidak bisa dibaca.`, { error: true });
    }
  }
}
/** Ubah pengaturan dari program dan samakan tampilannya. */
function setControls(values) {
  Object.assign(S, values);
  for (const id of Object.keys(values)) {
    const el = $(id);
    if (!el) continue;
    el[el.type === 'checkbox' ? 'checked' : 'value'] = S[id];
    if (el.type === 'range') syncRange(el);
  }
  save();
}
function setLight(values) {
  setControls(values);
  applyLightSource();
}

const MEDIA = ['image', 'camera'];
const backdrop = new Backdrop({
  onLost: () => { paintBackground(); toast(tr`Kamera latar terputus.`, { error: true }); },
  onResize: () => paintBackground(),
});
/** Kamera ini berisi gambar yang dikirim KiraKina sendiri, jadi memakainya sebagai latar akan berputar tanpa akhir. */
const isOwnCamera = (id) => /obs virtual/i.test([...$('bgCamera').options].find((o) => o.value === id)?.text ?? '');

function applyBackground() {
  $('bgColorRow').hidden = S.bg !== 'color';
  $('bgFileRow').hidden = S.bg !== 'image';
  $('bgCamRow').hidden = S.bg !== 'camera';
  $('bgMirrorRow').hidden = !MEDIA.includes(S.bg);
  paintBackdrops();
  paintBackground();
  openBackdrop();
}
/** Pasang latar yang sudah siap ke panggung, tanpa membuka sumber baru. */
function paintBackground() {
  if (swap.on) { paintSwap(); return; }
  const media = MEDIA.includes(S.bg);
  scene.background = S.bg === 'green' ? new THREE.Color('#00ff00') : S.bg === 'transparent' ? null
    : media && backdrop.texture ? backdrop.texture : new THREE.Color(S.bgColor); // warna mengisi selagi latar disiapkan
  backdrop.fit(out.w / out.h, S.bgMirror);
}

/** Buka sumber latar yang dipilih, atau lepaskan bila tidak dipakai lagi. */
async function openBackdrop() {
  const cam = S.bg === 'camera' ? $('bgCamera').value : '';
  const file = S.bg === 'image' ? S.bgImage : '';
  if (!cam && !file) { if (backdrop.key || backdrop.wanted) backdrop.close(); return; }
  if (cam && vcam.on && isOwnCamera(cam)) {
    backdrop.close();
    toast(tr`OBS Virtual Camera sedang dipakai KiraKina untuk mengirim gambar. Pilih kamera latar lain, atau hentikan kamera virtual.`, { error: true });
    return;
  }
  try {
    const fresh = await backdrop.open(cam ? `cam:${cam}` : `file:${file}`, () => (cam
      ? navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: cam }, width: { ideal: Math.max(out.w, out.h) }, height: { ideal: Math.min(out.w, out.h) }, frameRate: { ideal: 30 } } })
      : kina.registerBackdrop(file)));
    if (!fresh) return;
    if (file) { rememberBackdrop(file); paintBackdrops(); }
    paintBackground();
  } catch (e) {
    console.warn('Latar:', e);
    const why = { NotReadableError: tr`Kamera latar sedang dipakai aplikasi lain.`, NotAllowedError: kina.web ? tr`Browser menolak akses kamera. Izinkan lewat ikon di bilah alamat.` : tr`Windows menolak akses kamera.`, OverconstrainedError: tr`Kamera latar tidak ditemukan.`, NotFoundError: tr`Kamera latar tidak ditemukan.` };
    if (file && /ENOENT/.test(String(e))) { S.bgFiles = S.bgFiles.filter((b) => b.path !== file); save(); }
    toast(cam ? why[e.name] ?? tr`Kamera latar tidak bisa dibuka: ${clean(e)}` : /ENOENT/.test(String(e)) ? tr`Berkas latar sudah tidak ada di tempatnya.` : tr`Berkas latar tidak bisa dibuka. Coba gambar PNG/JPG, atau video MP4 (H.264) atau WebM.`, { error: true });
    if (file) { S.bgImage = ''; save(); }
    paintBackdrops();
    paintBackground();
  }
}

const MAX_BACKDROPS = 9;
function rememberBackdrop(path) {
  if (S.bgFiles.some((b) => b.path === path)) return;
  S.bgFiles = [{ path, name: path.split(/[\\/]/).pop(), thumb: backdrop.thumb() }, ...S.bgFiles].slice(0, MAX_BACKDROPS);
  save();
}
function mediaTile(name, thumb, on, run) {
  const b = document.createElement('button');
  const img = document.createElement(thumb ? 'img' : 'span');
  if (thumb) { img.src = thumb; img.alt = ''; } else img.className = 'blank';
  b.append(img, Object.assign(document.createElement('span'), { className: 'name', textContent: name }));
  b.title = name;
  b.setAttribute('aria-pressed', on);
  b.onclick = run;
  return b;
}
function paintBackdrops() {
  $('bgTiles').replaceChildren(...S.bgFiles.map((b) => mediaTile(b.name, b.thumb, b.path === S.bgImage, () => useBackdrop(b.path))));
}
function useBackdrop(path) {
  setControls({ bg: 'image', bgImage: path });
  applyBackground();
  updateOutputUi();
}

function applyResolution() {
  const [w, h] = S.resolution.split('x').map(Number);
  out = { w, h };
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  $('frame').style.setProperty('--w', w);
  $('frame').style.setProperty('--h', h);
  applyBackground();
}

function shoot(kind) {
  if (!avatar) return;
  avatar.root.updateWorldMatrix(true, true);
  const box = props.without(() => new THREE.Box3().setFromObject(avatar.root));
  const head = avatar.worldOf('head') ?? new THREE.Vector3(0, box.max.y * 0.87, 0);
  const hips = avatar.worldOf('hips') ?? new THREE.Vector3(0, box.max.y * 0.53, 0);
  const top = Math.max(box.max.y, head.y + 0.1, props.top(S.props));
  const unit = Math.max(0.2, head.y - hips.y);
  const [low, high] = {
    face: [head.y - unit * 0.32, top + unit * 0.08],
    half: [hips.y - unit * 0.1, top + unit * 0.12],
    full: [box.min.y - 0.05, top + 0.08],
  }[kind];
  const height = high - low;
  // Pada bingkai vertikal, pastikan lebar bahu tetap muat.
  const width = { face: unit * 0.95, half: unit * 1.5, full: unit * 1.7 }[kind];
  const need = Math.max(height, width / camera.aspect);
  const dist = need / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const y = (low + high) / 2;
  controls.target.set(head.x, y, 0);
  camera.position.set(head.x, y, dist + 0.1);
  controls.update();
}

/* ---------- Karakter ---------- */

let loadSeq = 0;
/** @param {() => void} [onSwap] dijalankan tepat saat karakter bertukar, menggantikan bidikan bawaan */
async function loadModel(info, onSwap) {
  if (!info) return;
  if (info.choices) return showChoices(info);
  if (info.ext === 'vroid') return showVroid(info);
  const seq = ++loadSeq;
  $('loading').hidden = false;
  $('welcome').hidden = true;
  try {
    const next = await loader.load(info.url, info.ext, S.boneMaps[info.path], info);
    if (seq !== loadSeq) { next.dispose(); return; } // pengguna sudah memilih karakter lain
    captureAnchors(next);
    props.detach();
    if (avatar) { scene.remove(avatar.root); avatar.dispose(); }
    const sameFile = current?.path === info.path;
    avatar = next;
    lights.attach(avatar.root);
    current = info;
    scene.add(avatar.root);
    props.avatar = avatar;
    applyProps();
    motion.reset();
    if (onSwap) onSwap(); else if (!sameFile) shoot('half');
    avatar.resetPhysics();
    describeModel();
    S.recent = [{ path: info.path, name: info.name }, ...S.recent.filter((r) => r.path !== info.path)].slice(0, 8);
    save();
    fillRecent();
  } catch (e) {
    if (seq !== loadSeq) return;
    console.error(e);
    $('welcome').hidden = Boolean(avatar);
    toast(tr`Karakter tidak bisa dimuat: ${explain(e)}`, { error: true });
  } finally {
    if (seq === loadSeq) $('loading').hidden = true;
  }
}

function describeModel() {
  const mouth = avatar.detailCount === 52 ? tr`ekspresi lengkap (ARKit)` : avatar.detailCount ? tr`mulut, kedip, alis, dan kelopak rinci` : avatar.kind.startsWith('VRM') || avatar.hasMouth ? tr`mulut dan kedip`
    : avatar.map?.jaw ? tr`rahang` : tr`tanpa ekspresi wajah`;
  $('modelInfo').textContent = tr`${avatar.title || current.name} (${avatar.kind}). ${avatar.bones.size} tulang, ${mouth}.`;
  $('hairHint').textContent = avatar.hair.count ? tr`Tangan dan jari menyibak rambut saat menyentuhnya.` : tr`Rambut karakter ini tidak punya tulang, jadi tidak bisa bergerak sendiri.`;
  $('clothSway').disabled = $('clothSoft').disabled = !avatar.cloth?.count;
  $('clothHint').textContent = !avatar.cloth ? tr`Karakter VRM memakai fisika baju bawaannya sendiri.` : avatar.cloth.count ? tr`Baju bergerak mengikuti badan, kaki, dan sentuhan tangan.` : tr`Baju karakter ini tidak punya tulang, jadi tidak bisa berayun.`;
  $('bonesBtn').hidden = !avatar.boneNames;
  if (avatar.boneNames && !['head', 'leftUpperArm', 'rightUpperArm'].every((b) => avatar.bones.has(b))) {
    toast(avatar.nodeNames.length ? tr`Sebagian tulang tidak dikenali.` : tr`Model ini tidak punya tulang, jadi tidak bisa digerakkan.`, {
      error: true, action: avatar.nodeNames.length ? { label: tr`Atur peta tulang`, run: openBones } : null,
    });
  }
  else if (avatar.missingTextures) toast(tr`Tekstur untuk ${avatar.missingTextures} bagian tidak ditemukan. Taruh gambarnya di folder yang sama dengan berkas FBX, atau di folder "textures".`, { error: true });
  const box = $('emotions');
  $('emotionHint').textContent = avatar.emotions.length ? tr`Klik, atau tekan angkanya di keyboard.` : tr`Karakter ini tidak punya ekspresi khusus.`;
  box.replaceChildren(...avatar.emotions.map((e, i) => {
    const b = document.createElement('button');
    b.textContent = `${EMOTION_LABEL[e]} (${i + 1})`;
    b.dataset.emotion = e;
    b.onclick = () => toggleEmotion(e);
    return b;
  }));
  toggleEmotion(null);
}

const EMOTION_LABEL = { happy: tr`Senang`, angry: tr`Marah`, sad: tr`Sedih`, relaxed: tr`Santai`, surprised: tr`Kaget` };
let emotion = null;
const emotionLevel = {};
function toggleEmotion(e) {
  emotion = emotion === e ? null : e;
  for (const b of $('emotions').children) {
    const on = b.dataset.emotion === emotion;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  }
}

function fillRecent() {
  $('recentRow').hidden = S.recent.length < 2;
  $('recent').replaceChildren(...S.recent.map((r) => new Option(r.name, r.path)));
}

/** Pesan pemuat 3D dalam bahasa yang bisa ditindaklanjuti. */
function explain(e) {
  const m = clean(e);
  const v = /FBX version not supported, FileVersion: (\d+)/.exec(m);
  if (v) return tr`versi FBX-nya terlalu lama (${v[1]}). Simpan ulang sebagai FBX 2014 atau lebih baru, misalnya lewat Blender.`;
  if (/Unknown format|Cannot find the version number/i.test(m)) return tr`berkas FBX rusak atau bukan FBX.`;
  if (/Failed to (load|fetch)|404/i.test(m)) return tr`ada berkas pendukung (.bin atau tekstur) yang tidak ditemukan di sebelahnya.`;
  return m;
}

function showChoices(info, run = openPath) {
  const size = (n) => (n > 1e6 ? `${(n / 1e6).toLocaleString(LOCALE[LANG], { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
  $('pickName').textContent = info.archive;
  $('pickList').replaceChildren(...info.choices.map((c) => option(c.member.split('/').pop(), `${c.member} · ${size(c.size)}`, () => { $('pickDlg').close(); run(c.path); })));
  $('pickDlg').showModal();
}
function option(title, detail, run) {
  const b = document.createElement('button');
  const [t, d] = [document.createElement('b'), document.createElement('small')];
  t.textContent = title;
  d.textContent = detail;
  b.append(t, d);
  b.onclick = run;
  return b;
}

async function openPath(path, onSwap) {
  const linked = /\.vroid$/i.test(path) && S.vroidLinks[path];
  if (linked) {
    const info = await kina.registerModel(linked).catch(() => null);
    if (info) {
      await loadModel(info, onSwap);
      toast(tr`Memakai ${info.name}, hasil ekspor proyek ini.`, { action: { label: tr`Ganti VRM`, run: () => { delete S.vroidLinks[path]; save(); openPath(path); } } });
      return;
    }
  }
  if (/\.(zip|rar|7z)(\||$)/i.test(path)) { $('loading').hidden = false; $('welcome').hidden = true; }
  try { await loadModel(await kina.registerModel(path), onSwap); } catch (e) {
    $('loading').hidden = true;
    $('welcome').hidden = Boolean(avatar);
    S.recent = S.recent.filter((r) => r.path !== path);
    save();
    fillRecent();
    const missing = /ENOENT/.test(String(e));
    toast(missing ? tr`Berkas karakter sudah tidak ada di tempatnya.` : clean(e), { error: true });
  }
}

let vroidProject = null; // proyek yang sedang menunggu hasil ekspornya
function linkVroid(vrm) {
  if (vroidProject) { S.vroidLinks[vroidProject] = vrm; save(); }
  vroidProject = null;
}
function showVroid(info) {
  vroidProject = info.path;
  $('loading').hidden = true;
  $('welcome').hidden = Boolean(avatar);
  $('vroidThumb').hidden = !info.thumbnail;
  $('vroidThumb').src = info.thumbnail || '';
  const day = (t) => new Date(t).toLocaleDateString(LOCALE[LANG], { day: 'numeric', month: 'short', year: 'numeric' });
  $('vroidFound').hidden = !info.exports.length;
  $('vroidList').replaceChildren(...info.exports.map((x) => option(x.title || x.name, `${x.name} · ${x.folder} · ${day(x.at)}`, () => {
    linkVroid(x.path);
    $('vroidDlg').close();
    openPath(x.path);
  })));
  $('vroidOpen').onclick = async () => {
    const err = await kina.openVroid(info.file);
    if (err) toast(tr`VRoid Studio tidak bisa dibuka. Buka berkasnya secara manual.`, { error: true });
  };
  $('vroidDlg').showModal();
}
kina.onVroidExport((m) => {
  if (!vroidProject) return; // pengguna sudah memilih VRM lain
  linkVroid(m.path);
  $('vroidDlg').close();
  toast(tr`Ekspor VRM ditemukan.`);
  loadModel(m);
});

const BONE_LABEL = {
  hips: tr`Pinggul`, spine: tr`Tulang belakang`, chest: tr`Dada`, upperChest: tr`Dada atas`, neck: tr`Leher`, head: tr`Kepala`, jaw: tr`Rahang`,
  Eye: tr`Mata`, Shoulder: tr`Bahu`, UpperArm: tr`Lengan atas`, LowerArm: tr`Lengan bawah`, Hand: tr`Tangan`, UpperLeg: tr`Paha`, LowerLeg: tr`Betis`, Foot: tr`Kaki`,
};
const boneLabel = (b) => {
  const m = /^(left|right)(.+)$/.exec(b);
  if (!m) return BONE_LABEL[b];
  const name = BONE_LABEL[m[2]];
  return m[1] === 'left' ? tr`${name} kiri` : tr`${name} kanan`;
};
function openBones() {
  $('bonesList').replaceChildren(...MAIN_BONES.map((b) => {
    const l = document.createElement('label');
    const s = document.createElement('select');
    s.dataset.bone = b;
    s.append(new Option(tr`(kosong)`, ''), ...avatar.nodeNames.map((n) => new Option(n, n)));
    s.value = avatar.boneNames[b] ?? '';
    l.append(boneLabel(b), s);
    return l;
  }));
  $('bonesDlg').showModal();
}
$('bonesBtn').onclick = openBones;
$('bonesCancel').onclick = () => $('bonesDlg').close();
$('bonesReset').onclick = () => { delete S.boneMaps[current.path]; save(); $('bonesDlg').close(); loadModel(current); };
$('bonesApply').onclick = () => {
  S.boneMaps[current.path] = Object.fromEntries([...$('bonesList').querySelectorAll('select')].map((s) => [s.dataset.bone, s.value]));
  save();
  $('bonesDlg').close();
  loadModel(current);
};

/* ---------- Mode Swap ---------- */

const swap = {
  on: false, plate: new Plate(), texture: null, shown: -1, fit: null, at: 0, seenAt: 0, resultAt: 0, view: null, countdown: 0,
  cam: { x: 0, y: 0 }, light: null, tone: null, dir: new THREE.Vector3(0.2, 0.5, 1).normalize(), color: new THREE.Color(1, 1, 1),
  person: document.createElement('canvas'), raw: document.createElement('canvas'),
  small: Object.assign(document.createElement('canvas'), { width: 128, height: 72 }),
};

renderer.shadowMap.enabled = true;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.32 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
floor.visible = false;
scene.add(floor);
lights.key.shadow.mapSize.set(1024, 1024);
Object.assign(lights.key.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 12 });
lights.key.shadow.radius = 4;
lights.key.shadow.bias = -0.0005;

/** Latar panggung selama mode ini: latar bersih dari kamera, mengisi penuh bingkai. */
function paintSwap() {
  const { plate } = swap;
  if (!plate.filled) { scene.background = new THREE.Color(S.bgColor); return; }
  const size = `${plate.canvas.width}x${plate.canvas.height}`;
  if (!swap.texture || swap.size !== size) {
    swap.texture?.dispose();
    swap.texture = Object.assign(new THREE.CanvasTexture(plate.canvas), { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter });
    swap.size = size;
  }
  // Ambil bagian kanvas yang sejajar dengan arah kamera sekarang, lalu penuhi bingkai keluaran.
  const fill = cover(out.w / out.h, plate.size[0] / plate.size[1], S.mirror);
  const view = plate.view(swap.cam);
  const [rx, ry] = fill.repeat;
  const [ox, oy] = fill.offset;
  swap.texture.repeat.set(rx * view.w, ry * view.h);
  swap.texture.offset.set(view.x + ox * view.w, 1 - view.y - view.h + oy * view.h);
  if (swap.shown !== plate.version) { swap.shown = plate.version; swap.texture.needsUpdate = true; }
  scene.background = swap.texture;
  scene.backgroundIntensity = 1;
}

/** Salinan kecil frame: abu-abu untuk membaca gerak kamera, warna rata-rata untuk lampu. */
function readSmall(source, person) {
  const c = swap.small;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, c.width, c.height);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let skip = null;
  if (person) {
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(person, 0, 0, c.width, c.height);
    const a = g.getImageData(0, 0, c.width, c.height).data;
    skip = new Uint8Array(c.width * c.height);
    for (let i = 0; i < skip.length; i++) skip[i] = a[i * 4 + 3] > 20 ? 1 : 0;
  }
  const gray = new Uint8Array(c.width * c.height);
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < gray.length; i++) {
    const [r, gr, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    gray[i] = 0.299 * r + 0.587 * gr + 0.114 * b;
    if (!skip?.[i]) { sum[0] += r; sum[1] += gr; sum[2] += b; n++; }
  }
  const rgb = sum.map((v) => v / Math.max(1, n) / 255);
  return { gray, skip, rgb, w: c.width, h: c.height };
}

function feedSwap(r, now) {
  swap.resultAt = now;
  if (r.pose || r.face || Object.keys(r.hands).length) swap.seenAt = now;
  if (r.face?.light) swap.light = r.face.light;
  if (!r.frame || !r.pose || !r.mask) { swap.plate.drop(); return; } // tanpa siluet tidak ada yang boleh masuk ke latar
  const { width: W, height: H } = r.frame;
  drawPerson(swap.person, swap.raw, r.mask, r.pose.image, r.hands, r.face?.points);
  const small = readSmall(r.frame, swap.person);
  swap.tone = small.rgb;
  swap.plate.resize(W, H);
  const moved = swap.plate.track(small.gray, small.w, small.h, small.skip, S.swapStrict);
  if (moved) {
    swap.cam.x -= moved.x;
    swap.cam.y -= moved.y;
    if (swap.view) { swap.view.u += moved.x; swap.view.v += moved.y; }
  }
  if (!S.swapStrict && !swap.countdown) swap.plate.feed(r.frame, W, H, swap.person);
  const fit = bodyFit(r.pose.image, r.pose.world, W, H);
  // Letak disimpan relatif terhadap latar, supaya avatar menempel di tempatnya saat kamera bergeser.
  if (fit) Object.assign(swap, { fit: { ...fit, W, H, wu: fit.u - swap.plate.pos.x, wv: fit.v - swap.plate.pos.y }, at: now });
}

/** Atur kamera 3D supaya bahu avatar tepat di bahu pengguna, seukuran badannya; geser latar dengan halus. */
function placeSwap(dt) {
  const slide = 1 - Math.exp(-dt * 12);
  swap.cam.x += (swap.plate.pos.x - swap.cam.x) * slide;
  swap.cam.y += (swap.plate.pos.y - swap.cam.y) * slide;
  paintSwap();
  floor.visible = false;
  if (!avatar) return;
  const { fit } = swap;
  avatar.root.visible = Boolean(fit) && performance.now() - swap.at < 1500;
  if (!fit) return;
  avatar.root.updateWorldMatrix(true, true);
  const [l, r, hips] = ['leftUpperArm', 'rightUpperArm', 'hips'].map((b) => avatar.worldOf(b));
  if (!l || !r || !hips) { avatar.root.visible = true; return; }
  const P = l.clone().add(r).multiplyScalar(0.5);
  const size = sizeRatio(fit, P.distanceTo(hips), l.distanceTo(r), avatar.legLength ? avatar.legLength[0] + avatar.legLength[1] : 0);
  const c = (swap.view ??= { u: fit.wu, v: fit.wv, ppm: 0, x: P.x, y: P.y, z: P.z });
  // Diam: sangat halus. Bergerak jauh: cepat menyusul.
  const hz = Math.min(36, 9 + 260 * Math.hypot(fit.wu - c.u, fit.wv - c.v));
  const ease = (key, goal, rate) => { c[key] += (goal - c[key]) * (1 - Math.exp(-dt * rate)); };
  ease('u', fit.wu, hz);
  ease('v', fit.wv, hz);
  for (const key of ['x', 'y', 'z']) ease(key, P[key], 18);
  const at = toFrame(c.u + swap.cam.x, c.v + swap.cam.y, fit.W, fit.H, out.w, out.h, S.mirror);
  const ppm = fit.ppm * at.zoom * size;
  if (!c.ppm) c.ppm = ppm; else ease('ppm', ppm, 4); // ukuran diubah pelan supaya tidak berdenyut
  const eye = placeCamera(c, at.u, at.v - S.swapY, c.ppm * S.swapSize, out.w, out.h, camera.fov);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.quaternion.identity();
  if (S.swapShadow && fit.leg && avatar.root.visible) {
    const feet = ['leftFoot', 'rightFoot'].map((b) => avatar.worldOf(b)?.y ?? 0);
    floor.position.set(hips.x, Math.min(...feet) - 0.07, hips.z);
    floor.visible = true;
  }
}

/** Arah, warna, dan terang lampu dari kamera; berubah pelan supaya tidak berkedip. */
function followLight(dt) {
  if (!swap.on) { lights.follow = null; return; }
  const k = 1 - Math.exp(-dt * 2.5);
  if (swap.light) {
    const [x, y, z] = swap.light.dir;
    const goal = new THREE.Vector3((S.mirror ? -x : x) * 1.5, Math.max(0.3, y + 0.3), Math.max(0.25, z)).normalize();
    swap.dir.lerp(goal, k).normalize();
  }
  const rgb = swap.tone ?? [0.5, 0.5, 0.5];
  const max = Math.max(...rgb, 0.05);
  swap.color.lerp(new THREE.Color().setRGB(...rgb.map((v) => 0.55 + 0.45 * (v / max)), THREE.SRGBColorSpace), k);
  const bright = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const level = Math.min(0.95, Math.max(0.55, 0.45 + bright * 0.75));
  swap.level = (swap.level ?? 1) + (level - (swap.level ?? 1)) * k;
  const at = avatar?.worldOf('hips') ?? new THREE.Vector3(0, 1, 0);
  lights.follow = S.swapLight ? { dir: swap.dir, color: swap.color, level: swap.level, strength: swap.light?.strength ?? 0.3, at } : null;
}

function castShadows(on) {
  lights.key.castShadow = on;
  avatar?.root.traverse((o) => { if (o.isMesh) o.castShadow = on; });
}

/** Ambil latar setelah hitung mundur, hanya bila selama pengambilan tidak ada orang. */
function captureBackground() {
  if (!swap.on || swap.countdown) return;
  let left = 5;
  let shot = null;
  const wait = (ms) => { swap.countdown = setTimeout(tick, ms); };
  const tick = () => {
    if (!swap.on || !tracker.stream) { swap.countdown = 0; return; }
    if (left > 0) { toast(tr`Keluar dari bingkai kamera. ${left--}`); wait(1000); return; }
    if (!shot) {
      shot = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight, at: performance.now() });
      shot.getContext('2d').drawImage(video, 0, 0);
      wait(900);
      return;
    }
    swap.countdown = 0;
    // Pelacak harus sempat memeriksa sesudah gambar diambil, dan tidak melihat siapa pun di sekitar saat itu.
    if (swap.resultAt < shot.at + 300 || swap.seenAt > shot.at - 700) {
      toast(tr`Latar belum diambil karena masih ada orang di bingkai. Klik Ambil latar kosong untuk mengulang.`, { error: true });
      return;
    }
    swap.plate.capture(shot, shot.width, shot.height);
    const small = readSmall(shot);
    swap.plate.track(small.gray, small.w, small.h, null, true);
    swap.tone = small.rgb;
    swap.cam = { x: 0, y: 0 };
    paintSwap();
    toast(tr`Latar kosong disimpan. Silakan kembali.`);
  };
  wait(0);
}

function paintSwapUi() {
  $('swap').checked = swap.on;
  $('swapPanel').hidden = !swap.on;
}

async function setSwap(on) {
  if (on === swap.on) return;
  if (on) {
    if (!avatar) { toast(tr`Buka karakter dulu.`); return paintSwapUi(); }
    if (!tracker.stream) await startCamera();
    if (!tracker.stream) return paintSwapUi(); // pesannya sudah ditampilkan
    swap.plate.reset();
    Object.assign(swap, { on: true, fit: null, view: null, light: null, tone: null, cam: { x: 0, y: 0 }, eye: camera.position.toArray(), target: controls.target.toArray() });
    controls.enabled = false;
  } else {
    swap.on = false;
    clearTimeout(swap.countdown);
    swap.countdown = 0;
    swap.plate.reset();
    controls.enabled = true;
    floor.visible = false;
    if (avatar) avatar.root.visible = true;
    camera.position.fromArray(swap.eye);
    controls.target.fromArray(swap.target);
    controls.update();
  }
  sendConfig();
  updatePip();
  paintBackground();
  paintSwapUi();
  if (on && S.swapStrict) captureBackground();
}
$('swap').onchange = (e) => setSwap(e.target.checked);
$('swapCapture').onclick = captureBackground;

/* ---------- Gerak ---------- */

const NEUTRAL_FACE = () => solveFace({});
const motion = {
  solver: new PoseSolver(),
  target: null, // hasil pelacakan terakhir
  bones: {},
  face: NEUTRAL_FACE(),
  gaze: { yaw: 0, pitch: 0 },
  hips: new THREE.Vector3(),
  seen: null,
  filters: {
    world: new LandmarkFilter({ min: 1.4, beta: 7 }),
    image: new LandmarkFilter({ min: 1.4, beta: 7 }),
    left: new LandmarkFilter({ min: 1.8, beta: 24, fast: 0.9 }),
    right: new LandmarkFilter({ min: 1.8, beta: 24, fast: 0.9 }),
    head: new QuatFilter({ min: 1.5, beta: 6 }),
    gaze: new RecordFilter({ min: 1.5, beta: 0.08 }),
    shapes: new RecordFilter({ min: 2.5, beta: 5 }),
    metrics: new RecordFilter({ min: 2.5, beta: 12 }),
  },
  eyes: new EyeTracker(),
  breather: new Breather(),
  idle: new IdleBlend(),
  player: new MotionPlayer(),
  gesture: new GestureGate(),
  gate: { on: false, since: 0, last: 0, held: null },
  facing: new Facing(),
  hair: { back: null, at: -1e9 }, // petunjuk membelakangi kamera
  mode: {}, // cara baca tiap bagian, untuk melembutkan pergantiannya
  nextBlink: 2,
  reset() { this.bones = {}; this.hips.set(0, 0, 0); },
  resetTracking() {
    Object.values(this.filters).forEach((x) => x.reset());
    this.eyes.reset();
    this.facing.reset();
    this.lastPose = null;
    this.solver = new PoseSolver();
    Object.assign(this.gate, { on: false, held: null, last: 0 });
  },
};

const decomposeFace = (matrix) => {
  const m = new THREE.Matrix4().fromArray(matrix);
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  return { p, q };
};

/** Geseran badan terhadap tempat berdiri saat kalibrasi, dalam meter kanonik tanpa cermin. */
function bodyOffset(here, base) {
  const lim = THREE.MathUtils.clamp;
  const near = here.distance / base.distance;
  let y = 0;
  // Lompatan hanya dipercaya bila jarak ke kamera tidak berubah; kalau tidak, itu orang yang berjalan.
  if (here.foot !== null && base.foot !== null && Math.abs(near - 1) < 0.07) {
    y = Math.max(0, base.foot - here.foot - 0.05);
  }
  return { x: lim(here.x - base.x, -1.5, 1.5), y: Math.min(y, 0.6), z: lim(base.distance - here.distance, -1.5, 1.5) };
}

/** Sesuaikan kekuatan filter dengan pengaturan pengguna. */
function tuneFilters() {
  const F = motion.filters;
  const calm = S.steady;
  const set = (f, min, dead) => { f.opt.min = min * (1.35 - 0.7 * calm); f.opt.dead = dead * calm * 2; f.opt.calm = Math.min(1, calm * 1.8); };
  for (const k of ['world', 'image']) set(F[k], 3 - 2.3 * S.smoothing, 0.06);
  for (const k of ['left', 'right']) set(F[k], 4 - 3 * S.smoothing, 0.04);
  set(F.head, 3 - 2.2 * S.smoothing, 0.12);
  set(F.gaze, 2.4 - 1.6 * S.smoothing, 12);
  set(F.shapes, 4 - 2.5 * S.smoothing, 0.15);
  set(F.metrics, 4 - 2.5 * S.smoothing, 0.05);
}

/**
 * Wajah menyamping sering hilang-timbul tiap beberapa frame. Wajah yang baru muncul harus bertahan
 * dulu, dan yang hilang sekejap ditahan nilainya, supaya kepala dan mata tidak bolak-balik.
 */
function gateFace(face, now) {
  const g = motion.gate;
  if (face) {
    if (now - g.last > 300) g.since = now;
    g.last = now;
    if (!g.on && now - g.since >= 250) g.on = true;
  } else if (now - g.last > 300) { g.on = false; g.held = null; }
  return g.on;
}

function onTracking(r) {
  const now = performance.now();
  if (swap.on) feedSwap(r, now);
  tuneFilters();
  const faceOn = gateFace(r.face, now);
  if (S.gestures && !guide.on) {
    const sign = motion.gesture.update(raisedHand(r), now);
    if (sign) runAction(S.gestureMap[sign]);
  }
  const t = { at: now, head: null, face: null, lean: 0, pose: null, poseImage: null, hands: {}, offset: null };
  if (r.face) {
    const F = motion.filters;
    const { p, q: rawQ } = decomposeFace(r.face.matrix);
    const q = F.head.apply(rawQ, now);
    const turned = new THREE.Euler().setFromQuaternion(rawQ, 'YXZ');
    // Kelopak dibaca dari data mentah, karena kedipan terlalu cepat untuk dihaluskan.
    const eyes = motion.eyes.update(r.face.shapes, r.face.metrics, { now, yaw: turned.y, pitch: turned.x, gain: S.blinkGain });
    const shapes = F.shapes.apply(r.face.shapes, now);
    const metrics = F.metrics.apply(r.face.metrics, now);
    const shut = Math.max(eyes.Left, eyes.Right) > 0.4;
    // Bola mata tidak terbaca di balik kelopak; tahan lirikan terakhir selama berkedip.
    const look = shut && motion.look ? motion.look : solveFace(r.face.shapes).gaze;
    motion.look = look;
    const gaze = F.gaze.apply(look, now);
    tracker.lastFace = { q: q.toArray(), x: r.face.cropped ? 0 : p.x, yaw: gaze.yaw, pitch: gaze.pitch, shapes, metrics, at: now };
    guide.sample(r.face);
    if (!S.calibration?.shapes && faceOn && !shut && ++tracker.warmup === 15) calibrate(true);
    const c = S.calibration ?? { q: [0, 0, 0, 1], x: 0, yaw: 0, pitch: 0 };
    q.multiply(new THREE.Quaternion().fromArray(c.q).invert());
    t.head = S.mirror ? mirrorQuat(q) : q;
    t.lean = r.face.cropped ? 0 : (p.x - c.x) * (S.mirror ? -1 : 1);
    const flip = (o) => (o && S.mirror ? mirrorShapes(o) : o);
    t.face = solveFace(flip(shapes), S, {
      metrics: flip(metrics),
      neutral: c.shapes ? { shapes: flip(c.shapes), metrics: flip(c.metrics) } : null,
      eyes: S.mirror ? { Left: eyes.Right, Right: eyes.Left } : eyes,
    });
    t.face.gaze = { yaw: (gaze.yaw - c.yaw) * (S.mirror ? -1 : 1), pitch: gaze.pitch - c.pitch };
    const e = new THREE.Euler().setFromQuaternion(t.head, 'YXZ');
    const g = S.headGain;
    const lim = THREE.MathUtils.clamp;
    t.head.setFromEuler(new THREE.Euler(lim(e.x * g, -0.9, 0.9), lim(e.y * g, -1.3, 1.3), lim(e.z * g, -0.9, 0.9), 'YXZ'));
    if (faceOn) motion.gate.held = { head: t.head, face: t.face, lean: t.lean };
  }
  // Belum lolos gerbang: abaikan. Hilang sekejap: pakai nilai terakhir.
  Object.assign(t, motion.gate.held ?? { head: null, face: null, lean: 0 });
  if (r.back !== undefined) Object.assign(motion.hair, { back: r.back, at: now });
  if (r.pose) {
    const F = motion.filters;
    const back = !r.face && now - motion.hair.at < 700 ? motion.hair.back : null;
    if (motion.facing.update(shoulderYaw(r.pose.world), { front: Boolean(r.face), back, now })) {
      // Jari yang terbaca adalah milik tangan yang salah, jadi tidak dipakai.
      const skin = r.skin ?? {};
      r = { ...r, hands: {}, skin: { left: skin.right, right: skin.left }, pose: { world: swapPose(r.pose.world), image: swapPose(r.pose.image) } };
    }
    const world = F.world.apply(r.pose.world, now);
    const image = F.image.apply(r.pose.image, now);
    t.pose = S.mirror ? mirrorPose(world) : world;
    t.poseImage = S.mirror ? swapPose(image) : image;
    const left = r.hands.left ? F.left.apply(r.hands.left.world, now) : null;
    const right = r.hands.right ? F.right.apply(r.hands.right.world, now) : null;
    const skin = r.skin ?? {};
    t.skin = S.mirror ? { left: skin.right, right: skin.left } : skin;
    t.hands = S.mirror ? { left: mirrorPoints(right), right: mirrorPoints(left) } : { left, right };

    const here = locateBody(world, image, r.aspect);
    tracker.lastBody = here && { ...here, tilt: torsoPitch(world), at: now };
    if (here) {
      tracker.bodyBase ??= here;
      const o = bodyOffset(here, tracker.bodyBase);
      t.offset = new THREE.Vector3(S.mirror ? -o.x : o.x, o.y, o.z);
    }
    motion.lastPose = { at: now, pose: t.pose, poseImage: t.poseImage, offset: t.offset };
  } else if (now - (motion.lastPose?.at ?? -Infinity) < 1200) {
    // Tepat dari samping, badan sering hilang beberapa frame; tahan agar karakter tidak berbalik ke depan.
    const { pose, poseImage, offset } = motion.lastPose;
    Object.assign(t, { pose, poseImage, offset });
  }
  motion.target = t;
  drawOverlay(r);
}

function animate(dt, time) {
  const t = motion.target && performance.now() - motion.target.at < 600 ? motion.target : null;
  const solved = motion.solver.solve(
    { head: t?.head, lean: t?.lean, pose: t?.pose, poseImage: t?.poseImage, hands: t?.hands, skin: t?.skin },
    avatar.bones, {
      arms: S.pose || swap.on, legs: S.legs && (S.pose || swap.on), now: performance.now(),
      neutralPitch: S.calibration?.tilt ?? 0, fingerGain: S.fingerGain, thumbRest: avatar.thumbRest, handsOn: S.hands,
    });
  const idleOn = motion.idle.update(Boolean(t && (t.face || t.pose)), dt, S.idlePose !== 'off');
  // Pilihan "Tetap diam" memudar dari sikap terakhir, bukan melompat.
  if (S.idlePose !== 'off') motion.idleKind = S.idlePose;
  const idle = idleOn > 0 ? idlePose(motion.idleKind, time, avatar.bones) : null;
  if (idle) for (const [name, q] of Object.entries(idle.bones)) if (solved.bones[name]) solved.bones[name].slerp(q, idleOn);
  const play = motion.player.update(dt, S.motionLoop, avatar.bones, avatar.legLength);
  if (play) {
    play.bones = fold(play.bones, avatar.bones);
    if (S.motionHead && t?.head) { delete play.bones.head; delete play.bones.neck; }
    for (const [name, q] of Object.entries(play.bones)) (solved.bones[name] ??= new THREE.Quaternion()).slerp(q, play.w);
  }
  const now = performance.now();
  for (const [part, how] of Object.entries(solved.seen.mode)) {
    const m = (motion.mode[part] ??= { how, at: -1e9 });
    if (m.how !== how) { m.how = how; m.at = now; }
  }
  /** Tepat setelah cara baca berganti, bagian itu mengejar lebih pelan supaya tidak menyentak. */
  const gentle = (part) => {
    const x = Math.min(1, (now - (motion.mode[part]?.at ?? -1e9)) / 600);
    return 0.2 + 0.8 * x * x;
  };
  const RAD = Math.PI / 180;
  const calm = S.steady * 2;
  motion.seen = t ? solved.seen : null;

  // Kepala dibuat paling sigap; lengan lebih halus karena datanya lebih berisik.
  const rate = (hz) => 1 - Math.exp(-dt * hz * (1.9 - 1.6 * S.smoothing));
  const kHead = rate(t ? 18 : 4);
  const kArm = rate(17); // landmark sudah dihaluskan filter One Euro
  const kFinger = rate(20);
  for (const [name, q] of Object.entries(solved.bones)) {
    const side = /^(left|right)/.exec(name)?.[0];
    let k = kArm;
    let limit = 1.6;
    if (/head|neck/i.test(name)) { k = kHead * gentle('head'); limit = 0.6; }
    else if (/spine|chest/i.test(name)) { k = kHead; limit = 0.8; }
    else if (/Thumb|Index|Middle|Ring|Little/.test(name)) { k = kFinger * gentle(`${side}Hand`); limit = 4; }
    else if (/Hand$/.test(name)) { k = kArm * Math.min(gentle(`${side}Hand`), gentle(`${side}Arm`)); limit = 3; }
    else if (/Arm$|Shoulder$/.test(name)) k = kArm * gentle(`${side}Arm`);
    const c = (motion.bones[name] ??= q.clone());
    k *= settle(c.angleTo(q), limit * RAD * calm);
    if (play?.bones[name]) k += (1 - k) * play.w; // gerakan siap pakai sudah halus
    c.slerp(q, k);
  }
  const air = motion.breather.update(dt, S.breathRate, S.breath ? S.breathDepth : 0);
  const pose = applyBreath(motion.bones, air, avatar.bones);
  for (const [name, q] of Object.entries(pose)) avatar.setBone(name, q);

  // Pinggul turun saat jongkok sehingga kaki terendah tetap di lantai.
  const hipsGoal = new THREE.Vector3();
  if (solved.legs && avatar.legLength) {
    const [a, b] = avatar.legLength;
    const reach = Math.max(...Object.values(solved.legs).map((d) => -(d.upper.y * a + d.lower.y * b)));
    if (S.move && t?.offset) hipsGoal.copy(t.offset).multiplyScalar((a + b) / 0.82); // skala ke tinggi avatar
    hipsGoal.y += Math.min(0, reach - (a + b));
  }
  if (play) hipsGoal.lerp(play.offset, play.w);
  const chase = (axis, k, limit) => {
    const gap = hipsGoal[axis] - motion.hips[axis];
    const step = k * settle(Math.abs(gap), limit * calm);
    motion.hips[axis] += gap * (step + (1 - step) * (play?.w ?? 0));
  };
  chase('x', rate(7), 0.02);
  chase('z', rate(5), 0.05); // jarak ke kamera paling berisik
  chase('y', kArm, 0.008);
  avatar.setHipsOffset(motion.hips);
  if (S.solid) for (const [name, q] of Object.entries(avatar.shape.resolve(pose, solved.seen.side, dt))) avatar.setBone(name, q);

  const goal = t?.face ?? NEUTRAL_FACE();
  if (!t?.face) { // berkedip sendiri saat wajah tidak terlacak
    if (time > motion.nextBlink + 0.16) motion.nextBlink = time + 2 + Math.random() * 3;
    const b = time > motion.nextBlink ? Math.sin(((time - motion.nextBlink) / 0.16) * Math.PI) : 0;
    goal.presets.blinkLeft = goal.presets.blinkRight = Math.max(0, b);
    goal.arkit.eyeBlinkLeft = goal.arkit.eyeBlinkRight = goal.presets.blinkLeft;
    if (idle) goal.gaze = { yaw: idle.gaze.yaw * idleOn, pitch: idle.gaze.pitch * idleOn };
  }
  const mic = S.mouthSource !== 'camera' ? audio.level() : 0;
  if (S.mouthSource === 'mic') Object.assign(goal.presets, { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 });
  if (S.mouthSource !== 'camera') {
    const prev = S.mouthSource === 'mic' ? 0 : goal.open;
    goal.open = Math.max(prev, mic);
    goal.presets.aa = Math.max(goal.presets.aa, mic);
    if (S.mouthSource === 'mic') goal.detail = { ...goal.detail, grin: 0, press: 0, pout: 0 };
    goal.arkit.jawOpen = Math.max(S.mouthSource === 'mic' ? 0 : goal.arkit.jawOpen ?? 0, mic * 0.6);
  }
  const f = motion.face;
  const kFace = rate(30);
  const kLid = 1 - Math.exp(-dt * 55); // kelopak tidak ikut pengaturan kehalusan agar kedipan tidak terpotong
  const mix = (a, b, k) => a + ((b ?? 0) - a) * k;
  for (const n in goal.presets) f.presets[n] = mix(f.presets[n] ?? 0, goal.presets[n], n.startsWith('blink') ? kLid : kFace);
  for (const n of new Set([...Object.keys(f.arkit), ...Object.keys(goal.arkit)])) f.arkit[n] = mix(f.arkit[n] ?? 0, goal.arkit[n], n.startsWith('eyeBlink') ? kLid : kFace);
  for (const n in goal.detail) f.detail[n] = mix(f.detail[n] ?? 0, goal.detail[n], rate(20));
  f.open = mix(f.open, goal.open, kFace);

  for (const e of avatar.emotions) {
    const want = emotion === e ? 1 : S.autoSmile && !emotion && e === 'happy' ? goal.smile * 0.8 : (play?.emotions?.[e] ?? 0) * (play?.w ?? 0);
    emotionLevel[e] = mix(emotionLevel[e] ?? 0, want, 1 - Math.exp(-dt * 10));
  }
  avatar.setFace(f, emotionLevel);
  motion.gaze.yaw = mix(motion.gaze.yaw, goal.gaze.yaw, kHead);
  motion.gaze.pitch = mix(motion.gaze.pitch, goal.gaze.pitch, kHead);
  avatar.setGaze(motion.gaze.yaw, motion.gaze.pitch);
  avatar.hair.touch = S.hairTouch;
  avatar.hair.soft = S.hairSoft;
  if (avatar.cloth) { avatar.sway = S.clothSway; avatar.cloth.soft = S.clothSoft; }
  avatar.update(dt);
}

/* ---------- Kamera & pelacak ---------- */

const video = $('video');
const tracker = { worker: null, busy: false, stream: null, lastFace: null, warmup: 0, frames: 0, ms: 0, session: 0 };

function startWorker() {
  if (tracker.worker) return;
  const w = new Worker('tracking-worker.js');
  w.onmessage = ({ data }) => {
    if (data.type === 'result') {
      tracker.busy = false;
      tracker.frames++;
      tracker.ms = data.ms;
      tracker.stages = data.stages;
      if (tracker.stream) {
        if (!tracker.live) { tracker.live = true; $('trackInfo').textContent = tracker.cpu ? tr`Pelacakan aktif di CPU, mungkin lebih lambat.` : tr`Pelacakan aktif.`; }
        onTracking(data);
      }
      data.frame?.close();
    } else if (data.type === 'ready') {
      tracker.ready = true;
      tracker.mesh = data.mesh;
      tracker.cpu = Object.values(data.delegates).includes('CPU');
    } else if (data.type === 'skip') tracker.busy = false;
    else if (data.type === 'error') {
      if (data.during === 'frame') tracker.busy = false;
      console.error(data.message);
      $('trackInfo').textContent = tr`Pelacakan bermasalah.`;
      toast(tr`Pelacakan gagal: ${data.message}`, { error: true });
    }
  };
  w.onerror = (e) => toast(tr`Pelacakan gagal dimuat: ${e.message}`, { error: true });
  tracker.worker = w;
}
const sendConfig = () => tracker.worker?.postMessage({
  type: 'config', config: { pose: S.pose || swap.on, hands: S.hands && (S.pose || swap.on), mask: swap.on, poseModel: S.poseModel, zoom: S.faceZoom && S['pip-on'] && !swap.on },
});

/** Dipanggil dari loop utama, karena requestVideoFrameCallback berhenti saat jendela tertutup. */
async function pumpTracking() {
  if (!tracker.stream || tracker.busy || !tracker.ready || video.readyState < 2) return;
  if (video.currentTime === tracker.videoTime) return;
  tracker.videoTime = video.currentTime;
  tracker.busy = true;
  tracker.sentAt = performance.now();
  const session = tracker.session;
  try {
    const bitmap = await createImageBitmap(video);
    if (session !== tracker.session) { bitmap.close(); return; }
    tracker.worker.postMessage({ type: 'frame', bitmap, ts: performance.now() }, [bitmap]);
  } catch { tracker.busy = false; }
}

const VIRTUAL = /virtual|vtubestudio|vcam|unity video/i;
async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const fill = (sel, kind, name) => {
    const list = all.filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
    if (kind === 'videoinput') list.sort((a, b) => VIRTUAL.test(a.label) - VIRTUAL.test(b.label));
    sel.replaceChildren(...list.map((d, i) => new Option(d.label || `${name} ${i + 1}`, d.deviceId)));
    if (!list.length) sel.append(new Option(tr`${name} tidak ditemukan`, ''));
    if (list.some((d) => d.deviceId === S[sel.id])) sel.value = S[sel.id];
  };
  fill($('camera'), 'videoinput', tr`Kamera`);
  fill($('bgCamera'), 'videoinput', tr`Kamera`);
  const bgCam = $('bgCamera');
  if (bgCam.value !== S.bgCamera) { // belum dipilih: utamakan kamera yang bukan untuk pelacakan
    const free = [...bgCam.options].find((o) => o.value !== $('camera').value);
    if (free) bgCam.value = free.value;
  }
  if (S.bg === 'camera' && !backdrop.texture) applyBackground();
  fill($('mic'), 'audioinput', tr`Mikrofon`);
}

async function startCamera() {
  stopCamera();
  $('camBtn').disabled = true;
  try {
    const id = $('camera').value;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: id ? { exact: id } : undefined, facingMode: id ? undefined : 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    tracker.stream = stream;
    tracker.wanted = true;
    tracker.warmup = 0;
    tracker.bodyBase = null;
    motion.resetTracking();
    stream.getVideoTracks()[0].onended = () => {
      stopCamera();
      tracker.wanted = true; // terputus sendiri, bukan dimatikan pengguna
      toast(tr`Kamera terputus.`, { error: true });
    };
    video.srcObject = stream;
    await video.play();
    startWorker();
    tracker.live = false;
    $('trackInfo').textContent = tr`Menyiapkan pelacakan…`;
    sendConfig();
    setLabel('camBtn', tr`Matikan kamera`);
    $('camBtn').classList.remove('primary');
    $('calBtn').disabled = false;
    updatePip();
    await listDevices();
  } catch (e) {
    stopCamera();
    const why = { NotFoundError: tr`Kamera tidak ditemukan.`, NotReadableError: tr`Kamera sedang dipakai aplikasi lain.`, NotAllowedError: kina.web ? tr`Browser menolak akses kamera. Izinkan lewat ikon di bilah alamat.` : tr`Windows menolak akses kamera. Izinkan di Settings, Privacy & security, Camera.` };
    toast(why[e.name] ?? tr`Kamera tidak bisa dibuka: ${e.message}`, { error: true });
  } finally { $('camBtn').disabled = false; }
}

function stopCamera() {
  if (swap.on) setSwap(false);
  tracker.session++;
  tracker.wanted = false;
  tracker.busy = false;
  tracker.stream?.getTracks().forEach((t) => t.stop());
  tracker.stream = null;
  motion.target = null;
  video.srcObject = null;
  setLabel('camBtn', tr`Nyalakan kamera`);
  $('camBtn').classList.add('primary');
  $('calBtn').disabled = true;
  $('trackInfo').textContent = tr`Kamera belum aktif.`;
  updatePip();
}

function calibrate(auto = false) {
  const now = performance.now();
  const fresh = (o) => (o && now - o.at < 700 ? o : null);
  const face = fresh(tracker.lastFace);
  const body = fresh(tracker.lastBody);
  if (!face && !body) return toast(tr`Wajah dan badan belum terlihat kamera.`, { error: true });
  const { at: _at, ...neutral } = face ?? {};
  S.calibration = {
    q: [0, 0, 0, 1], x: 0, yaw: 0, pitch: 0, ...S.calibration, ...neutral,
    tilt: body && !auto ? body.tilt : S.calibration?.tilt ?? 0,
  };
  if (body && !auto) tracker.bodyBase = body;
  save();
  if (!auto) {
    toast(face && body ? tr`Wajah dan posisi berdiri disimpan sebagai netral.`
      : face ? tr`Wajah netral disimpan.` : tr`Posisi berdiri disimpan. Wajah belum terlihat, jadi netralnya belum berubah.`);
  }
}

/** Beri waktu mundur ke posisi berdiri sebelum netral diambil. */
let countdown = 0;
function calibrateSoon() {
  if (countdown) return;
  let left = S.legs && S.pose ? 5 : 0;
  if (!left) return calibrate();
  const tick = () => {
    if (!tracker.stream) { countdown = 0; setLabel('calBtn', tr`Kalibrasi`); return; }
    if (left === 0) { countdown = 0; setLabel('calBtn', tr`Kalibrasi`); calibrate(); return; }
    setLabel('calBtn', tr`Kalibrasi dalam ${left}`);
    toast(tr`Berdiri tegak, wajah santai, lihat kamera. ${left}`);
    left--;
    countdown = setTimeout(tick, 1000);
  };
  tick();
}

/** Ringkasan bagian tubuh yang sedang terbaca. */
function describeTracking() {
  if (!tracker.stream || !tracker.live) return;
  const s = motion.seen;
  const on = [];
  if (s && motion.target?.face) on.push(tr`wajah`);
  if (s?.body) on.push(s.torso ? tr`badan` : tr`bahu`);
  const count = (o, one, two) => { const n = Object.values(o ?? {}).filter(Boolean).length; if (n) on.push(n === 2 ? two : one); };
  if (s) {
    count(s.arms, tr`satu lengan`, tr`dua lengan`);
    count(s.hands, tr`jari satu tangan`, tr`jari dua tangan`);
    count(s.legs, tr`satu kaki`, tr`dua kaki`);
  }
  $('trackInfo').textContent = on.length ? tr`Terlacak: ${on.join(LANG === 'ja' || LANG === 'zh' ? '、' : ', ')}.` : tr`Belum ada orang yang terlihat kamera.`;
}

function updatePip() {
  // Selama Swap, pratinjau kamera disembunyikan supaya wajah tidak ikut terekam dari layar.
  $('pip').hidden = !(tracker.stream && S['pip-on'] && !swap.on);
  $('guideCam').hidden = swap.on;
  $('pip').classList.toggle('mirror', S.mirror);
  $('pip').style.setProperty('--pip', `${S.pipSize}px`);
  $('near').hidden = !S.faceZoom;
  if (!S.faceZoom || $('pip').hidden) $('near').classList.add('lost');
}

/** Samakan ukuran kanvas dengan ukuran tampilnya, supaya garisnya tajam dan tidak ikut mengecil. */
function fitCanvas(c) {
  const [w, h] = [c.clientWidth, c.clientHeight].map((v) => Math.round(v * devicePixelRatio));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  return [g, w, h];
}
function drawOverlay(r) {
  const near = r.face?.near;
  if (!$('pip').hidden) {
    const [g, W, H] = fitCanvas($('overlay'));
    const unit = devicePixelRatio;
    if (r.pose) drawBody(g, r.pose.image, W, H, unit);
    for (const h of Object.values(r.hands)) drawHand(g, h.image, W, H, unit);
    if (r.face) drawFace(g, r.face.points.map(([x, y]) => [x * W, y * H]), tracker.mesh, unit);
    $('near').classList.toggle('lost', !near);
    if (near && !$('near').hidden) {
      const [n, w, h] = fitCanvas($('nearView'));
      n.drawImage(near.image, 0, 0, w, h);
      drawFace(n, r.face.points.map(([x, y]) => [((x - near.x) / near.w) * w, ((y - near.y) / near.h) * h]), tracker.mesh, unit);
    }
  }
  if (guide.on) guide.draw(r);
  near?.image.close();
}

/* ---------- Kalibrasi terpandu ---------- */

const GUIDE = {
  neutral: [tr`Wajah santai`, tr`Lihat lurus ke kamera, mulut tertutup, jangan tersenyum dulu.`],
  left: [tr`Tutup mata kiri`, tr`Mata kanan tetap terbuka. Tahan sampai terdengar bunyi. Kalau sulit, lewati saja.`],
  right: [tr`Tutup mata kanan`, tr`Mata kiri tetap terbuka. Tahan sampai terdengar bunyi. Kalau sulit, lewati saja.`],
  both: [tr`Tutup kedua mata`, tr`Pejamkan seperti biasa dan tahan sampai terdengar bunyi.`],
  mouth: [tr`Buka mulut lebar`, tr`Seperti mengucapkan A panjang. Tahan sampai terdengar bunyi.`],
  smile: [tr`Senyum lebar`, tr`Tahan senyumnya sampai terdengar bunyi.`],
  brow: [tr`Angkat alis`, tr`Seperti sedang kaget. Tahan sampai terdengar bunyi.`],
  body: [tr`Berdiri tegak`, tr`Mundur sampai kepala dan kaki terlihat kamera, lengan santai di samping badan.`],
};
const GUIDE_RESULT = { blinkGain: tr`Kepekaan kedip`, linkBlink: tr`Kedua mata berkedip bersamaan`, mouthGain: tr`Bukaan mulut`, smileGain: tr`Kekuatan senyum`, browGain: tr`Gerak alis` };
const GUIDE_WEAK = { both: tr`Kedipan kurang terbaca. Coba tambah cahaya dari depan.`, wink: tr`Kedip satu mata tidak terbaca, jadi kedua mata dibuat berkedip bersamaan.`, mouth: tr`Mulut kurang terbaca, setelannya tidak diubah.`, smile: tr`Senyum kurang terbaca, setelannya tidak diubah.`, brow: tr`Alis kurang terbaca, setelannya tidak diubah.` };
const guide = {
  on: false, timer: 0, steps: [], i: 0, t: 0, got: {}, before: null, beeper: null,
  get step() { return this.steps[this.i]; },
  get ready() { return this.step === 'body' ? 5000 : 1600; },
  async open() {
    if (this.on) return;
    if (!tracker.stream) await startCamera();
    if (!tracker.stream) return; // pesannya sudah ditampilkan
    this.before = Object.fromEntries(['calibration', ...Object.keys(GUIDE_RESULT)].map((k) => [k, structuredClone(S[k])]));
    this.begin();
    $('guideDlg').showModal();
  },
  begin() {
    Object.assign(this, { on: true, steps: stepsFor(S.legs && S.pose), i: 0, t: 0, got: {}, last: performance.now() });
    for (const [id, hide] of [['guideCam', 0], ['guideBar', 0], ['guideSkip', 0], ['guideCancel', 0], ['guideDone', 1], ['guideAgain', 1], ['guideClose', 1]]) $(id).hidden = Boolean(hide);
    $('guideCam').classList.toggle('mirror', S.mirror);
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 60);
    this.paint();
  },
  paint(missing = '') {
    const [title, text] = GUIDE[this.step];
    const put = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
    put('guideStep', tr`Langkah ${this.i + 1} dari ${this.steps.length}`);
    put('guideTitle', title);
    put('guideText', missing || text);
    $('guideBar').style.setProperty('--v', `${Math.max(0, (this.t - this.ready) / 2400) * 100}%`);
  },
  tick() {
    const now = performance.now();
    const dt = Math.min(now - this.last, 200);
    this.last = now;
    const body = this.step === 'body';
    const seen = body ? tracker.lastBody : tracker.lastFace;
    const gap = seen ? now - seen.at : Infinity;
    const lost = gap > 1000;
    // Langkah hanya maju selagi wajah atau badan benar-benar terlihat.
    if (!lost) this.t += dt; else if (gap > 2000 && this.t > this.ready) { this.t = this.ready; delete this.got[this.step]; }
    this.paint(lost && now - (seen?.at ?? 0) > 1500 ? (body ? tr`Badan belum terlihat utuh. Mundur sedikit, atau lewati langkah ini.` : tr`Wajah belum terlihat kamera.`) : '');
    if (this.t < this.ready + 2400) return;
    if (this.step === 'neutral') calibrate(true);
    if (body) { S.calibration = { ...S.calibration, tilt: tracker.lastBody.tilt }; tracker.bodyBase = tracker.lastBody; save(); }
    this.beep();
    this.next();
  },
  sample(face) {
    if (!this.on || this.t < this.ready || this.step === 'body') return;
    const c = S.calibration;
    const f = solveFace(face.shapes, {}, { metrics: face.metrics, neutral: c?.shapes ? { shapes: c.shapes, metrics: c.metrics } : null });
    (this.got[this.step] ??= []).push({ eyes: { ...motion.eyes.raw }, open: f.open, smile: f.smile, brow: f.detail.browUp });
  },
  next() {
    this.i++;
    this.t = 0;
    if (this.i < this.steps.length) this.paint(); else this.finish();
  },
  finish() {
    clearInterval(this.timer);
    this.on = false;
    const { set, weak } = analyse(this.got);
    setControls(set);
    const row = (a, b, cls = '') => {
      const li = Object.assign(document.createElement('li'), { className: cls });
      li.append(Object.assign(document.createElement('span'), { textContent: a }), Object.assign(document.createElement('b'), { textContent: b }));
      return li;
    };
    const rows = Object.entries(set).map(([k, v]) => row(GUIDE_RESULT[k], k === 'linkBlink' ? (v ? tr`Ya` : tr`Tidak`) : `${Math.round(v * 100)}%`));
    $('guideDone').replaceChildren(...rows, ...weak.map((k) => row(GUIDE_WEAK[k], '', 'weak')));
    $('guideStep').textContent = '';
    $('guideTitle').textContent = tr`Kalibrasi selesai`;
    $('guideText').textContent = rows.length ? tr`Setelan ini langsung dipakai. Semuanya masih bisa diubah di tab Wajah.` : tr`Tidak ada setelan yang diubah.`;
    for (const [id, hide] of [['guideCam', 1], ['guideBar', 1], ['guideSkip', 1], ['guideDone', 0], ['guideAgain', 0], ['guideClose', 0]]) $(id).hidden = Boolean(hide);
    $('guideClose').focus();
  },
  stop() {
    clearInterval(this.timer);
    this.on = false;
  },
  cancel() {
    if (this.before) setControls(this.before);
    this.stop();
    $('guideDlg').close();
  },
  /** Bunyi pendek, karena beberapa langkah dilakukan dengan mata tertutup. */
  beep() {
    const ctx = (this.beeper ??= new AudioContext());
    const [o, g] = [ctx.createOscillator(), ctx.createGain()];
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.26);
  },
  draw(r) {
    const [g, w, h] = fitCanvas($('guideView'));
    const k = Math.max(w / video.videoWidth, h / video.videoHeight);
    const [vw, vh] = [video.videoWidth * k, video.videoHeight * k];
    const [x, y] = [(w - vw) / 2, (h - vh) / 2];
    g.drawImage(video, x, y, vw, vh);
    if (r.face) drawFace(g, r.face.points.map((p) => [x + p[0] * vw, y + p[1] * vh]), tracker.mesh, devicePixelRatio);
  },
};
$('guideBtn').onclick = () => guide.open();
$('guideSkip').onclick = () => { delete guide.got[guide.step]; guide.next(); };
$('guideCancel').onclick = () => guide.cancel();
$('guideAgain').onclick = () => guide.begin();
$('guideClose').onclick = () => $('guideDlg').close();
$('guideDlg').addEventListener('cancel', (e) => { if (guide.on) { e.preventDefault(); guide.cancel(); } });

/* ---------- Gerakan siap pakai ---------- */

const motionCache = new Map(); // berkas -> gerakan yang sudah dibaca
const motionList = () => [...BUILTIN.map(([id, name]) => ({ id, name })), ...S.motions.map((m) => ({ id: m.path, name: m.name, file: true }))];
let motionShown = null;
function paintMotions() {
  motionShown = motion.player.id;
  $('motionStop').hidden = !motionShown;
  $('motionTiles').replaceChildren(...motionList().map((m, i) => {
    const b = document.createElement('button');
    b.textContent = m.name;
    b.title = i < 5 ? `${m.name} (${comboLabel(S.keys[`motion${i + 1}`])})` : m.name;
    b.classList.toggle('on', m.id === motionShown);
    b.setAttribute('aria-pressed', m.id === motionShown);
    b.onclick = () => playMotion(m.id);
    if (!m.file) return b;
    const box = Object.assign(document.createElement('span'), { className: 'own' });
    const x = Object.assign(document.createElement('button'), { textContent: '×' });
    x.setAttribute('aria-label', tr`Hapus ${m.name}`);
    x.onclick = () => {
      const before = S.motions;
      if (motion.player.id === m.id) motion.player.stop();
      S.motions = before.filter((o) => o.path !== m.id);
      save();
      paintMotions();
      toast(tr`${m.name} dihapus.`, { action: { label: tr`Urungkan`, run: () => { S.motions = before; save(); paintMotions(); $('toast').hidden = true; } } });
    };
    box.append(b, x);
    return box;
  }));
}
let motionSeq = 0;
async function playMotion(id) {
  const seq = ++motionSeq;
  if (motion.player.id === id) { motion.player.stop(); return paintMotions(); }
  if (!avatar) return toast(tr`Buka karakter dulu.`);
  try {
    let source = motionCache.get(id);
    if (!source) {
      source = BUILTIN.some(([b]) => b === id) ? builtinSource(id) : await loader.loadMotion(await kina.registerMotion(id));
      motionCache.set(id, source);
    }
    if (seq !== motionSeq) return; // pengguna sudah memilih gerakan lain
    motion.player.play(id, source);
    paintMotions();
  } catch (e) {
    console.warn('Gerakan:', e);
    const gone = /ENOENT/.test(String(e));
    if (gone || !motionCache.has(id)) { S.motions = S.motions.filter((m) => m.path !== id); save(); paintMotions(); }
    toast(gone ? tr`Berkas gerakan sudah tidak ada di tempatnya.` : tr`Gerakan tidak bisa dibuka: ${clean(e)}`, { error: true });
  }
}
function addMotion(path) {
  if (!S.motions.some((m) => m.path === path)) {
    S.motions = [...S.motions, { path, name: path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') }];
    save();
    paintMotions();
  }
  if (motion.player.id !== path) return playMotion(path);
}
$('motionAdd').onclick = async () => { const f = await kina.openMotion(tr`Gerakan`); if (f) addMotion(f.path); };
$('motionStop').onclick = () => { motion.player.stop(); paintMotions(); };

/* ---------- Properti ---------- */

const props = new PropRig(async (p) => {
  const info = await kina.registerModel(p.path);
  if (info.choices || info.ext === 'vroid') throw new Error(tr`Berkas ini tidak berisi benda 3D`);
  return loader.loadObject(info);
}, (root) => lights.attach(root));
let propEdit = null;
const propNow = () => S.props.find((p) => p.id === propEdit);
/** Muat benda yang menyala, lalu pasang ke avatar. */
async function applyProps() {
  props.sync(S.props, S.propsOn);
  paintProps();
  await Promise.all(S.props.filter((p) => S.propsOn.includes(p.id)).map(async (p) => {
    try { await props.ensure(p); } catch (e) {
      console.warn('Properti:', e);
      setProps(S.propsOn.filter((id) => id !== p.id));
      toast(/ENOENT/.test(String(e)) ? tr`Berkas ${p.name} sudah tidak ada di tempatnya.` : tr`${p.name} tidak bisa dibuka: ${explain(e)}`, { error: true });
    }
  }));
  props.sync(S.props, S.propsOn);
}
function setProps(on) {
  S.propsOn = on;
  save();
  props.sync(S.props, S.propsOn);
  paintProps();
}
function toggleProp(p) {
  const on = S.propsOn.includes(p.id);
  propEdit = on ? null : p.id;
  S.propsOn = on ? S.propsOn.filter((id) => id !== p.id) : [...S.propsOn, p.id];
  save();
  return applyProps();
}
const PROP_FIELD = { propPlace: 'place', propX: 'x', propY: 'y', propZ: 'z', propRX: 'rx', propRY: 'ry', propRZ: 'rz' };
function paintProps() {
  $('propTiles').replaceChildren(...S.props.map((p) => {
    const on = S.propsOn.includes(p.id);
    // Yang menyala tetapi belum dipilih: klik pertama membuka pengaturannya.
    const b = mediaTile(p.name, p.thumb, on, () => { if (on && propEdit !== p.id) { propEdit = p.id; paintProps(); } else toggleProp(p); });
    b.classList.toggle('off', !on);
    return b;
  }));
  $('propAdd').disabled = S.props.length >= MAX_PROPS;
  const p = S.propsOn.includes(propEdit) ? propNow() : null;
  $('propEdit').hidden = !p;
  if (!p) return;
  $('propName').textContent = p.name;
  for (const [id, key] of Object.entries(PROP_FIELD)) $(id).value = p[key];
  $('propSize').value = Math.log2(p.size);
  for (const el of $('propEdit').querySelectorAll('input[type=range]')) syncRange(el);
}
const changeProp = (change) => {
  S.props = S.props.map((p) => (p.id === propEdit ? { ...p, ...change } : p));
  save();
  props.put(propNow());
};
$('propPlace').append(...PLACES.map(([id, name]) => new Option(name, id)));
for (const [id, key] of Object.entries(PROP_FIELD)) $(id).addEventListener(id === 'propPlace' ? 'change' : 'input', (e) => {
  changeProp({ [key]: id === 'propPlace' ? e.target.value : Number(e.target.value) });
  if (id !== 'propPlace') syncRange(e.target);
});
$('propSize').addEventListener('input', (e) => { changeProp({ size: 2 ** Number(e.target.value) }); syncRange(e.target); });
$('propReset').onclick = () => { changeProp(PROP_ZERO); paintProps(); };
$('propDelete').onclick = () => {
  const [before, on, p] = [S.props, S.propsOn, propNow()];
  S.props = before.filter((o) => o !== p);
  props.drop(p.id);
  setProps(on.filter((id) => id !== p.id));
  toast(tr`${p.name} dihapus.`, { action: { label: tr`Urungkan`, run: () => { S.props = before; S.propsOn = on; save(); applyProps(); $('toast').hidden = true; } } });
};
async function addProp(path) {
  try {
    const info = await kina.registerModel(path);
    if (info.choices) return showChoices(info, addProp);
    const p = { id: crypto.randomUUID(), path: info.path, name: info.name.replace(/\.[^.]+$/, ''), thumb: '', place: 'rightHand', ...PROP_ZERO };
    await props.ensure(p);
    p.thumb = props.thumb(p.id, renderer);
    renderer.render(scene, camera);
    S.props = [...S.props, p];
    await toggleProp(p);
    if (!avatar) toast(tr`Properti akan terpasang setelah karakter dibuka.`);
  } catch (e) {
    console.warn('Properti:', e);
    toast(tr`Properti tidak bisa dibuka: ${explain(e)}`, { error: true });
  }
}
$('propAdd').onclick = async () => {
  try {
    const info = await kina.openModel(tr`Benda 3D`);
    if (!info) return;
    if (info.choices) showChoices(info, addProp); else await addProp(info.path);
  } catch (e) { toast(clean(e), { error: true }); }
};

/* ---------- Isyarat tangan ---------- */

function paintGestures() {
  $('gestureList').hidden = !S.gestures;
  $('gestureList').replaceChildren(...GESTURES.map(([id, name]) => {
    const l = document.createElement('label');
    const s = document.createElement('select');
    s.dataset.gesture = id;
    const group = (label, items) => {
      const g = Object.assign(document.createElement('optgroup'), { label });
      g.append(...items.map(([v, t]) => new Option(t, v)));
      return items.length ? [g] : [];
    };
    s.append(new Option(tr`Tidak dipakai`, ''),
      ...group(tr`Ekspresi`, EMOTIONS.map((e) => [`emotion:${e}`, EMOTION_LABEL[e]])),
      ...group(tr`Gerakan`, motionList().map((m) => [`motion:${m.id}`, m.name])),
      ...group(tr`Adegan`, S.scenes.map((x) => [`scene:${x.id}`, x.name])),
      ...group(tr`Properti`, S.props.map((x) => [`prop:${x.id}`, x.name])),
      ...group(tr`Lainnya`, ACTIONS.filter(([k]) => ['light', 'photo', 'rec'].includes(k)).map(([k, t]) => [k, t])));
    s.value = S.gestureMap[id];
    if (s.selectedIndex < 0) s.value = '';
    s.onchange = () => { S.gestureMap = { ...S.gestureMap, [id]: s.value }; save(); };
    l.append(name, s);
    return l;
  }));
}

/* ---------- Audio ---------- */

const audio = {
  stream: null, ctx: null, analyser: null, data: null, value: 0,
  async open() {
    if (this.stream?.active) return this.stream;
    const id = $('mic').value;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined } });
    this.ctx ??= new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.data = new Float32Array(1024);
    this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
    return this.stream;
  },
  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.analyser = null;
  },
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    const db = 20 * Math.log10(Math.sqrt(sum / this.data.length) + 1e-6);
    return Math.min(1, Math.max(0, (db + 45) / 27) * S.mouthGain);
  },
};
async function applyMouthSource() {
  const forLight = S.vlight && S.vlEffect === 'sound';
  if (S.mouthSource === 'camera' && !forLight) { if (!rec.active) audio.close(); return; }
  try { await audio.open(); listDevices(); } catch {
    S.mouthSource = $('mouthSource').value = 'camera';
    if (forLight) { S.vlEffect = $('vlEffect').value = 'none'; $('vlHint').hidden = true; }
    toast(tr`Mikrofon tidak bisa dibuka.`, { error: true });
  }
}

/* ---------- Kamera virtual ---------- */

const vcam = { reader: null, on: false, last: 0, sent: 0 };
async function startVcam() {
  $('vcamBtn').disabled = true;
  try {
    if (!(await kina.vcamInstalled())) {
      toast(tr`Driver kamera virtual belum ada. Pasang OBS Studio dari obsproject.com, lalu coba lagi.`, { error: true });
      return;
    }
    if (S.bg === 'camera' && isOwnCamera($('bgCamera').value)) {
      toast(tr`OBS Virtual Camera sedang menjadi latar, jadi KiraKina tidak bisa mengirim lewat kamera yang sama. Ganti kamera latar dulu.`, { error: true });
      return;
    }
    await kina.vcamStart(out.w, out.h, Number(S.fps));
    vcam.reader = new Nv12Reader(renderer, out.w, out.h);
    vcam.on = true;
    vcam.last = 0;
  } catch (e) {
    toast(/IN_USE/.test(String(e)) ? tr`Kamera virtual sedang dipakai OBS. Klik Stop Virtual Camera di OBS dulu.` : tr`Kamera virtual gagal: ${clean(e)}`, { error: true });
  } finally {
    $('vcamBtn').disabled = false;
    updateOutputUi();
  }
}
function stopVcam() {
  vcam.on = false;
  vcam.reader?.dispose();
  vcam.reader = null;
  kina.vcamStop();
  updateOutputUi();
}
async function pushVcam(now) {
  const gap = 1000 / Number(S.fps);
  if (now - vcam.last < gap - 2) return;
  vcam.last = Math.max(vcam.last + gap, now - gap);
  const bytes = await vcam.reader.capture();
  if (bytes && vcam.on && kina.vcamSend(bytes)) vcam.sent++;
}
function updateOutputUi() {
  setLabel('vcamBtn', vcam.on ? tr`Hentikan kamera virtual` : tr`Mulai kamera virtual`);
  $('vcamBtn').classList.toggle('on', vcam.on);
  $('vcamInfo').textContent = vcam.on
    ? tr`Pilih "OBS Virtual Camera" sebagai kamera di Zoom, Meet, Discord, TikTok LIVE Studio, atau OBS.`
    : tr`Kamera virtual muncul di aplikasi lain dengan nama "OBS Virtual Camera".`;
  if (vcam.on && S.bg === 'transparent') $('vcamInfo').textContent += ` ${tr`Latar transparan dikirim sebagai layar hijau.`}`;
  $('resolution').disabled = $('fps').disabled = vcam.on || rec.active;
}

/* ---------- Rekaman ---------- */

const rec = { active: false, starting: false, recorder: null, started: 0 };
async function startRecording() {
  if (rec.starting) return;
  rec.starting = true;
  try {
    // Frame diambil dari loop render sendiri agar jaraknya rata.
    const stream = canvas.captureStream(0);
    const [track] = stream.getVideoTracks();
    let withMic = true;
    try { (await audio.open()).getAudioTracks().forEach((t) => stream.addTrack(t.clone())); } catch { withMic = false; }
    const a = withMic ? { mp4: ',mp4a.40.2', webm: ',opus' } : { mp4: '', webm: '' };
    // Hanya VP8 yang menyimpan transparansi di Chromium; MP4 dan VP9 membuangnya.
    const types = S.bg === 'transparent' ? [`video/webm;codecs=vp8${a.webm}`] : [
      `video/mp4;codecs=avc1.640033${a.mp4}`, `video/mp4;codecs=avc1.42E033${a.mp4}`,
      `video/webm;codecs=vp9${a.webm}`, `video/webm;codecs=vp8${a.webm}`,
    ];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
    const { id } = await kina.recStart(mimeType.includes('mp4') ? 'mp4' : 'webm');
    const r = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: out.w * out.h * Number(S.fps) * 0.22, audioBitsPerSecond: 160000 });
    let chain = Promise.resolve();
    r.ondataavailable = (e) => {
      if (!e.data.size) return;
      chain = chain.then(async () => kina.recChunk(id, new Uint8Array(await e.data.arrayBuffer())))
        .catch((err) => { toast(tr`Rekaman gagal ditulis: ${clean(err)}`, { error: true }); if (r.state !== 'inactive') r.stop(); });
    };
    r.onerror = (e) => toast(tr`Rekaman berhenti: ${e.error?.message ?? tr`kesalahan encoder`}`, { error: true });
    r.onstop = async () => {
      await chain;
      stream.getTracks().forEach((t) => t.stop());
      const file = await kina.recStop(id);
      rec.active = false;
      rec.last = file;
      $('recBtn').classList.remove('on');
      setLabel('recBtn', tr`Rekam`);
      updateOutputUi();
      applyMouthSource();
      if (kina.web) toast(tr`Rekaman diunduh.`);
      else toast(tr`Rekaman disimpan di folder Videos.`, { action: { label: tr`Tampilkan`, run: () => kina.reveal(file) } });
    };
    r.start(1000);
    Object.assign(rec, { active: true, recorder: r, track, last: 0, started: performance.now() });
    $('recBtn').classList.add('on');
    updateOutputUi();
    if (!withMic) toast(tr`Merekam tanpa suara karena mikrofon tidak bisa dibuka.`);
  } catch (e) {
    toast(tr`Rekaman gagal dimulai: ${clean(e)}`, { error: true });
  } finally { rec.starting = false; }
}
const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

let wantPhoto = false;
function takePhoto() {
  canvas.toBlob(async (blob) => {
    try {
      const file = await kina.saveImage(new Uint8Array(await blob.arrayBuffer()));
      if (kina.web) toast(tr`Foto diunduh.`);
      else toast(tr`Foto disimpan di folder Pictures.`, { action: { label: tr`Tampilkan`, run: () => kina.reveal(file) } });
    } catch (e) { toast(tr`Foto gagal disimpan: ${clean(e)}`, { error: true }); }
  }, 'image/png');
}

/* ---------- Adegan ---------- */

let activeScene = null;
let sceneSeq = 0;
function snapScene() {
  renderer.render(scene, camera); // kanvas hanya berisi gambar tepat setelah digambar
  const c = Object.assign(document.createElement('canvas'), { width: 192, height: 108 });
  const k = Math.max(192 / out.w, 108 / out.h);
  const g = c.getContext('2d');
  g.fillStyle = '#444';
  g.fillRect(0, 0, 192, 108);
  g.drawImage(canvas, (192 - out.w * k) / 2, (108 - out.h * k) / 2, out.w * k, out.h * k);
  return captureScene({ ...S, bgCamera: S.bg === 'camera' ? $('bgCamera').value : S.bgCamera }, {
    model: current && { path: current.path, name: current.name }, eye: camera.position.toArray(), target: controls.target.toArray(), emotion, thumb: c.toDataURL('image/jpeg', 0.75),
  });
}
function paintScenes() {
  const on = S.scenes.find((s) => s.id === activeScene);
  $('sceneTiles').replaceChildren(...S.scenes.map((s) => mediaTile(s.name, s.thumb, s === on, () => applyScene(s))));
  $('sceneEdit').hidden = !on;
  if (on && document.activeElement !== $('sceneName')) $('sceneName').value = on.name;
  $('sceneSave').disabled = S.scenes.length >= MAX_SCENES;
}
async function applyScene(s) {
  const seq = ++sceneSeq;
  const show = () => {
    if (seq !== sceneSeq) return;
    setControls(lookOf(s));
    applyProps();
    applyBackground();
    applyLightSource();
    updateOutputUi();
    camera.position.fromArray(s.eye);
    controls.target.fromArray(s.target);
    controls.update();
    if (emotion !== (s.emotion ?? null) && (!s.emotion || avatar?.emotions.includes(s.emotion))) toggleEmotion(s.emotion ?? emotion);
    activeScene = s.id;
    paintScenes();
  };
  if (!s.model || s.model.path === current?.path) return show();
  let swapped = false;
  await openPath(s.model.path, () => { swapped = true; });
  // Karakter gagal dibuka: latar dan cahayanya tetap dipakai.
  if (swapped || seq === sceneSeq) show();
}
$('sceneSave').onclick = () => {
  const s = { id: crypto.randomUUID(), name: freeName(S.scenes), ...snapScene() };
  S.scenes = [...S.scenes, s];
  activeScene = s.id;
  save();
  paintScenes();
};
const editScene = (change) => {
  S.scenes = S.scenes.map((s) => (s.id === activeScene ? { ...s, ...change } : s));
  save();
  paintScenes();
};
$('sceneUpdate').onclick = () => { editScene(snapScene()); toast(tr`Adegan diperbarui.`); };
$('sceneName').oninput = (e) => { if (e.target.value.trim()) editScene({ name: e.target.value.trim() }); };
$('sceneName').onblur = paintScenes;
$('sceneDelete').onclick = () => {
  const [before, name] = [S.scenes, S.scenes.find((s) => s.id === activeScene)?.name];
  S.scenes = before.filter((s) => s.id !== activeScene);
  activeScene = null;
  save();
  paintScenes();
  toast(tr`${name} dihapus.`, { action: { label: tr`Urungkan`, run: () => { S.scenes = before; save(); paintScenes(); $('toast').hidden = true; } } });
};

/* ---------- Pintasan global ---------- */

let badKeys = [];
let listening = null;
async function applyKeys() {
  badKeys = await kina.setKeys(S.globalKeys && !listening ? S.keys : {});
  paintKeys();
}
function paintKeys() {
  const count = Object.values(S.keys).filter(Boolean).length;
  $('keysBtn').disabled = !S.globalKeys;
  $('keysHint').textContent = !S.globalKeys ? tr`Sekarang tombol hanya bekerja saat jendela KiraKina aktif.`
    : badKeys.length ? tr`${badKeys.length} tombol sudah dipakai aplikasi lain. Buka Atur tombol untuk menggantinya.`
      : tr`${count} tombol siap. Contoh: ${comboLabel(S.keys.light || Object.values(S.keys).find(Boolean) || '')}.`;
  const focus = document.activeElement?.dataset.key;
  $('keysList').replaceChildren(...ACTIONS.map(([id, name]) => {
    const row = document.createElement('div');
    const b = document.createElement('button');
    b.dataset.key = id;
    b.textContent = listening === id ? tr`Tekan tombol…` : comboLabel(S.keys[id]);
    b.setAttribute('aria-label', `${name}: ${b.textContent}`);
    b.classList.toggle('listening', listening === id);
    b.onclick = () => { listening = listening === id ? null : id; applyKeys(); };
    row.append(Object.assign(document.createElement('span'), { textContent: name }), b);
    if (badKeys.includes(id)) row.append(Object.assign(document.createElement('small'), { textContent: tr`Sudah dipakai aplikasi lain.` }));
    return row;
  }));
  if (focus) $('keysList').querySelector(`[data-key=${focus}]`)?.focus();
}
$('keysDlg').addEventListener('keydown', (e) => {
  if (!listening) return;
  e.preventDefault();
  e.stopPropagation();
  const id = listening;
  const combo = e.key === 'Backspace' ? '' : e.key === 'Escape' ? S.keys[id] : comboOf(e);
  if (combo === null) return; // tunggu sampai kombinasinya lengkap
  listening = null;
  S.keys = assign(S.keys, id, combo);
  save();
  applyKeys();
  paintMotions();
});
$('keysDlg').addEventListener('close', () => { if (listening) { listening = null; applyKeys(); } });
$('keysBtn').onclick = () => $('keysDlg').showModal();
$('keysClose').onclick = () => $('keysDlg').close();
$('keysReset').onclick = () => { listening = null; S.keys = KEY_DEFAULTS; save(); applyKeys(); };
/** @param {string} id "scene2" menurut urutan, atau "scene:<id>" untuk satu yang pasti */
function runAction(id) {
  const [, kind, n, exact] = /^([a-z]+)(\d*)(?::(.+))?$/.exec(id ?? '') ?? [];
  const from = (list) => (exact ? list.find((x) => x.id === exact) : list[n - 1]);
  if (!kind) return;
  if (kind === 'emotion') { const e = exact ?? avatar?.emotions[n - 1]; if (avatar?.emotions.includes(e)) toggleEmotion(e); }
  else if (kind === 'scene') { const s = from(S.scenes); if (s) applyScene(s); }
  else if (kind === 'motion') { const m = from(motionList()); if (m) playMotion(m.id); }
  else if (kind === 'prop') { const p = from(S.props); if (p) toggleProp(p); }
  else if (kind === 'light') setLight({ vlight: !S.vlight });
  else if (kind === 'cal') { if (tracker.stream) calibrateSoon(); }
  else $({ rec: 'recBtn', photo: 'photoBtn', cam: 'camBtn', vcam: 'vcamBtn' }[kind])?.click();
}
kina.onKey(runAction);

/* ---------- Pemulihan ---------- */

/**
 * Proses grafis bisa terputus di tengah live (driver direset, laptop berganti GPU, memori penuh).
 * Semua yang memakai GPU ikut mati: gambar, pelacak, dan kamera virtual. Memuat ulang halaman adalah
 * cara paling pasti untuk membangun semuanya lagi; kamera dan siaran dilanjutkan otomatis.
 */
let recovering = false;
function rememberLive(why) {
  sessionStorage.setItem('resume', JSON.stringify({
    why, swap: swap.on, guide: guide.on, camera: tracker.wanted, vcam: vcam.on, recording: rec.active, eye: camera.position.toArray(), target: controls.target.toArray(),
  }));
}
async function recover() {
  if (recovering) return;
  recovering = true;
  const now = Date.now();
  const past = JSON.parse(sessionStorage.getItem('recoveries') || '[]').filter((t) => now - t < 60000);
  if (past.length >= 3) {
    toast(tr`Kartu grafis terus terputus. Tutup aplikasi berat lain, lalu buka ulang KiraKina.`, { error: true });
    return;
  }
  sessionStorage.setItem('recoveries', JSON.stringify([...past, now]));
  rememberLive('gpu');
  toast(tr`Kartu grafis terputus. Memulihkan…`, { error: true });
  if (rec.active) { // simpan dulu bagian yang sudah terekam
    rec.recorder.stop();
    for (let i = 0; i < 30 && rec.active; i++) await new Promise((r) => setTimeout(r, 100));
  }
  kina.vcamStop();
  setTimeout(() => kina.reload(), 700);
}
canvas.addEventListener('webglcontextlost', recover);

async function resume() {
  const saved = JSON.parse(sessionStorage.getItem('resume') || 'null');
  sessionStorage.removeItem('resume');
  if (!saved) return;
  if (saved.camera) await startCamera();
  if (saved.vcam) await startVcam();
  for (let i = 0; i < 100 && !avatar; i++) await new Promise((r) => setTimeout(r, 100));
  camera.position.fromArray(saved.eye);
  controls.target.fromArray(saved.target);
  if (saved.swap) await setSwap(true);
  if (saved.guide) guide.open(); // panduan terputus di tengah jalan: mulai lagi
  if (saved.why === 'gpu') toast(saved.recording ? tr`Dipulihkan. Rekaman tadi sudah disimpan; klik Rekam untuk melanjutkan.` : tr`Kartu grafis sempat terputus dan sudah dipulihkan.`);
}

/** Pelacak yang tidak menjawab dimulai ulang tanpa mengganggu gambar. */
function watchTracker(now) {
  if (!tracker.live || !tracker.busy || now - tracker.sentAt < 6000) return;
  console.warn('Pelacak tidak menjawab, dimulai ulang');
  tracker.worker.terminate();
  Object.assign(tracker, { worker: null, ready: false, busy: false, live: false });
  startWorker();
  sendConfig();
}

/* ---------- Loop utama ---------- */

const timer = new THREE.Timer();
let frames = 0;
let statAt = performance.now();
let lastRaf = 0;
function loop() {
  timer.update();
  pumpTracking();
  const dt = Math.min(timer.getDelta(), 0.05);
  if (avatar) animate(dt, timer.getElapsed());
  followLight(dt);
  castShadows(swap.on && S.swapShadow);
  updateLights(dt);
  if (swap.on) placeSwap(dt); else controls.update();
  camera.updateMatrixWorld();
  lights.aim(camera);
  renderer.render(scene, camera);
  if (wantPhoto) { wantPhoto = false; takePhoto(); }
  const now = performance.now();
  if (vcam.on) pushVcam(now).catch((e) => { stopVcam(); toast(tr`Kamera virtual berhenti: ${clean(e)}`, { error: true }); });
  if (rec.active && now - rec.last >= 1000 / Number(S.fps) - 2) {
    rec.last = Math.max(rec.last + 1000 / Number(S.fps), now - 1000 / Number(S.fps));
    rec.track.requestFrame();
  }
  if (motion.player.id !== motionShown) paintMotions();
  frames++;
  if (now - statAt >= 1000) {
    const s = (now - statAt) / 1000;
    const parts = [tr`Render ${Math.round(frames / s)} fps`];
    if (tracker.stream) parts.push(tr`pelacakan ${Math.round(tracker.frames / s)} fps`);
    if (vcam.on) parts.push(tr`kamera virtual ${Math.round(vcam.sent / s)} fps`);
    stats.render = frames / s; stats.track = tracker.frames / s; stats.vcam = vcam.sent / s;
    $('stats').textContent = parts.join(', ');
    describeTracking();
    watchTracker(now);
    frames = tracker.frames = vcam.sent = 0;
    statAt = now;
    if (rec.active) setLabel('recBtn', tr`Berhenti ${clock(now - rec.started)}`);
  }
}
renderer.setAnimationLoop(() => { lastRaf = performance.now(); loop(); });
// Saat jendela diminimalkan atau tertutup, Chromium menahan requestAnimationFrame.
// Timer ini mengambil alih supaya live dan rekaman tetap jalan.
// Cukup secepat keluaran, agar GPU tersisa untuk pelacakan.
let lastBackground = 0;
setInterval(() => {
  const now = performance.now();
  const gap = 1000 / Number(S.fps);
  if (now - lastRaf < 60 || now - lastBackground < gap - 3) return;
  lastBackground = Math.max(lastBackground + gap, now - gap);
  loop();
}, 5);
const stats = {};

/* ---------- Hubungkan UI ---------- */

const bind = (id, after) => {
  const el = $(id);
  const prop = el.type === 'checkbox' ? 'checked' : 'value';
  if (el.options?.length || el.tagName !== 'SELECT') el[prop] = S[id];
  if (el.type === 'range') syncRange(el);
  el.addEventListener(el.type === 'range' || el.type === 'color' ? 'input' : 'change', () => {
    S[id] = el.type === 'range' ? Number(el.value) : el[prop];
    if (el.type === 'range') syncRange(el);
    save();
    after?.();
  });
};
bind('camera', () => tracker.stream && startCamera());
bind('mirror', updatePip);
bind('pose', sendConfig);
bind('legs');
bind('solid');
bind('move');
for (const id of ['pip-on', 'faceZoom']) bind(id, () => { updatePip(); sendConfig(); });
bind('pipSize', updatePip);
const updateGrid = () => $('gridLines').classList.toggle('on', S.grid);
bind('grid', updateGrid);
updateGrid();
bind('hairTouch');
bind('hairSoft');
bind('clothSway');
bind('clothSoft');
bind('idlePose');
bind('swapSize');
bind('swapY');
bind('swapLight');
bind('swapShadow');
bind('swapStrict', () => { if (swap.on) { swap.plate.reset(); paintSwap(); if (S.swapStrict) captureBackground(); } });
bind('motionLoop');
bind('motionHead');
bind('gestures', paintGestures);
$('lang').append(...LANGS.map(([id, name]) => new Option(name, id)));
$('lang').value = LANG;
$('lang').onchange = (e) => {
  if (rec.active) { e.target.value = LANG; return toast(tr`Hentikan rekaman dulu sebelum mengganti bahasa.`, { error: true }); }
  S.lang = e.target.value;
  localStorage.setItem('settings', JSON.stringify(S));
  rememberLive('lang');
  kina.vcamStop();
  kina.reload();
};
bind('bgCamera', applyBackground);
bind('bgMirror', applyBackground);
bind('globalKeys', applyKeys);
bind('poseModel', sendConfig);
bind('breath');
bind('breathRate');
bind('breathDepth');
for (const id of ['steady', 'smoothing', 'headGain', 'mouthGain', 'blinkGain', 'browGain', 'smileGain', 'fingerGain', 'linkBlink', 'autoSmile']) bind(id);
bind('mouthSource', applyMouthSource);
bind('mic', () => { if (!rec.active) { audio.close(); applyMouthSource(); } });
bind('bg', () => { applyBackground(); updateOutputUi(); if (S.bg === 'image' && !S.bgImage && !S.bgFiles.length) $('bgImageBtn').click(); });
bind('bgColor', applyBackground);
bind('light');
bind('lightAngle');
const byHand = () => { S.vlPreset = $('vlPreset').value = 'custom'; save(); applyLightSource(); };
bind('vlight', applyLightSource);
bind('vlPreset', () => setLight(PRESETS[S.vlPreset] ?? {}));
for (const id of ['vlLeft', 'vlRight', 'vlBack', 'vlLeftColor', 'vlRightColor', 'vlBackColor', 'vlBase', 'vlEffect']) bind(id, byHand);
bind('vlSpeed');
bind('vlBg');
bind('resolution', () => { applyResolution(); shoot('half'); });
bind('fps');
bind('hands', sendConfig);

for (const b of document.querySelectorAll('[data-act=open]')) {
  b.onclick = async () => { try { await loadModel(await kina.openModel(tr`Karakter 3D`)); } catch (e) { toast(clean(e), { error: true }); } };
}
$('recent').onchange = (e) => openPath(e.target.value);
$('shots').onclick = (e) => e.target.dataset.shot && shoot(e.target.dataset.shot);
$('bgImageBtn').onclick = async () => {
  const f = await kina.openBackdrop(tr`Gambar atau video`);
  if (f) useBackdrop(f.path);
};
$('camBtn').onclick = () => (tracker.stream ? stopCamera() : startCamera());
$('calBtn').onclick = calibrateSoon;
$('vcamBtn').onclick = () => (vcam.on ? stopVcam() : startVcam());
$('recBtn').onclick = () => (rec.active ? rec.recorder.stop() : startRecording());
$('photoBtn').onclick = () => { wantPhoto = true; };
$('vroidClose').onclick = () => $('vroidDlg').close();
$('pickClose').onclick = () => $('pickDlg').close();

addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || e.target.matches?.('select, input:not([type=checkbox])')) return;
  if (e.key.toLowerCase() === 'c' && tracker.stream) calibrateSoon();
  if (e.key.toLowerCase() === 'l') setLight({ vlight: !S.vlight });
  if (e.key.toLowerCase() === 'g') $('grid').click();
  const n = Number(e.key);
  if (avatar && n >= 1 && n <= avatar.emotions.length) toggleEmotion(avatar.emotions[n - 1]);
});
addEventListener('dragover', (e) => { e.preventDefault(); $('stage').classList.add('drop'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('stage').classList.remove('drop'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('stage').classList.remove('drop');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  const path = kina.pathForFile(f);
  if ([...IMAGES, ...VIDEOS].includes(extOf(path))) useBackdrop(path); else if (extOf(path) === 'vrma') addMotion(path); else openPath(path);
});
navigator.mediaDevices.addEventListener('devicechange', listDevices);

applyResolution();
paintMotions();
paintProps();
paintGestures();
$('tab-tracking').addEventListener('click', paintGestures); // daftar gerakan, adegan, dan properti bisa sudah berubah
paintScenes();
applyKeys();
updateOutputUi();
fillRecent();
listDevices();
applyLightSource(); // termasuk sumber suara
if (S.recent[0]) openPath(S.recent[0].path);
resume();

// Untuk pengujian otomatis dan diagnosa lewat F12.
window.kinaDebug = {
  S, scene, camera, renderer, controls, stats, tracker, motion, vcam, rec, openPath, shoot, onTracking, calibrate, startCamera, stopCamera, startVcam, stopVcam,
  emotionLevel, swap, setSwap, playMotion, addMotion, addProp, props, applyProps, guide, runAction, startRecording, applyBackground, backdrop, useBackdrop, applyScene, kina, applyResolution, lights, setLight, PRESETS, ui, get avatar() { return avatar; },
};
