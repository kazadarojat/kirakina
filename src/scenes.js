/** Adegan: karakter, latar, cahaya, dan bidikan yang disimpan bersama. */
import { LIGHT_DEFAULTS } from './lighting.js';
import { tr } from './i18n.js';

export const MAX_SCENES = 12;
export const SCENE_KEYS = ['bg', 'bgColor', 'bgImage', 'bgCamera', 'bgMirror', 'light', 'lightAngle', 'idlePose', 'propsOn', ...Object.keys(LIGHT_DEFAULTS).filter((k) => !['light', 'lightAngle'].includes(k))];

/** @param {object} S pengaturan @param {{model:object|null, eye:number[], target:number[], emotion:string|null, thumb:string}} now */
export function captureScene(S, now) {
  return { look: Object.fromEntries(SCENE_KEYS.map((k) => [k, S[k]])), ...now };
}

/** Nama kosong pertama: "Adegan 1", "Adegan 2", ... */
export function freeName(scenes) {
  for (let n = 1; ; n++) if (!scenes.some((s) => s.name === tr`Adegan ${n}`)) return tr`Adegan ${n}`;
}

/** Nilai yang boleh dipulihkan: hanya kunci yang dikenal dan sudah tersimpan. */
export const lookOf = (scene) => Object.fromEntries(SCENE_KEYS.filter((k) => scene.look?.[k] !== undefined).map((k) => [k, scene.look[k]]));
