import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { BodyShape } from './body-shape.js';
import { HairPhysics } from './hair.js';
import { ALL_BONES, guessBones } from './bone-map.js';
import { matchTexture } from './texture-match.js';
import { tr } from './i18n.js';
import { ClipSource } from './motions.js';
import { EMOTIONS, VISEMES, matchDetail, matchMorphs } from './face-map.js';

const RAD = Math.PI / 180;
const HEIGHT = 1.6;

function disposeTree(root) {
  VRMUtils.deepDispose(root);
}

/** Morph rinci (alis, kelopak, bibir) dan morph ARKit yang ditulis langsung ke mesh. */
class MorphLayer {
  constructor(root) {
    this.meshes = [];
    root.traverse((o) => { if (o.morphTargetInfluences && o.morphTargetDictionary) this.meshes.push(o); });
    this.names = [...new Set(this.meshes.flatMap((m) => Object.keys(m.morphTargetDictionary)))];
    const { arkit, presets } = matchMorphs(this.names);
    this.arkit = Object.keys(arkit).length >= 20 ? arkit : null;
    this.presets = presets;
    this.detail = this.arkit ? [] : matchDetail(this.names);
    this.values = new Map();
  }

  /** Kumpulkan bobot; ekspresi yang dipicu pengguna meredam detail agar bentuknya tidak bertumpuk. */
  collect(face, emotions) {
    this.values.clear();
    const free = 1 - 0.8 * Math.max(0, ...Object.values(emotions));
    if (this.arkit) for (const [k, n] of Object.entries(this.arkit)) this.add(n, face.arkit[k] ?? 0);
    for (const d of this.detail) this.add(d.morph, (face.detail?.[d.detail] ?? 0) * d.weight * free);
  }

  add(name, v) { this.values.set(name, Math.min(1, (this.values.get(name) ?? 0) + v)); }

  /** @param {(mesh, index) => boolean} additive morph yang sudah diisi pihak lain pada frame ini */
  write(additive = () => false) {
    for (const m of this.meshes) {
      for (const [name, v] of this.values) {
        const i = m.morphTargetDictionary[name];
        if (i === undefined) continue;
        m.morphTargetInfluences[i] = additive(m, i) ? Math.min(1, m.morphTargetInfluences[i] + v) : v;
      }
    }
  }
}

/** Arah tiap ruas ibu jari pada pose T, supaya ibu jari mengikuti arah asli tangan pengguna. */
function thumbDirections(positionOf) {
  const out = {};
  for (const side of ['left', 'right']) {
    const [a, b, c] = ['Metacarpal', 'Proximal', 'Distal'].map((s) => positionOf(`${side}Thumb${s}`));
    if (!a || !b || !c) continue;
    const first = b.clone().sub(a).normalize();
    const second = c.clone().sub(b).normalize();
    if (first.lengthSq() && second.lengthSq()) out[side] = [first, second, second.clone()];
  }
  return out;
}

