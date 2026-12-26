import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { LIGHT_DEFAULTS, LightEffect, LightRig, PRESETS, averageSides, patchShader } from '../src/lighting.js';

const S = (extra) => ({ light: 1, lightAngle: 25, ...LIGHT_DEFAULTS, ...extra });

test('lampu virtual mati: cahaya sama seperti sebelum ada fitur ini', () => {
  const rig = new LightRig(new THREE.Scene());
  assert.equal(rig.update(S(), 0.016), false);
  assert.equal(rig.key.intensity, 2);
  assert.equal(rig.fill.intensity, 1.1);
  assert.ok(Object.values(rig.lamps).every((l) => l.intensity === 0));
  assert.equal(rig.tint(new THREE.Color(), '#3b4a5c').getHexString(), '3b4a5c');
});

test('dinyalakan lalu dimatikan mengembalikan latar, dan jumlah lampu tetap', () => {
  const scene = new THREE.Scene();
  const rig = new LightRig(scene);
  const n = scene.children.length;
  assert.equal(rig.update(S({ vlight: true }), 0.016), true);
  assert.equal(rig.lamps.left.color.getHexString(), 'ff2fb3');
  assert.ok(rig.lamps.left.dir.x < 0 && rig.lamps.right.dir.x > 0 && rig.lamps.back.dir.z < 0);
  const camera = new THREE.PerspectiveCamera();
  rig.aim(camera);
  assert.ok(rig.uniforms.kiraOn.value && rig.uniforms.kiraDir.value[0].x < 0);
  camera.position.set(0, 0, -2); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  rig.aim(camera);
  assert.ok(rig.uniforms.kiraDir.value[0].x > 0, 'dilihat dari belakang, lampu kiri ada di kanan layar');
  assert.equal(rig.update(S(), 0.016), true, 'satu kali lagi untuk memulihkan latar');
  assert.equal(rig.update(S(), 0.016), false);
  assert.equal(scene.children.length, n);
});

test('semua preset lengkap dan memakai efek yang dikenal', () => {
  const keys = Object.keys(PRESETS.neon).sort();
  for (const [name, p] of Object.entries(PRESETS)) {
    assert.deepEqual(Object.keys(p).sort(), keys, name);
    for (const c of [p.vlLeftColor, p.vlRightColor, p.vlBackColor]) assert.match(c, /^#[0-9a-f]{6}$/);
    assert.ok(['none', 'pulse', 'cycle', 'flicker', 'storm'].includes(p.vlEffect));
  }
});

/** Kilatan menurut WCAG: naik lalu turun sedikitnya 10% dari terang penuh. */
function flashesPerSecond(values, dt) {
  const ups = [];
  let low = values[0];
  let high = values[0];
  let rising = false;
  values.forEach((v, i) => {
    if (rising) { if (v > high) high = v; else if (high - v >= 0.1) { ups.push(i * dt); rising = false; low = v; } } else if (v < low) low = v;
    else if (v - low >= 0.1) { rising = true; high = v; }
  });
  return Math.max(0, ...ups.map((t) => ups.filter((u) => u >= t && u < t + 1).length));
}

test('petir, denyut, dan suara tidak berkedip lebih dari tiga kali per detik, juga pada kecepatan tertinggi', () => {
  const dt = 1 / 60;
  for (const speed of [0.25, 1, 3]) {
    for (const random of [() => 0, () => 0.5]) {
      const storm = new LightEffect(random);
      const v = Array.from({ length: 60 * 40 }, () => storm.step('storm', dt, speed).flash);
      assert.ok(Math.max(...v) > 0.8, 'petir harus terlihat');
      assert.ok(flashesPerSecond(v, dt) <= 3, `petir ${speed}`);
    }
    const pulse = new LightEffect();
    assert.ok(flashesPerSecond(Array.from({ length: 1200 }, () => pulse.step('pulse', dt, speed).left), dt) <= 3, `denyut ${speed}`);
  }
  for (const beat of [1, 2, 3, 4, 5, 6, 8, 12, 20]) {
    const s = new LightEffect();
    const v = Array.from({ length: 1200 }, (_, i) => s.step('sound', dt, 1, Math.floor(i * dt * beat * 2) % 2).left);
    assert.ok(flashesPerSecond(v, dt) <= 3, `suara ${beat} ketukan per detik`);
    if (beat <= 2) assert.ok(Math.max(...v) - Math.min(...v.slice(60)) > 0.5, 'ketukan biasa harus terlihat');
  }
  const held = new LightEffect();
  for (let i = 0; i < 300; i++) held.step('sound', dt, 1, 1);
  assert.ok(held.sound > 0.95, 'suara panjang tetap terang');
});

test('api unggun bergoyang tetapi tidak berkedip keras', () => {
  const f = new LightEffect();
  const v = Array.from({ length: 1200 }, () => f.step('flicker', 1 / 60, 3).left);
  assert.ok(Math.min(...v) > 0.5 && Math.max(...v) < 1.2);
  assert.ok(Math.max(...v) - Math.min(...v) > 0.2);
});

test('warna layar: kiri dan kanan dibaca terpisah', () => {
  const [w, h] = [24, 12];
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(i % w < w / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
  const c = averageSides(d, w, h, { left: new THREE.Color(), right: new THREE.Color(), back: new THREE.Color() });
  assert.equal(c.left.getHexString(), 'ff0000');
  assert.equal(c.right.getHexString(), '0000ff');
});

test('lampu tersisip di shader bawaan three.js, dan dilewati bila tidak ada arah permukaan', () => {
  for (const n of ['meshphong', 'meshstandard', 'meshlambert', 'meshtoon']) {
    const code = patchShader(THREE.ShaderLib[{ meshphong: 'phong', meshstandard: 'standard', meshlambert: 'lambert', meshtoon: 'toon' }[n]].fragmentShader);
    assert.ok(code?.indexOf('kiraAdd') > code.indexOf('#include <opaque_fragment>'), n);
    assert.equal(patchShader(code), null, 'tidak disisipkan dua kali');
  }
  assert.equal(patchShader(THREE.ShaderLib.basic.fragmentShader), null);
});
