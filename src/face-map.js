/** Mengubah blendshape MediaPipe (penamaan ARKit) menjadi ekspresi avatar. */

const LR = (n) => [`${n}Left`, `${n}Right`];
export const ARKIT = [
  'browInnerUp', ...LR('browDown'), ...LR('browOuterUp'),
  'cheekPuff', ...LR('cheekSquint'),
  ...LR('eyeBlink'), ...LR('eyeLookDown'), ...LR('eyeLookIn'), ...LR('eyeLookOut'), ...LR('eyeLookUp'),
  ...LR('eyeSquint'), ...LR('eyeWide'),
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', ...LR('mouthDimple'), ...LR('mouthFrown'), 'mouthFunnel', 'mouthLeft',
  ...LR('mouthLowerDown'), ...LR('mouthPress'), 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper',
  'mouthShrugLower', 'mouthShrugUpper', ...LR('mouthSmile'), ...LR('mouthStretch'), ...LR('mouthUpperUp'),
  ...LR('noseSneer'), 'tongueOut',
];

export const VISEMES = ['aa', 'ih', 'ou', 'ee', 'oh'];
export const EMOTIONS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'];

const ALIASES = {
  aa: ['aa', 'a', 'mtha', 'fclmtha', 'visemeaa', 'mouthopen', 'moutha', 'あ'],
  ih: ['ih', 'i', 'mthi', 'fclmthi', 'visemei', 'visemeih', 'mouthi', 'い'],
  ou: ['ou', 'u', 'mthu', 'fclmthu', 'visemeu', 'visemeou', 'mouthu', 'う'],
  ee: ['ee', 'e', 'mthe', 'fclmthe', 'visemee', 'visemeee', 'mouthe', 'え'],
  oh: ['oh', 'o', 'mtho', 'fclmtho', 'visemeo', 'visemeoh', 'moutho', 'お'],
  blink: ['blink', 'eyeclose', 'eyesclosed', 'fcleyeclose', 'blinkboth', 'まばたき'],
  blinkLeft: ['blinkleft', 'eyecloseleft', 'fcleyecloseleft', 'winkleft', 'eyeblinkleft'],
  blinkRight: ['blinkright', 'eyecloseright', 'fcleyecloseright', 'winkright', 'eyeblinkright'],
  happy: ['happy', 'joy', 'smile', 'fclalljoy', 'fclallfun'],
  angry: ['angry', 'fclallangry'],
  sad: ['sad', 'sorrow', 'fclallsorrow'],
  relaxed: ['relaxed', 'fun', 'fclallfun'],
  surprised: ['surprised', 'surprise', 'fclallsurprised'],
};

export function normalizeMorph(name) {
  return name.replace(/^.*\./, '')
    .replace(/([a-z])([LR])$/, '$1_$2')
    .toLowerCase()
    .replace(/[_\-\s]l$/, 'left').replace(/[_\-\s]r$/, 'right')
    .replace(/[^\p{L}]/gu, '');
}

/** @returns {{arkit: Record<string,string>, presets: Record<string,string>}} nama standar -> nama asli */
export function matchMorphs(names) {
  const byKey = new Map();
  for (const n of names) {
    const k = normalizeMorph(n);
    if (k && !byKey.has(k)) byKey.set(k, n);
  }
  const arkit = {};
  for (const n of ARKIT) {
    const hit = byKey.get(n.toLowerCase());
    if (hit) arkit[n] = hit;
  }
  const presets = {};
  for (const [preset, list] of Object.entries(ALIASES)) {
    const key = list.find((k) => byKey.has(k));
    if (key) presets[preset] = byKey.get(key);
  }
  return { arkit, presets };
}

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const remap = (v, lo, hi) => clamp((v - lo) / (hi - lo));

/** Tukar kiri dan kanan untuk mode cermin. */
export function mirrorShapes(shapes) {
  const out = {};
  for (const [k, v] of Object.entries(shapes)) {
    out[k.endsWith('Left') ? `${k.slice(0, -4)}Right` : k.endsWith('Right') ? `${k.slice(0, -5)}Left` : k] = v;
  }
  return out;
}

/**
 * @param {Record<string, number>} shapes blendshape MediaPipe
 * @param {object} opt pengaturan pengguna
 * @param {{metrics?: object|null, neutral?: {shapes: object, metrics: object}|null}} ref
 *   metrics = ukuran wajah saat ini, neutral = wajah santai hasil kalibrasi
 * @param {{Left:number, Right:number}|null} ref.eyes kelopak hasil EyeTracker
 */
