import { Object3D, Quaternion, Vector3 } from 'three';
import { VRMSpringBoneJoint, VRMSpringBoneManager } from '@pixiv/three-vrm';

/**
 * Rambut yang bereaksi pada tangan. Karakter VRM memakai fisika bawaannya; FBX dan GLB dibuatkan
 * dari tulang rambutnya. Jari, telapak, dan lengan bawah mendorong tiap ruas rambut di sepanjang
 * ruasnya, bukan hanya di ujungnya, supaya jari tidak menyelinap di antara dua sendi.
 */
export const HAIR = /hair|rambut|ahoge|bangs?(?![a-z])|fringe|braid|pigtail|pony_?tail|twin_?tail|髪|머리카락/i;
/** Rok, jubah, pita, dan ekor pada FBX dan GLB. */
export const CLOTH = /skirt|(?<![a-z])rok(?![a-z])|cloth(?!oid)|(?<![a-z])cape(?![a-z])|cloak|mantel|coat|ribbon|(?<![a-z])pita(?![a-z])|streamer|tassel|scarf|syal|sleeve|dress(?!er)|(?<![a-z])robe|(?<![a-z])tail(?![a-z])|bowknot|accessor(y|ies)|スカート|リボン|袖|マント|尻尾|しっぽ/i;
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const V = () => new Vector3();
const X = new Vector3(1, 0, 0);
const BEND = 50 * Math.PI / 180; // tekukan terbesar tiap sendi akibat sentuhan
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Titik terdekat antara ruas p1-q1 dan p2-q2, sebagai letak 0..1 di masing-masing ruas. */
export function closest(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1);
  const d2 = q2.clone().sub(p2);
  const r = p1.clone().sub(p2);
  const [a, e, f] = [d1.lengthSq(), d2.lengthSq(), d2.dot(r)];
  if (a < 1e-12) return [0, e < 1e-12 ? 0 : clamp(f / e)];
  const c = d1.dot(r);
  if (e < 1e-12) return [clamp(-c / a), 0];
  const b = d1.dot(d2);
  const den = a * e - b * b;
  let s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
  let t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  return [s, t];
}

/** Kapsul yang mengikuti dua tulang; `past` memperpanjangnya melewati tulang terakhir, untuk ujung jari. */
class Capsule {
  constructor(from, to, r, past = 0) {
    Object.assign(this, { from, to, r, past, a: V(), b: V(), oldA: V(), oldB: V(), fresh: true });
  }

  follow() {
    this.oldA.copy(this.a);
    this.oldB.copy(this.b);
    this.a.setFromMatrixPosition(this.from.matrixWorld);
    this.b.setFromMatrixPosition(this.to.matrixWorld);
    if (this.past) {
      const d = this.b.clone().sub(this.a).multiplyScalar(this.past);
      this.a.copy(this.b);
      this.b.add(d);
    }
    // Lompatan besar (ganti pose, pelacakan pulih) tidak boleh menyeret rambut.
    if (this.fresh || this.a.distanceTo(this.oldA) > 0.25) { this.oldA.copy(this.a); this.oldB.copy(this.b); this.fresh = false; }
  }
}

/**
 * Dorong ujung ruas rambut keluar dari kapsul.
 * @param {Vector3} base pangkal ruas @param {Vector3} tail ujung ruas; diubah di tempat
 * @param {(point: Vector3, dir: Vector3) => number} [opt.give] seberapa bebas rambut bergerak ke arah itu, 0..1
 * @param {Vector3} [opt.side] sisi asal helai terhadap kapsul; yang terlewati gerakan cepat dikembalikan ke sisi itu
 * @returns {boolean} true bila tersentuh
 */
