import { faceNormals, lightFrom } from './light-estimate.js';
import { FaceLandmarker, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { StableCrop, faceTarget, handTarget, pixelsPerMeter } from './crops.js';
import { faceShare, median, skinShare } from './skin.js';

const BASE = new URL('./', self.location.href).href; // app://kina/ di desktop, alamat situs di web
const fileset = {
  wasmLoaderPath: `${BASE}wasm/vision_wasm_internal.js`,
  wasmBinaryPath: `${BASE}wasm/vision_wasm_internal.wasm`,
};

const tasks = { face: null, pose: null, hands: null };
const delegates = {};
let config = { pose: false, hands: false, poseModel: 'lite', zoom: false, mask: false };
let loadedPose = null;
let lastTs = 0;

/** Coba GPU dulu, lalu CPU bila driver tidak mendukung. */
async function create(Task, name, options) {
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const t = await Task.createFromOptions(fileset, {
        ...options,
        runningMode: 'VIDEO',
        baseOptions: { modelAssetPath: `${BASE}models/${name}.task`, delegate },
      });
      return [t, delegate];
    } catch (e) {
      if (delegate === 'CPU') throw e;
    }
  }
}

async function configure(next) {
  config = { ...config, ...next };
  if (!tasks.face) {
    [tasks.face, delegates.face] = await create(FaceLandmarker, 'face_landmarker', {
      numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    });
  }
  const want = `${config.poseModel}:${config.mask}`;
  if (config.pose && loadedPose !== want) {
    tasks.pose?.close();
    tasks.pose = null;
    [tasks.pose, delegates.pose] = await create(PoseLandmarker, `pose_landmarker_${config.poseModel}`, { numPoses: 1, outputSegmentationMasks: config.mask });
    loadedPose = want;
  }
  if (config.hands && !tasks.hands) {
    [tasks.hands, delegates.hands] = await create(HandLandmarker, 'hand_landmarker', {
      numHands: 2, minHandDetectionConfidence: 0.4, minTrackingConfidence: 0.4,
    });
  }
  postMessage({ type: 'ready', delegates: { ...delegates }, mesh: FaceLandmarker.FACE_LANDMARKS_TESSELATION.flatMap((e) => [e.start, e.end]) });
}

const xyz = (l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility });

/* Dari jauh, wajah dan tangan terlalu kecil di gambar utuh. Potongan yang diperbesar
   di sekitar kepala dan pergelangan membuat keduanya tetap terbaca saat seluruh badan terlihat. */
const TILE = 320;
const faceCanvas = new OffscreenCanvas(TILE, TILE);
const handCanvas = new OffscreenCanvas(TILE * 2, TILE);
const faceG = faceCanvas.getContext('2d', { alpha: false });
const handG = handCanvas.getContext('2d', { alpha: false });
const crops = { face: new StableCrop(0.12), left: new StableCrop(0.16), right: new StableCrop(0.16) };
let faceCropped = false;

function drawCrop(g, bitmap, crop, x) {
  g.save();
  g.beginPath();
  g.rect(x, 0, TILE, TILE);
  g.clip();
  g.fillStyle = '#000';
  g.fillRect(x, 0, TILE, TILE);
  const k = TILE / crop.size;
  g.drawImage(bitmap, x - crop.x * k, -crop.y * k, bitmap.width * k, bitmap.height * k);
  g.restore();
}

/** Wajah dari dekat untuk pratinjau, diambil dari frame yang sama dengan titiknya supaya garisnya pas. */
const NEAR = 360;
const nearG = new OffscreenCanvas(NEAR, NEAR).getContext('2d', { alpha: false });
let nearBox = null;
function closeUp(bitmap, points) {
  const { width: W, height: H } = bitmap;
  const [xs, ys] = [0, 1].map((k) => points.map((p) => p[k] * [W, H][k]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const goal = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) * 1.25 };
  const jump = !nearBox || Math.hypot(goal.cx - nearBox.cx, goal.cy - nearBox.cy) > goal.size * 0.5;
  for (const k in goal) goal[k] = jump ? goal[k] : nearBox[k] + (goal[k] - nearBox[k]) * 0.25;
  nearBox = goal;
  const k = NEAR / goal.size;
  const [x, y] = [goal.cx - goal.size / 2, goal.cy - goal.size / 2];
  nearG.fillStyle = '#000';
  nearG.fillRect(0, 0, NEAR, NEAR);
  nearG.drawImage(bitmap, -x * k, -y * k, W * k, H * k);
  return { image: nearG.canvas.transferToImageBitmap(), x: x / W, y: y / H, w: goal.size / W, h: goal.size / H };
}

