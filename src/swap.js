/**
 * Mode Swap: latar dibangun dari kamera tanpa orangnya, lalu avatar ditaruh tepat di tempat orang itu.
 * Gambar kamera tidak pernah dipasang langsung ke panggung; yang tampil hanya latar yang sudah dibersihkan.
 */

const SEGMENTS = [[11, 12], [23, 24], [11, 23], [12, 24], [11, 13], [12, 14]];
const mid = (p, a, b) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2, z: ((p[a].z ?? 0) + (p[b].z ?? 0)) / 2 });
const seen = (p) => (p.visibility ?? 1) > 0.5 && p.x > -0.15 && p.x < 1.15 && p.y > -0.15 && p.y < 1.15;

/**
 * Letak dan ukuran orang di gambar kamera.
 * @returns {{u:number, v:number, ppm:number, torso:number, width:number, leg:number|null}|null} u,v titik tengah bahu (0..1);
 *   ppm piksel gambar per meter; torso, width, dan leg dalam meter
 */
export function bodyFit(image, world, W, H) {
  if (!seen(image[11]) || !seen(image[12])) return null;
  let px = 0;
  let m = 0;
  for (const [a, b] of SEGMENTS) {
    // Pinggul di luar bingkai hanya tebakan, jadi tidak ikut mengukur.
    if (!seen(image[a]) || !seen(image[b])) continue;
    px += Math.hypot((image[a].x - image[b].x) * W, (image[a].y - image[b].y) * H);
    m += Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y);
  }
  if (!(m > 0.05)) return null;
  const [s, h] = [mid(world, 11, 12), mid(world, 23, 24)];
  const at = mid(image, 11, 12);
  const bone = (a, b) => Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z);
  const legs = [[23, 25, 27], [24, 26, 28]].filter((l) => l.every((i) => seen(image[i]) && image[i].y < 1)).map(([hip, k, f]) => bone(hip, k) + bone(k, f));
  return {
    u: at.x, v: at.y, ppm: px / m,
    leg: legs.length ? legs.reduce((x, y) => x + y) / legs.length : null,
    torso: Math.hypot(s.x - h.x, s.y - h.y, s.z - h.z),
    width: bone(11, 12),
  };
}

/** Titik gambar kamera -> titik bingkai keluaran (0..1), gambar mengisi penuh bingkai. zoom = piksel keluaran per piksel gambar. */
export function toFrame(u, v, W, H, outW, outH, mirror) {
  const r = (outW / outH) / (W / H);
  const [x, y] = [Math.min(1, r), Math.min(1, 1 / r)];
  return { u: ((mirror ? 1 - u : u) - (1 - x) / 2) / x, v: (v - (1 - y) / 2) / y, zoom: outH / (H * y) };
}

/** Geser kamera 3D yang memandang lurus supaya titik P tampil di (u, v) dengan ppm piksel keluaran per meter. */
export function placeCamera(P, u, v, ppm, outW, outH, fov) {
  const height = outH / ppm; // meter yang terlihat
  return {
    x: P.x - (u - 0.5) * height * (outW / outH),
    y: P.y + (v - 0.5) * height,
    z: P.z + height / 2 / Math.tan((fov * Math.PI) / 360),
  };
}

/**
 * Ukuran avatar dibanding orangnya. Bila kaki terlihat, tingginya yang disamakan supaya telapak jatuh di lantai yang sama.
 * Tanpa kaki, badan dan lebar bahu ditimbang, karena badan anime sering jauh lebih pendek atau sempit.
 */
export function sizeRatio(fit, torso, width, leg = 0) {
  if (!(torso > 0 && width > 0)) return 1;
  const r = fit.leg && leg > 0 ? (fit.torso + fit.leg) / (torso + leg) : 0.7 * (fit.torso / torso) + 0.3 * (fit.width / width);
  return Math.min(2, Math.max(0.5, r));
}

/* ---------- Gerakan kamera ---------- */

const half = (g, w, h) => {
  const [hw, hh] = [w >> 1, h >> 1];
  const out = new Uint8Array(hw * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    const i = 2 * y * w + 2 * x;
    out[y * hw + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) >> 2;
  }
  return out;
};

/** Rata-rata beda terang bila b digeser (dx, dy) terhadap a; piksel yang tertutup orang dilewati. */
function miss(a, b, skipA, skipB, w, h, dx, dy, bias) {
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, -dy); y < Math.min(h, h - dy); y++) {
    for (let x = Math.max(0, -dx); x < Math.min(w, w - dx); x++) {
      const i = y * w + x;
      const j = i + dy * w + dx;
      if (skipA?.[i] || skipB?.[j]) continue;
      sum += Math.min(60, Math.abs(b[j] - a[i] - bias));
      n++;
    }
  }
  return n > w * h * 0.12 ? sum / n : Infinity;
}

