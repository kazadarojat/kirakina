import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Bentuk badan karakter, diukur dari mesh-nya sendiri, untuk menahan lengan dan tangan di luar badan.
 * Tiap bagian (perut, dada, kepala, paha) disimpan sebagai jari-jari per ketinggian dan per arah.
 */
const TORSO = ['hips', 'spine', 'chest', 'upperChest'];
const PARTS = [...TORSO, 'neck', 'head', 'leftUpperLeg', 'rightUpperLeg'];
const ANGLES = 24;
/** Tulang bantu yang menggerakkan badan sendiri, bukan rok atau aksesori. */
const FLESH = /twist|buns|butt|pelvis|breast|bust/i;
const LAYER = 0.025; // tinggi tiap lapis untuk karakter 1,6 m
const TAU = Math.PI * 2;

const percentile = (list, p) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};

/** Satu bagian badan di koordinat pose istirahat; sumbunya tegak. */
export class Part {
  /** @param {number[][]} core titik kulit [x,y,z] @param {number[][]} extra titik aksesori, hanya boleh sedikit melebarkan */
  constructor(core, extra = [], layer = LAYER) {
    this.layer = layer;
    this.lo = percentile(core.map((p) => p[1]), 0.005);
    this.hi = percentile(core.map((p) => p[1]), 0.995);
    const n = Math.max(1, Math.round((this.hi - this.lo) / layer));
    this.step = (this.hi - this.lo) / n || layer;
    const rows = Array.from({ length: n }, () => []);
    const rowOf = (y) => Math.min(n - 1, Math.max(0, Math.floor((y - this.lo) / this.step)));
    for (const p of core) rows[rowOf(p[1])].push(p);
    this.rows = [];
    for (const pts of rows) {
      if (pts.length < 6) { this.rows.push(null); continue; }
      const range = (k) => { const v = pts.map((p) => p[k]); return [percentile(v, 0.03), percentile(v, 0.97)]; };
      const [[x0, x1], [z0, z1]] = [range(0), range(2)];
      this.rows.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: this.radii(pts, (x0 + x1) / 2, (z0 + z1) / 2) });
    }
    const known = this.rows.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
    this.rows = this.rows.map((r, i) => r ?? this.rows[known.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a), known[0] ?? 0)]);
    if (!known.length) { this.rows = []; return; }
    for (const p of extra) {
      if (p[1] < this.lo || p[1] > this.hi) continue;
      const row = this.rows[rowOf(p[1])];
      const a = Math.round((Math.atan2(p[2] - row.z, p[0] - row.x) / TAU + 1) * ANGLES) % ANGLES;
      row.wide ??= row.r.map((v) => v * 1.15);
      row.r[a] = Math.max(row.r[a], Math.min(row.wide[a], Math.hypot(p[0] - row.x, p[2] - row.z)));
    }
  }

  radii(pts, x, z) {
    const bins = Array.from({ length: ANGLES }, () => []);
    for (const p of pts) bins[Math.round((Math.atan2(p[2] - z, p[0] - x) / TAU + 1) * ANGLES) % ANGLES].push(Math.hypot(p[0] - x, p[2] - z));
    const r = bins.map((b) => (b.length ? percentile(b, 0.9) : 0));
    // Arah tanpa titik diisi dari tetangga terdekat di kedua sisi.
    return r.map((v, i) => {
      if (v) return v;
      let a = 1; let b = 1;
      while (!r[(i + a) % ANGLES]) a++;
      while (!r[(i - b + ANGLES * 2) % ANGLES]) b++;
      return (r[(i + a) % ANGLES] * b + r[(i - b + ANGLES * 2) % ANGLES] * a) / (a + b);
    });
  }

  /** Lapisan pada ketinggian y, dihaluskan antar lapis. */
  slice(y) {
    const n = this.rows.length;
    const f = Math.min(n - 1, Math.max(0, (y - this.lo) / this.step - 0.5));
    const i = Math.floor(f);
    return [this.rows[i], this.rows[Math.min(n - 1, i + 1)], f - i];
  }

  /** Jarak ke permukaan pada satu lapis; negatif berarti di dalam. */
  gap(x, z, [a, b, k]) {
    const cx = a.x + (b.x - a.x) * k;
    const cz = a.z + (b.z - a.z) * k;
    const f = ((Math.atan2(z - cz, x - cx) / TAU + 1) * ANGLES) % ANGLES;
    const i = Math.floor(f);
    const t = f - i;
    const at = (row) => row.r[i % ANGLES] * (1 - t) + row.r[(i + 1) % ANGLES] * t;
    return Math.hypot(x - cx, z - cz) - (at(a) * (1 - k) + at(b) * k);
  }

  /**
   * Geseran mendatar agar bola berjari-jari `radius` keluar dari badan.
   * @param {number} side 1 = utamakan keluar ke depan, -1 = ke belakang, 0 = arah terdekat dari sumbu
   * @returns {[number, number]|null} geseran x dan z
   */
  push(p, radius, side) {
    if (!this.rows.length || p.y < this.lo - radius || p.y > this.hi + radius) return null;
    // Di ujung atas dan bawah jaraknya menipis, supaya tidak ada sentakan saat masuk.
    const over = Math.max(this.lo - p.y, p.y - this.hi, 0);
    const margin = Math.sqrt(Math.max(0, radius * radius - over * over)) - (over > 0 ? over : 0);
    if (margin <= 0 && over > 0) return null;
    const s = this.slice(p.y);
    if (this.gap(p.x, p.z, s) >= margin) return null;
    const [a, b, k] = s;
    const cx = a.x + (b.x - a.x) * k;
    let cz = a.z + (b.z - a.z) * k;
    // Titik acuan digeser ke sisi seberang, sehingga tebakan kedalaman yang masuk badan keluar di sisi yang benar.
    if (side) cz -= side * 0.75 * -this.gap(cx, cz - side * 1e-4, s);
    let dx = p.x - cx;
    let dz = p.z - cz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) { dx = 0; dz = side || 1; } else { dx /= len; dz /= len; }
    let lo = 0;
    let hi = 0.03;
    while (hi < 1 && this.gap(p.x + dx * hi, p.z + dz * hi, s) < margin) { lo = hi; hi *= 2; }
    for (let i = 0; i < 9; i++) {
      const m = (lo + hi) / 2;
      if (this.gap(p.x + dx * m, p.z + dz * m, s) < margin) lo = m; else hi = m;
    }
    return [dx * hi, dz * hi];
  }
}