const FACE_METRICS = (() => {
  const d = (p, a, b) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y, p[a].z - p[b].z);
  return (points, aspect) => {
    const p = points.map((q) => ({ x: q.x * aspect, y: q.y, z: q.z * aspect }));
    const width = d(p, 234, 454);
    return {
      // Kiri/kanan menurut orangnya, sama dengan penamaan ARKit.
      eyeLeft: (d(p, 386, 374) + d(p, 385, 380) + d(p, 387, 373)) / (3 * d(p, 362, 263)),
      eyeRight: (d(p, 159, 145) + d(p, 158, 153) + d(p, 160, 144)) / (3 * d(p, 33, 133)),
      mouthOpen: d(p, 13, 14) / width,
      mouthWidth: d(p, 61, 291) / width,
      browLeft: d(p, 334, 386) / width,
      browRight: d(p, 105, 159) / width,
    };
  };
})();

function detectFace(bitmap, t, pose) {
  const { width: W, height: H } = bitmap;
  const target = pose && faceTarget(pose.image, W, H);
  // Potong hanya bila kepala kecil; histeresis mencegah bolak-balik.
  faceCropped = Boolean(target) && target.size < H * (faceCropped ? 0.75 : 0.6);
  let source = bitmap;
  let c0 = null;
  let map = (p) => [p.x, p.y];
  if (faceCropped) {
    const c = c0 = crops.face.update(target);
    drawCrop(faceG, bitmap, c, 0);
    source = faceCanvas;
    map = (p) => [(c.x + p.x * c.size) / W, (c.y + p.y * c.size) / H];
  }
  const f = tasks.face.detectForVideo(source, t);
  if (!f.faceLandmarks.length) return null;
  const points = f.faceLandmarks[0];
  const shapes = {};
  for (const c of f.faceBlendshapes[0]?.categories ?? []) shapes[c.categoryName] = c.score;
  const all = points.map(map);
  return {
    light: config.mask ? faceLight(bitmap, t, points, all, faceCropped ? c0.size : W) : null,
    shapes,
    near: config.zoom ? closeUp(bitmap, all) : null,
    cropped: faceCropped,
    metrics: FACE_METRICS(points, faceCropped ? 1 : W / H),
    matrix: Array.from(f.facialTransformationMatrixes[0].data),
    points: all,
  };
}

