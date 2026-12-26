/** Properti: benda 3D yang menempel di tangan, kepala, atau badan avatar. */
import { Box3, Euler, Group, MathUtils, PerspectiveCamera, Quaternion, Raycaster, Scene, HemisphereLight, Vector3 } from 'three';
import { tr } from './i18n.js';

export const PLACES = [
  ['rightHand', tr`Tangan kanan`], ['leftHand', tr`Tangan kiri`], ['head', tr`Atas kepala`], ['face', tr`Wajah`], ['back', tr`Punggung`], ['hips', tr`Pinggul`],
];
export const PROP_ZERO = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, size: 1 };
export const MAX_PROPS = 12;
const TYPICAL = { rightHand: 0.35, leftHand: 0.35, head: 0.3, face: 0.17, back: 0.7, hips: 0.3 };
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

/** Catat sikap asal tulang selagi avatar masih berpose T; dipanggil tepat setelah karakter dimuat. */
export function captureAnchors(avatar) {
  avatar.root.updateMatrixWorld(true);
  const at = {};
  for (const b of ['rightHand', 'leftHand', 'head', 'upperChest', 'chest', 'spine', 'hips', 'leftEye', 'rightMiddleProximal', 'leftMiddleProximal']) {
    const n = avatar.skinNode(b);
    if (n) at[b] = { node: n, pos: n.getWorldPosition(V()), quat: n.getWorldQuaternion(new Quaternion()), scale: n.getWorldScale(V()).x || 1 };
  }
  const top = new Box3().setFromObject(avatar.root).max.y;
  const crown = at.head ? MathUtils.clamp(top - at.head.pos.y, 0.12, 0.3) : 0.2;
  avatar.anchors = { at, crown, face: at.head && faceFront(avatar.root, at, crown) };
}

/** Letak pangkal hidung terhadap tulang kepala: permukaan pertama di depan mata, supaya kacamata tidak tenggelam dan poni tidak ikut terhitung. */
function faceFront(root, at, crown) {
  const eye = at.leftEye?.pos.clone().sub(at.head.pos) ?? V(0, Math.min(crown * 0.35, 0.062), 0.02);
  const from = at.head.pos.clone().add(V(0, eye.y, 1));
  const meshes = [];
  root.traverseVisible((o) => { if (o.isMesh) meshes.push(o); });
  const hits = new Raycaster(from, V(0, 0, -1), 0, 1).intersectObjects(meshes, false).map((h) => h.point.z - at.head.pos.z);
  const front = hits.filter((z) => z > Math.max(eye.z, 0.02) && z < crown);
  return V(0, eye.y, (front.length ? Math.min(...front) : Math.max(eye.z, 0) + 0.06) + 0.012);
}

/** @returns {{bone:object, offset:Vector3, turn:Quaternion}|null} titik tempel dalam sumbu badan: x ke kiri avatar, y ke atas, z ke depan */
export function anchorOf(avatar, place) {
  const { at, crown, face } = avatar.anchors;
  const straight = new Quaternion();
  if (place === 'rightHand' || place === 'leftHand') {
    const h = at[place];
    if (!h) return null;
    const palm = at[place.replace('Hand', 'MiddleProximal')]?.pos.clone().sub(h.pos).multiplyScalar(0.75) ?? V(place === 'leftHand' ? 0.07 : -0.07);
    // Benda berdiri di genggaman: ujung atasnya ke arah ibu jari.
    return { bone: h, offset: palm.add(V(0, -0.025, 0)), turn: new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0)) };
  }
  if (place === 'back') { const c = at.upperChest ?? at.chest ?? at.spine; return c ? { bone: c, offset: V(0, 0.04, -0.12), turn: straight } : null; }
  if (place === 'hips') return at.hips ? { bone: at.hips, offset: V(0.15, 0, 0.02), turn: straight } : null;
  if (!at.head) return null;
  if (place === 'head') return { bone: at.head, offset: V(0, crown * 0.92, 0), turn: straight };
  return { bone: at.head, offset: face.clone(), turn: straight };
}

/** Skala agar benda berukuran wajar: berkas dalam sentimeter dikecilkan, yang ekstrem disamakan dengan ukuran lazim. */
export function fitScale(max, place) {
  if (!(max > 0) || !Number.isFinite(max)) return 1;
  if (max <= 2.5 && max >= 0.02) return 1;
  return max > 2.5 && max / 100 >= 0.02 && max / 100 <= 2.5 ? 0.01 : TYPICAL[place] / max;
}

/** Pusatkan benda pada titik pegangnya. Titik asal berkas dipakai bila memang berada di bendanya. */
function settle(object, place) {
  const inner = new Group();
  inner.add(object);
  inner.updateMatrixWorld(true);
  const box = new Box3().setFromObject(inner, true);
  if (box.isEmpty()) return null;
  const size = box.getSize(V());
  const max = Math.max(size.x, size.y, size.z);
  if (box.clone().expandByScalar(max * 0.05).distanceToPoint(V()) > 0) object.position.sub(box.getCenter(V()));
  inner.scale.setScalar(fitScale(max, place));
  inner.traverse((o) => { o.frustumCulled = false; if (o.isLight) o.visible = false; });
  return inner;
}

