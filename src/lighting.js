import * as THREE from 'three';

/** Lampu virtual: tiga lampu berwarna di sekitar karakter, dengan preset dan efek bergerak. */
export const LAMPS = ['Left', 'Right', 'Back'];

const preset = (left, right, back, base, effect = 'none') => ({
  vlLeftColor: left[0], vlLeft: left[1], vlRightColor: right[0], vlRight: right[1], vlBackColor: back[0], vlBack: back[1], vlBase: base, vlEffect: effect,
});
export const PRESETS = {
  studio: preset(['#ffe2c4', 0.6], ['#cfe0ff', 0.5], ['#ffffff', 1.2], 0.75),
  neon: preset(['#ff2fb3', 1.6], ['#19c8ff', 1.6], ['#8a4dff', 1.4], 0.3),
  sunset: preset(['#ff9a4d', 1.6], ['#7a6cff', 0.6], ['#ffcf70', 1.5], 0.4),
  moon: preset(['#7f9cff', 0.9], ['#3a4a96', 0.6], ['#c8d8ff', 1.4], 0.25),
  concert: preset(['#ff3b6b', 1.6], ['#3b7bff', 1.6], ['#ffe14d', 1.4], 0.25, 'cycle'),
  campfire: preset(['#ff7a1f', 1.6], ['#ff4a10', 0.7], ['#6a7cff', 0.5], 0.22, 'flicker'),
  storm: preset(['#8fa8ff', 0.5], ['#6a7ab8', 0.4], ['#dfe8ff', 0.8], 0.25, 'storm'),
  pastel: preset(['#ffb3da', 0.8], ['#b3e5ff', 0.8], ['#fff3c4', 1], 0.55, 'pulse'),
};
export const LIGHT_DEFAULTS = { vlight: false, vlPreset: 'neon', ...PRESETS.neon, vlSpeed: 1, vlBg: true };

/** Derau halus 0 sampai 1. */
const wobble = (t, seed) => 0.5 + 0.25 * Math.sin(t * 7.3 + seed) + 0.15 * Math.sin(t * 13.7 + seed * 2.1) + 0.1 * Math.sin(t * 23.1 + seed * 3.7);

/**
 * Pengali tiap lampu pada satu saat. Semua efek dijaga di bawah tiga kilatan per detik,
 * batas umum supaya tidak memicu kejang pada penonton yang peka cahaya.
 */
export class LightEffect {
  constructor(random = Math.random) {
    this.random = random;
    this.t = 0;
    this.flash = 0;
    this.next = 1;
    this.echo = -1;
    this.sound = 0;
    this.clock = 0;
    this.riseAt = -1;
  }

  step(name, dt, speed = 1, level = 0) {
    this.t += dt * speed;
    const { t } = this;
    const out = { left: 1, right: 1, back: 1, hue: 0, flash: 0 };
    if (name === 'pulse') {
      const w = (p) => 0.7 + 0.3 * Math.sin(t * 2 + p);
      Object.assign(out, { left: w(0), right: w(Math.PI), back: w(Math.PI / 2) });
    } else if (name === 'cycle') out.hue = (t * 0.08) % 1;
    else if (name === 'flicker') Object.assign(out, { left: 0.55 + 0.6 * wobble(t, 0), right: 0.55 + 0.6 * wobble(t, 4), back: 0.85 + 0.2 * wobble(t * 0.5, 9) });
    else if (name === 'storm') {
      // Satu sambaran = kilat utama dan satu susulan, lalu jeda minimal 2,5 detik.
      this.next -= dt * speed;
      if (this.echo > 0 && (this.echo -= dt) <= 0) this.flash = 0.7;
      if (this.next <= 0) {
        this.flash = 1;
        this.echo = 0.4;
        this.next = (2.5 + this.random() * 5) * Math.max(1, speed);
      }
      this.flash *= Math.exp(-dt * 9);
      out.flash = this.flash;
    } else if (name === 'sound') {
      // Kenaikan baru hanya boleh tiap 0,36 detik, jadi musik secepat apa pun tidak menjadi kedipan cepat.
      this.clock += dt;
      if (level > this.sound + 0.03 && this.clock - this.riseAt >= 0.36) { this.riseAt = this.clock; this.rising = true; }
      if (level < this.sound) {
        this.rising = false;
        this.sound += (level - this.sound) * (1 - Math.exp(-dt / 0.35));
      } else if (this.rising && this.clock - this.riseAt < 0.15) this.sound += (level - this.sound) * (1 - Math.exp(-dt / 0.05));
      const k = 0.3 + 1.2 * this.sound;
      Object.assign(out, { left: k, right: k, back: 0.6 + 0.8 * this.sound });
    }
    return out;
  }
}

/** Warna layar komputer, dibaca kecil-kecil di komputer ini saja. */
export class ScreenColors {
  constructor() {
    this.stream = null;
    this.at = 0;
    this.want = { left: new THREE.Color(0, 0, 0), right: new THREE.Color(0, 0, 0), back: new THREE.Color(0, 0, 0) };
  }

