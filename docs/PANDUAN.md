# Panduan Pipeline Reels Affiliate Shopee


Alur kerja:

```
Video di Drive (folder tanggal) → npm run sync → antrian Google Sheet + jadwal 5 slot/hari
   → transkrip (Whisper) → produk, keunggulan, caption → link affiliate di tab Produk → npm run katalog → "siap"
   → kamu upload di aplikasi Shopee saat jam slot → Reels muncul di Page → terdeteksi, status "terposting"
   → statistik Reels masuk ke Sheet 2x sehari
```

---

## Langkah 1 — Siapkan Google Sheet

1. Buat Google Sheet baru, misalnya "Antrian Affiliate FB".
2. Ganti nama tab di bawah menjadi **Antrian**.
3. Isi baris 1 dengan judul kolom berikut (bisa import dari `template-sheet.csv`):

| Kolom | Isi |
|---|---|
| `video` | Link video Google Drive (klik kanan video → Bagikan → Salin link) |
| `produk` | Nama produk (harus sama persis dengan nama di tab **Produk**, huruf besar/kecil bebas). Satu video berisi beberapa produk? Pisahkan dengan ` + `, misalnya `Jam Tangan Casio A159 + Jam Tangan Casio A168`. Setiap produk dapat link sendiri dari tab Produk |
| `brand` | Diisi otomatis dari tab **Produk** oleh `npm run katalog` |
| `cek_link` | Diisi otomatis oleh `npm run katalog`: link mana yang dipakai dan apa yang masih kurang. ✅ dari katalog / ✅ sama dengan tab Produk / 🔗 link khusus (beda dengan tab Produk) / ⏳ link atau nama produk belum diisi / ❌ link bermasalah, tidak akan diposting |
| `keunggulan` | 1–2 kalimat kelebihan produk (bahan untuk caption) |
| `link_affiliate` | **Biasanya kosongkan**, karena link diambil dari tab **Produk**. Isi hanya kalau video ini perlu link khusus |
| `caption` | Caption yang kamu salin saat upload di Shopee: maksimal 150 karakter termasuk tagar. Diisi lewat `/isi-produk` atau manual |
| `jadwal` | Diisi `npm run sync`: jam slot upload, misalnya `2026-12-08 19:30` |
| `status` | Diisi otomatis, tidak pernah kosong (lihat tabel di bawah) |
| `cara_upload` | `shopee` (bawaan) atau `otomatis`, lihat di bawah |
| `post_url` | Diisi otomatis: link Reels setelah terdeteksi di Page |
| `catatan` | Folder asal, durasi, dan waktu upload terdeteksi |

Kolom `status` dan `cara_upload` punya **dropdown**, jadi kamu tinggal memilih. Setiap baris juga diberi warna supaya mudah dicari, termasuk di HP:

| Warna | Arti |
|---|---|
| 🟩 Hijau | Sudah terposting |
| 🟨 Kuning, huruf tebal | Jadwalnya **hari ini** dan belum diupload |
| 🟧 Oranye | Belum lengkap |
| ⬜ Abu-abu | Jeda |
| 🟥 Merah | Gagal |
| Putih | Siap, jadwalnya nanti (atau sudah lewat tapi belum diupload: jalankan `npm run sync`) |

Teks panjang (caption, transkrip) tidak dibungkus, jadi setiap baris tetap rapat. Ketuk sel untuk melihat isi lengkapnya. Tampilan ini dipasang oleh `npm run rapikan`, yang juga jalan otomatis di akhir `npm run katalog`.

Arti kolom `status`:

| Status | Arti | Siapa yang mengisi |
|---|---|---|
| `belum lengkap` | Data belum lengkap. Apa yang kurang tertulis di kolom `cek_link` | Otomatis |
| `siap` | Data lengkap, tinggal diupload saat jadwalnya tiba | Otomatis |
| `jeda` | Video ditahan: tidak dijadwal ulang | **Kamu** (ketik manual). Hapus atau ganti dengan `siap` untuk melanjutkan |
| `terposting` | Sudah tayang, link-nya ada di `post_url` | Otomatis (terdeteksi di Page) |
| `proses` / `gagal` | Sedang di-upload / gagal diposting (alasan di `catatan`) | Hanya poster otomatis |

Arti kolom `cara_upload` (dropdown):

| Isi | Arti |
|---|---|
| `shopee` | **Isi bawaan.** Kamu upload sendiri dari aplikasi Shopee (akun Shopee yang terhubung ke Page), produk ditandai langsung di video |
| `otomatis` | Diposting oleh poster terpisah lewat Graph API (lihat repo `fb-reels-publisher`). Pipeline ini tidak mendeteksi baris `otomatis` |

