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

Tombol 1 sampai 5 memicu ekspresi. Seret di panggung untuk memutar pandangan, gulir untuk zoom. Tombol G menampilkan **Garis bantu 3 × 3** untuk mengatur komposisi; garisnya tidak ikut ke foto, rekaman, atau kamera virtual.

## Format karakter

| Format | Dukungan |
| --- | --- |
| `.vrm` (0.x dan 1.0) | Penuh: badan, jari, ekspresi, lirikan, fisika rambut dan baju |
| `.glb`, `.gltf`, `.fbx` | Tulang ditebak dari nama (Mixamo, VRoid, Unreal, Blender, Biped) dan bisa dibetulkan lewat **Peta tulang**. Ekspresi butuh blendshape. Rambut dan baju berayun bila punya tulang sendiri |
| `.vroid` | Proyek VRoid Studio, perlu diekspor ke VRM. Aplikasi memantau foldernya dan memuat hasil ekspor otomatis |

## Kamera virtual

Aplikasi mengirim gambar ke driver kamera virtual OBS. OBS Studio harus terpasang, tetapi tidak perlu dibuka. Hanya satu program yang bisa mengirim pada satu waktu, jadi jangan nyalakan **Start Virtual Camera** di OBS bersamaan.

Kamera virtual tidak mengenal transparansi. Latar transparan dikirim sebagai layar hijau; hapus dengan filter Chroma Key di OBS. Rekaman berlatar transparan disimpan sebagai WebM.

## Latar

Buka tab **Panggung**, bagian **Latar**.

- **Gambar atau video**: klik **Unggah gambar atau video**, atau seret berkasnya ke panggung. Video diputar berulang tanpa suara. Yang pernah dipakai muncul sebagai gambar kecil. Berkasnya tidak disalin, jadi jangan dipindahkan atau dihapus.
- **Kamera**: pilih webcam atau kamera virtual dari aplikasi lain. Kamera ini terpisah dari kamera untuk pelacakan.
- **OBS Virtual Camera** adalah jalur keluaran KiraKina, jadi tidak bisa dipakai sebagai latar saat KiraKina sedang mengirim lewat kamera yang sama.

## Mode Swap

Tab Panggung, **Ganti tubuh saya dengan avatar**. Avatar berdiri di tempat Anda, di atas latar asli dari kamera, dengan posisi dan ukuran mengikuti badan Anda. Hasilnya ikut ke kamera virtual, rekaman, dan foto. Selama mode ini pratinjau kamera disembunyikan.

**Privasi ketat** (menyala sejak awal): yang tampil hanya latar yang diambil saat tidak ada orang. Begitu mode dinyalakan, hitung mundur 5 detik berjalan; keluar dari bingkai, tunggu pesan tersimpan, lalu kembali. Bila masih ada orang yang terbaca, latar tidak diambil dan layar tetap warna polos; klik **Ambil latar kosong** untuk mengulang.

**Tanpa privasi ketat**: latar terisi sendiri dari bagian yang tidak tertutup badan. Tubuh dihapus dengan daerah yang sengaja dibuat lebar, tetapi penghapusan ini perkiraan dan bisa meleset, misalnya pada rambut yang mengembang, baju longgar, benda yang dipegang, bayangan, pantulan cermin, atau orang kedua. Jangan dipakai bila wajah Anda tidak boleh terlihat sama sekali.

- **Kamera bergerak**: geser atau goyang ringan diikuti dengan halus. Putaran, maju mundur, dan zoom tidak diikuti; bagian yang belum pernah terlihat tampak buram. Di dinding polos gerak sulit terbaca.
- **Cahaya mengikuti kamera**: arah cahaya dibaca dari terang gelap wajah Anda (hanya angkanya), warna dan terangnya dari ruangan. Saat wajah tidak terlihat, arah terakhir dipertahankan.
- **Bayangan di lantai**: muncul saat kaki Anda masuk bingkai.
- **Ukuran avatar** dan **Naik atau turun** untuk menyesuaikan.

## Adegan

**Simpan sebagai adegan baru** (tab Panggung) menyimpan karakter, latar, cahaya, ekspresi, properti, dan bidikan. Klik gambar kecilnya untuk berganti, **Perbarui** untuk menimpa dengan tampilan sekarang. Paling banyak 12 adegan.

## Pintasan global

Tombol ini bekerja walau aplikasi lain sedang di depan. Ganti atau matikan di tab **Keluaran**.

