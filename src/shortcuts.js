/** Pintasan yang bekerja walau aplikasi lain sedang di depan. Bentuk teksnya mengikuti "accelerator" Electron. */
import { tr } from './i18n.js';

export const ACTIONS = [
  ...[1, 2, 3, 4, 5].map((n) => [`emotion${n}`, tr`Ekspresi ${n}`, `Ctrl+Alt+${n}`]),
  ...[1, 2, 3, 4, 5].map((n) => [`motion${n}`, tr`Gerakan ${n}`, `Ctrl+Alt+F${n + 6}`]),
  ...[1, 2, 3].map((n) => [`prop${n}`, tr`Properti ${n}`, '']),
  ['light', tr`Lampu virtual`, 'Ctrl+Alt+L'],
  ['rec', tr`Mulai atau hentikan rekaman`, 'Ctrl+Alt+R'],
  ['photo', tr`Ambil foto`, 'Ctrl+Alt+P'],
  ['cam', tr`Nyalakan atau matikan kamera`, 'Ctrl+Alt+K'],
  ['cal', tr`Kalibrasi`, 'Ctrl+Alt+C'],
  ['vcam', tr`Kamera virtual`, 'Ctrl+Alt+V'],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`scene${n}`, tr`Adegan ${n}`, `Ctrl+Alt+F${n}`]),
];
export const KEY_DEFAULTS = Object.fromEntries(ACTIONS.map(([id, , key]) => [id, key]));

/** Tombol aksi baru tidak boleh merebut kombinasi yang sudah dipilih pengguna. */
export function mergeKeys(saved) {
  const used = new Set(Object.values(saved ?? {}));
  return Object.fromEntries(Object.entries(KEY_DEFAULTS).map(([id, key]) => [id, saved?.[id] ?? (used.has(key) ? '' : key)]));
}

const NAMED = { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete' };

/**
 * @param {{code:string, ctrlKey:boolean, altKey:boolean, shiftKey:boolean}} e
 * @returns {string|null} null bila belum lengkap, atau tidak aman dipakai global (huruf tanpa Ctrl/Alt)
 */
export function comboOf(e) {
  const key = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? /^F([1-9]|1\d|2[0-4])$/.exec(e.code)?.[0]
    ?? (/^Numpad\d$/.test(e.code) ? `num${e.code.slice(6)}` : NAMED[e.code]);
  if (!key) return null;
  const fn = /^F\d+$/.test(key);
  if (!e.ctrlKey && !e.altKey && !fn) return null;
  if (key === 'F4' && e.altKey) return null; // Alt+F4 menutup jendela
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

const LABEL = { Space: tr`Spasi`, Up: '↑', Down: '↓', Left: '←', Right: '→' };
export const comboLabel = (c) => (c ? c.split('+').map((k) => LABEL[k] ?? k.replace(/^num/, 'Numpad ')).join(' + ') : tr`Tidak dipakai`);

/** Pasang tombol ke satu aksi; aksi lain yang memakai tombol sama dikosongkan. */
export function assign(keys, id, combo) {
  const out = { ...keys };
  if (combo) for (const k in out) if (out[k] === combo) out[k] = '';
  out[id] = combo;
  return out;
}
