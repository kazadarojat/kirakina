import { SRGBColorSpace, LinearFilter, Texture, TextureLoader } from 'three';
import { tr } from './i18n.js';

export const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];
export const VIDEOS = ['mp4', 'webm', 'mov', 'm4v', 'mkv'];
export const extOf = (path) => /\.([^.\\/]+)$/.exec(path)?.[1].toLowerCase() ?? '';

/**
 * Bagian gambar yang mengisi penuh bingkai tanpa gepeng.
 * @returns {{repeat:[number,number], offset:[number,number]}}
 */
export function cover(frame, image, mirror = false) {
  const r = frame / image;
  const [x, y] = [Math.min(1, r), Math.min(1, 1 / r)];
  return { repeat: [mirror ? -x : x, y], offset: [mirror ? (1 + x) / 2 : (1 - x) / 2, (1 - y) / 2] };
}

/** Tekstur dari elemen video. VideoTexture bawaan berhenti saat jendela tertutup aplikasi lain. */
class FrameTexture extends Texture {
  constructor(video) {
    super(video);
    this.isVideoTexture = true;
    this.colorSpace = SRGBColorSpace;
    this.minFilter = this.magFilter = LinearFilter;
    this.generateMipmaps = false;
    this.last = -1;
  }

  update() { // dipanggil three.js tiap kali latar digambar
    const v = this.image;
    if (v.readyState >= 2 && v.currentTime !== this.last) { this.last = v.currentTime; this.needsUpdate = true; }
  }
}

/** Latar dari berkas gambar, berkas video, atau kamera. Latar lama tetap tampil sampai yang baru siap. */
export class Backdrop {
  constructor({ onLost, onResize } = {}) {
    Object.assign(this, { texture: null, key: '', seq: 0, onLost, onResize });
  }

  get size() {
    const i = this.texture?.image;
    return i ? [i.videoWidth || i.width, i.videoHeight || i.height] : null;
  }

  /**
   * @param {string} key penanda isi; yang sama tidak dibuka ulang
   * @param {() => Promise<{url:string, ext:string}|MediaStream>} source
   * @returns {Promise<boolean>} false bila sudah didahului pilihan lain
   */
  async open(key, source) {
    if (key === this.wanted) return false;
    const seq = ++this.seq;
    if (key === this.key) { this.wanted = ''; return false; } // kembali ke yang sedang tampil
    this.wanted = key;
    let from;
    let next;
    try {
      from = await source();
      if (seq === this.seq) next = await this.load(from);
    } catch (e) {
      stop(from);
      if (seq !== this.seq) return false;
      this.close();
      throw e;
    }
    if (seq !== this.seq) { stop(from); if (next) release(next); return false; }
    if (this.texture) release(this.texture);
    Object.assign(this, { texture: next, key, wanted: '' });
    if (from instanceof MediaStream) {
      from.getVideoTracks()[0].onended = () => { if (this.texture === next) { this.close(); this.onLost?.(); } };
    }
    return true;
  }

  async load(from) {
    const stream = from instanceof MediaStream;
    if (!stream && !VIDEOS.includes(from.ext)) {
      const t = await new TextureLoader().loadAsync(from.url);
      t.colorSpace = SRGBColorSpace;
      return t;
    }
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, playsInline: true });
    if (stream) v.srcObject = from; else v.src = from.url;
    try {
      await new Promise((ok, fail) => {
        const limit = setTimeout(() => fail(new Error(tr`Video tidak kunjung siap`)), 12000);
        v.onloadeddata = () => { clearTimeout(limit); ok(); };
        v.onerror = () => { clearTimeout(limit); fail(new Error(v.error?.message || tr`Video tidak bisa dibaca`)); };
      });
      if (!v.videoWidth) throw new Error(tr`Berkas ini tidak berisi gambar`);
      await v.play();
      // Tunggu bingkai pertama benar-benar tampil, supaya latar dan gambar kecilnya tidak hitam.
      for (let i = 0; i < 20 && !v.currentTime; i++) await new Promise((r) => setTimeout(r, 40));
      await new Promise((r) => setTimeout(r, 80));
    } catch (e) { release({ image: v }); throw e; }
    v.onresize = () => this.onResize?.();
    return new FrameTexture(v);
  }

  close() {
    this.seq++;
    if (this.texture) release(this.texture);
    Object.assign(this, { texture: null, key: '', wanted: '' });
  }

  fit(aspect, mirror) {
    if (!this.texture) return;
    const [w, h] = this.size;
    const { repeat, offset } = cover(aspect, w / h, mirror);
    this.texture.repeat.set(...repeat);
    this.texture.offset.set(...offset);
    this.texture.updateMatrix();
  }

  /** Gambar kecil untuk daftar latar. */
  thumb(w = 160, h = 90) {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const [iw, ih] = this.size;
    const s = Math.max(w / iw, h / ih);
    c.getContext('2d').drawImage(this.texture.image, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
    return c.toDataURL('image/jpeg', 0.7);
  }
}
const stop = (s) => { if (s instanceof MediaStream) s.getTracks().forEach((t) => t.stop()); };
function release(texture) {
  const v = texture.image;
  if (v instanceof HTMLVideoElement) {
    v.onerror = v.onresize = null;
    v.pause();
    stop(v.srcObject);
    v.srcObject = null;
    v.removeAttribute('src');
    v.load();
  }
  texture.dispose?.();
}
