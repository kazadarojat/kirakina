'use strict';
/**
 * Mengirim frame NV12 ke driver "OBS Virtual Camera" lewat shared memory,
 * dengan tata letak yang sama seperti shared-memory-queue milik OBS.
 * OBS harus terpasang (untuk drivernya), tetapi tidak perlu dibuka.
 */
const koffi = require('koffi');

const QUEUE_NAME = 'OBSVirtualCamVideo';
const FRAME_HEADER = 32;
const STATE = { STARTING: 1, READY: 2, STOPPING: 3 };
const ERROR_ALREADY_EXISTS = 183;

let api = null;
function win() {
  if (api) return api;
  const k = koffi.load('kernel32.dll');
  api = {
    create: k.func('void* __stdcall CreateFileMappingW(intptr_t h, void* sa, uint32_t protect, uint32_t hi, uint32_t lo, str16 name)'),
    map: k.func('void* __stdcall MapViewOfFile(void* h, uint32_t access, uint32_t hi, uint32_t lo, size_t size)'),
    unmap: k.func('bool __stdcall UnmapViewOfFile(void* p)'),
    close: k.func('bool __stdcall CloseHandle(void* h)'),
    lastError: k.func('uint32_t __stdcall GetLastError()'),
    copy: k.func('void __stdcall RtlMoveMemory(void* dst, const void* src, size_t n)'),
  };
  return api;
}

const align32 = (n) => (n + 31) & ~31;

/** Hitung ukuran dan offset antrean tiga frame. */
function layout(width, height) {
  const frameSize = (width * height * 3) / 2;
  const offsets = [];
  let size = align32(80);
  for (let i = 0; i < 3; i++) {
    offsets.push(size);
    size = align32(size + frameSize + FRAME_HEADER);
  }
  return { frameSize, offsets, size };
}

function buildHeader(width, height, fps, offsets) {
  const b = Buffer.alloc(80);
  b.writeUInt32LE(0, 0); // write_idx
  b.writeUInt32LE(0, 4); // read_idx
  b.writeUInt32LE(STATE.STARTING, 8);
  offsets.forEach((o, i) => b.writeUInt32LE(o, 12 + i * 4));
  b.writeUInt32LE(0, 24); // type: video
  b.writeUInt32LE(width, 28);
  b.writeUInt32LE(height, 32);
  b.writeBigUInt64LE(BigInt(Math.round(10_000_000 / fps)), 40);
  return b;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class VirtualCamera {
  constructor() {
    this.view = null;
    this.handle = null;
    this.writeIndex = 0;
  }

  get active() {
    return this.view !== null;
  }

  async start(width, height, fps) {
    if (this.active) this.stop();
    if (width % 4 || height % 4) throw new Error('Resolusi harus kelipatan 4');
    const w = win();
    const l = layout(width, height);
    // Aplikasi penonton baru melepas antrean lama sesaat setelah kita berhenti,
    // jadi coba lagi sebentar sebelum menyimpulkan ada program lain yang memakainya.
    let handle = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      const h = w.create(-1, null, 4 /* PAGE_READWRITE */, 0, l.size, QUEUE_NAME);
      const err = w.lastError();
      if (h && err !== ERROR_ALREADY_EXISTS) {
        handle = h;
        break;
      }
      if (h) w.close(h);
      await sleep(200);
    }
    if (!handle) throw new Error('IN_USE');
    const view = w.map(handle, 0xf001f /* FILE_MAP_ALL_ACCESS */, 0, 0, 0);
    if (!view) {
      w.close(handle);
      throw new Error('Gagal memetakan memori kamera virtual');
    }
    Object.assign(this, { handle, view, width, height, ...l, writeIndex: 0 });
    w.copy(view, buildHeader(width, height, fps, l.offsets), 80);
  }

  setU32(offset, value) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(value >>> 0);
    win().copy(this.view + BigInt(offset), b, 4);
  }

  send(nv12) {
    if (!this.active || nv12.byteLength !== this.frameSize) return false;
    const w = win();
    this.writeIndex++;
    this.setU32(0, this.writeIndex);
    const at = this.view + BigInt(this.offsets[this.writeIndex % 3]);
    const ts = Buffer.alloc(8);
    ts.writeBigUInt64LE(process.hrtime.bigint());
    w.copy(at, ts, 8);
    w.copy(at + BigInt(FRAME_HEADER), nv12, this.frameSize);
    this.setU32(4, this.writeIndex);
    if (this.writeIndex === 1) this.setU32(8, STATE.READY);
    return true;
  }

  stop() {
    if (!this.active) return;
    this.setU32(8, STATE.STOPPING);
    win().unmap(this.view);
    win().close(this.handle);
    this.view = null;
    this.handle = null;
  }
}

module.exports = { VirtualCamera, layout, buildHeader };