export function pushStrand(base, tail, cap, radius, { grip = 0, whole = true, give = null, side = null } = {}) {
  const len = tail.distanceTo(base);
  if (len < 1e-6) return false;
  const [s, t] = whole ? closest(base, tail, cap.a, cap.b) : [1, closest(tail, tail, cap.a, cap.b)[1]];
  const point = base.clone().lerp(tail, s);
  const n = point.clone().sub(cap.a.clone().lerp(cap.b, t));
  const d = n.length();
  // Saat helai dan kaki saling menyilang, arah terdekatnya tidak berarti; pakai sisi asalnya.
  if (side && d < radius * 3 && (d < radius * 0.5 || n.dot(side) < 0)) {
    tail.addScaledVector(side, Math.min(len, (radius - n.dot(side)) / Math.max(s, 0.3)));
    tail.sub(base).setLength(len).add(base);
    return true;
  }
  if (d >= radius || d < 1e-7) return false;
  n.multiplyScalar(1 / d);
  tail.addScaledVector(n, Math.min(len, (radius - d) / Math.max(s, 0.3)) * (give ? give(point, n) : 1));
  if (grip) {
    const drag = cap.a.clone().sub(cap.oldA).lerp(cap.b.clone().sub(cap.oldB), t);
    tail.addScaledVector(drag.addScaledVector(n, -drag.dot(n)), grip * s);
  }
  tail.sub(base).setLength(len).add(base);
  return true;
}

/**
 * Ujung tiap helai: rata-rata titik mesh yang paling jauh dari tulang terakhirnya.
 * @param {Map<Object3D, Object3D>} leaves tulang kulit ke tulang ujung yang mewakilinya
 */
function strandTips(root, leaves) {
  const bags = new Map([...leaves.values()].map((n) => [n, []]));
  root.traverse((o) => {
    if (!o.isSkinnedMesh || o.visible === false) return;
    const { position, skinIndex: si, skinWeight: sw } = o.geometry.attributes;
    const wanted = o.skeleton.bones.map((b) => bags.get(leaves.get(b)));
    if (!wanted.some(Boolean)) return;
    for (let i = 0; i < position.count; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      wanted[si.getComponent(i, best)]?.push(o.localToWorld(o.applyBoneTransform(i, V().fromBufferAttribute(position, i))));
    }
  });
  const out = new Map();
  for (const [node, pts] of bags) {
    if (pts.length < 3) continue;
    const at = node.getWorldPosition(V());
    pts.sort((p, q) => q.distanceToSquared(at) - p.distanceToSquared(at));
    const far = pts.slice(0, Math.max(1, Math.ceil(pts.length * 0.1)));
    out.set(node, far.reduce((m, p) => m.add(p), V()).divideScalar(far.length));
  }
  return out;
}

export class HairPhysics {
  /**
   * @param {object} avatar punya root, bones, skinNode(bone); harus masih pada pose istirahat
   * @param {VRMSpringBoneManager|null} [manager] fisika bawaan VRM; tanpa ini, dibuat dari tulang rambut
   * @param {{cloth?: boolean}} [opt] cloth: rok dan pita, yang juga ditahan kaki
   */
  constructor(avatar, manager = null, { cloth = false } = {}) {
    this.cloth = cloth;
    this.touch = true;
    this.soft = 1;
    this.contacts = 0;
    avatar.root.updateMatrixWorld(true);
    const bone = (b) => avatar.skinNode(b);
    const at = (b) => bone(b)?.getWorldPosition(V());
    const [hips, head] = [at('hips'), at('head')];
    this.size = hips && head ? hips.distanceTo(head) / 0.55 : 1;
    this.body = [];
    // Pusat tengkorak, sebagai titik di ruang tulang kepala.
    this.head = bone('head') ?? null;
    this.skull = head ? this.head.worldToLocal(head.clone().add(new Vector3(0, 0.09 * this.size, 0.01 * this.size))) : V();
    this.centre = V();
    if (manager) {
      this.manager = manager;
      this.joints = [...manager.joints].filter((j) => HAIR.test(j.bone.name));
    } else {
      this.manager = new VRMSpringBoneManager();
      this.joints = this.grow(avatar);
      this.manager.setInitState();
      if (cloth) this.buildLegs(bone);
      else this.buildBody(bone, at);
      this.measureRoom();
      // Arah bawah menurut tiap tulang saat istirahat; selisihnya yang membuat helai menggantung saat badan condong.
      this.dirs = this.joints.map((j) => j.child.getWorldPosition(V()).sub(j.bone.getWorldPosition(V())).normalize());
      this.rest = this.joints.map((j) => j.bone.parent.getWorldQuaternion(new Quaternion()).invert());
    }
    this.nodes = new Set(this.joints.map((j) => j.bone));
    this.base = this.joints.map((j) => j.settings.stiffness);
    this.drag = this.joints.map((j) => j.settings.dragForce);
    this.hands = ['left', 'right'].map((side) => this.buildHand(side, bone)).filter(Boolean);
    // Lengan baju dan pita di lengan tidak didorong oleh lengannya sendiri.
    this.own = this.joints.map((j) => this.hands.filter((h) => { let n = j.bone; while (n && n !== h.root) n = n.parent; return n; }));
    this.joints.forEach((j, i) => this.hook(j, i));
    const step = this.manager.update.bind(this.manager);
    this.manager.update = (dt) => { this.dt = dt; this.sense(); step(dt); };
  }

