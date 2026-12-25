# KiraKina: panduan lengkap

[Kembali ke README](../README.id.md)

**Hidupkan karaktermu.** Aplikasi Windows untuk menggerakkan karakter 3D dengan webcam, lalu mengirimnya ke kamera virtual atau merekamnya. Pelacakan berjalan di komputer sendiri; gambar webcam tidak dikirim ke mana pun.

## Menjalankan

Perlu Windows 10 atau 11 64-bit dan [Node.js](https://nodejs.org) 22 atau lebih baru.

```powershell
npm install
npm start
```

`npm test` menjalankan tes, `npm run package` membuat `release\KiraKina-win32-x64\KiraKina.exe`, yang bisa dibuka tanpa Node.js.

## Pemakaian

1. **Buka karakter**, atau seret berkasnya ke jendela.
2. **Nyalakan kamera**, lihat lurus ke layar, lalu klik **Kalibrasi** (tombol C).
3. **Mulai kamera virtual**, lalu pilih **OBS Virtual Camera** sebagai kamera di Zoom, Meet, Discord, TikTok LIVE Studio, atau OBS.
4. **Rekam** menyimpan video ke `Videos\KiraKina`, **Foto** ke `Pictures\KiraKina`.

Tombol 1 sampai 5 memicu ekspresi. Seret di panggung untuk memutar pandangan, gulir untuk zoom.

## Format karakter

| Format | Dukungan |
| --- | --- |
| `.vrm` (0.x dan 1.0) | Penuh: badan, jari, ekspresi, lirikan, fisika rambut dan baju |
| `.glb`, `.gltf`, `.fbx` | Tulang ditebak dari nama (Mixamo, VRoid, Unreal, Blender, Biped) dan bisa dibetulkan lewat **Peta tulang**. Ekspresi butuh blendshape. Tanpa fisika rambut |
| `.vroid` | Proyek VRoid Studio, perlu diekspor ke VRM. Aplikasi memantau foldernya dan memuat hasil ekspor otomatis |

## Kamera virtual

Aplikasi mengirim gambar ke driver kamera virtual OBS. OBS Studio harus terpasang, tetapi tidak perlu dibuka. Hanya satu program yang bisa mengirim pada satu waktu, jadi jangan nyalakan **Start Virtual Camera** di OBS bersamaan.

Kamera virtual tidak mengenal transparansi. Latar transparan dikirim sebagai layar hijau; hapus dengan filter Chroma Key di OBS. Rekaman berlatar transparan disimpan sebagai WebM.

## Pelacakan

| Bagian | Yang diikuti |
| --- | --- |
| Wajah | Arah kepala, lirikan, kedip kiri dan kanan, bukaan dan bentuk mulut, senyum, cemberut, alis naik, turun, dan sedih, mata melebar dan menyipit |
| Jari | Tiga sendi per jari di kedua tangan, regangan antarjari, arah ibu jari, putaran pergelangan |
| Badan | Pinggul, punggung, dada, bahu, lengan, paha, betis, telapak kaki |
| Perpindahan | Langkah ke samping, maju, mundur, jongkok, lompat |

Agar seluruh tubuh terlacak:

- Berdiri sekitar 2 sampai 3 meter dari webcam sampai kepala dan kaki terlihat, dengan cahaya dari depan.
- Klik **Kalibrasi** (tombol C), lalu berdiri tegak dengan wajah santai sampai hitungan 5 detik selesai. Ini menyimpan wajah netral Anda, jadi ulangi bila alis atau mulut avatar tidak pas.
- Bagian yang keluar dari gambar kembali ke posisi santai sendiri. Duduk di depan meja tetap bisa: kaki avatar akan berdiri diam.
- Bila komputer berat, pilih kualitas pelacakan badan **Ringan**.

Bila hasilnya kurang pas:

- Avatar bergetar saat Anda diam: naikkan **Peredam getaran**. Bila gerakan kecil jadi kurang terbaca, turunkan.
- Mata tidak menutup penuh: naikkan **Kepekaan kedip**. Bila sering menutup sendiri, turunkan. Untuk mengedipkan satu mata, pastikan **Kedua mata berkedip bersamaan** tidak dicentang.
- Tangan di belakang badan tidak terlihat kamera, jadi letaknya diperkirakan: siku mengikuti Anda, lengan bawah diarahkan ke punggung. Aplikasi mengenalinya dari warna di depan perut, jadi **Lacak jari tangan** harus aktif dan warna baju perlu berbeda dari kulit.
- Kartu grafis terputus di tengah live: aplikasi memulihkan diri, dan kamera serta kamera virtual menyala lagi sendiri. Rekaman yang berjalan disimpan sampai titik itu dan perlu dimulai lagi. Bila sering terjadi, tutup aplikasi lain yang memakai memori kartu grafis.

**Napas** menggerakkan dada dan bahu secara otomatis. Kecepatannya bisa diatur 6 sampai 40 kali per menit, begitu juga kedalamannya.

Alis, kelopak, dan bentuk bibir yang rinci butuh morph di modelnya. Karakter dari VRoid Studio dan karakter dengan 52 blendshape ARKit langsung didukung.

## Susunan kode

- `electron/main.cjs`: jendela, akses berkas, rekaman, pemantau VRoid
- `electron/virtual-camera.cjs`: penulis shared memory OBS
- `electron/keep-responsive.cjs`: menjaga pelacakan tetap cepat saat jendela diminimalkan
- `src/avatar.js`: pemuat VRM, FBX, GLB dan normalisasi rangka
- `src/pose-solver.js`: landmark menjadi rotasi tulang badan, kaki, dan jari
- `src/filters.js`: penghalus gerak dan peredam getaran
- `src/eyes.js`: kedipan tiap mata
- `src/breath.js`: napas otomatis
- `src/skin.js`: memeriksa apakah tangan benar-benar tampak di depan badan
- `src/crops.js`: potongan wajah dan tangan agar terbaca dari jauh
- `src/face-map.js`, `src/bone-map.js`: pencocokan ekspresi dan nama tulang
- `src/tracking-worker.js`: MediaPipe di worker
- `src/nv12.js`: konversi warna di GPU untuk kamera virtual
- `src/main.js`: panggung, gerak, dan antarmuka

## Berputar 360 derajat dan tangan tidak menembus badan

- Badan boleh berputar penuh, juga saat kaki tidak masuk gambar. Hasil paling stabil didapat bila seluruh badan terlihat dan berputar tidak terlalu cepat.
- Saat membelakangi kamera, pelacak kadang menukar kiri dan kanan. Aplikasi membetulkannya memakai arah sebelumnya, wajah, dan warna rambut di tempat wajah (`src/facing.js`). Menghadaplah ke kamera sebentar di awal supaya warna wajah dipelajari.
- **Cegah tangan menembus badan** menahan lengan bawah dan tangan di luar badan, kepala, dan paha. Bentuknya diukur dari mesh tiap karakter saat dibuka (`src/body-shape.js`). Rambut, rok yang berayun, dan lengan yang satunya tidak ikut dihitung.

## Format berkas

| Berkas | Cara kerja |
| --- | --- |
| `.vrm` | Langsung dibuka (0.x dan 1.0). |
| `.fbx` | Langsung dibuka. Tekstur dicari di folder yang sama, di subfolder, dan di folder `textures` di sebelahnya, walau namanya sedikit berubah. Perlu punya tulang. |
| `.glb`, `.gltf` | Langsung dibuka. |
| `.zip` | Karakter dan teksturnya dicari di dalam, termasuk arsip di dalam arsip. Bila ada beberapa karakter, muncul pilihan. `.rar` dan `.7z` dicoba lewat `tar` bawaan Windows. |
| `.vroid` | Berkas ini tidak memuat bentuk badan, jadi yang dipakai adalah VRM hasil ekspornya. Pilih sekali, setelah itu berkas .vroid langsung membuka VRM tersebut. |

Isi arsip diekstrak ke folder sementara aplikasi dan dihapus saat aplikasi dibuka lagi. Berkas asli tidak diubah.
Kode: `electron/archive.cjs` (arsip), `src/texture-match.js` (pencocokan tekstur).

## Komponen pihak ketiga

- [MediaPipe](https://github.com/google-ai-edge/mediapipe) dari Google, Apache License 2.0. Model di `public/models/*.task` berasal dari proyek ini.
- [three.js](https://github.com/mrdoob/three.js), [three-vrm](https://github.com/pixiv/three-vrm), [Electron](https://github.com/electron/electron), dan [koffi](https://koffi.dev), semuanya berlisensi MIT.

Repo ini tidak menyertakan karakter 3D. Pakai karakter buatan sendiri atau yang lisensinya mengizinkan.
