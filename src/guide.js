/** Kalibrasi terpandu: contoh yang dikumpulkan tiap langkah diubah menjadi pengaturan. */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v) => Math.round(v * 20) / 20; // selangkah penggeser
export function percentile(list, p) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

/** Urutan langkah; badan hanya bila kaki dilacak. */
export const stepsFor = (body) => ['neutral', 'left', 'right', 'both', 'mouth', 'smile', 'brow', ...(body ? ['body'] : [])];

/**
 * @param {Record<string, {eyes:{Left:number,Right:number}, open:number, smile:number, brow:number}[]>} got contoh per langkah;
 *   semua nilai diukur dengan kekuatan 100%. Langkah yang dilewati tidak ada.
 * @returns {{set: object, weak: string[]}} pengaturan baru, dan bagian yang tidak terbaca
 */
export function analyse(got) {
  const set = {};
  const weak = [];
  const pick = (step, f, p = 0.7) => percentile((got[step] ?? []).map(f), p);
  const has = (step) => (got[step]?.length ?? 0) >= 5;

  const need = [];
  if (has('both')) {
    const shut = pick('both', (s) => Math.min(s.eyes.Left, s.eyes.Right));
    if (shut > 0.2) need.push(0.8 / shut); else weak.push('both');
  }
  const winks = ['left', 'right'].filter(has).map((k) => pick(k, (s) => Math.abs(s.eyes.Left - s.eyes.Right)));
  const usable = winks.filter((a) => a > 0.13);
  if (usable.length) need.push(0.27 / Math.min(...usable));
  if (need.length) {
    // Jangan sampai mata yang terbuka biasa ikut terbaca menutup.
    const open = has('neutral') ? pick('neutral', (s) => Math.max(s.eyes.Left, s.eyes.Right), 0.9) : 0;
    set.blinkGain = round(clamp(Math.min(Math.max(...need), 0.2 / Math.max(open, 0.05)), 0.8, 2));
  }
  if (winks.length) {
    set.linkBlink = !usable.length;
    if (!usable.length) weak.push('wink');
  }
  for (const [step, key, id, lo, hi] of [['mouth', 'open', 'mouthGain', 0.4, 2.5], ['smile', 'smile', 'smileGain', 0.5, 2], ['brow', 'brow', 'browGain', 0.5, 2]]) {
    if (!has(step)) continue;
    const top = pick(step, (s) => s[key]);
    if (top > 0.12) set[id] = round(clamp(0.95 / top, lo, hi)); else weak.push(step);
  }
  return { set, weak };
}
