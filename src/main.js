import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { AvatarLoader } from './avatar.js';
import { MAIN_BONES } from './bone-map.js';
import { mirrorShapes, solveFace } from './face-map.js';
import { Breather, applyBreath } from './breath.js';
import { Facing, shoulderYaw } from './facing.js';
import { EyeTracker } from './eyes.js';
import { LandmarkFilter, QuatFilter, RecordFilter, settle } from './filters.js';
import { Nv12Reader } from './nv12.js';
import { PoseSolver, locateBody, mirrorPoints, mirrorPose, mirrorQuat, swapPose, torsoPitch } from './pose-solver.js';

const $ = (id) => document.getElementById(id);
const kina = window.kina;

/* ---------- Pengaturan ---------- */

const DEFAULTS = {
  camera: '', mirror: true, pose: true, hands: true, legs: true, move: true, solid: true, 'pip-on': true, poseModel: 'full',
  smoothing: 0.45, steady: 0.5, breath: true, breathRate: 14, breathDepth: 1, headGain: 1, mouthSource: 'camera', mic: '', mouthGain: 1, blinkGain: 1, browGain: 1, smileGain: 1, fingerGain: 1, linkBlink: false,
  autoSmile: false, bg: 'color', bgColor: '#3b4a5c', light: 1, lightAngle: 25, resolution: '1280x720', fps: '30',
  bgImage: '', recent: [], boneMaps: {}, vroidLinks: {}, calibration: null, version: 2,
};
const load = () => {
  try {
    const old = JSON.parse(localStorage.getItem('settings') || '{}');
    // Versi 1 belum punya pelacakan seluruh tubuh, dan kalibrasinya belum menyimpan wajah santai.
    if ((old.version ?? 1) < 2) for (const k of ['hands', 'legs', 'poseModel', 'calibration']) delete old[k];
    return { ...DEFAULTS, ...old, version: 2 };
  } catch { return { ...DEFAULTS }; }
};
const S = load();
let saveTimer = 0;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem('settings', JSON.stringify(S)), 200);
};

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
const clean = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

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
const key = new THREE.DirectionalLight(0xffffff, 2);
const fill = new THREE.HemisphereLight(0xffffff, 0x9aa2b5, 1);
scene.add(key, key.target, fill);

const loader = new AvatarLoader(renderer);
let avatar = null;
let current = null;
let bgTexture = null;
let out = { w: 1280, h: 720 };

function applyLight() {
  const a = THREE.MathUtils.degToRad(S.lightAngle);
  key.position.set(Math.sin(a) * 3, 2.6, Math.cos(a) * 3);
  key.target.position.set(0, 1.2, 0);
  key.intensity = 2 * S.light;
  fill.intensity = 1.1 * S.light;
}

function applyBackground() {
  $('bgColorRow').hidden = S.bg !== 'color';
  $('bgImageBtn').hidden = S.bg !== 'image';
  scene.background = S.bg === 'color' ? new THREE.Color(S.bgColor)
    : S.bg === 'green' ? new THREE.Color('#00ff00')
      : S.bg === 'image' ? bgTexture : null;
  if (!bgTexture) return;
  const img = bgTexture.image;
  const r = (out.w / out.h) / (img.width / img.height); // isi penuh tanpa gepeng
  bgTexture.repeat.set(Math.min(1, r), Math.min(1, 1 / r));
  bgTexture.offset.set((1 - bgTexture.repeat.x) / 2, (1 - bgTexture.repeat.y) / 2);
  bgTexture.updateMatrix();
}

