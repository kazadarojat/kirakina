/** Menebak tulang humanoid dari nama (Mixamo, VRoid, Unreal, Blender/Rigify, 3ds Max Biped, Unity). */

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
export const SEGMENTS = {
  Thumb: ['Metacarpal', 'Proximal', 'Distal'],
  Index: ['Proximal', 'Intermediate', 'Distal'],
  Middle: ['Proximal', 'Intermediate', 'Distal'],
  Ring: ['Proximal', 'Intermediate', 'Distal'],
  Little: ['Proximal', 'Intermediate', 'Distal'],
};
const sided = (list) => ['left', 'right'].flatMap((s) => list.map((b) => s + b));

/** Tulang utama, sekaligus yang bisa dipetakan manual di UI. */
export const MAIN_BONES = [
  'hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'jaw',
  ...sided(['Eye', 'Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot']),
];
export const FINGER_BONES = sided(FINGERS.flatMap((f) => SEGMENTS[f].map((s) => f + s)));
export const ALL_BONES = [...MAIN_BONES, ...FINGER_BONES];

const PREFIX = /^(bip\d+|valvebiped|armature|character\d*|cc_base|def|org|rig)(?=[^a-z]|$)[\s_:.\-|]*/i;
const IGNORE = new Set(['twist', 'ik', 'pole', 'ctrl', 'control', 'target', 'helper', 'nub', 'end', 'roll', 'sec', 'mch', 'tip', 'joint']);
const NOISE = new Set(['j', 'bip', 'c', 'f', 'b', 'bone', 'jnt', 'def', 'org', 'base', 'cc']);

const CORE = [
  [/^(shoulder|clavicle|collar|collarbone)$/, 'Shoulder'],
  [/^(arm|upperarm|uparm)$/, 'UpperArm'],
  [/^(forearm|lowerarm|lowarm|elbow)$/, 'LowerArm'],
  [/^(hand|wrist)$/, 'Hand'],
  [/^(upleg|upperleg|thigh)$/, 'UpperLeg'],
  [/^(leg|lowerleg|lowleg|calf|shin|knee)$/, 'LowerLeg'],
  [/^(foot|ankle)$/, 'Foot'],
  [/^(eye|eyeball|faceeye)$/, 'Eye'],
];

/** 3ds Max Biped: Finger0..4 = ibu jari sampai kelingking, angka kedua = ruas ("Finger12" = telunjuk ruas ketiga). */
function bipedFinger(raw) {
  const m = /(?:^|[\s_])(l|r|left|right)[\s_]+finger[\s_]?([0-4])([12]?)(?:_\d{2,})?$/i.exec(raw);
  if (!m) return null;
  const finger = FINGERS[Number(m[2])];
  return (/^l/i.test(m[1]) ? 'left' : 'right') + finger + SEGMENTS[finger][Number(m[3] || 0)];
}

export function parseBoneName(raw) {
  const name = raw.replace(/^.*[:|]/, '').replace(/^mixamorig\d*_?/i, '').replace(PREFIX, '');
  const tokens = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let side = null;
  let digits = null;
  const words = [];
  for (const t of tokens) {
    if (IGNORE.has(t)) return null;
    if (t === 'l' || t === 'left') side ??= 'left';
    else if (t === 'r' || t === 'right') side ??= 'right';
    else if (/^\d+$/.test(t)) digits = Number(t);
    else if (!NOISE.has(t)) words.push(t);
  }
  return { side, digits, core: words.join('') };
}

function fingerBone({ side, digits, core }) {
  const m = /^(?:hand)?(thumb|index|middle|mid|ring|pinky|little)(?:finger)?(metacarpal|meta|proximal|intermediate|distal)?$/.exec(core);
  if (!m || !side) return null;
  const finger = { thumb: 'Thumb', index: 'Index', middle: 'Middle', mid: 'Middle', ring: 'Ring', pinky: 'Little', little: 'Little' }[m[1]];
  const segments = SEGMENTS[finger];
  if (m[2]) {
    const seg = m[2][0].toUpperCase() + m[2].slice(1);
    return segments.includes(seg) ? side + finger + seg : null;
  }
  return digits >= 1 && digits <= 3 ? side + finger + segments[digits - 1] : null;
}

/**
 * @param {{name: string, depth: number}[]} nodes terurut dari akar ke ujung
 * @returns {Record<string, number>} nama tulang humanoid -> indeks node
 */
export function guessBones(nodes) {
  const map = {};
  const spine = [];
  const put = (bone, i) => { if (!(bone in map)) map[bone] = i; };
  nodes.forEach((n, i) => {
    const biped = bipedFinger(n.name);
    if (biped) return put(biped, i);
    const p = parseBoneName(n.name);
    if (!p || !p.core) return;
    const finger = fingerBone(p);
    if (finger) return put(finger, i);
    if (!p.side) {
      if (/^(hips?|pelvis)$/.test(p.core)) return put('hips', i);
      if (/^(spine|chest|upperchest|torso|abdomen|waist)$/.test(p.core)) return spine.push(i);
      if (/^neck$/.test(p.core)) return put('neck', i);
      if (/^head$/.test(p.core)) return put('head', i);
      if (/^(jaw|jawroot|lowerjaw)$/.test(p.core)) return put('jaw', i);
      return;
    }
    const hit = CORE.find(([re]) => re.test(p.core));
    if (hit) put(p.side + hit[1], i);
  });
  spine.sort((a, b) => nodes[a].depth - nodes[b].depth);
  if (spine.length) map.spine = spine[0];
  if (spine.length > 1) map.chest = spine[1];
  if (spine.length > 2) map.upperChest = spine[spine.length - 1];
  return map;
}