/**
 * Geseran latar dari gambar a ke gambar b (skala abu-abu), dalam piksel: b(x+dx, y+dy) cocok dengan a(x, y).
 * Bila diam sama cocoknya, hasilnya nol, supaya latar tidak bergetar. Bila beberapa geseran sama cocoknya
 * (dinding polos, garis mendatar), dipilih yang paling dekat dengan guess, yaitu geseran sebelumnya.
 */
export function shiftBetween(a, b, w, h, skipA = null, skipB = null, guess = { dx: 0, dy: 0 }) {
  const mean = (g, skip) => { let s = 0; let n = 0; for (let i = 0; i < g.length; i++) if (!skip?.[i]) { s += g[i]; n++; } return n ? s / n : 0; };
  const bias = Math.round(mean(b, skipB) - mean(a, skipA)); // pencahayaan otomatis kamera
  const thin = (s) => s && half(s, w, h).map((v) => (v > 0 ? 1 : 0));
  const [ha, hb, sa, sb, hw, hh] = [half(a, w, h), half(b, w, h), thin(skipA), thin(skipB), w >> 1, h >> 1];
  const far = (dx, dy) => 0.12 * Math.hypot(dx - guess.dx / 2, dy - guess.dy / 2);
  let best = { dx: 0, dy: 0, e: miss(ha, hb, sa, sb, hw, hh, 0, 0, bias) + far(0, 0) };
  const R = Math.round(hw * 0.18);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const e = miss(ha, hb, sa, sb, hw, hh, dx, dy, bias) + far(dx, dy);
    if (e < best.e) best = { dx, dy, e };
  }
  const at = (dx, dy) => miss(a, b, skipA, skipB, w, h, dx, dy, bias);
  const still = at(0, 0);
  let fine = { dx: 0, dy: 0, e: still, cost: still + far(0, 0) };
  for (let dy = 2 * best.dy - 2; dy <= 2 * best.dy + 2; dy++) for (let dx = 2 * best.dx - 2; dx <= 2 * best.dx + 2; dx++) {
    const e = at(dx, dy);
    const cost = e + far(dx / 2, dy / 2) / 2;
    if (cost < fine.cost) fine = { dx, dy, e, cost };
  }
  if (!(fine.e < still * 0.85 - 0.3)) return { dx: 0, dy: 0, error: still };
  const sub = (l, m, r) => { const d = l - 2 * m + r; return d > 1e-6 && Number.isFinite(d) ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; };
  return {
    dx: fine.dx + sub(at(fine.dx - 1, fine.dy), fine.e, at(fine.dx + 1, fine.dy)),
    dy: fine.dy + sub(at(fine.dx, fine.dy - 1), fine.e, at(fine.dx, fine.dy + 1)),
    error: fine.e,
  };
}

/* ---------- Latar ---------- */

export const MARGIN = 0.2; // ruang di sekeliling bingkai untuk kamera yang bergeser, dalam ukuran bingkai
const SPAN = 1 + 2 * MARGIN;
const HOLD = 5; // frame ditahan dulu; yang terlewat di satu frame tertutup oleh tetangganya

const canvas = (w = 1, h = 1) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ring = (r) => Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6) * r, Math.sin((i * Math.PI) / 6) * r]);
const sized = (c, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else c.getContext('2d').clearRect(0, 0, w, h); return c; };

/**
 * Daerah yang dianggap orang: siluet pelacak yang dilebarkan, ditambah rangka, kepala, wajah, dan tangan.
 * Sengaja berlebihan; kehilangan sedikit latar lebih baik daripada secuil orang ikut tampil.
 */
