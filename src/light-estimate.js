/**
 * Arah cahaya dibaca dari wajah: tiap titik wajah punya arah permukaan kira-kira (seperti bola lonjong),
 * lalu dicari arah yang paling menjelaskan beda terang di kulit. Hanya angka yang keluar, bukan gambar.
 * Koordinat arah: x ke kanan gambar, y ke atas, z menuju kamera.
 */

/** Titik tengah dan jari-jari kepala dari titik wajah [x, y, z] (satuan piksel, z positif menjauh). */
export function faceNormals(points) {
  const range = (k) => points.reduce(([lo, hi], p) => [Math.min(lo, p[k]), Math.max(hi, p[k])], [Infinity, -Infinity]);
  const [x, y, z] = [range(0), range(1), range(2)];
  const rx = (x[1] - x[0]) / 2 || 1;
  const ry = (y[1] - y[0]) / 2 || 1;
  const c = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, z[0] + rx];
  return points.map((p) => {
    const n = [(p[0] - c[0]) / (rx * rx), -(p[1] - c[1]) / (ry * ry), -(p[2] - c[2]) / (rx * rx)];
    const len = Math.hypot(...n) || 1;
    return n.map((v) => v / len);
  });
}

/** Selesaikan sistem 3x3 (eliminasi Gauss). */
function solve3(m, v) {
  const a = m.map((row, i) => [...row, v[i]]);
  for (let i = 0; i < 3; i++) {
    if (Math.abs(a[i][i]) < 1e-9) return null;
    for (let k = i + 1; k < 3; k++) {
      const f = a[k][i] / a[i][i];
      for (let j = i; j < 4; j++) a[k][j] -= f * a[i][j];
    }
  }
  const out = [0, 0, 0];
  for (let i = 2; i >= 0; i--) out[i] = (a[i][3] - out[1] * a[i][1] * (i < 1) - out[2] * a[i][2] * (i < 2)) / a[i][i];
  return out;
}

/**
 * @param {number[][]} normals arah permukaan tiap contoh
 * @param {number[]} lum terang tiap contoh (0..1)
 * @returns {{dir:number[], strength:number}|null} strength 0 = cahaya rata, 1 = sangat terarah
 */
export function lightFrom(normals, lum) {
  let keep = lum.map((_, i) => i);
  let fit = null;
  for (let pass = 0; pass < 3; pass++) {
    const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const v = [0, 0, 0];
    for (const i of keep) {
      const row = [1, normals[i][0], normals[i][1]];
      for (let r = 0; r < 3; r++) { v[r] += row[r] * lum[i]; for (let c = 0; c < 3; c++) m[r][c] += row[r] * row[c]; }
    }
    fit = solve3(m, v);
    if (!fit) return null;
    // Mata, alis, bibir, dan rambut jauh dari perkiraan; buang lalu hitung lagi.
    const off = keep.map((i) => Math.abs(lum[i] - fit[0] - fit[1] * normals[i][0] - fit[2] * normals[i][1]));
    const limit = 1.5 * Math.sqrt(off.reduce((s, e) => s + e * e, 0) / off.length) + 1e-6;
    keep = keep.filter((_, k) => off[k] <= limit);
    if (keep.length < 30) return null;
  }
  const [a, bx, by] = fit;
  if (!(a > 0.02)) return null;
  const [x, y] = [bx, by].map((b) => Math.max(-1.6, Math.min(1.8, (b / a) * 3.5)));
  const len = Math.hypot(x, y, 1);
  return { dir: [x / len, y / len, 1 / len], strength: Math.min(1, Math.hypot(x, y)) };
}