  get count() { return this.joints.length; }

  /** Sendi baru untuk karakter tanpa fisika rambut. */
  grow(avatar) {
    const mapped = new Set([...avatar.bones].map((b) => avatar.skinNode(b)));
    const hair = new Set();
    const match = (name) => (this.cloth ? CLOTH.test(name) && !HAIR.test(name) : HAIR.test(name));
    avatar.root.traverse((o) => { if (!o.isMesh && match(o.name) && !mapped.has(o) && (o.isBone || o.parent?.isBone)) hair.add(o); });
    const kids = (n) => n.children.filter((c) => hair.has(c));
    const depth = (n) => 1 + Math.max(0, ...kids(n).map(depth));
    const next = new Map();
    const endAt = (n, p) => {
      const end = new Object3D();
      end.name = 'ujung_helai';
      end.position.copy(n.worldToLocal(p.clone()));
      n.add(end);
      end.updateMatrixWorld(true);
      next.set(n, end);
    };
    // Sebagian FBX menumpuk beberapa tulang bernama sama di satu titik; tulang terluar yang digerakkan.
    const twin = new Set();
    const leaves = new Map();
    for (const n of [...hair]) {
      if (twin.has(n)) continue;
      const same = [n];
      for (let at = n; ;) {
        const best = kids(at).sort((a, b) => depth(b) - depth(a))[0];
        if (!best) { for (const s of same) leaves.set(s, n); break; }
        const p = best.getWorldPosition(V());
        if (p.distanceTo(n.getWorldPosition(V())) > 0.01 * this.size) { if (at === n) next.set(n, best); else endAt(n, p); break; }
        twin.add(best);
        same.push(best);
        at = best;
      }
    }
    for (const [n, p] of strandTips(avatar.root, leaves)) if (p.distanceTo(n.getWorldPosition(V())) >= 0.01 * this.size) endAt(n, p);
    const out = [];
    for (const [n, child] of next) {
      const len = child.getWorldPosition(V()).distanceTo(n.getWorldPosition(V()));
      // Makin panjang ruasnya, makin besar dorongan yang perlu untuk kembali ke bentuk asalnya.
      const j = new VRMSpringBoneJoint(n, child, { stiffness: Math.min(2.5, Math.max(0.3, 9 * len)), dragForce: 0.35, gravityPower: 0, hitRadius: 0.01 * this.size });
      this.manager.addJoint(j);
      out.push(j);
    }
    return out;
  }