/** Avatar VRM: memakai rig ternormalisasi, ekspresi, dan fisika rambut dari three-vrm. */
class VrmAvatar {
  constructor(vrm) {
    this.vrm = vrm;
    this.kind = `VRM ${vrm.meta?.metaVersion === '0' ? '0.x' : '1.0'}`;
    this.title = vrm.meta?.name || vrm.meta?.title || '';
    this.flip = vrm.meta?.metaVersion === '0';
    VRMUtils.rotateVRM0(vrm);
    this.root = vrm.scene;
    this.root.traverse((o) => { o.frustumCulled = false; });
    if (vrm.lookAt) vrm.lookAt.target = null;
    this.bones = new Set(ALL_BONES.filter((b) => vrm.humanoid.getNormalizedBoneNode(b)));
    this.nodeNames = [];
    this.boneNames = null;

    const em = vrm.expressionManager;
    const names = em ? em.expressions.map((e) => e.expressionName) : [];
    const { arkit } = matchMorphs(names);
    this.arkit = Object.keys(arkit).length >= 20 ? arkit : null;
    this.names = new Set(names);
    this.emotions = EMOTIONS.filter((e) => this.names.has(e));
    this.hipsRest = vrm.humanoid.getNormalizedBoneNode('hips')?.position.clone();
    this.layer = new MorphLayer(this.root);
    this.bound = new Map();
    for (const e of em?.expressions ?? []) for (const b of e.binds) {
      for (const p of b.primitives ?? []) {
        if (!this.bound.has(p)) this.bound.set(p, new Set());
        this.bound.get(p).add(b.index);
      }
    }
    // Sebagian ekspor punya ekspresi kedip sebelah yang kosong, atau hanya kedip dua mata; pakai morph kelopaknya langsung.
    const works = (n) => em?.expressions.some((e) => e.expressionName === n && e.binds.length);
    const { blinkLeft, blinkRight } = this.layer.presets;
    this.lids = works('blinkLeft') && works('blinkRight') ? 'expression' : blinkLeft && blinkRight ? 'morph' : 'both';
    this.measureLegs();
    this.thumbRest = thumbDirections((b) => vrm.humanoid.getNormalizedBoneNode(b)?.getWorldPosition(new THREE.Vector3()));
    this.hair = new HairPhysics(this, vrm.springBoneManager);
    this.shape = new BodyShape(this);
  }

  /** Tulang yang digerakkan aplikasi, dan tulang asli yang memengaruhi mesh. */
  node(bone) { return this.vrm.humanoid.getNormalizedBoneNode(bone); }
  skinNode(bone) { return this.vrm.humanoid.getRawBoneNode(bone); }

  measureLegs() {
    this.root.updateMatrixWorld(true);
    const at = (b) => this.vrm.humanoid.getNormalizedBoneNode(b)?.getWorldPosition(new THREE.Vector3());
    const [u, l, f] = ['leftUpperLeg', 'leftLowerLeg', 'leftFoot'].map(at);
    this.legLength = u && l && f ? [u.distanceTo(l), l.distanceTo(f)] : null;
  }

  worldOf(bone, target = new THREE.Vector3()) {
    const n = this.vrm.humanoid.getRawBoneNode(bone);
    return n ? n.getWorldPosition(target) : null;
  }

  setBone(name, q) {
    const n = this.vrm.humanoid.getNormalizedBoneNode(name);
    if (!n) return;
    n.quaternion.copy(q);
    if (this.flip) { n.quaternion.x *= -1; n.quaternion.z *= -1; }
  }

  setHipsOffset(o) {
    const n = this.vrm.humanoid.getNormalizedBoneNode('hips');
    const s = this.flip ? -1 : 1;
    if (n) n.position.set(this.hipsRest.x + o.x * s, this.hipsRest.y + o.y, this.hipsRest.z + o.z * s);
  }

  setFace(face, emotions) {
    const em = this.vrm.expressionManager;
    this.layer.collect(face, emotions);
    if (this.arkit) this.layer.values.clear(); // ekspresi VRM sudah mencakup semuanya
    if (!em) return;
    if (this.layer.arkit && !this.arkit) {
      for (const v of [...VISEMES, 'blink', 'blinkLeft', 'blinkRight']) if (this.names.has(v)) em.setValue(v, 0);
    } else if (this.arkit) {
      for (const [k, n] of Object.entries(this.arkit)) em.setValue(n, face.arkit[k] ?? 0);
    } else {
      for (const v of VISEMES) em.setValue(v, face.presets[v]);
      if (this.lids === 'expression') {
        em.setValue('blinkLeft', face.presets.blinkLeft);
        em.setValue('blinkRight', face.presets.blinkRight);
      } else if (this.lids === 'morph') {
        this.layer.add(this.layer.presets.blinkLeft, face.presets.blinkLeft);
        this.layer.add(this.layer.presets.blinkRight, face.presets.blinkRight);
      } else em.setValue('blink', Math.min(face.presets.blinkLeft, face.presets.blinkRight));
    }
    for (const e of this.emotions) em.setValue(e, emotions[e] ?? 0);
  }

  setGaze(yaw, pitch) {
    const l = this.vrm.lookAt;
    if (l) { l.yaw = yaw; l.pitch = pitch; }
  }