export function solveFace(shapes, opt = {}, { metrics = null, neutral = null, eyes = null } = {}) {
  const { mouthGain = 1, blinkGain = 1, browGain = 1, smileGain = 1, linkBlink = false } = opt;
  const base = neutral?.shapes ?? {};
  // Kurangi ekspresi bawaan wajah santai, lalu regangkan sisanya ke 0..1.
  const s = (k) => {
    const v = shapes[k] ?? 0;
    const n = Math.min(base[k] ?? 0, 0.6);
    return k.startsWith('eyeLook') ? v : clamp((v - n) / (1 - n));
  };
  const avg = (k) => (s(`${k}Left`) + s(`${k}Right`)) / 2;
  const m = metrics && neutral?.metrics ? metrics : null;
  const n = neutral?.metrics;

  /* Mata */
  const blink = (side) => eyes?.[side] ?? remap(s(`eyeBlink${side}`) * blinkGain, 0.2, 0.62);
  let blinkLeft = blink('Left');
  let blinkRight = blink('Right');
  if (linkBlink) blinkLeft = blinkRight = Math.max(blinkLeft, blinkRight);
  const openEyes = 1 - Math.max(blinkLeft, blinkRight);

  /* Mulut */
  let jaw = remap(s('jawOpen'), 0.03, 0.55);
  let wide = 0;
  if (m) {
    jaw = Math.max(jaw * 0.75, remap(m.mouthOpen - n.mouthOpen, 0.015, 0.2));
    wide = (m.mouthWidth - n.mouthWidth) / Math.max(n.mouthWidth, 0.1);
  }
  const open = clamp(jaw * mouthGain);
  const narrow = m ? remap(-wide, 0.05, 0.28) : 0;
  const smile = clamp(remap(avg('mouthSmile'), 0.12, 0.7) * smileGain);
  const oh = Math.max(remap(s('mouthFunnel'), 0.12, 0.5), narrow * 0.8) * open;
  const ou = Math.max(remap(s('mouthPucker'), 0.35, 0.9), narrow * 0.7) * (1 - 0.6 * open);
  const ee = Math.max(remap(avg('mouthStretch'), 0.2, 0.7), remap(wide, 0.08, 0.3) * (1 - smile)) * 0.7;
  const ih = remap(avg('mouthUpperUp') + avg('mouthLowerDown'), 0.4, 1.2) * 0.6 * (1 - open);
  const aa = open * (1 - 0.8 * Math.max(oh, ou));
  const total = Math.max(1, aa + ih + ou + ee + oh);

  /* Alis */
  const inner = s('browInnerUp');
  const outer = avg('browOuterUp');
  const b = (v) => clamp(v * browGain);
  // Senyum lebar ikut menurunkan alis; tanpa peredam, avatar tampak marah saat pengguna tertawa.
  const browDown = b(remap(avg('browDown'), 0.12, 0.65)) * (1 - 0.8 * smile);
  const browUp = b(remap(Math.max(outer, (inner + outer) / 2), 0.08, 0.6)) * (1 - browDown);

  const detail = {
    browUp,
    browDown,
    browSad: b(remap(inner - outer, 0.15, 0.6)) * (1 - browDown),
    eyeWide: remap(avg('eyeWide'), 0.08, 0.5) * openEyes,
    squint: remap(avg('eyeSquint'), 0.25, 0.8) * openEyes,
    smile: smile * (1 - 0.5 * open),
    grin: smile * open,
    frown: remap(avg('mouthFrown'), 0.1, 0.6) * (1 - smile),
    sneer: remap(avg('noseSneer'), 0.15, 0.6),
    press: remap(avg('mouthPress'), 0.25, 0.8) * (1 - open),
    pout: remap(s('mouthShrugLower'), 0.3, 0.8) * (1 - open) * (1 - smile),
    puff: remap(s('cheekPuff'), 0.1, 0.6),
  };

  const arkit = {};
  for (const k of Object.keys(shapes)) arkit[k] = s(k);
  for (const k of Object.keys(arkit)) if (k.startsWith('brow')) arkit[k] = b(arkit[k]);
  Object.assign(arkit, {
    eyeBlinkLeft: blinkLeft, eyeBlinkRight: blinkRight,
    jawOpen: clamp(Math.max(s('jawOpen'), m ? jaw * 0.6 : 0) * mouthGain),
    mouthSmileLeft: clamp(s('mouthSmileLeft') * smileGain), mouthSmileRight: clamp(s('mouthSmileRight') * smileGain),
  });

  return {
    presets: {
      aa: aa / total, ih: ih / total, ou: ou / total, ee: ee / total, oh: oh / total,
      blinkLeft, blinkRight,
    },
    arkit,
    detail,
    open,
    smile,
    // Derajat; yaw positif = ke kiri karakter, pitch positif = ke bawah.
    gaze: {
      yaw: ((s('eyeLookOutLeft') - s('eyeLookInLeft') + s('eyeLookInRight') - s('eyeLookOutRight')) / 2) * 35,
      pitch: (avg('eyeLookDown') - avg('eyeLookUp')) * 25,
    },
  };
}

/** Morph rinci bawaan VRoid: detail -> [nama ternormalisasi, bobot]. */
const VROID_DETAIL = {
  browUp: [['fclbrwsurprised', 1]],
  browDown: [['fclbrwangry', 1]],
  browSad: [['fclbrwsorrow', 1]],
  eyeWide: [['fcleyespread', 0.8]],
  squint: [['fcleyefun', 0.5]],
  smile: [['fclmthfun', 0.9], ['fclbrwfun', 0.25]],
  grin: [['fclmthjoy', 0.45]],
  frown: [['fclmthsorrow', 0.7]],
  sneer: [['fclmthangry', 0.4]],
  press: [['fclmthclose', 0.6]],
  pout: [['fclmthup', 0.5]],
};

/** @returns {{detail:string, morph:string, weight:number}[]} morph rinci yang dimiliki model */
export function matchDetail(names) {
  const byKey = new Map(names.map((n) => [normalizeMorph(n), n]));
  return Object.entries(VROID_DETAIL).flatMap(([detail, list]) => list
    .filter(([key]) => byKey.has(key))
    .map(([key, weight]) => ({ detail, morph: byKey.get(key), weight })));
}