  async start(sourceId) {
    this.stop();
    const run = (this.run = {});
    const stream = await (sourceId
      ? navigator.mediaDevices.getUserMedia({
        audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, maxWidth: 320, maxHeight: 180, maxFrameRate: 10 } },
      })
      : navigator.mediaDevices.getDisplayMedia({ audio: false, video: { width: 320, frameRate: 10 } })); // versi web
    if (this.run !== run) { stream.getTracks().forEach((t) => t.stop()); return; } // dimatikan saat menunggu
    this.stream = stream;
    this.video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true });
    this.paint = Object.assign(document.createElement('canvas'), { width: 24, height: 12 }).getContext('2d', { willReadFrequently: true });
    await this.video.play();
  }

  stop() {
    this.run = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.video = null;
  }

  read(now) {
    if (!this.video || this.video.readyState < 2 || now - this.at < 100) return;
    this.at = now;
    this.paint.drawImage(this.video, 0, 0, 24, 12);
    averageSides(this.paint.getImageData(0, 0, 24, 12).data, 24, 12, this.want);
  }
}

/** Rata-rata sepertiga kiri, sepertiga kanan, dan seluruh gambar RGBA. */
export function averageSides(data, w, h, into) {
  const sum = { left: [0, 0, 0, 0], right: [0, 0, 0, 0], back: [0, 0, 0, 0] };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (const side of ['back', x < w / 3 ? 'left' : x >= (w * 2) / 3 ? 'right' : null]) {
        if (!side) continue;
        const s = sum[side];
        s[0] += data[i]; s[1] += data[i + 1]; s[2] += data[i + 2]; s[3]++;
      }
    }
  }
  for (const [side, [r, g, b, n]] of Object.entries(sum)) into[side].setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
  return into;
}

/*
 * Cahaya lampu ditambahkan sendiri di akhir shader. Shader anime VRM (MToon) menjumlahkan setiap lampu
 * ke seluruh permukaan, termasuk sisi gelapnya, sehingga lampu biasa hanya membuat kulit silau.
 */
const HEAD = `
uniform bool kiraOn;
uniform vec3 kiraColor[3];
uniform vec3 kiraDir[3];
`;
const BODY = `
#ifndef OUTLINE
if (kiraOn) {
  vec3 kiraAlbedo = diffuseColor.rgb;
  vec3 kiraView = normalize(vViewPosition);
  vec3 kiraN = dot(normal, kiraView) < 0.0 ? -normal : normal; // sebagian model game menyimpan arah permukaan terbalik
  float kiraEdge = 1.0 - max(dot(kiraN, kiraView), 0.0);
  vec3 kiraAdd = (kiraAlbedo * 0.85 + 0.04) * (
    kiraColor[0] * smoothstep(-0.1, 0.8, dot(kiraN, kiraDir[0])) +
    kiraColor[1] * smoothstep(-0.1, 0.8, dot(kiraN, kiraDir[1])));
  kiraAdd += (kiraAlbedo * 0.6 + 0.15) * kiraColor[2] * smoothstep(0.45, 0.95, kiraEdge) * smoothstep(-0.4, 0.5, dot(kiraN, kiraDir[2]));
  vec3 kiraNow = min(gl_FragColor.rgb, vec3(1.0));
  gl_FragColor.rgb = kiraNow + (1.0 - kiraNow) * (1.0 - exp(-kiraAdd));
}
#endif
`;
/** Sisipkan lampu ke kode shader; null bila shader ini tidak punya arah permukaan. */
export function patchShader(code) {
  if (code.includes('kiraOn') || !code.includes('normal_fragment_begin')) return null;
  const opaque = '#include <opaque_fragment>';
  if (code.includes(opaque)) return HEAD + code.replace(opaque, opaque + BODY);
  const i = code.lastIndexOf('postCorrection();'); // MToon
  return i < 0 ? null : HEAD + code.slice(0, i) + BODY + code.slice(i);
}

const HSL = {};
export class LightRig {
  constructor(scene) {
    this.key = new THREE.DirectionalLight(0xffffff, 2);
    this.fill = new THREE.HemisphereLight(0xffffff, 0x9aa2b5, 1);
    const lamp = (x, y, z) => ({ color: new THREE.Color(), intensity: 0, dir: new THREE.Vector3(x, y, z).normalize() });
    this.lamps = { left: lamp(-1, 0.35, 0.25), right: lamp(1, 0.35, 0.25), back: lamp(0.1, 0.7, -1) };
    this.uniforms = {
      kiraOn: { value: false },
      kiraColor: { value: [0, 1, 2].map(() => new THREE.Vector3()) },
      kiraDir: { value: [0, 1, 2].map(() => new THREE.Vector3()) },
    };
    scene.add(this.key, this.key.target, this.fill);
    this.effect = new LightEffect();
    this.screen = new ScreenColors();
    this.glow = new THREE.Color();
    this.dim = 1;
    this.lit = false;
  }