  resetPhysics() { this.vrm.springBoneManager?.reset(); }
  update(dt) {
    this.vrm.update(dt);
    this.layer.write((mesh, i) => this.bound.get(mesh)?.has(i)); // setelah ekspresi VRM ditulis
  }
  get detailCount() { return (this.arkit || this.layer.arkit) ? 52 : this.layer.detail.length; }
  dispose() { disposeTree(this.root); }
}

/** Rangka humanoid dari sebuah berkas: tulang ditebak dari nama lalu dinormalkan ke pose T. */
export class RigBones {
  /** @param {Record<string, object>|null} fixed peta tulang yang sudah pasti (VRMA) */
  constructor(object, fixed = null) {
    this.root = new THREE.Group();
    this.root.add(object);
    const own = [];
    object.traverse((o) => own.push([o, o.position.clone(), o.quaternion.clone()]));
    if (fixed) { this.map = fixed; this.root.updateMatrixWorld(true); } else { this.findBones(object, {}); this.orient(); this.toTPose(); }
    this.captureRest();
    this.restHips = this.pos('hips');
    // Tulang yang tidak digerakkan berkas harus diam di pose asli berkasnya, bukan di pose T.
    for (const [o, p, q] of own) { o.position.copy(p); o.quaternion.copy(q); }
    this.root.updateMatrixWorld(true);
  }

  findBones(object, override) {
    const skinBones = new Set();
    object.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.bones.forEach((b) => skinBones.add(b)); });
    const nodes = [];
    const walk = (o, depth) => {
      if (o.isBone || skinBones.has(o) || (!skinBones.size && !o.isMesh && o !== object)) nodes.push({ name: o.name, depth, object: o });
      o.children.forEach((c) => walk(c, depth + 1));
    };
    walk(object, 0);
    this.nodeNames = nodes.map((n) => n.name);

    this.map = {};
    for (const [bone, i] of Object.entries(guessBones(nodes))) this.map[bone] = nodes[i].object;
    for (const [bone, name] of Object.entries(override)) {
      if (name === '') delete this.map[bone];
      else {
        const n = nodes.find((x) => x.name === name);
        if (n) this.map[bone] = n.object;
      }
    }
    this.boneNames = Object.fromEntries(Object.entries(this.map).map(([b, o]) => [b, o.name]));
    this.bones = new Set(Object.keys(this.map));
  }

  pos(bone) {
    return this.map[bone]?.getWorldPosition(new THREE.Vector3()) ?? null;
  }

  /** Tegakkan karakter dan hadapkan ke +Z memakai letak tulangnya. */
  orient() {
    this.root.updateMatrixWorld(true);
    const low = this.pos('hips');
    const high = this.pos('head') ?? this.pos('neck');
    const l = this.pos('leftUpperArm') ?? this.pos('leftUpperLeg');
    const r = this.pos('rightUpperArm') ?? this.pos('rightUpperLeg');
    if (!low || !high || !l || !r) return;
    const up = high.sub(low).normalize();
    // Hanya koreksi per 90 derajat, supaya postur bawaan yang sedikit condong tidak ikut diluruskan.
    const snap = (v) => {
      const a = ['x', 'y', 'z'].reduce((m, k) => (Math.abs(v[k]) > Math.abs(v[m]) ? k : m), 'x');
      const out = new THREE.Vector3();
      out[a] = Math.sign(v[a]);
      return out;
    };
    const y = snap(up);
    const x = snap(l.sub(r).projectOnPlane(y));
    if (Math.abs(x.dot(y)) > 0.5) return;
    const z = new THREE.Vector3().crossVectors(x, y);
    const m = new THREE.Matrix4().makeBasis(x, y, z).transpose();
    this.root.quaternion.setFromRotationMatrix(m);
  }

  rotateWorld(node, q) {
    const p = node.parent.getWorldQuaternion(new THREE.Quaternion());
    const w = node.getWorldQuaternion(new THREE.Quaternion());
    node.quaternion.copy(p.invert().multiply(q).multiply(w));
    node.updateWorldMatrix(false, true);
  }

  toTPose() {
    const align = (from, to, target) => {
      const a = this.pos(from);
      const b = this.pos(to);
      if (!a || !b) return;
      const d = b.sub(a);
      if (d.lengthSq() < 1e-10) return;
      this.rotateWorld(this.map[from], new THREE.Quaternion().setFromUnitVectors(d.normalize(), target));
    };
    for (const side of ['left', 'right']) {
      const x = new THREE.Vector3(side === 'left' ? 1 : -1, 0, 0);
      align(`${side}UpperArm`, `${side}LowerArm`, x);
      align(`${side}LowerArm`, `${side}Hand`, x);
      align(`${side}Hand`, `${side}MiddleProximal`, x);
    }
  }

  captureRest() {
    this.root.updateMatrixWorld(true);
    this.rest = {};
    for (const [bone, node] of Object.entries(this.map)) {
      this.rest[bone] = {
        parentInv: node.parent.getWorldQuaternion(new THREE.Quaternion()).invert(),
        world: node.getWorldQuaternion(new THREE.Quaternion()),
      };
    }
    const hips = this.map.hips;
    if (hips) {
      this.hipsRest = hips.position.clone();
      // Geseran di ruang dunia -> ruang induk pinggul (termasuk skala cm pada FBX).
      this.hipsLinear = new THREE.Matrix3().setFromMatrix4(hips.parent.matrixWorld).invert();
    }
    this.thumbRest = thumbDirections((b) => this.pos(b));
    const [u, l, f] = ['leftUpperLeg', 'leftLowerLeg', 'leftFoot'].map((b) => this.pos(b));
    this.legLength = u && l && f ? [u.distanceTo(l), l.distanceTo(f)] : null;
  }
}