| Tombol bawaan | Fungsi |
| --- | --- |
| Ctrl + Alt + 1 sampai 5 | Ekspresi |
| Ctrl + Alt + F1 sampai F6 | Adegan 1 sampai 6 |
| Ctrl + Alt + F7 sampai F11 | Gerakan 1 sampai 5 |
| Ctrl + Alt + L | Lampu virtual |
| Ctrl + Alt + R, P | Rekam, foto |
| Ctrl + Alt + K, C, V | Kamera, kalibrasi, kamera virtual |

Selama pintasan aktif, kombinasi itu tidak sampai ke aplikasi lain. Bila sudah dipakai aplikasi lain, KiraKina menandainya di **Atur tombol**.

## Gerakan siap pakai

Tab Karakter, bagian **Gerakan**. Klik salah satu untuk memainkannya; setelah selesai avatar kembali mengikuti Anda. Klik lagi untuk menghentikan. Bawaannya: melambai, tepuk tangan, membungkuk, pose dua jari, bersorak, dan menari.

- **Tambah gerakan** menerima `.vrma`, `.fbx` (misalnya dari Mixamo), dan `.glb`. Berkas `.vrma` juga bisa diseret ke jendela. FBX dan GLB yang diseret dibuka sebagai karakter, jadi untuk gerakan pakai tombolnya.
- Ekspresi di dalam VRMA ikut dimainkan. Jari ikut bila tulangnya ada di berkas.
- Gerakan yang berjalan jauh ditahan di tengah panggung.
- **Kepala tetap mengikuti saya** membiarkan kepala dilacak selama gerakan berjalan.

## Properti

Tab Karakter, bagian **Properti**. **Tambah properti** menerima GLB, FBX, atau ZIP, paling banyak 12 benda. Pilih tempatnya (tangan, kepala, wajah, punggung, atau pinggul), lalu atur letak, putaran, dan ukurannya. Klik gambar kecilnya untuk memakai atau melepas. Benda yang dipakai ikut tersimpan di adegan. Pintasannya kosong; isi lewat **Atur tombol**.

Letak dihitung terhadap badan avatar, jadi benda tetap terpasang saat karakter diganti, tetapi biasanya perlu digeser sedikit.

## Isyarat tangan

Tab Lacak, bagian **Isyarat tangan** (bawaannya mati). Tujuh isyarat dikenali: dua jari, jempol ke atas, telunjuk dan kelingking, OK, telunjuk saja, telapak terbuka, dan kepalan. Masing-masing bisa memicu ekspresi, gerakan, adegan, properti, lampu, foto, atau rekaman.

Tangan harus lebih tinggi dari siku dan isyaratnya ditahan sekitar 0,6 detik. Untuk memicu lagi, ubah atau turunkan tangan dulu. **Lacak badan dan lengan** serta **Lacak jari tangan** harus menyala.

## Bahasa

Tab Tampilan, bagian **Bahasa**: Indonesia, Inggris, Jepang, dan China sederhana. Pemasangan baru mengikuti bahasa Windows; pengguna lama tetap memakai bahasa Indonesia. Jendela dimuat ulang saat bahasa diganti, jadi tidak bisa dilakukan selagi merekam.

## Pelacakan

| Bagian | Yang diikuti |
| --- | --- |
| Wajah | Arah kepala, lirikan, kedip kiri dan kanan, bukaan dan bentuk mulut, senyum, cemberut, alis naik, turun, dan sedih, mata melebar dan menyipit |
| Jari | Tiga sendi per jari di kedua tangan, regangan antarjari, arah ibu jari, putaran pergelangan |
| Badan | Pinggul, punggung, dada, bahu, lengan, paha, betis, telapak kaki |
| Perpindahan | Langkah ke samping, maju, mundur, jongkok, lompat |

Agar seluruh tubuh terlacak:

- Berdiri sekitar 2 sampai 3 meter dari webcam sampai kepala dan kaki terlihat, dengan cahaya dari depan.
- **Kalibrasi terpandu** (tab Lacak) memandu wajah santai, kedip kiri dan kanan, mulut terbuka, senyum, alis, dan posisi berdiri, lalu mengisi kepekaannya sendiri. Langkah yang sulit bisa dilewati, dan **Batal** mengembalikan setelan semula.
- Klik **Kalibrasi** (tombol C), lalu berdiri tegak dengan wajah santai sampai hitungan 5 detik selesai. Ini menyimpan wajah netral Anda, jadi ulangi bila alis atau mulut avatar tidak pas.
- Bagian yang keluar dari gambar kembali ke posisi santai sendiri. Duduk di depan meja tetap bisa: kaki avatar akan berdiri diam.
- Bila komputer berat, pilih kualitas pelacakan badan **Ringan**.

Bila hasilnya kurang pas:

- Avatar bergetar saat Anda diam: naikkan **Peredam getaran**. Bila gerakan kecil jadi kurang terbaca, turunkan.
- Mata tidak menutup penuh: naikkan **Kepekaan kedip**. Bila sering menutup sendiri, turunkan. Untuk mengedipkan satu mata, pastikan **Kedua mata berkedip bersamaan** tidak dicentang.
- Tangan di belakang badan tidak terlihat kamera, jadi letaknya diperkirakan: siku mengikuti Anda, lengan bawah diarahkan ke punggung. Aplikasi mengenalinya dari warna di depan perut, jadi **Lacak jari tangan** harus aktif dan warna baju perlu berbeda dari kulit.
- Kartu grafis terputus di tengah live: aplikasi memulihkan diri, dan kamera serta kamera virtual menyala lagi sendiri. Rekaman yang berjalan disimpan sampai titik itu dan perlu dimulai lagi. Bila sering terjadi, tutup aplikasi lain yang memakai memori kartu grafis.

**Napas** menggerakkan dada dan bahu secara otomatis. Kecepatannya bisa diatur 6 sampai 40 kali per menit, begitu juga kedalamannya.

**Rambut** (tab Karakter) tersibak saat disentuh telapak, jari, atau lengan bawah, lalu kembali ke bentuknya. **Kelenturan rambut** mengatur seberapa mudah rambut bergerak. Karakter yang rambutnya tidak bertulang tidak bisa bergerak sendiri; aplikasi memberi tahu di bagian itu.

**Baju** (tab Karakter) mengatur ayunan rok, jubah, dan pita pada FBX dan GLB yang bajunya bertulang. Rok ikut terangkat bersama paha. Pada kaki yang diangkat sangat tinggi, kain masih bisa tertembus sedikit karena tulang roknya jarang. VRM memakai fisika dari berkasnya sendiri.

**Saat Anda pergi** (tab Karakter) memilih sikap avatar ketika Anda keluar dari gambar lebih dari satu detik. Avatar kembali mengikuti begitu Anda terlihat lagi.

**Pratinjau kamera** (tab Lacak) menggambar garis wajah: putih untuk tepi wajah, oranye untuk alis, biru untuk mata dan iris, kuning untuk hidung, merah muda untuk bibir. **Tampilkan wajah dari dekat** memperbesar wajah di sebelahnya, dan **Ukuran pratinjau** mengatur besarnya. Pratinjau tidak ikut masuk ke rekaman atau kamera virtual.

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
- `src/hair.js`: rambut yang tersibak tangan, serta rok, jubah, dan pita
- `src/idle.js`: sikap santai saat tidak ada orang di gambar
- `src/backdrop.js`: latar gambar, video, dan kamera
- `src/motions.js`: gerakan bawaan dan pembaca berkas gerakan
- `src/props.js`: properti yang menempel di tulang
- `src/gestures.js`: pengenal isyarat tangan
- `src/guide.js`: hitungan kalibrasi terpandu
- `src/i18n.js`, `src/lang.js`: bahasa antarmuka dan kamusnya
- `src/scenes.js`: simpanan adegan
- `src/shortcuts.js`: pintasan global
- `src/overlay.js`: garis wajah, badan, dan jari di pratinjau kamera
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

## Lampu virtual

- Nyalakan lewat **Nyalakan lampu virtual** atau tombol L. Pilih **Suasana**, lalu ubah warna dan kekuatan lampu kiri, kanan, dan belakang bila perlu.
- **Cahaya dasar** mengatur terang cahaya biasa. Makin rendah, makin kuat warna lampunya terlihat.
- **Ikuti suara** memakai mikrofon yang dipilih di bagian Wajah. **Ikuti warna layar** membaca warna layar utama di komputer ini saja; gambarnya tidak disimpan atau dikirim.
- Efek petir, denyut, dan suara dibatasi paling banyak tiga kilatan per detik agar lebih aman bagi penonton yang peka cahaya.
- Layar hijau dan latar transparan tidak ikut berubah warna. Material tanpa pencahayaan (unlit) tidak terkena lampu.
- Kode: `src/lighting.js`.

## Tema dan font

- Buka tab **Tampilan** untuk memilih tema, warna aksen, font, dan ukuran teks. Warna aksen dicerahkan atau digelapkan sedikit bila terlalu mirip dengan panel. Pilihan tersimpan otomatis dan tidak mengubah hasil rekaman atau kamera virtual.
- Semua font sudah ada di Windows 10 dan 11, jadi tidak perlu dipasang.
- Menambah tema: tulis warnanya di `src/style.css`, lalu daftarkan di `THEMES` pada `src/ui.js`. `npm test` memeriksa kontras teksnya.