/** Kumpulkan titik mesh menurut tulang yang paling memengaruhinya, di koordinat dunia pose istirahat. */
function collect(root, boneOf, loose = new Set()) {
  const out = {};
  const p = new Vector3();
  const owner = new Map();
  const find = (node) => {
    if (!owner.has(node)) {
      let n = node;
      while (n && !boneOf.has(n) && !loose.has(n)) n = n.parent;
      if (loose.has(n)) n = null; // rambut dan rok lentur: tangan boleh menyibaknya
      owner.set(node, n ? { bone: boneOf.get(n), exact: n === node || node.name === n.name || FLESH.test(node.name) } : null);
    }
    return owner.get(node);
  };
  root.traverse((o) => {
    const pos = o.isMesh && o.geometry?.attributes.position;
    if (!pos || o.visible === false) return;
    const { skinIndex: si, skinWeight: sw } = o.geometry.attributes;
    const skinned = o.isSkinnedMesh && si && sw;
    // Mesh VRM sering berbagi satu daftar titik; pakai hanya yang benar-benar digambar mesh ini.
    const used = o.geometry.index ? new Set(o.geometry.index.array) : Array(pos.count).keys();
    for (const i of used) {
      let node = o;
      if (skinned) {
        let best = 0;
        for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
        node = o.skeleton.bones[si.getComponent(i, best)];
      }
      const who = node && find(node);
      if (!who) continue;
      p.fromBufferAttribute(pos, i);
      if (skinned) o.applyBoneTransform(i, p);
      p.applyMatrix4(o.matrixWorld);
      const bag = (out[who.bone] ??= { core: [], extra: [] });
      (who.exact || !skinned ? bag.core : bag.extra).push([p.x, p.y, p.z]);
    }
  });
  return out;
}

const V = () => new Vector3();
const swing = (a, b) => new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());