/** Avatar FBX/GLB biasa. */
class RigAvatar extends RigBones {
  constructor(object, kind, override = {}) {
    super(object, {}); // rangkanya dibaca di bawah, setelah ukurannya disamakan
    this.findBones(object, override);
    this.kind = kind;
    this.title = '';
    this.model = object;
    object.traverse((o) => { o.frustumCulled = false; });

    // Model game sering membawa mesh efek tanpa tekstur yang menutupi badan sebagai lapisan polos.
    const meshes = [];
    object.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const textured = (o) => [].concat(o.material).some((m) => m.map);
    if (meshes.some(textured)) {
      for (const o of meshes) if (!textured(o) && [o.name, ...[].concat(o.material).map((m) => m.name)].some((n) => /effect|avatar_default_mat/i.test(n))) o.visible = false;
    }

    this.orient();
    this.fit();
    this.toTPose();
    this.captureRest();
    this.matchFace();
    this.hair = new HairPhysics(this);
    this.cloth = new HairPhysics(this, null, { cloth: true });
    this.shape = new BodyShape(this);
  }

  node(bone) { return this.map[bone] ?? null; }
  skinNode(bone) { return this.map[bone] ?? null; }

  /** Samakan tinggi (FBX biasanya cm) dan taruh kaki di lantai. */
  fit() {
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root, true);
    const h = box.max.y - box.min.y;
    if (!(h > 0) || !Number.isFinite(h)) return;
    const s = HEIGHT / h;
    const hips = this.pos('hips') ?? box.getCenter(new THREE.Vector3());
    this.root.scale.setScalar(s);
    this.root.position.set(-hips.x * s, -box.min.y * s, -hips.z * s);
    this.root.updateMatrixWorld(true);
  }

  matchFace() {
    this.layer = new MorphLayer(this.root);
    this.arkit = this.layer.arkit;
    this.presets = this.layer.presets;
    this.emotions = EMOTIONS.filter((e) => this.presets[e]);
    this.hasMouth = Boolean(this.arkit?.jawOpen || this.presets.aa);
  }

  get detailCount() { return this.arkit ? 52 : this.layer.detail.length; }

  worldOf(bone, target = new THREE.Vector3()) {
    return this.map[bone]?.getWorldPosition(target) ?? null;
  }

  setBone(name, q) {
    const r = this.rest[name];
    if (r) this.map[name].quaternion.copy(r.parentInv).multiply(q).multiply(r.world);
  }

  setHipsOffset(o) {
    if (this.hipsRest) this.map.hips.position.copy(o).applyMatrix3(this.hipsLinear).add(this.hipsRest);
  }

  setFace(face, emotions) {
    this.layer.collect(face, emotions);
    const add = (n, v) => { if (n) this.layer.add(n, v); };
    if (!this.arkit) {
      const p = this.presets;
      const mouthOnly = !p.ih && !p.ou && !p.oh;
      for (const v of VISEMES) add(p[v], mouthOnly && v === 'aa' ? face.open : face.presets[v]);
      if (p.blinkLeft && p.blinkRight) {
        add(p.blinkLeft, face.presets.blinkLeft);
        add(p.blinkRight, face.presets.blinkRight);
      } else add(p.blink, Math.min(face.presets.blinkLeft, face.presets.blinkRight));
    }
    for (const e of this.emotions) add(this.presets[e], emotions[e] ?? 0);
    this.layer.write();
    if (!this.hasMouth && this.map.jaw) {
      this.setBone('jaw', new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), face.open * 18 * RAD));
    }
  }

  setGaze(yaw, pitch) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.5 * RAD, yaw * 0.5 * RAD, 0, 'YXZ'));
    this.setBone('leftEye', q);
    this.setBone('rightEye', q);
  }

  resetPhysics() { this.hair.manager.reset(); this.cloth.manager.reset(); }
  update(dt) {
    this.hair.manager.update(dt);
    const still = this.sway === false;
    if (!still) this.cloth.manager.update(dt);
    else if (!this.still) this.cloth.manager.reset(); // baru dimatikan: kembali ke bentuk asli
    this.still = still;
  }
  dispose() { disposeTree(this.root); }
}