export class PropRig {
  /** @param {(prop:object) => Promise<object>} load memuat isi berkas menjadi Object3D @param {(root:object) => void} onReady */
  constructor(load, onReady) {
    this.load = load;
    this.onReady = onReady;
    this.items = new Map(); // id -> {holder, inner, job}
    this.avatar = null;
  }

  /** Muat benda sekali; @returns pesan galat bila gagal */
  async ensure(prop) {
    let it = this.items.get(prop.id);
    if (!it) {
      it = { holder: new Group(), inner: null };
      this.items.set(prop.id, it);
      it.job = this.load(prop).then((object) => {
        it.inner = settle(object, prop.place);
        if (!it.inner) throw new Error(tr`Berkas ini tidak berisi benda 3D`);
        it.holder.add(it.inner);
        this.onReady(it.inner);
      });
    }
    try { await it.job; } catch (e) { if (this.items.get(prop.id) === it) this.items.delete(prop.id); throw e; }
    return it;
  }

  /** Pasang semua benda yang menyala dan lepaskan sisanya. */
  sync(props, on) {
    for (const [id, it] of this.items) if (!on.includes(id) || !props.some((p) => p.id === id)) it.holder.removeFromParent();
    if (this.avatar) for (const p of props) if (on.includes(p.id) && this.items.get(p.id)?.inner) this.put(p);
  }

  put(p) {
    const { holder } = this.items.get(p.id) ?? {};
    const a = this.avatar && anchorOf(this.avatar, p.place);
    if (!holder) return;
    if (!a) { holder.removeFromParent(); return; }
    const toBone = a.bone.quat.clone().invert();
    const turn = a.turn.clone().multiply(new Quaternion().setFromEuler(new Euler(...['rx', 'ry', 'rz'].map((k) => p[k] * MathUtils.DEG2RAD), 'YXZ')));
    a.bone.node.add(holder);
    holder.position.copy(a.offset).add(V(p.x, p.y, p.z)).applyQuaternion(toBone).multiplyScalar(1 / a.bone.scale);
    holder.quaternion.copy(toBone).multiply(turn);
    holder.scale.setScalar(p.size / a.bone.scale);
  }

  /** Puncak benda di atas kepala, supaya topi ikut masuk bingkai. */
  top(list) {
    const worn = list.filter((p) => p.place === 'head').map((p) => this.items.get(p.id)?.holder).filter((h) => h?.parent);
    return Math.max(-Infinity, ...worn.map((h) => { h.updateWorldMatrix(true, true); return new Box3().setFromObject(h).max.y; }));
  }

  detach() { for (const it of this.items.values()) it.holder.removeFromParent(); }
  drop(id) { this.items.get(id)?.holder.removeFromParent(); this.items.delete(id); }

  /** Jalankan f tanpa benda terpasang, misalnya saat mengukur tinggi karakter. */
  without(f) {
    const back = [...this.items.values()].map((it) => [it.holder, it.holder.parent]);
    this.detach();
    try { return f(); } finally { for (const [h, p] of back) p?.add(h); }
  }

  /** Gambar kecil benda ini. Kanvas utama dipinjam, jadi pemanggil wajib menggambar ulang panggung sesudahnya. */
  thumb(id, renderer) {
    const it = this.items.get(id);
    if (!it?.inner) return '';
    const parent = it.holder.parent;
    it.holder.removeFromParent();
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0x888899, 3), it.inner);
    const [kept, spin] = [it.inner.position.clone(), it.inner.quaternion.clone()];
    it.inner.updateMatrixWorld(true);
    const box = new Box3().setFromObject(it.inner, true);
    const c = box.getCenter(V());
    const r = box.getSize(V()).length() / 2 || 0.1;
    const size = renderer.getSize(V().set(0, 0, 0));
    const cam = new PerspectiveCamera(30, size.x / size.y, r / 50, r * 50);
    const d = (r / Math.sin(MathUtils.degToRad(15))) * Math.max(1, 1 / cam.aspect);
    cam.position.copy(c).add(V(0.5, 0.35, 1).normalize().multiplyScalar(d));
    cam.lookAt(c);
    renderer.render(scene, cam);
    const out = Object.assign(document.createElement('canvas'), { width: 192, height: 108 });
    const g = out.getContext('2d');
    g.fillStyle = '#5a5a68';
    g.fillRect(0, 0, 192, 108);
    const k = Math.min(192 / size.x, 108 / size.y) * (size.x < size.y ? size.y / size.x : 1);
    g.drawImage(renderer.domElement, (192 - size.x * k) / 2, (108 - size.y * k) / 2, size.x * k, size.y * k);
    it.inner.position.copy(kept);
    it.inner.quaternion.copy(spin);
    it.holder.add(it.inner);
    parent?.add(it.holder);
    return out.toDataURL('image/jpeg', 0.8);
  }
}