  /** Pasang lampu pada semua material karakter; panggil sebelum karakter digambar pertama kali. */
  attach(root) {
    root.traverse((o) => {
      for (const m of o.isMesh ? [].concat(o.material) : []) {
        if (m.userData.kira) continue;
        m.userData.kira = true;
        const compile = m.onBeforeCompile;
        const cacheKey = m.customProgramCacheKey;
        m.onBeforeCompile = (shader, renderer) => {
          compile.call(m, shader, renderer);
          const code = patchShader(shader.fragmentShader);
          if (!code) return;
          shader.fragmentShader = code;
          Object.assign(shader.uniforms, this.uniforms);
        };
        m.customProgramCacheKey = () => `${cacheKey.call(m)}|kira`;
        m.needsUpdate = true;
      }
    });
  }

  /** Arah lampu mengikuti ruangan, bukan kamera. */
  aim(camera) {
    LAMPS.forEach((name, i) => {
      const l = this.lamps[name.toLowerCase()];
      this.uniforms.kiraColor.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
      this.uniforms.kiraDir.value[i].copy(l.dir).transformDirection(camera.matrixWorldInverse);
    });
    this.uniforms.kiraOn.value = this.lit;
  }

  /** @returns {boolean} true bila latar perlu digambar ulang */
  update(S, dt, level = 0) {
    const a = THREE.MathUtils.degToRad(S.lightAngle);
    this.key.position.set(Math.sin(a) * 3, 2.6, Math.cos(a) * 3);
    this.key.target.position.set(0, 1.2, 0);
    const base = S.vlight ? S.vlBase : 1;
    this.key.intensity = 2 * S.light * base;
    this.fill.intensity = 1.1 * S.light * (S.vlight ? 0.15 + 0.85 * base : 1);
    this.applyFollow(S);
    const was = this.lit;
    this.lit = S.vlight;
    if (!S.vlight) {
      for (const l of Object.values(this.lamps)) l.intensity = 0;
      this.dim = 1;
      this.glow.setRGB(0, 0, 0);
      return was;
    }
    const e = this.effect.step(S.vlEffect, dt, S.vlSpeed, level);
    const fromScreen = S.vlEffect === 'screen' && this.screen.stream;
    if (fromScreen) this.screen.read(performance.now());
    this.glow.setRGB(0, 0, 0);
    for (const name of LAMPS) {
      const side = name.toLowerCase();
      const l = this.lamps[side];
      let power = S[`vl${name}`] * e[side];
      if (fromScreen) {
        // Warna dijadikan terang penuh; terang layarnya menjadi kekuatan lampu.
        const c = this.screen.want[side];
        const max = Math.max(c.r, c.g, c.b, 0.02);
        const k = 1 - Math.exp(-dt * 3);
        const shown = (this.shown ??= {})[side] ??= { color: new THREE.Color(1, 1, 1), power: 0 };
        shown.color.lerp(new THREE.Color(c.r / max, c.g / max, c.b / max), k);
        shown.power += (Math.sqrt(max) - shown.power) * k;
        l.color.copy(shown.color);
        power *= 1.3 * shown.power;
      } else {
        l.color.set(S[`vl${name}Color`]);
        if (e.hue) { l.color.getHSL(HSL); l.color.setHSL((HSL.h + e.hue) % 1, HSL.s, HSL.l); }
      }
      l.intensity = power;
      this.glow.add(l.color.clone().multiplyScalar(power / 3));
    }
    if (e.flash > 0.001) {
      this.key.intensity += 1.8 * e.flash;
      this.lamps.back.intensity += 2.5 * e.flash;
      this.glow.add(new THREE.Color(0.75, 0.82, 1).multiplyScalar(2.2 * e.flash));
    }
    this.dim = Math.min(1, 0.35 + 0.65 * base + 0.5 * e.flash);
    return true;
  }

  /** Cahaya ruangan dari kamera: arah, warna, dan terang lampu utama mengikutinya. */
  applyFollow(S) {
    const f = this.follow;
    if (!f) {
      this.key.color.set(0xffffff);
      this.fill.color.set(0xffffff);
      return;
    }
    this.key.target.position.copy(f.at);
    this.key.position.copy(f.dir).multiplyScalar(4).add(f.at);
    this.key.color.copy(f.color);
    this.fill.color.copy(f.color);
    // Makin terarah cahayanya, makin kuat beda sisi terang dan gelap.
    this.key.intensity = 2 * S.light * f.level * (0.75 + 0.5 * f.strength);
    this.fill.intensity = 1.1 * S.light * f.level * (1 - 0.5 * f.strength);
  }

  /** Warna latar yang ikut terkena lampu. */
  tint(target, hex) {
    return target.set(hex).multiplyScalar(this.dim).add(this.glow.clone().multiplyScalar(0.1));
  }
}
