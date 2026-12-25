'use strict';
/**
 * Windows 11 mengasarkan timer dan menghemat daya proses yang jendelanya tertutup atau diminimalkan.
 * Pelacakan menunggu GPU berkali-kali per frame, jadi tiap tunggu membulat ke sekitar 16 ms.
 * Modul ini menolak penghematan itu, hanya untuk proses milik aplikasi ini sendiri.
 */
const PROCESS_SET_INFORMATION = 0x0200;
const PROCESS_POWER_THROTTLING = 4;
const EXECUTION_SPEED = 0x1;
const IGNORE_TIMER_RESOLUTION = 0x4;

function keepResponsive(app) {
  if (process.platform !== 'win32') return;
  let api;
  try {
    const koffi = require('koffi');
    const k = koffi.load('kernel32.dll');
    api = {
      open: k.func('void* __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)'),
      set: k.func('bool __stdcall SetProcessInformation(void* h, int cls, const void* info, uint32_t size)'),
      close: k.func('bool __stdcall CloseHandle(void* h)'),
    };
  } catch (e) {
    console.warn('Mode responsif tidak tersedia:', e.message);
    return;
  }
  const info = Buffer.alloc(12);
  info.writeUInt32LE(1, 0); // versi struktur
  info.writeUInt32LE(EXECUTION_SPEED | IGNORE_TIMER_RESOLUTION, 4); // yang diatur
  info.writeUInt32LE(0, 8); // semuanya dimatikan

  const done = new Set();
  const apply = () => {
    for (const { pid } of app.getAppMetrics()) {
      if (done.has(pid)) continue;
      const h = api.open(PROCESS_SET_INFORMATION, false, pid);
      if (!h) continue;
      if (api.set(h, PROCESS_POWER_THROTTLING, info, info.length)) done.add(pid);
      api.close(h);
    }
  };
  apply();
  setInterval(apply, 2000).unref(); // proses GPU dan renderer bisa muncul belakangan
}

module.exports = { keepResponsive };