Cara upload baris `shopee` saat jadwalnya tiba:

1. Buka Sheet di HP, cari baris dengan jadwal hari ini. Buka link di kolom `video` lalu download videonya.
2. Salin isi kolom `caption`.
3. Di aplikasi Shopee, upload videonya, tempel caption, dan tandai produknya. Shopee meneruskannya ke Page Facebook.
4. Selesai. Status `terposting` dan `post_url` terisi sendiri lewat `npm run cek-upload`, yang berjalan otomatis setiap 15 menit (task `Affiliate FB Cek Upload`), saat `npm run statistik`, dan saat `npm run sync`. Shopee tidak membawa caption ke Facebook; deskripsi Reels hanya berisi link produk. Jadi Reels dikenali dari link itu: **produk yang kamu tandai di aplikasi Shopee harus sama dengan link di tab Produk** (varian atau toko lain = ID produk berbeda, tidak terdeteksi). Kalimat pertama caption hanya dipakai sebagai cadangan, kalau video diupload langsung di Facebook. Kalau tetap tidak terdeteksi, ubah status sendiri ke `terposting` dan tempel link `facebook.com/reel/...` di `post_url`.


Status `belum lengkap` dan `siap` diperbarui setiap kali `npm run katalog` dijalankan. Contoh: setelah kamu tempel link di tab Produk, jalankan `npm run katalog`, baru statusnya berubah jadi `siap`.

### Isi Sheet otomatis dari Drive

Video di Drive disusun per tanggal (`1 Des`, `2 Des`, ...). Jalankan perintah ini:

```powershell
npm run sync
```

Perintah ini memasukkan setiap video baru (dari folder hari ini dan seterusnya) ke Sheet. Link video dan jadwal terisi otomatis.

**Jadwal: 5 slot per hari.** Semua video yang belum terposting antre berurutan dan mengisi slot tetap `SLOT_UPLOAD` di `.env` (default `07:00, 12:00, 16:30, 19:30, 21:30`), satu video per slot. Jarak antarposting minimal 2 jam, supaya Page tidak terlihat spam.

- Untuk hari ini, slot yang sudah lewat tidak dipakai.
- Dalam satu hari, produk yang sama diusahakan tidak muncul dua kali.
- Setelah jadwal disusun, `npm run sync` juga merapikan Drive: video diganti nama sesuai produk (`Parfum BSP For Him 5.mov`), dipindah ke folder tanggal jadwalnya, dan video yang sudah terposting dipindah ke `Sudah Diupload/<tanggal posting>`. Video yang tidak ada di Sheet tidak disentuh. Lewati langkah ini dengan `npm run sync -- --tanpa-drive`. Untuk melihat rencananya saja tanpa mengubah apa pun: `node scripts/rapikan-drive.mjs`.
- `npm run sync` juga mengurutkan baris Sheet berdasarkan jadwal (paling awal di atas), jadi nomor baris bisa bergeser setelah sync. Mengurutkan manual: `node src/rapikan.js --urutkan`.
- Setiap `npm run sync` menyusun ulang antrian. Video yang slotnya terlewat (belum kamu upload) pindah ke slot kosong berikutnya, dan video sesudahnya ikut bergeser. Jadwal yang kamu ubah manual juga ikut tertimpa.

#### Urutan antrian saat sync

1. **Video terlewat didahulukan.** Video yang belum kamu upload diurutkan dari jadwal lamanya, jadi dapat slot kosong pertama. Contoh: Papan Tablet (jadwal 7 Des 12:00) tidak terupload → sync besok pagi menaruhnya di 8 Des 07:00.
2. **Video baru masuk sesuai tanggal folder Drive-nya**, setelah semua video yang sudah terjadwal di tanggal itu. Antrian sesudahnya mundur.
   - 5 video di folder hari ini ("7 Des") → mengisi semua slot besok (8 Des), antrian lama mundur 1 hari.
   - 5 video di folder "8 Des" → mengisi slot 9 Des.
   - 5 video di folder "15 Des" → mengisi slot sekitar 16 Des.
3. **Produk yang sama tidak dua kali sehari atau berurutan.** Kalau bentrok, video itu ditukar dengan video lain di dekatnya.
4. **Nomor baris bisa bergeser** setelah sync karena baris diurutkan ulang. Saat menyebut baris, sertakan nama produknya (misalnya "baris 40 Papan Tablet").