export class BodyShape {
  /**
   * @param {object} avatar punya root, bones, node(bone) = tulang yang digerakkan, skinNode(bone) = tulang mesh.
   * Harus dibuat saat avatar masih pada pose istirahat.
   */
  constructor(avatar) {
    this.avatar = avatar;
    avatar.root.updateMatrixWorld(true);
    const boneOf = new Map();
    for (const b of avatar.bones) { const n = avatar.skinNode(b); if (n) boneOf.set(n, b); }
    const mesh = collect(avatar.root, boneOf, new Set([...avatar.hair?.nodes ?? [], ...avatar.cloth?.nodes ?? []]));
    const at = (b) => avatar.node(b)?.getWorldPosition(V());
    const [hips, head] = [at('hips'), at('head')];
    this.size = hips && head ? hips.distanceTo(head) / 0.55 : 1; // 1 = karakter setinggi sekitar 1,6 m
    this.parts = [];
    for (const bone of PARTS) {
      const m = mesh[bone];
      if (!m) continue;
      // Benda dada pada tulang tambahan adalah bagian badan; rambut dan rok yang berayun bukan.
      const chest = bone === 'chest' || bone === 'upperChest';
      const low = (at(bone)?.y ?? 0) - 0.04 * this.size; // rok pada rig game sering menempel di tulang dada
      const core = chest ? [...m.core, ...m.extra.filter((p) => p[1] > low)] : m.core;
      if (core.length < 30) continue;
      const part = new Part(core, chest ? [] : m.extra, LAYER * this.size);
      if (part.rows.length) this.parts.push({ bone, part, rest: avatar.node(bone).matrixWorld.clone(), biased: bone !== 'head' && bone !== 'neck' });
    }
    this.thick = {};
    for (const side of ['left', 'right']) {
      const [e, w] = [at(`${side}LowerArm`), at(`${side}Hand`)];
      const pts = mesh[`${side}LowerArm`]?.core ?? [];
      let r = 0.03 * this.size;
      if (e && w && pts.length > 20) {
        const axis = w.clone().sub(e).normalize();
        r = percentile(pts.map((q) => { const d = V().fromArray(q).sub(e); return d.addScaledVector(axis, -d.dot(axis)).length(); }), 0.6);
      }
      this.thick[side] = Math.min(0.045 * this.size, Math.max(0.018 * this.size, r));
    }
    this.lean = { left: 1, right: 1 };
    this.fix = { left: { side: 1, since: 9, turn: null }, right: { side: 1, since: 9, turn: null } };
  }

  /**
   * Saat tangan berpindah antara depan dan belakang badan, arah dorongannya berbalik. Perpindahan itu
   * dilembutkan kurang dari satu detik supaya tangan tidak melompat; di luar itu dorongan berlaku penuh.
   */
  ease(side, pose, fixed, dt) {
    const st = this.fix[side];
    const names = ['UpperArm', 'LowerArm', 'Hand'].map((n) => side + n).filter((n) => pose[n]);
    const goal = names.map((n) => (fixed[n] ? pose[n].clone().invert().multiply(fixed[n]) : new Quaternion()));
    const late = Math.min(1, st.since / 0.8);
    if (late < 1 && st.turn?.length === goal.length) {
      const k = 1 - Math.exp(-dt * (5 + 60 * late ** 4));
      goal.forEach((q, i) => q.copy(st.turn[i].clone().slerp(q, k)));
      names.forEach((n, i) => { fixed[n] = pose[n].clone().multiply(goal[i]); });
    }
    st.turn = goal;
  }

  /** Geseran dunia supaya satu titik lengan keluar dari semua bagian badan. */
  escape(p, radius, side, frames) {
    let best = null;
    for (const f of frames) {
      const q = p.clone().applyMatrix4(f.toRest);
      const move = f.part.push(q, radius, f.biased ? side : 0);
      if (!move) continue;
      const d = q.clone().set(q.x + move[0], q.y, q.z + move[1]).applyMatrix4(f.toWorld).sub(p);
      if (!best || d.lengthSq() > best.lengthSq()) best = d;
    }
    return best;
  }