async function setBackgroundImage(path, url) {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  bgTexture?.dispose();
  bgTexture = tex;
  S.bgImage = path;
  save();
  applyBackground();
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
  const box = new THREE.Box3().setFromObject(avatar.root);
  const head = avatar.worldOf('head') ?? new THREE.Vector3(0, box.max.y * 0.87, 0);
  const hips = avatar.worldOf('hips') ?? new THREE.Vector3(0, box.max.y * 0.53, 0);
  const top = Math.max(box.max.y, head.y + 0.1);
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
async function loadModel(info) {
  if (!info) return;
  if (info.choices) return showChoices(info);
  if (info.ext === 'vroid') return showVroid(info);
  const seq = ++loadSeq;
  $('loading').hidden = false;
  $('welcome').hidden = true;
  try {
    const next = await loader.load(info.url, info.ext, S.boneMaps[info.path], info);
    if (seq !== loadSeq) { next.dispose(); return; } // pengguna sudah memilih karakter lain
    if (avatar) { scene.remove(avatar.root); avatar.dispose(); }
    const sameFile = current?.path === info.path;
    avatar = next;
    current = info;
    scene.add(avatar.root);
    motion.reset();
    if (!sameFile) shoot('half');
    avatar.resetPhysics();
    describeModel();
    S.recent = [{ path: info.path, name: info.name }, ...S.recent.filter((r) => r.path !== info.path)].slice(0, 8);
    save();
    fillRecent();
  } catch (e) {
    if (seq !== loadSeq) return;
    console.error(e);
    $('welcome').hidden = Boolean(avatar);
    toast(`Karakter tidak bisa dimuat: ${explain(e)}`, { error: true });
  } finally {
    if (seq === loadSeq) $('loading').hidden = true;
  }
}

function describeModel() {
  const mouth = avatar.detailCount === 52 ? 'ekspresi lengkap (ARKit)' : avatar.detailCount ? 'mulut, kedip, alis, dan kelopak rinci' : avatar.kind.startsWith('VRM') || avatar.hasMouth ? 'mulut dan kedip'
    : avatar.map?.jaw ? 'rahang' : 'tanpa ekspresi wajah';
  $('modelInfo').textContent = `${avatar.title || current.name} (${avatar.kind}). ${avatar.bones.size} tulang, ${mouth}.`;
  $('bonesBtn').hidden = !avatar.boneNames;
  if (avatar.boneNames && !['head', 'leftUpperArm', 'rightUpperArm'].every((b) => avatar.bones.has(b))) {
    toast(avatar.nodeNames.length ? 'Sebagian tulang tidak dikenali.' : 'Model ini tidak punya tulang, jadi tidak bisa digerakkan.', {
      error: true, action: avatar.nodeNames.length ? { label: 'Atur peta tulang', run: openBones } : null,
    });
  }
  else if (avatar.missingTextures) toast(`Tekstur untuk ${avatar.missingTextures} bagian tidak ditemukan. Taruh gambarnya di folder yang sama dengan berkas FBX, atau di folder "textures".`, { error: true });
  const box = $('emotions');
  box.replaceChildren(...avatar.emotions.map((e, i) => {
    const b = document.createElement('button');
    b.textContent = `${EMOTION_LABEL[e]} (${i + 1})`;
    b.dataset.emotion = e;
    b.onclick = () => toggleEmotion(e);
    return b;
  }));
  toggleEmotion(null);
}

const EMOTION_LABEL = { happy: 'Senang', angry: 'Marah', sad: 'Sedih', relaxed: 'Santai', surprised: 'Kaget' };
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
  if (v) return `versi FBX-nya terlalu lama (${v[1]}). Simpan ulang sebagai FBX 2014 atau lebih baru, misalnya lewat Blender.`;
  if (/Unknown format|Cannot find the version number/i.test(m)) return 'berkas FBX rusak atau bukan FBX.';
  if (/Failed to (load|fetch)|404/i.test(m)) return 'ada berkas pendukung (.bin atau tekstur) yang tidak ditemukan di sebelahnya.';
  return m;
}