  /** Kepala, leher, dan bahu untuk FBX/GLB; VRM sudah membawa penahannya sendiri. */
  buildBody(bone, at) {
    const s = this.size;
    const head = bone('head');
    if (!head) return;
    const middle = new Object3D();
    middle.position.copy(this.skull);
    head.add(middle);
    const add = (a, b, r) => { if (a && b) this.body.push(new Capsule(a, b, r * s)); };
    add(middle, middle, 0.085);
    add(bone('neck'), head, 0.045);
    add(bone('upperChest') ?? bone('chest') ?? bone('spine'), bone('neck'), 0.085);
    for (const side of ['left', 'right']) add(bone(`${side}UpperArm`), bone(`${side}LowerArm`), 0.042);
    head.updateMatrixWorld(true);
  }

  /** Paha, betis, dan badan yang menahan rok. */
  buildLegs(bone) {
    const add = (a, b, r) => { if (a && b) this.body.push(new Capsule(a, b, r * this.size)); };
    const hips = bone('hips');
    if (!hips) return;
    this.hips = hips;
    this.hipsRest = hips.getWorldQuaternion(new Quaternion()).invert();
    // Pangkal rok ikut terangkat bersama paha terdekat; tulang rok terlalu jarang untuk mengandalkan benturan saja.
    const taken = new Set();
    const mid = hips.getWorldPosition(V());
    this.lift = ['left', 'right'].map((s) => [bone(`${s}UpperLeg`), bone(`${s}LowerLeg`)]).filter(([a, b]) => a && b).map(([a, b]) => {
      const hip = a.getWorldPosition(V());
      const thigh = b.getWorldPosition(V()).sub(hip);
      taken.clear();
      const share = this.joints.map((j) => {
        const [base, tail] = [j.bone.getWorldPosition(V()), j.child.getWorldPosition(V())];
        // Cukup ruas pertama yang melewati pangkal paha; ruas di bawahnya mengikuti.
        for (let n = j.bone.parent; n; n = n.parent) if (taken.has(n)) return 0;
        if (tail.y > hip.y - 0.02 * this.size || base.y < b.getWorldPosition(V()).y) return 0;
        taken.add(j.bone);
        const front = (base.z + tail.z) / 2 - mid.z;
        return Math.sign(front) * Math.exp(-((Math.max(0, Math.abs(tail.x - hip.x) / this.size - 0.1) / 0.13) ** 2));
      });
      // Ruas tepat di atasnya baru ikut saat paha sudah tinggi.
      const above = this.joints.map((j) => { const k = this.joints.findIndex((x, n) => share[n] && x.bone.parent === j.bone); return k < 0 ? 0 : share[k]; });
      return { a, b, start: Math.atan2(thigh.z, -thigh.y), share, above };
    });
    add(hips, bone('upperChest') ?? bone('chest') ?? bone('spine'), 0.1);
    for (const s of ['left', 'right']) {
      add(bone(`${s}UpperLeg`), bone(`${s}LowerLeg`), 0.075);
      add(bone(`${s}LowerLeg`), bone(`${s}Foot`), 0.05);
    }
  }

  /** Helai yang sejak awal menempel pada badan tidak boleh terdorong, supaya bentuk aslinya tetap. */
  measureRoom() {
    this.body.forEach((c) => c.follow());
    this.sides = [];
    this.room = this.joints.map((j, i) => {
      this.sides[i] = [];
      const tail = j.child.getWorldPosition(V());
      const base = this.cloth ? j.bone.getWorldPosition(V()) : tail;
      return this.body.map((c) => {
        const [s, t] = closest(base, tail, c.a, c.b);
        const n = base.clone().lerp(tail, s).sub(c.a.clone().lerp(c.b, t));
        const d = n.length();
        // Kaki yang jauh ke samping tidak mendorong helai ini.
        if (this.cloth && c.from !== this.hips && Math.abs(n.x) > 0.12 * this.size) { this.sides[i].push(null); return 0; }
        if (this.cloth && d > 1e-4) this.sides[i].push({ local: n.multiplyScalar(1 / d).applyQuaternion(c.from.getWorldQuaternion(new Quaternion()).invert()), world: V() });
        else this.sides[i].push(null);
        return Math.min(c.r + j.settings.hitRadius, d * 0.98);
      });
    });
  }