const READABLE = /\.(png|jpe?g|webp|bmp|gif|tga)$/i;
const SLOTS = ['map', 'normalMap', 'bumpMap', 'specularMap', 'emissiveMap', 'alphaMap', 'aoMap', 'displacementMap', 'envMap', 'lightMap'];

/** Pemuat tekstur FBX: mencari berkas yang diminta di antara gambar yang ada, apa pun nama foldernya. */
class TextureFinder extends THREE.Loader {
  constructor(manager, files, opt, tga = false) {
    super(manager);
    Object.assign(this, { files, opt, tga, jobs: [] });
  }

  open(url, tga) {
    let done;
    this.jobs.push(new Promise((r) => { done = r; }));
    const t = new (tga ? TGALoader : THREE.TextureLoader)(this.manager).load(url, done, undefined, () => { t.userData.missing = true; done(); });
    return t;
  }

  load(name) {
    if (/^(blob|data):/.test(name)) return this.open(name, this.tga);
    const hit = matchTexture(name, this.files, this.opt);
    if (hit) return this.open(hit.url, /\.tga$/i.test(hit.name));
    const t = new THREE.Texture();
    t.userData.missing = true;
    return t;
  }
}

async function loadFbx(url, { textures = [], loose = false } = {}) {
  const manager = new THREE.LoadingManager();
  const files = textures.filter((f) => READABLE.test(f.name));
  const finder = new TextureFinder(manager, files, { loose });
  const embedded = new TextureFinder(manager, files, { loose }, true);
  manager.addHandler(/\.tga$/i, embedded);
  manager.addHandler(/./, finder);
  const object = await new FBXLoader(manager).loadAsync(url);
  await Promise.all([...finder.jobs, ...embedded.jobs]);

  const lights = [];
  const materials = new Set();
  object.traverse((o) => {
    if (o.isLight || o.isCamera) lights.push(o);
    if (o.isMesh) for (const m of [].concat(o.material)) materials.add(m);
  });
  lights.forEach((l) => l.removeFromParent()); // cahaya bawaan adegan akan menumpuk dengan cahaya aplikasi
  const cache = new Map();
  let bare = 0;
  for (const m of materials) {
    // Gambar yang gagal dimuat membuat bagian itu hitam, jadi lepaskan.
    for (const s of SLOTS) if (m[s]?.userData.missing || (m[s] && !m[s].image)) { if (s === 'map') m.userData.lostMap = true; m[s] = null; }
    if (!m.map && 'map' in m) {
      const hit = matchTexture(m.name, files, { loose });
      if (hit) {
        if (!cache.has(hit.url)) {
          const t = finder.open(hit.url, /\.tga$/i.test(hit.name));
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          cache.set(hit.url, t);
        }
        m.map = cache.get(hit.url);
      } else if (m.userData.lostMap) bare++;
    }
    if (m.map) {
      // Di FBX, tekstur menggantikan warna dasar; three.js mengalikannya sehingga warnanya bergeser.
      m.color?.set(0xffffff);
      m.vertexColors = false; // pada model game, warna titik berisi data lain (tebal garis, bayangan)
      if (!m.emissiveMap) m.emissive?.set(0x000000);
    }
    // Kilap bawaan eksportir membuat kulit dan kain tampak seperti plastik.
    if (m.specular && !m.specularMap) { m.specular.setScalar(0.03); m.shininess = Math.min(m.shininess, 15); }
    m.needsUpdate = true;
  }
  await Promise.all(finder.jobs);
  return { object, bare };
}