function showChoices(info) {
  const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
  $('pickName').textContent = info.archive;
  $('pickList').replaceChildren(...info.choices.map((c) => option(c.member.split('/').pop(), `${c.member} · ${size(c.size)}`, () => { $('pickDlg').close(); openPath(c.path); })));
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

async function openPath(path) {
  const linked = /\.vroid$/i.test(path) && S.vroidLinks[path];
  if (linked) {
    const info = await kina.registerModel(linked).catch(() => null);
    if (info) {
      await loadModel(info);
      toast(`Memakai ${info.name}, hasil ekspor proyek ini.`, { action: { label: 'Ganti VRM', run: () => { delete S.vroidLinks[path]; save(); openPath(path); } } });
      return;
    }
  }
  if (/\.(zip|rar|7z)(\||$)/i.test(path)) { $('loading').hidden = false; $('welcome').hidden = true; }
  try { await loadModel(await kina.registerModel(path)); } catch (e) {
    $('loading').hidden = true;
    $('welcome').hidden = Boolean(avatar);
    S.recent = S.recent.filter((r) => r.path !== path);
    save();
    fillRecent();
    const missing = /ENOENT/.test(String(e));
    toast(missing ? 'Berkas karakter sudah tidak ada di tempatnya.' : clean(e), { error: true });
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
  const day = (t) => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  $('vroidFound').hidden = !info.exports.length;
  $('vroidList').replaceChildren(...info.exports.map((x) => option(x.title || x.name, `${x.name} · ${x.folder} · ${day(x.at)}`, () => {
    linkVroid(x.path);
    $('vroidDlg').close();
    openPath(x.path);
  })));
  $('vroidOpen').onclick = async () => {
    const err = await kina.openVroid(info.file);
    if (err) toast('VRoid Studio tidak bisa dibuka. Buka berkasnya secara manual.', { error: true });
  };
  $('vroidDlg').showModal();
}
kina.onVroidExport((m) => {
  if (!vroidProject) return; // pengguna sudah memilih VRM lain
  linkVroid(m.path);
  $('vroidDlg').close();
  toast('Ekspor VRM ditemukan.');
  loadModel(m);
});

const BONE_LABEL = {
  hips: 'Pinggul', spine: 'Tulang belakang', chest: 'Dada', upperChest: 'Dada atas', neck: 'Leher', head: 'Kepala', jaw: 'Rahang',
  Eye: 'Mata', Shoulder: 'Bahu', UpperArm: 'Lengan atas', LowerArm: 'Lengan bawah', Hand: 'Tangan', UpperLeg: 'Paha', LowerLeg: 'Betis', Foot: 'Kaki',
};
const boneLabel = (b) => {
  const m = /^(left|right)(.+)$/.exec(b);
  return m ? `${BONE_LABEL[m[2]]} ${m[1] === 'left' ? 'kiri' : 'kanan'}` : BONE_LABEL[b];
};
function openBones() {
  $('bonesList').replaceChildren(...MAIN_BONES.map((b) => {
    const l = document.createElement('label');
    const s = document.createElement('select');
    s.dataset.bone = b;
    s.append(new Option('(kosong)', ''), ...avatar.nodeNames.map((n) => new Option(n, n)));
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
  tuneFilters();
  const faceOn = gateFace(r.face, now);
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
      arms: S.pose, legs: S.legs && S.pose, now: performance.now(),
      neutralPitch: S.calibration?.tilt ?? 0, fingerGain: S.fingerGain, thumbRest: avatar.thumbRest, handsOn: S.hands,
    });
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
    c.slerp(q, k * settle(c.angleTo(q), limit * RAD * calm));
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
  const chase = (axis, k, limit) => {
    const gap = hipsGoal[axis] - motion.hips[axis];
    motion.hips[axis] += gap * k * settle(Math.abs(gap), limit * calm);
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
    const want = emotion === e ? 1 : S.autoSmile && !emotion && e === 'happy' ? goal.smile * 0.8 : 0;
    emotionLevel[e] = mix(emotionLevel[e] ?? 0, want, 1 - Math.exp(-dt * 10));
  }
  avatar.setFace(f, emotionLevel);
  motion.gaze.yaw = mix(motion.gaze.yaw, goal.gaze.yaw, kHead);
  motion.gaze.pitch = mix(motion.gaze.pitch, goal.gaze.pitch, kHead);
  avatar.setGaze(motion.gaze.yaw, motion.gaze.pitch);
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
        if (!tracker.live) { tracker.live = true; $('trackInfo').textContent = tracker.cpu ? 'Pelacakan aktif di CPU, mungkin lebih lambat.' : 'Pelacakan aktif.'; }
        onTracking(data);
      }
    } else if (data.type === 'ready') {
      tracker.ready = true;
      tracker.cpu = Object.values(data.delegates).includes('CPU');
    } else if (data.type === 'skip') tracker.busy = false;
    else if (data.type === 'error') {
      if (data.during === 'frame') tracker.busy = false;
      console.error(data.message);
      $('trackInfo').textContent = 'Pelacakan bermasalah.';
      toast(`Pelacakan gagal: ${data.message}`, { error: true });
    }
  };
  w.onerror = (e) => toast(`Pelacakan gagal dimuat: ${e.message}`, { error: true });
  tracker.worker = w;
}
const sendConfig = () => tracker.worker?.postMessage({
  type: 'config', config: { pose: S.pose, hands: S.hands && S.pose, poseModel: S.poseModel },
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
    if (!list.length) sel.append(new Option(`${name} tidak ditemukan`, ''));
    if (list.some((d) => d.deviceId === S[sel.id])) sel.value = S[sel.id];
  };
  fill($('camera'), 'videoinput', 'Kamera');
  fill($('mic'), 'audioinput', 'Mikrofon');
}

