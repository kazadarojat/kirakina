/** Gambar garis pelacakan di atas pratinjau kamera. Nomor titik mengikuti peta wajah MediaPipe. */
const loop = (...p) => [...p, p[0]];
export const FACE = {
  oval: { color: '#ffffff', lines: [loop(10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109)] },
  nose: { color: '#ffe27a', lines: [[168, 6, 197, 195, 5, 4, 1], [129, 64, 98, 97, 2, 326, 327, 294, 358]] },
  brows: { color: '#ffb454', lines: [loop(46, 53, 52, 65, 55, 107, 66, 105, 63, 70), loop(276, 283, 282, 295, 285, 336, 296, 334, 293, 300)] },
  eyes: { color: '#58d6ff', lines: [loop(33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246), loop(263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466)] },
  lips: { color: '#ff7fa8', lines: [loop(61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185), loop(78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191)] },
};
export const IRISES = [[468, 469], [473, 474]]; // pusat dan satu titik tepinya
const HAND = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]];
const BODY = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [28, 30], [30, 32]];
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/** Garis berwarna dengan tepi gelap, supaya terbaca di atas kulit, baju, maupun dinding terang. */
function stroke(g, color, width, draw) {
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  draw();
  g.strokeStyle = 'rgb(0 0 0 / .55)';
  g.lineWidth = width * 2.2;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}
const path = (g, pts) => pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));

/**
 * @param {number[][]} pts 478 titik wajah dalam piksel kanvas
 * @param {number[]} mesh pasangan nomor titik jaring wajah, berurutan
 * @param {number} unit satu piksel layar dalam piksel kanvas
 */
export function drawFace(g, pts, mesh, unit) {
  if (pts.length < 468) return;
  const size = Math.hypot(pts[454][0] - pts[234][0], pts[152][1] - pts[10][1]) / unit;
  if (size > 70 && mesh?.length) {
    g.beginPath();
    for (let i = 0; i < mesh.length; i += 2) { g.moveTo(...pts[mesh[i]]); g.lineTo(...pts[mesh[i + 1]]); }
    g.strokeStyle = 'rgb(255 255 255 / .3)';
    g.lineWidth = 0.6 * unit;
    g.stroke();
  }
  const width = Math.min(2, Math.max(0.8, size / 85)) * unit;
  for (const { color, lines } of Object.values(FACE)) stroke(g, color, width, () => lines.forEach((l) => path(g, l.map((i) => pts[i]))));
  if (pts.length < 478) return;
  stroke(g, FACE.eyes.color, width * 0.8, () => {
    for (const [c, e] of IRISES) {
      const r = Math.hypot(pts[c][0] - pts[e][0], pts[c][1] - pts[e][1]);
      g.moveTo(pts[c][0] + r, pts[c][1]);
      g.arc(pts[c][0], pts[c][1], r, 0, Math.PI * 2);
    }
  });
}

/** @param {{x:number,y:number,visibility:number}[]} image 33 titik badan, 0..1 */
export function drawBody(g, image, W, H, unit) {
  const seen = (i) => (image[i].visibility ?? 1) >= 0.5;
  const at = (i) => [image[i].x * W, image[i].y * H];
  stroke(g, '#ffb454', 2.4 * unit, () => { for (const l of BODY) if (l.every(seen)) path(g, l.map(at)); });
  for (const i of JOINTS) {
    if (!seen(i)) continue;
    g.beginPath();
    g.arc(...at(i), 3 * unit, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
  }
}

export function drawHand(g, image, W, H, unit) {
  stroke(g, '#5ff0cf', 1.6 * unit, () => HAND.forEach((l) => path(g, l.map((i) => [image[i].x * W, image[i].y * H]))));
}