  /** Beban turun mengikuti condongnya badan. Pada pose istirahat nilainya nol, jadi bentuk aslinya tetap. */
  hang() {
    const q = new Quaternion();
    const turn = this.hips?.getWorldQuaternion(new Quaternion()).multiply(this.hipsRest);
    const back = turn?.clone().invert();
    const raised = this.lift?.map(({ a, b, start, share, above }) => {
      const d = b.getWorldPosition(V()).sub(a.getWorldPosition(V())).applyQuaternion(back);
      return { angle: Math.atan2(d.z, Math.max(-d.y, 0)) - start, share, above };
    });
    this.joints.forEach((j, i) => {
      j.bone.parent.matrixWorld.decompose(V(), q, V());
      const now = q.multiply(this.rest[i]);
      const pull = V().set(0, 1, 0).applyQuaternion(now);
      pull.y -= 1;
      pull.multiplyScalar(0.5);
      let up = 0;
      for (const { angle, share, above } of raised ?? []) {
        const part = share[i] || above[i];
        if (angle * part <= 0) continue;
        const own = Math.abs(angle) + 0.08 * clamp(Math.abs(angle) / 0.6); // kain berada di atas kulit paha
        const lift = Math.abs(part) * (share[i] ? own : Math.max(0, own - 0.5) * 0.45);
        if (lift > Math.abs(up)) up = Math.sign(angle) * lift;
      }
      if (up) {
        // Hanya bila paha mengangkat lebih jauh daripada beban turunnya sendiri; keduanya tidak dijumlahkan.
        const rest = this.dirs[i].clone().applyQuaternion(now);
        const hung = rest.clone().multiplyScalar(1 / this.soft).add(pull).applyQuaternion(back);
        const tilt = (v) => Math.atan2(v.z, -v.y);
        const way = Math.sign(up);
        const more = Math.abs(up) - Math.max(0, (tilt(hung) - tilt(this.dirs[i])) * way);
        if (more > 0) pull.copy(hung.applyAxisAngle(X, -way * more).applyQuaternion(turn)).addScaledVector(rest, -1 / this.soft);
      }
      const k = pull.length();
      j.settings.gravityPower = k * this.base[i];
      if (k > 1e-6) j.settings.gravityDir.copy(pull.multiplyScalar(1 / k));
    });
  }