⚠ Video baru masih `belum lengkap` (belum ada produk, caption, link). Kalau ditaruh di folder hari ini/besok, segera isi datanya (`/isi-produk` + link di tab Produk), supaya slot besok tidak berisi video yang belum siap. Kalau tidak buru-buru, taruh di folder tanggal yang lebih jauh.

Setelah sync, kamu tinggal mengisi **produk** dan **keunggulan**, lalu jalankan `npm run katalog` (lihat di bawah). Video yang datanya belum lengkap tetap `belum lengkap` sampai produk, link, dan caption terisi. Perintah ini aman dijalankan berulang kali, karena video yang sudah ada di Sheet tidak akan ditambahkan dua kali.

### Katalog produk & link affiliate (tab Produk)

Link affiliate cukup dibuat **sekali per produk**, bukan per video. Jalankan:

```powershell
npm run katalog
```

Perintah ini:
- membuat tab **Produk** (kolom `produk`, `brand`, `link_affiliate`, `link_shopee`, `catatan`) kalau belum ada,
- mendaftarkan setiap nama produk baru dari tab Antrian ke tab Produk,
- mengisi kolom `brand` di Antrian dari tab Produk,
- menampilkan produk yang link affiliate-nya belum diisi beserta jumlah video yang menunggu.

Isi `link_affiliate` (dan `brand`) di tab **Produk**. Semua video dengan nama produk yang sama otomatis memakai link itu. Kalau suatu hari link-nya perlu diganti, cukup ubah **satu sel** di tab Produk, dan semua video yang belum terposting ikut memakai link baru.

#### Validasi produk & brand

Setiap kali `npm run katalog` dijalankan, setiap produk di tab Produk divalidasi, lalu hasilnya ditulis di kolom `validasi`:

| Tanda | Arti |
|---|---|
| ✅ | Link hidup dan data cocok |
| ⚠ | Ada yang perlu dicek (brand beda, salah eja, link sama dengan produk lain, nama tidak mirip judul Shopee) |
| ❌ | Link affiliate tidak bisa dibuka. **Video produk ini tetap `belum lengkap`** sampai link diperbaiki |
| ⏳ | Link belum diisi |

Yang dicek:
- **Link**: diikuti sekali untuk mendapatkan ID produk Shopee (kolom `item_id`). Kalau dua produk berbeda punya ID yang sama, kemungkinan link-nya salah tempel. Untuk mengecek ulang semua link, jalankan `npm run katalog -- --cek-link`.
- **Brand**: dicari berurutan dari (1) judul produk di Shopee (kolom `nama_shopee`), lalu (2) nama toko, **hanya kalau `tipe_toko` = official/mall**, lalu (3) nama produk.
- **Toko non-official/reseller**: nama tokonya tidak dipakai sebagai brand, karena reseller sering memakai nama sendiri. Brand diambil dari judul produk.
- **Salah eja / salah dengar transkrip**: tab **Brand** berisi daftar brand beserta `alias` (contoh: brand `Heura`, alias `hiura`). Nama produk yang menulis alias, atau ejaan yang mirip (beda 1–2 huruf), akan ditandai ⚠ dengan saran brand yang benar.

Kolom yang kamu isi sendiri di tab Produk (salin dari dashboard Shopee Affiliate saat membuat link): `nama_shopee` (judul produk), `toko` (nama toko), dan `tipe_toko` (`official`, `mall`, atau `biasa`).

Link atau brand yang kamu isi langsung di tab Antrian otomatis disalin ke tab Produk kalau di katalog masih kosong.

> Link affiliate Shopee (`s.shopee.co.id/...`) **tidak berubah per hari**. Link hanya perlu diganti kalau produknya dihapus atau dinonaktifkan oleh penjual, atau kalau kamu sengaja ingin pindah ke toko lain.

### Transkrip suara video (opsional)

```powershell
npm run transkrip
```

Perintah ini mengubah suara setiap video menjadi teks dengan **Whisper** yang berjalan di laptop sendiri (gratis, tanpa API key), lalu menyimpannya ke kolom `transkrip`, satu kalimat per baris dengan penanda detik (`[0:03] ...`). Transkrip ini dipakai untuk mengenali produk dan menulis caption dari kata-kata asli di video.

- Saat pertama kali dijalankan, perintah ini mengunduh model Whisper (~240 MB) ke folder `models/`.
- Proses sekitar 10–15 detik per video.
- Untuk baris tertentu saja: `npm run transkrip -- --baris=3-9`

---