/* Terang kulit wajah dibaca beberapa kali per detik saja, dari salinan kecil. */
const LIT = 64;
const litG = new OffscreenCanvas(LIT, LIT).getContext('2d', { willReadFrequently: true });
let litAt = -Infinity;
function faceLight(bitmap, t, raw, all, zScale) {
  if (t - litAt < 250) return null;
  litAt = t;
  const { width: W, height: H } = bitmap;
  const points = all.map(([x, y], i) => [x * W, y * H, raw[i].z * zScale]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  if (!(w > 24 && h > 24)) return null;
  litG.clearRect(0, 0, LIT, LIT);
  litG.drawImage(bitmap, x0, y0, w, h, 0, 0, LIT, LIT);
  const data = litG.getImageData(0, 0, LIT, LIT).data;
  const lum = points.map(([x, y]) => {
    const i = (Math.min(LIT - 1, Math.floor(((y - y0) / h) * LIT)) * LIT + Math.min(LIT - 1, Math.floor(((x - x0) / w) * LIT))) * 4;
    return (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
  });
  return lightFrom(faceNormals(points), lum);
}

/** Kedua tangan digambar berdampingan: petak kiri = pergelangan kiri, petak kanan = pergelangan kanan. */
function detectHands(bitmap, t, pose) {
  const { width: W, height: H } = bitmap;
  const ppm = pixelsPerMeter(pose, W, H);
  const active = {};
  for (const [side, slot] of [['left', 0], ['right', 1]]) {
    const target = handTarget(side, pose, W, H, ppm);
    if (target) {
      active[side] = crops[side].update(target);
      active[side].wrist = target.wrist;
      drawCrop(handG, bitmap, active[side], slot * TILE);
    } else {
      crops[side].reset();
      handG.fillStyle = '#000';
      handG.fillRect(slot * TILE, 0, TILE, TILE);
    }
  }
  const out = {};
  if (!active.left && !active.right) return out;
  const h = tasks.hands.detectForVideo(handCanvas, t);
  const best = {};
  h.landmarks.forEach((lm, i) => {
    const side = (lm[0].x + lm[9].x) / 2 < 0.5 ? 'left' : 'right';
    const c = active[side];
    if (!c) return;
    const image = lm.map((p) => ({
      x: (c.x + (p.x * 2 - (side === 'left' ? 0 : 1)) * c.size) / W,
      y: (c.y + p.y * c.size) / H,
    }));
    // Tangan seberang bisa ikut masuk petak; pilih yang pangkalnya di pergelangan ini.
    const off = Math.hypot(image[0].x * W - c.wrist.x, image[0].y * H - c.wrist.y) / c.size;
    if (off > 0.35 || off >= (best[side] ?? Infinity)) return;
    best[side] = off;
    out[side] = { image, world: h.worldLandmarks[i].map(xyz), score: h.handedness[i]?.[0]?.score ?? 0, label: h.handedness[i]?.[0]?.categoryName };
  });
  return out;
}

/* Contoh warna digambar ke satu kanvas kecil lalu dibaca sekali, beberapa kali per detik saja:
   membaca balik dari GPU membuat pelacakan menunggu. */
const PATCH = 14;
const SKIN_EVERY = 180; // ms
const skinG = new OffscreenCanvas(PATCH * 4, PATCH).getContext('2d', { alpha: false, willReadFrequently: false });
const skin = { at: -Infinity, face: null, shirt: null, share: null };

/** Petunjuk warna: kulit atau rambut di tempat wajah, dan kulit di tempat telapak ditebak berada, untuk pergelangan yang jatuh di area badan. */
function detectSkin(bitmap, t, pose, face, hands) {
  const { width: W, height: H } = bitmap;
  const im = pose.image;
  const x = [im[11].x, im[12].x].sort((a, b) => a - b);
  const sides = Object.entries({ left: 15, right: 16 }).filter(([side, i]) => !hands[side]
    && im[i].x > x[0] && im[i].x < x[1] && im[i].y > Math.min(im[11].y, im[12].y) && im[i].y < 1);
  // Tanpa wajah, periksa apakah yang ada di tempatnya masih kulit atau sudah rambut. Selagi wajah terlihat, pelajari warnanya.
  if ((!sides.length && face && skin.share !== null && t - skin.at < 1000) || t - skin.at < SKIN_EVERY) return {};
  skin.at = t;

  const ppm = pixelsPerMeter(pose, W, H);
  const mix = (a, b, k) => [(im[a].x + (im[b].x - im[a].x) * k) * W, (im[a].y + (im[b].y - im[a].y) * k) * H];
  const [s, h] = [mix(11, 12, 0.5), mix(23, 24, 0.5)];
  const spots = [
    [...mix(0, 9, 0.2), ppm * 0.07], // hidung: selalu kulit, tidak tertutup rambut
    [s[0] + (h[0] - s[0]) * 0.35, s[1] + (h[1] - s[1]) * 0.35, ppm * 0.14],
    // Telapak berada sedikit di luar pergelangan, searah lengan bawah; lengannya sendiri jangan ikut terhitung.
    ...sides.map(([, i]) => [...mix(i - 2, i, 1.3), ppm * 0.09]),
  ];
  spots.forEach(([cx, cy, size], n) => {
    skinG.save();
    skinG.beginPath();
    skinG.rect(n * PATCH, 0, PATCH, PATCH);
    skinG.clip();
    skinG.fillStyle = '#000';
    skinG.fillRect(n * PATCH, 0, PATCH, PATCH);
    skinG.drawImage(bitmap, cx - size / 2, cy - size / 2, size, size, n * PATCH, 0, PATCH, PATCH);
    skinG.restore();
  });
  const all = skinG.getImageData(0, 0, PATCH * spots.length, PATCH).data;
  const patch = (n) => {
    const out = new Uint8ClampedArray(PATCH * PATCH * 4);
    for (let y = 0; y < PATCH; y++) out.set(all.subarray((y * spots.length + n) * PATCH * 4, (y * spots.length + n + 1) * PATCH * 4), y * PATCH * 4);
    return out;
  };
  const learn = (old, now) => (old ? old.map((v, k) => v + (now[k] - v) * 0.3) : now);
  if (face) {
    skin.face = learn(skin.face, median(patch(0)));
    const share = faceShare(patch(0), skin.face);
    skin.share = skin.share === null ? share : skin.share + (share - skin.share) * 0.3;
  }
  const head = Math.min(im[0].visibility ?? 1, im[7].visibility ?? 1, im[8].visibility ?? 1) > 0.3;
  const back = !face && head && skin.share > 0.5 ? Math.min(1, Math.max(0, (0.5 - faceShare(patch(0), skin.face) / skin.share) / 0.35)) : null;
  skin.shirt = learn(skin.shirt, median(patch(1)));
  return { back, skin: Object.fromEntries(sides.map(([side], n) => [side, skin.face ? skinShare(patch(n + 2), skin.face, skin.shirt) : null])) };
}

/** Siluet orang, diperkecil. Ambangnya rendah: lebih baik latar ikut terhapus daripada orangnya tersisa. */
function shrink(mask) {
  const src = mask.getAsFloat32Array();
  const width = Math.min(256, mask.width);
  const height = Math.round((mask.height * width) / mask.width);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * mask.height) / height) * mask.width;
    for (let x = 0; x < width; x++) data[y * width + x] = src[row + Math.floor(((x + 0.5) * mask.width) / width)] > 0.15 ? 255 : 0;
  }
  return { data, width, height };
}

