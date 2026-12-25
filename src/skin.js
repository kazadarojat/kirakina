/**
 * Apakah telapak benar-benar tampak di titik yang ditebak pelacak badan?
 * Untuk tangan di belakang punggung, pelacak tetap yakin pergelangannya ada di depan perut.
 * Warna di titik itu dibandingkan dengan wajah dan baju pengguna sendiri, jadi tidak bergantung
 * pada warna kulit atau pencahayaan tertentu.
 */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Kroma lebih menentukan daripada terang, karena bayangan mengubah terang. */
function feature(r, g, b) {
  const sum = r + g + b + 12;
  return [(r / sum) * 4, (g / sum) * 4, Math.log2((sum + 30) / 3) * 0.12];
}
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Warna tengah (median) dari piksel RGBA, tahan terhadap mata, rambut, atau motif kecil. */
export function median(rgba) {
  const c = [[], [], []];
  for (let i = 0; i < rgba.length; i += 4) for (let k = 0; k < 3; k++) c[k].push(rgba[i + k]);
  return c.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
}

/**
 * @param {Uint8ClampedArray} patch piksel RGBA di sekitar telapak
 * @param {number[]} face warna wajah @param {number[]} shirt warna baju
 * @returns {number|null} bagian yang berwarna kulit, null bila baju dan kulit tidak bisa dibedakan
 */
export function skinShare(patch, face, shirt) {
  const f = feature(...face);
  const s = feature(...shirt);
  const gap = distance(f, s);
  if (gap < 0.12) return null;
  let hits = 0;
  for (let i = 0; i < patch.length; i += 4) {
    const p = feature(patch[i], patch[i + 1], patch[i + 2]);
    const d = distance(p, f);
    if (d < distance(p, s) && d < clamp(gap * 0.7, 0.1, 0.18)) hits++;
  }
  return hits / (patch.length / 4);
}

/** Bagian petak (0..1) yang warnanya masih dekat dengan warna wajah pengguna. */
export function faceShare(patch, face) {
  let n = 0;
  for (let i = 0; i < patch.length; i += 4) if (Math.hypot(patch[i] - face[0], patch[i + 1] - face[1], patch[i + 2] - face[2]) < 60) n++;
  return n / (patch.length / 4);
}