## Langkah 2 — Akses Google (Service Account)

1. Buka https://console.cloud.google.com, lalu buat **project baru** (misalnya "fb-affiliate").
2. Masuk ke menu **APIs & Services → Library**, lalu aktifkan **Google Drive API** dan **Google Sheets API**.
3. Masuk ke **IAM & Admin → Service Accounts → Create Service Account**. Beri nama bebas, lalu klik Done.
4. Klik service account tersebut, buka **Keys → Add Key → Create new key → JSON**. File akan terunduh.
5. Pindahkan file itu ke folder proyek: `credentials/google-service-account.json`.
6. Salin **email service account** (formatnya `xxx@xxx.iam.gserviceaccount.com`), lalu:
   - **Bagikan Google Sheet** ke email itu sebagai **Editor**
   - **Bagikan folder video di Drive** ke email itu sebagai **Editor** (supaya sistem bisa mengganti nama, memindahkan, dan menghapus file ke sampah. Mengupload file baru tidak bisa, karena service account tidak punya kuota penyimpanan di Drive pribadi)

---

## Langkah 3 — Akses Halaman Facebook (Page Token)

1. Buka https://developers.facebook.com, lalu klik **My Apps → Create App**.
   - Pilih use case yang berkaitan dengan **mengelola Halaman** (misalnya "Manage everything on your Page"), atau tipe **Business**.
   - Aplikasi cukup dalam **mode Development**, karena hanya dipakai untuk Halamanmu sendiri.
2. Buka **Tools → Graph API Explorer**:
   - Pilih app yang baru dibuat di kanan atas.
   - Di "User or Page", pilih **Get User Access Token**.
   - Tambahkan izin ini: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`, `read_insights`. Setiap izin juga harus berstatus **Ready for testing** di **Use cases → Customize**. Kalau muncul error *Invalid Scopes*, tambahkan izin yang disebut di error itu (misalnya `pages_read_user_content`) di halaman Use cases.
   - Klik **Generate Access Token**, pilih **Opt in to current Pages only**, lalu centang Halamanmu.
   - Di browser Brave, matikan Shields untuk `developers.facebook.com` kalau popup login tidak muncul.
3. Buat token jangka panjang:
   - Buka https://developers.facebook.com/tools/debug/accesstoken, tempel token tadi, klik **Debug**, lalu klik **Extend Access Token** di bagian bawah. Salin token barunya.
   - Jalankan `npm run token`, lalu tempel token itu. Page ID dan Page Token akan otomatis disimpan ke `.env`.
   - Page token yang didapat dari user token jangka panjang **tidak kedaluwarsa**, kecuali kamu mengganti password FB atau mencabut izin app.

> ⚠️ Token ini sama seperti kunci Halamanmu. Simpan hanya di file `.env` dan jangan dibagikan ke siapa pun.

---

## Langkah 4 — Isi file `.env`

Salin `.env.example` menjadi `.env`, lalu isi:

- `FB_PAGE_ID`, `FB_PAGE_TOKEN`: terisi otomatis oleh `npm run token` di langkah 3
- `SHEET_ID`: bagian panjang di URL Sheet (`docs.google.com/spreadsheets/d/`**`INI`**`/edit`)
- `DRIVE_FOLDER_ID`: bagian akhir URL folder video di Drive (`drive.google.com/drive/folders/`**`INI`**)

---

## Langkah 5 — Uji

```powershell
npm run cek
```
Semua baris harus ✅. Lalu coba `npm run sync` dan `npm run katalog`.


---

## Syarat video Reels

- Format **MP4** atau **MOV**, vertikal **9:16** (disarankan 1080×1920)
- Durasi **3–90 detik** (sync memberi tanda di `catatan` kalau lebih dari 90 detik)

---

## Jadwal otomatis di PC (Windows Task Scheduler)

Alternatif kalau tidak memakai GitHub Actions (lihat bagian berikutnya). Kalau keduanya aktif juga tidak masalah, tugasnya hanya jalan dua kali.

Pasang jadwal otomatis (cek upload Shopee setiap 15 menit dan statistik 2x sehari):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1
```

Untuk menghapusnya, tambahkan `-Uninstall` di akhir perintah.

Semua task berjalan tanpa memunculkan jendela, lewat `run-hidden.vbs`.