async function startCamera() {
  stopCamera();
  $('camBtn').disabled = true;
  try {
    const id = $('camera').value;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    tracker.stream = stream;
    tracker.wanted = true;
    tracker.warmup = 0;
    tracker.bodyBase = null;
    motion.resetTracking();
    stream.getVideoTracks()[0].onended = () => {
      stopCamera();
      tracker.wanted = true; // terputus sendiri, bukan dimatikan pengguna
      toast('Kamera terputus.', { error: true });
    };
    video.srcObject = stream;
    await video.play();
    startWorker();
    tracker.live = false;
    $('trackInfo').textContent = 'Menyiapkan pelacakan…';
    sendConfig();
    $('camBtn').textContent = 'Matikan kamera';
    $('calBtn').disabled = false;
    updatePip();
    await listDevices();
  } catch (e) {
    stopCamera();
    const why = { NotFoundError: 'Kamera tidak ditemukan.', NotReadableError: 'Kamera sedang dipakai aplikasi lain.', NotAllowedError: 'Windows menolak akses kamera. Izinkan di Settings, Privacy & security, Camera.' };
    toast(why[e.name] ?? `Kamera tidak bisa dibuka: ${e.message}`, { error: true });
  } finally { $('camBtn').disabled = false; }
}

function stopCamera() {
  tracker.session++;
  tracker.wanted = false;
  tracker.busy = false;
  tracker.stream?.getTracks().forEach((t) => t.stop());
  tracker.stream = null;
  motion.target = null;
  video.srcObject = null;
  $('camBtn').textContent = 'Nyalakan kamera';
  $('calBtn').disabled = true;
  $('trackInfo').textContent = 'Kamera belum aktif.';
  updatePip();
}

function calibrate(auto = false) {
  const now = performance.now();
  const fresh = (o) => (o && now - o.at < 700 ? o : null);
  const face = fresh(tracker.lastFace);
  const body = fresh(tracker.lastBody);
  if (!face && !body) return toast('Wajah dan badan belum terlihat kamera.', { error: true });
  const { at: _at, ...neutral } = face ?? {};
  S.calibration = {
    q: [0, 0, 0, 1], x: 0, yaw: 0, pitch: 0, ...S.calibration, ...neutral,
    tilt: body && !auto ? body.tilt : S.calibration?.tilt ?? 0,
  };
  if (body && !auto) tracker.bodyBase = body;
  save();
  if (!auto) {
    toast(face && body ? 'Wajah dan posisi berdiri disimpan sebagai netral.'
      : face ? 'Wajah netral disimpan.' : 'Posisi berdiri disimpan. Wajah belum terlihat, jadi netralnya belum berubah.');
  }
}