  /**
   * Betulkan lengan yang menembus badan. Dipanggil setelah semua tulang diatur.
   * @param {Record<string, Quaternion>} pose rotasi lokal yang sedang dipakai; tidak diubah
   * @param {{left?:number,right?:number}} sides sisi badan tempat tangan berada: 1 depan, -1 belakang
   * @returns {Record<string, Quaternion>} hanya tulang yang perlu diganti
   */
  resolve(pose, sides, dt) {
    const out = {};
    const { avatar } = this;
    if (!this.parts.length) return out;
    avatar.node('hips')?.updateWorldMatrix(true, true);
    const at = (b) => { const n = avatar.node(b); return n ? V().setFromMatrixPosition(n.matrixWorld) : null; };
    const frames = this.parts.map(({ bone, part, rest, biased }) => {
      const toWorld = avatar.node(bone).matrixWorld.clone().multiply(rest.clone().invert());
      return { part, biased, toWorld, toRest: new Matrix4().copy(toWorld).invert() };
    });
    for (const side of ['left', 'right']) {
      const want = sides?.[side] ?? 1;
      const st = this.fix[side];
      st.since = want === st.side ? st.since + dt : 0;
      st.side = want;
      this.lean[side] += (want - this.lean[side]) * (1 - Math.exp(-dt * 8));
      const fixed = {};
      this.arm(side, pose, frames, at, fixed);
      this.ease(side, pose, fixed, dt);
      Object.assign(out, fixed);
    }
    return out;
  }

  /** Hitung lengan satu sisi; hasilnya ditulis ke `out` hanya bila ada yang menembus. */
  arm(side, pose, frames, at, out) {
    const { avatar } = this;
    const [S, E, W] = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`].map(at);
    if (!S || !E || !W || !pose[`${side}UpperArm`] || !pose[`${side}LowerArm`]) return;
    const knuckle = at(`${side}MiddleProximal`);
    const tip = at(`${side}MiddleDistal`) ?? at(`${side}MiddleIntermediate`);
    const T = tip ?? (knuckle ? W.clone().lerp(knuckle, 1.7) : W.clone().addScaledVector(W.clone().sub(E).normalize(), 0.13 * this.size));
    const old = [E.clone().sub(S), W.clone().sub(E), T.clone().sub(W)];
    const len = old.map((v) => v.length());
    if (Math.min(...len) < 1e-4) return;
    const nodes = [S.clone(), E.clone(), W.clone(), T.clone()];
    const r = this.thick[side];
    const palm = 0.02 * this.size;
    // [ruas, letak sepanjang ruas, tebal]
    const samples = [[1, 0, r], [1, 0.33, r], [1, 0.66, r], [1, 1, r * 0.85], [2, 0.35, palm * 1.2], [2, 0.7, palm * 1.1], [2, 1, palm * 0.8]];
    let touched = false;
    for (let n = 0; n < 10; n++) {
      let moved = false;
      for (const [seg, k, radius] of samples) {
        const p = nodes[seg].clone().lerp(nodes[seg + 1], k);
        const d = this.escape(p, radius, this.lean[side], frames);
        if (!d) continue;
        moved = true;
        const share = 1 / ((1 - k) ** 2 + k ** 2);
        nodes[seg].addScaledVector(d, (1 - k) * share);
        nodes[seg + 1].addScaledVector(d, k * share);
      }
      if (!moved) break;
      touched = true;
      for (let i = 0; i < 3; i++) nodes[i + 1].sub(nodes[i]).setLength(len[i]).add(nodes[i]); // panjang tulang tetap
    }
    if (!touched) return;

    const parent = new Quaternion();
    for (const b of [...TORSO, `${side}Shoulder`]) if (avatar.bones.has(b) && pose[b]) parent.multiply(pose[b]);
    const upper = parent.clone().multiply(pose[`${side}UpperArm`]);
    const lower = upper.clone().multiply(pose[`${side}LowerArm`]);
    const hand = lower.clone().multiply(pose[`${side}Hand`] ?? new Quaternion());
    const dirs = [0, 1, 2].map((i) => nodes[i + 1].clone().sub(nodes[i]));
    const newUpper = swing(old[0], dirs[0]).multiply(upper);
    const newLower = swing(old[1], dirs[1]).multiply(lower);
    const newHand = swing(old[2], dirs[2]).multiply(hand);
    out[`${side}UpperArm`] = parent.invert().multiply(newUpper);
    out[`${side}LowerArm`] = newUpper.clone().invert().multiply(newLower);
    if (pose[`${side}Hand`]) out[`${side}Hand`] = newLower.clone().invert().multiply(newHand);
  }
}