- Semua task hanya jalan saat PC **menyala dan login**. Kalau PC mati atau sleep di jam jadwalnya, task tidak hilang, hanya **mundur**: Windows menjalankannya sekali begitu PC menyala lagi.
  - **Statistik** (12:00 & 23:30): jalan sekali saat PC menyala. Kalau dua jadwal terlewat, tetap sekali saja, dan tidak ada data yang hilang karena semua angka diambil ulang.
  - **Cek upload Shopee** (tiap 15 menit): video yang kamu upload dari HP saat PC mati baru jadi `terposting` (hijau) setelah PC menyala.
  - **Sync tidak punya task otomatis.** Slot yang terlewat baru pindah ke slot berikutnya saat kamu menjalankan `npm run sync`.

## Jalan di GitHub Actions (tanpa PC)

Tugas rutin bisa berjalan di server GitHub, jadi PC tidak perlu menyala. File-nya `.github/workflows/otomatis.yml`:

| Tugas | Kapan (WIB) |
|---|---|
| `cek-upload` (baris jadi hijau) | setiap 15 menit |
| `statistik` | 12:00 dan 23:30 |
| `sync` (video baru, geser slot terlewat, rapikan Drive) | 05:30 |
| salah satu di atas, atau `katalog` | kapan saja: tab **Actions → Tugas otomatis → Run workflow** (bisa dari browser HP) |

Transkrip tetap dijalankan di PC, karena butuh model Whisper dan ffmpeg.

**Sekali saja: isi secrets.** Di GitHub, buka repo → **Settings → Secrets and variables → Actions → New repository secret**. Buat 5 secret ini. Nilainya disalin dari file `.env` dan file kredensial di PC:

| Nama secret | Isi |
|---|---|
| `FB_PAGE_ID` | nilai `FB_PAGE_ID` di `.env` |
| `FB_PAGE_TOKEN` | nilai `FB_PAGE_TOKEN` di `.env` |
| `SHEET_ID` | nilai `SHEET_ID` di `.env` |
| `DRIVE_FOLDER_ID` | nilai `DRIVE_FOLDER_ID` di `.env` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | **seluruh isi** file `credentials/google-service-account.json` (dari `{` sampai `}`) |

Secrets tersimpan terenkripsi. Orang lain tidak bisa melihatnya walaupun repo public, dan nilainya disensor (`***`) di log.

Catatan:
- Jadwal GitHub bisa terlambat 5–30 menit saat server sedang ramai. Tidak masalah, karena setiap tugas aman dijalankan ulang.
- Log Actions di repo public bisa dilihat orang lain. Isinya nama produk dan angka statistik, tanpa token. Untuk menghapus log lebih cepat: **Settings → Actions → General → Artifact and log retention** (minimal 1 hari).
- GitHub mematikan jadwal otomatis kalau repo tidak ada commit selama 60 hari. GitHub akan mengirim email peringatan; klik **Enable workflow** di tab Actions untuk menyalakannya lagi.
- Kalau token Facebook diganti (`npm run token`), perbarui juga secret `FB_PAGE_TOKEN`.

## Statistik Reels

Jalankan perintah ini:

```powershell
npm run statistik
```

Perintah ini mengisi kolom `views`, `replay`, `rata_tonton_detik`, `retensi_%`, `reaksi`, `komentar` (tidak termasuk komentar dari Halaman sendiri), `share`, dan `follower_baru` untuk setiap Reels yang sudah terposting. Task **"Affiliate FB Statistik"** menjalankannya otomatis setiap hari pukul 12:00 dan 23:30.

Data views dan retensi membutuhkan izin `read_insights` di token Halaman.

Cara membaca datanya:
- **retensi_%** = rata-rata durasi tonton dibagi durasi video. Di atas 50% bagus, di atas 70% sangat bagus. Angka ini paling menunjukkan kuatnya hook.
- **share** dan **komentar** tinggi berarti Facebook akan menyebarkan Reels itu lebih luas.
- Cocokkan dengan penjualan per **Sub ID** di dashboard Shopee Affiliate untuk tahu video mana yang benar-benar menghasilkan uang.

## Rutinitas harian

1. Upload video ke folder tanggal di Drive (misalnya `11 Des`).
2. Jalankan `npm run sync` untuk memasukkan video baru ke Sheet dan menggeser slot yang terlewat.
3. Isi **produk**, **keunggulan**, dan **caption** (atau minta Claude `/isi-produk`), lalu link di tab **Produk**.
4. Jalankan `npm run katalog` sampai statusnya `siap`.
5. Saat jam slot: download video, salin caption, upload di aplikasi Shopee. Baris jadi hijau sendiri.

## Log

Setiap kali script jalan, catatannya tersimpan di folder `logs/` (satu file per hari).