/** Beri waktu mundur ke posisi berdiri sebelum netral diambil. */
let countdown = 0;
function calibrateSoon() {
  if (countdown) return;
  let left = S.legs && S.pose ? 5 : 0;
  if (!left) return calibrate();
  const tick = () => {
    if (!tracker.stream) { countdown = 0; $('calBtn').textContent = 'Kalibrasi'; return; }
    if (left === 0) { countdown = 0; $('calBtn').textContent = 'Kalibrasi'; calibrate(); return; }
    $('calBtn').textContent = `Kalibrasi dalam ${left}`;
    toast(`Berdiri tegak, wajah santai, lihat kamera. ${left}`);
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
  if (s && motion.target?.face) on.push('wajah');
  if (s?.body) on.push(s.torso ? 'badan' : 'bahu');
  const count = (o, one, two) => { const n = Object.values(o ?? {}).filter(Boolean).length; if (n) on.push(n === 2 ? two : one); };
  if (s) {
    count(s.arms, 'satu lengan', 'dua lengan');
    count(s.hands, 'jari satu tangan', 'jari dua tangan');
    count(s.legs, 'satu kaki', 'dua kaki');
  }
  $('trackInfo').textContent = on.length ? `Terlacak: ${on.join(', ')}.` : 'Belum ada orang yang terlihat kamera.';
}

function updatePip() {
  $('pip').hidden = !(tracker.stream && S['pip-on']);
  $('pip').classList.toggle('mirror', S.mirror);
}

const HAND_LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const BODY_LINES = [[27, 29], [29, 31], [28, 30], [30, 32], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
function drawOverlay(r) {
  if ($('pip').hidden) return;
  const c = $('overlay');
  if (c.width !== video.videoWidth) { c.width = video.videoWidth; c.height = video.videoHeight; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = g.strokeStyle = '#ffb454';
  g.lineWidth = 4;
  for (const [x, y] of r.face?.points ?? []) g.fillRect(x * c.width - 1.5, y * c.height - 1.5, 3, 3);
  for (const [a, b] of r.pose ? BODY_LINES : []) {
    const p = r.pose.image;
    if (Math.min(p[a].visibility, p[b].visibility) < 0.5) continue;
    g.beginPath(); g.moveTo(p[a].x * c.width, p[a].y * c.height); g.lineTo(p[b].x * c.width, p[b].y * c.height); g.stroke();
  }
  g.strokeStyle = '#6fe0c8';
  g.lineWidth = 3;
  for (const h of Object.values(r.hands)) {
    g.beginPath();
    for (const [a, b] of HAND_LINES) {
      g.moveTo(h.image[a].x * c.width, h.image[a].y * c.height);
      g.lineTo(h.image[b].x * c.width, h.image[b].y * c.height);
    }
    g.stroke();
  }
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
  if (S.mouthSource === 'camera') { if (!rec.active) audio.close(); return; }
  try { await audio.open(); listDevices(); } catch {
    S.mouthSource = $('mouthSource').value = 'camera';
    toast('Mikrofon tidak bisa dibuka.', { error: true });
  }
}

/* ---------- Kamera virtual ---------- */

const vcam = { reader: null, on: false, last: 0, sent: 0 };
async function startVcam() {
  $('vcamBtn').disabled = true;
  try {
    if (!(await kina.vcamInstalled())) {
      toast('Driver kamera virtual belum ada. Pasang OBS Studio dari obsproject.com, lalu coba lagi.', { error: true });
      return;
    }
    await kina.vcamStart(out.w, out.h, Number(S.fps));
    vcam.reader = new Nv12Reader(renderer, out.w, out.h);
    vcam.on = true;
    vcam.last = 0;
  } catch (e) {
    toast(/IN_USE/.test(String(e)) ? 'Kamera virtual sedang dipakai OBS. Klik Stop Virtual Camera di OBS dulu.' : `Kamera virtual gagal: ${clean(e)}`, { error: true });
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
  $('vcamBtn').textContent = vcam.on ? 'Hentikan kamera virtual' : 'Mulai kamera virtual';
  $('vcamBtn').classList.toggle('on', vcam.on);
  $('vcamInfo').textContent = vcam.on
    ? 'Pilih "OBS Virtual Camera" sebagai kamera di Zoom, Meet, Discord, TikTok LIVE Studio, atau OBS.'
    : 'Kamera virtual muncul di aplikasi lain dengan nama "OBS Virtual Camera".';
  if (vcam.on && S.bg === 'transparent') $('vcamInfo').textContent += ' Latar transparan dikirim sebagai layar hijau.';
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
        .catch((err) => { toast(`Rekaman gagal ditulis: ${clean(err)}`, { error: true }); if (r.state !== 'inactive') r.stop(); });
    };
    r.onerror = (e) => toast(`Rekaman berhenti: ${e.error?.message ?? 'kesalahan encoder'}`, { error: true });
    r.onstop = async () => {
      await chain;
      stream.getTracks().forEach((t) => t.stop());
      const file = await kina.recStop(id);
      rec.active = false;
      rec.last = file;
      $('recBtn').classList.remove('on');
      $('recBtn').textContent = 'Rekam';
      updateOutputUi();
      applyMouthSource();
      toast('Rekaman disimpan di folder Videos.', { action: { label: 'Tampilkan', run: () => kina.reveal(file) } });
    };
    r.start(1000);
    Object.assign(rec, { active: true, recorder: r, track, last: 0, started: performance.now() });
    $('recBtn').classList.add('on');
    updateOutputUi();
    if (!withMic) toast('Merekam tanpa suara karena mikrofon tidak bisa dibuka.');
  } catch (e) {
    toast(`Rekaman gagal dimulai: ${clean(e)}`, { error: true });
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
      toast('Foto disimpan di folder Pictures.', { action: { label: 'Tampilkan', run: () => kina.reveal(file) } });
    } catch (e) { toast(`Foto gagal disimpan: ${clean(e)}`, { error: true }); }
  }, 'image/png');
}