export class AvatarLoader {
  constructor(renderer) {
    this.manager = new THREE.LoadingManager();
    this.manager.addHandler(/\.tga$/i, new TGALoader(this.manager));
    this.gltf = new GLTFLoader(this.manager)
      .setDRACOLoader(new DRACOLoader(this.manager).setDecoderPath(new URL('draco/', document.baseURI).href))
      .setKTX2Loader(new KTX2Loader(this.manager).setTranscoderPath(new URL('basis/', document.baseURI).href).detectSupport(renderer))
      .setMeshoptDecoder(MeshoptDecoder)
      .register((parser) => new VRMLoaderPlugin(parser));
  }

  /** Isi berkas apa adanya, untuk properti. */
  async loadObject(info) {
    return info.ext === 'fbx' ? (await loadFbx(info.url, info)).object : (await this.gltf.loadAsync(info.url)).scene;
  }

  /** Gerakan dari VRMA, FBX, atau GLB. */
  async loadMotion(info) {
    if (info.ext === 'fbx') {
      const object = await new FBXLoader(this.manager).loadAsync(info.url);
      return this.motionFrom(new RigBones(object), object.animations);
    }
    const gltf = await this.gltf.loadAsync(info.url);
    const ext = gltf.parser.json.extensions?.VRMC_vrm_animation;
    if (!ext) return this.motionFrom(new RigBones(gltf.scene), gltf.animations);
    const node = (i) => gltf.parser.getDependency('node', i);
    const map = {};
    for (const [bone, { node: i }] of Object.entries(ext.humanoid?.humanBones ?? {})) if (ALL_BONES.includes(bone)) map[bone] = await node(i);
    const faces = {};
    for (const [name, { node: i }] of Object.entries(ext.expressions?.preset ?? {})) if (EMOTIONS.includes(name)) faces[name] = await node(i);
    return this.motionFrom(new RigBones(gltf.scene, map), gltf.animations, faces);
  }

  motionFrom(rig, clips, faces) {
    const clip = [...clips].sort((a, b) => b.duration - a.duration)[0];
    if (!clip?.tracks.length || !(clip.duration > 0)) throw new Error(tr`Berkas ini tidak berisi gerakan`);
    if (!rig.map.hips || !['leftUpperArm', 'rightUpperArm', 'spine'].some((b) => rig.map[b])) throw new Error(tr`Tulang di berkas gerakan ini tidak dikenali`);
    return new ClipSource(rig, clip, faces);
  }

  async load(url, ext, override, extra) {
    if (ext === 'fbx') {
      const { object, bare } = await loadFbx(url, extra);
      const avatar = new RigAvatar(object, 'FBX', override);
      avatar.missingTextures = bare;
      return avatar;
    }
    const gltf = await this.gltf.loadAsync(url);
    const vrm = gltf.userData.vrm;
    if (!vrm) return new RigAvatar(gltf.scene, ext.toUpperCase(), override);
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    return new VrmAvatar(vrm);
  }
}

export { RigAvatar };