function detect(bitmap, ts) {
  const t = Math.max(lastTs + 1, Math.round(ts));
  lastTs = t;
  const started = performance.now();
  const out = { type: 'result', aspect: bitmap.width / bitmap.height, face: null, pose: null, hands: {} };
  if (config.pose && tasks.pose) {
    const p = tasks.pose.detectForVideo(bitmap, t);
    if (p.landmarks.length) out.pose = { image: p.landmarks[0].map(xyz), world: p.worldLandmarks[0].map(xyz) };
    if (out.pose && config.mask && p.segmentationMasks?.[0]) out.mask = shrink(p.segmentationMasks[0]);
    p.close?.();
  }
  const posed = performance.now();
  out.face = detectFace(bitmap, t, out.pose);
  const faced = performance.now();
  if (config.hands && tasks.hands && out.pose) out.hands = detectHands(bitmap, t, out.pose);
  const handed = performance.now();
  if (out.pose && config.hands) Object.assign(out, detectSkin(bitmap, t, out.pose, out.face, out.hands));
  out.ms = performance.now() - started;
  out.stages = { pose: posed - started, face: faced - posed, hands: handed - faced, skin: started + out.ms - handed };
  return out;
}

// Satu antrean, supaya pergantian model tidak bertabrakan dengan deteksi.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'config') await configure(data.config);
      else if (data.type === 'frame') {
        try {
          const out = tasks.face ? detect(data.bitmap, data.ts) : { type: 'skip' };
          const give = out.face?.near ? [out.face.near.image] : [];
          if (out.mask) { out.frame = data.bitmap; give.push(out.mask.data.buffer, data.bitmap); } // latar dibuat dari frame yang sama
          postMessage(out, give);
        } finally {
          data.bitmap.close();
        }
      }
    } catch (e) {
      postMessage({ type: 'error', during: data.type, message: String(e?.message ?? e) });
    }
  });
};