/* ---------- Pemulihan ---------- */

/**
 * Proses grafis bisa terputus di tengah live (driver direset, laptop berganti GPU, memori penuh).
 * Semua yang memakai GPU ikut mati: gambar, pelacak, dan kamera virtual. Memuat ulang halaman adalah
 * cara paling pasti untuk membangun semuanya lagi; kamera dan siaran dilanjutkan otomatis.
 */
let recovering = false;
async function recover() {
  if (recovering) return;
  recovering = true;
  const now = Date.now();
  const past = JSON.parse(sessionStorage.getItem('recoveries') || '[]').filter((t) => now - t < 60000);
  if (past.length >= 3) {
    toast('Kartu grafis terus terputus. Tutup aplikasi berat lain, lalu buka ulang KiraKina.', { error: true });
    return;
  }
  sessionStorage.setItem('recoveries', JSON.stringify([...past, now]));
  sessionStorage.setItem('resume', JSON.stringify({
    camera: tracker.wanted, vcam: vcam.on, recording: rec.active, eye: camera.position.toArray(), target: controls.target.toArray(),
  }));
  toast('Kartu grafis terputus. Memulihkan…', { error: true });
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
  toast(saved.recording ? 'Dipulihkan. Rekaman tadi sudah disimpan; klik Rekam untuk melanjutkan.' : 'Kartu grafis sempat terputus dan sudah dipulihkan.');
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
  controls.update();
  renderer.render(scene, camera);
  if (wantPhoto) { wantPhoto = false; takePhoto(); }
  const now = performance.now();
  if (vcam.on) pushVcam(now).catch((e) => { stopVcam(); toast(`Kamera virtual berhenti: ${clean(e)}`, { error: true }); });
  if (rec.active && now - rec.last >= 1000 / Number(S.fps) - 2) {
    rec.last = Math.max(rec.last + 1000 / Number(S.fps), now - 1000 / Number(S.fps));
    rec.track.requestFrame();
  }
  frames++;
  if (now - statAt >= 1000) {
    const s = (now - statAt) / 1000;
    const parts = [`Render ${Math.round(frames / s)} fps`];
    if (tracker.stream) parts.push(`pelacakan ${Math.round(tracker.frames / s)} fps`);
    if (vcam.on) parts.push(`kamera virtual ${Math.round(vcam.sent / s)} fps`);
    stats.render = frames / s; stats.track = tracker.frames / s; stats.vcam = vcam.sent / s;
    $('stats').textContent = parts.join(', ');
    describeTracking();
    watchTracker(now);
    frames = tracker.frames = vcam.sent = 0;
    statAt = now;
    if (rec.active) $('recBtn').textContent = `Berhenti ${clock(now - rec.started)}`;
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
  el.addEventListener(el.type === 'range' || el.type === 'color' ? 'input' : 'change', () => {
    S[id] = el.type === 'range' ? Number(el.value) : el[prop];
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
bind('pip-on', updatePip);
bind('poseModel', sendConfig);
const showBreath = () => { $('breathRateText').textContent = `Kecepatan napas: ${S.breathRate} kali per menit`; };
bind('breath');
bind('breathRate', showBreath);
bind('breathDepth');
showBreath();
for (const id of ['steady', 'smoothing', 'headGain', 'mouthGain', 'blinkGain', 'browGain', 'smileGain', 'fingerGain', 'linkBlink', 'autoSmile']) bind(id);
bind('mouthSource', applyMouthSource);
bind('mic', () => { if (!rec.active) { audio.close(); applyMouthSource(); } });
bind('bg', () => { applyBackground(); updateOutputUi(); if (S.bg === 'image' && !bgTexture) $('bgImageBtn').click(); });
bind('bgColor', applyBackground);
bind('light', applyLight);
bind('lightAngle', applyLight);
bind('resolution', () => { applyResolution(); shoot('half'); });
bind('fps');
bind('hands', sendConfig);

for (const b of document.querySelectorAll('[data-act=open]')) {
  b.onclick = async () => { try { await loadModel(await kina.openModel()); } catch (e) { toast(clean(e), { error: true }); } };
}
$('recent').onchange = (e) => openPath(e.target.value);
$('shots').onclick = (e) => e.target.dataset.shot && shoot(e.target.dataset.shot);
$('bgImageBtn').onclick = async () => {
  const f = await kina.openImage();
  if (f) setBackgroundImage(f.path, f.url).catch(() => toast('Gambar tidak bisa dibuka.', { error: true }));
};
$('camBtn').onclick = () => (tracker.stream ? stopCamera() : startCamera());
$('calBtn').onclick = calibrateSoon;
$('vcamBtn').onclick = () => (vcam.on ? stopVcam() : startVcam());
$('recBtn').onclick = () => (rec.active ? rec.recorder.stop() : startRecording());
$('photoBtn').onclick = () => { wantPhoto = true; };
$('vroidClose').onclick = () => $('vroidDlg').close();
$('pickClose').onclick = () => $('pickDlg').close();

addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
  if (e.key.toLowerCase() === 'c' && tracker.stream) calibrateSoon();
  const n = Number(e.key);
  if (avatar && n >= 1 && n <= avatar.emotions.length) toggleEmotion(avatar.emotions[n - 1]);
});
addEventListener('dragover', (e) => { e.preventDefault(); $('stage').classList.add('drop'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('stage').classList.remove('drop'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('stage').classList.remove('drop');
  const f = e.dataTransfer.files[0];
  if (f) openPath(kina.pathForFile(f));
});
navigator.mediaDevices.addEventListener('devicechange', listDevices);

applyResolution();
applyLight();
updateOutputUi();
fillRecent();
listDevices();
applyMouthSource();
if (S.recent[0]) openPath(S.recent[0].path);
resume();

// Untuk pengujian otomatis dan diagnosa lewat F12.
window.kinaDebug = {
  S, scene, camera, controls, stats, tracker, motion, vcam, rec, openPath, shoot, onTracking, calibrate, startCamera, stopCamera, startVcam, stopVcam,
  startRecording, applyBackground, applyResolution, get avatar() { return avatar; },
};