export function drawPerson(into, raw, mask, pose, hands, face) {
  const { width: w, height: h, data } = mask;
  sized(raw, w, h);
  const rgba = new ImageData(w, h);
  for (let i = 0; i < data.length; i++) rgba.data[i * 4 + 3] = data[i];
  raw.getContext('2d').putImageData(rgba, 0, 0);
  const g = sized(into, w, h).getContext('2d');
  for (const [dx, dy] of [[0, 0], ...ring(w * 0.022), ...ring(w * 0.045)]) g.drawImage(raw, dx, dy);
  const at = (p) => [p.x * w, p.y * h];
  const gap = (a, b) => Math.hypot((pose[a].x - pose[b].x) * w, (pose[a].y - pose[b].y) * h);
  // Bahu dari samping tampak sempit, jadi badan juga diukur dari panjangnya.
  const span = Math.max(w * 0.1, gap(11, 12), gap(11, 23) * 0.7, gap(12, 24) * 0.7);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = '#000';
  const line = (ids, width) => {
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(...at(pose[ids[0]]));
    for (const i of ids.slice(1)) g.lineTo(...at(pose[i]));
    g.stroke();
  };
  const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  line([11, 12, 24, 23, 11], span * 0.6);
  g.fill();
  line([11, 13, 15], span * 0.55);
  line([12, 14, 16], span * 0.55);
  line([23, 25, 27, 31], span * 0.6);
  line([24, 26, 28, 32], span * 0.6);
  const [nx, ny] = at(pose[0]);
  dot(nx, ny, span * 0.75); // kepala beserta rambutnya
  line([0, 11], span * 0.6);
  line([0, 12], span * 0.6);
  for (const i of [15, 16, 17, 18, 19, 20]) dot(...at(pose[i]), span * 0.22);
  for (const hand of Object.values(hands ?? {})) for (const p of hand?.image ?? []) dot(p.x * w, p.y * h, span * 0.14);
  if (face?.length) {
    const [xs, ys] = [face.map((p) => p[0] * w), face.map((p) => p[1] * h)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    g.beginPath();
    g.ellipse((x0 + x1) / 2, (y0 + y1) / 2 - (y1 - y0) * 0.2, (x1 - x0) * 1.1, (y1 - y0) * 1.15, 0, 0, Math.PI * 2);
    g.fill();
  }
}

/** Latar bersih yang dikumpulkan dari bagian gambar yang tidak tertutup orang, lebih luas dari bingkai. */
export class Plate {
  constructor() {
    this.canvas = canvas(); // yang ditampilkan
    this.known = canvas(); // hanya piksel yang pernah terlihat tanpa orang
    this.cut = canvas();
    this.union = canvas();
    this.levels = [canvas(), canvas(), canvas(), canvas()];
    this.size = [1, 1]; // ukuran satu bingkai di dalam kanvas
    this.pool = [];
    this.version = 0;
    this.reset();
  }

  resize(W, H) {
    const w = Math.min(960, W);
    const h = Math.round((H * w) / W);
    if (w === this.size[0] && h === this.size[1]) return;
    this.size = [w, h];
    for (const c of [this.canvas, this.known]) Object.assign(c, { width: Math.round(w * SPAN), height: Math.round(h * SPAN) });
    this.levels.forEach((c, i) => Object.assign(c, { width: Math.max(1, this.canvas.width >> (2 * i + 2)), height: Math.max(1, this.canvas.height >> (2 * i + 2)) }));
    this.reset();
  }

  reset() {
    for (const c of [this.known, this.canvas]) c.getContext('2d').clearRect(0, 0, c.width, c.height);
    this.drop();
    this.pos = { x: 0, y: 0 }; // geseran latar sekarang, dalam ukuran bingkai
    this.key = null;
    this.lost = 0;
    this.filled = false;
    this.version++;
  }

  /** Buang frame yang masih ditahan, misalnya saat badan tidak terbaca. */
  drop() {
    this.pool.push(...(this.held ?? []), ...(this.past ?? []));
    this.held = [];
    this.past = [];
  }

  /** Potongan kanvas yang sejajar dengan bingkai pada geseran tertentu, sebagai pecahan 0..1. */
  view(pos = this.pos) {
    return { x: (MARGIN - pos.x) / SPAN, y: (MARGIN - pos.y) / SPAN, w: 1 / SPAN, h: 1 / SPAN };
  }

  /**
   * Perbarui geseran dari gambar kecil abu-abu. @returns {{x:number,y:number}|null} pergeseran titik asal,
   * yang harus dikurangkan juga dari geseran yang disimpan pemanggil
   * @param {boolean} keepWhenLost jangan buang latar walau gambar tidak cocok lagi
   */
  track(gray, gw, gh, skip, keepWhenLost) {
    if (!this.key || this.key.gray.length !== gray.length) {
      this.key = { gray, skip, pos: { ...this.pos } };
      return null;
    }
    const guess = { dx: (this.pos.x - this.key.pos.x) * gw, dy: (this.pos.y - this.key.pos.y) * gh };
    const s = shiftBetween(this.key.gray, gray, gw, gh, this.key.skip, skip, guess);
    if (!(s.error < 24)) {
      // Pemandangan berubah total atau kamera melompat.
      if (++this.lost >= 4) {
        if (keepWhenLost) this.lost = 0;
        else this.reset();
      }
      this.drop();
      return null;
    }
    this.lost = 0;
    this.pos = { x: this.key.pos.x + s.dx / gw, y: this.key.pos.y + s.dy / gh };
    if (Math.hypot(s.dx / gw, s.dy / gh) > 0.08) this.key = { gray, skip, pos: { ...this.pos } };
    if (Math.max(Math.abs(this.pos.x), Math.abs(this.pos.y)) < MARGIN * 0.9) return null;
    return this.recentre();
  }

  /** Kamera sudah bergeser jauh: pindahkan isi kanvas supaya bingkai kembali ke tengah. */
  recentre() {
    const by = { ...this.pos };
    const [w, h] = this.size;
    const tmp = canvas(this.known.width, this.known.height);
    tmp.getContext('2d').drawImage(this.known, by.x * w, by.y * h);
    const g = this.known.getContext('2d');
    g.clearRect(0, 0, this.known.width, this.known.height);
    g.drawImage(tmp, 0, 0);
    for (const p of [this.key, ...this.held, ...this.past]) if (p) p.pos = { x: p.pos.x - by.x, y: p.pos.y - by.y };
    this.pos = { x: 0, y: 0 };
    this.compose();
    return by;
  }

  put(source) {
    const [w, h] = this.size;
    this.known.getContext('2d').drawImage(source, (MARGIN - this.pos.x) * w, (MARGIN - this.pos.y) * h, w, h);
  }

  /** Gambar tanpa siapa pun: seluruhnya jadi latar. */
  capture(source, W, H) {
    this.resize(W, H);
    this.reset();
    this.put(source);
    this.compose();
  }

  /**
   * Latar otomatis. @param {CanvasImageSource} frame frame yang sama dengan maskernya
   * @param {HTMLCanvasElement} person daerah orang dari drawPerson
   */
  feed(frame, W, H, person) {
    this.resize(W, H);
    const item = this.pool.pop() ?? { image: canvas(), person: canvas() };
    sized(item.image, ...this.size).getContext('2d').drawImage(frame, 0, 0, ...this.size);
    sized(item.person, person.width, person.height).getContext('2d').drawImage(person, 0, 0);
    item.pos = { ...this.pos };
    this.held.push(item);
    if (this.held.length < HOLD) return;
    const old = this.held.shift();
    // Gabungkan daerah orang dari frame sebelum dan sesudahnya, digeser mengikuti kamera.
    const { width: mw, height: mh } = old.person;
    const u = sized(this.union, mw, mh).getContext('2d');
    for (const it of [...this.past, old, ...this.held]) u.drawImage(it.person, (old.pos.x - it.pos.x) * mw, (old.pos.y - it.pos.y) * mh, mw, mh);
    const [w, h] = this.size;
    const cut = sized(this.cut, w, h).getContext('2d');
    cut.globalCompositeOperation = 'source-over';
    cut.drawImage(old.image, 0, 0);
    cut.globalCompositeOperation = 'destination-out';
    cut.drawImage(this.union, 0, 0, w, h);
    const g = this.known.getContext('2d');
    const [x, y] = [(MARGIN - old.pos.x) * w, (MARGIN - old.pos.y) * h];
    g.globalAlpha = 0.6; // perubahan cahaya ikut, bintik kamera teredam
    g.drawImage(this.cut, x, y);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-over'; // yang baru pertama kali terlihat langsung penuh
    g.drawImage(this.cut, x, y);
    g.globalCompositeOperation = 'source-over';
    this.past.push(old);
    if (this.past.length >= HOLD) this.pool.push(this.past.shift());
    this.compose();
  }

  /** Tambal bagian yang belum pernah terlihat dengan warna buram dari sekelilingnya. */
  compose() {
    const { width: w, height: h } = this.canvas;
    let from = this.known;
    for (const c of this.levels) {
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(from, 0, 0, c.width, c.height);
      from = c;
    }
    const g = this.canvas.getContext('2d');
    g.fillStyle = '#3a3f4b';
    g.fillRect(0, 0, w, h);
    for (let i = this.levels.length - 1; i >= 0; i--) for (let n = 0; n < 6; n++) g.drawImage(this.levels[i], 0, 0, w, h);
    g.drawImage(this.known, 0, 0);
    this.filled = true;
    this.version++;
  }
}