  buildHand(side, bone) {
    const s = this.size;
    const hand = bone(`${side}Hand`);
    const elbow = bone(`${side}LowerArm`);
    if (!hand || !elbow) return null;
    const caps = [new Capsule(elbow, hand, 0.03 * s)];
    const part = (n) => bone(side + n);
    let reach = 0;
    for (const f of FINGERS) {
      const [a, b, c] = (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map((n) => part(f + n));
      if (!a) continue;
      if (f !== 'Thumb') caps.push(new Capsule(hand, a, 0.018 * s));
      if (b) caps.push(new Capsule(a, b, 0.011 * s));
      if (b && c) caps.push(new Capsule(b, c, 0.01 * s), new Capsule(b, c, 0.009 * s, 0.9));
      reach = 1;
    }
    if (!reach) caps.push(new Capsule(elbow, hand, 0.03 * s, 0.6)); // rig tanpa tulang jari
    return { root: bone(`${side}UpperArm`) ?? elbow, hand, caps };
  }

  /** Letak tangan terbaru, dibaca setelah pose badan diterapkan dan sebelum rambut dihitung. */
  sense() {
    this.contacts = 0;
    this.joints.forEach((j, i) => { j.settings.stiffness = this.base[i] / this.soft; });
    if (this.head) {
      this.head.updateWorldMatrix(true, false);
      this.head.localToWorld(this.centre.copy(this.skull));
    }
    for (const h of this.hands) {
      h.root.updateWorldMatrix(true, true);
      h.caps.forEach((c) => c.follow());
    }
    this.body.forEach((c) => { c.from.updateWorldMatrix(true, false); c.to.updateWorldMatrix(true, false); c.follow(); });
    if (this.rest) this.hang();
    if (this.cloth) {
      const q = this.body.map((c) => c.from.getWorldQuaternion(new Quaternion()));
      for (const list of this.sides) list.forEach((x, k) => x?.world.copy(x.local).applyQuaternion(q[k]));
    }
  }

  /** Rambut yang terjepit di antara tangan dan kepala tetap menempel di kepala, tidak terlempar ke samping. */
  give(point, dir) {
    const inward = this.centre.clone().sub(point);
    const dist = inward.length() / this.size;
    const close = clamp((0.2 - dist) / 0.06);
    return 1 - close * clamp((dir.dot(inward.normalize()) + 0.1) / 0.5);
  }

  /** Batasi tekukan terhadap arah asal ruas ini, supaya helai tidak patah atau berdiri. */
  limitBend(joint, base, tail, max = BEND) {
    const { parent } = joint.bone;
    const rest = joint._boneAxis.clone().transformDirection(joint._initialLocalMatrix).transformDirection(parent.matrixWorld);
    const now = tail.clone().sub(base);
    const len = now.length();
    now.normalize();
    const angle = rest.angleTo(now);
    if (angle <= max) return;
    const side = now.addScaledVector(rest, -now.dot(rest)).normalize();
    tail.copy(base).addScaledVector(rest, Math.cos(max) * len).addScaledVector(side, Math.sin(max) * len);
  }

  hook(joint, index) {
    const rest = joint._collision?.bind(joint);
    if (!rest) return; // pustaka berubah: rambut tetap berayun, hanya tidak tersentuh jari
    const base = V();
    const last = V();
    let idle = Infinity; // detik sejak terakhir tersentuh
    const give = (p, n) => this.give(p, n);
    joint._collision = (tail) => {
      base.setFromMatrixPosition(joint.bone.matrixWorld);
      let touched = false;
      if (this.touch) {
        const near = base.distanceTo(tail) + 0.3 * this.size;
        for (const h of this.hands) {
          if (this.own[index].includes(h)) continue;
          if (base.distanceTo(h.caps[0].b) > near + 0.25 * this.size) continue;
          for (const c of h.caps) if (pushStrand(base, tail, c, c.r + joint.settings.hitRadius, { grip: 0.4, give })) { this.contacts++; touched = true; }
        }
      }
      idle = touched ? 0 : idle + this.dt;
      if (touched) this.limitBend(joint, base, tail);
      const held = idle < 0.4;
      joint.settings.dragForce = held ? Math.max(0.8, this.drag[index]) : this.drag[index]; // gesekan tangan meredam ayunan
      // Badan dihitung terakhir, supaya rambut yang tertekan tangan tidak masuk ke kepala.
      let pressed = false;
      this.body.forEach((c, k) => { pressed = pushStrand(base, tail, c, this.room[index][k], { whole: this.cloth, side: this.sides[index][k]?.world }) || pressed; });
      if (this.cloth) this.limitBend(joint, base, tail, 1.4);
      // Helai yang tersangkut di sisi lain kepala dibiarkan lewat sebentar setelah dilepas, supaya selalu pulang.
      if (idle < 0.4 || idle > 1.6) rest(tail);
      if (held || (this.cloth && pressed)) {
        // Tangan dan kepala yang mendorong bergantian membuat helai bergetar; ratakan antar bingkai.
        const len = tail.distanceTo(base);
        tail.lerp(last, Math.exp(-this.dt * 14)).sub(base).setLength(len).add(base);
      }
      last.copy(tail);
    };
  }
}
