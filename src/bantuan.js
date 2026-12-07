// Tampilkan alur kerja & daftar perintah di terminal.
//   npm run bantuan
const c = (code, s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const judul = (s) => console.log("\n" + c("1;36", s));
const cmd = (s) => c("33", s);
const ket = (s) => c("2", s);

judul("ALUR HARIAN (jalankan berurutan)");
const langkah = [
  ["1", "Upload video ke folder tanggal di Google Drive (misalnya \"4 Des\")", null],
  ["2", "Masukkan video baru ke Sheet + jadwal 5 slot/hari", "npm run sync"],
  ["3", "Transkrip suara video (bahan nama produk & caption)", "npm run transkrip -- --baris=10-20"],
  ["4", "Isi produk, brand, keunggulan, caption di tab Antrian", "(di Google Sheet)"],
  ["5", "Isi link affiliate SEKALI per produk di tab Produk", "(di Google Sheet)"],
  ["6", "Cek link & brand, status jadi \"siap\"", "npm run katalog"],
  ["7", "Saat jamnya tiba: download video, salin caption, upload di aplikasi Shopee", "(status jadi terposting otomatis)"],
  ["8", "Pantau hasil", "node scripts/sheet-tool.mjs ringkas"],
];
for (const [n, teks, perintah] of langkah) {
  console.log(`  ${c("1", n + ".")} ${teks}`);
  if (perintah) console.log(`     ${perintah.startsWith("(") ? ket(perintah) : "→ " + cmd(perintah)}`);
  if (n !== "8") console.log(ket("     │"));
}
console.log(ket("  Ada ⚠ / ❌ / ⏳ di langkah 6? Perbaiki di Sheet, lalu jalankan npm run katalog lagi."));

judul("SEMUA PERINTAH");
const daftar = [
  ["npm run sync", "Video baru dari Drive → Sheet + jadwal, lalu rapikan nama & folder video di Drive"],
  ["node scripts/rapikan-drive.mjs", "Lihat rencana rapikan Drive (tambah --jalankan untuk eksekusi)"],
  ["npm run cek-upload", "Tandai video yang sudah kamu upload via Shopee (otomatis tiap 15 menit)"],
  ["npm run transkrip", "Transkrip semua video yang belum (tambah --baris=A-B untuk sebagian)"],
  ["npm run katalog", "Daftarkan produk, isi brand, cek link, perbarui cek_link & status"],
  ["npm run katalog -- --cek-link", "Cek ulang SEMUA link affiliate"],
  ["npm run statistik", "Tarik statistik Reels (otomatis 12:00 & 23:30)"],
  ["npm run dry-run", "Uji coba poster otomatis tanpa memposting"],
  ["npm start", "Poster otomatis (sedang DIMATIKAN; hanya untuk baris cara_upload = otomatis)"],
  ["npm run cek", "Cek koneksi Google & Facebook"],
  ["npm run token", "Perbarui token Facebook"],
  ["node scripts/sheet-tool.mjs ringkas", "Ringkasan status antrian per tanggal"],
  ["npm run rapikan", "Pasang dropdown status, warna baris & baris rapat di Sheet"],
  ["npm run bantuan", "Tampilkan layar ini"],
];
const w = Math.max(...daftar.map(([p]) => p.length));
for (const [p, k] of daftar) console.log(`  ${cmd(p.padEnd(w))}  ${k}`);

judul("ARTI STATUS");
console.log(`  belum lengkap (lihat cek_link) → siap → terposting   (pilih lewat dropdown di kolom status)`);
console.log(ket(`  warna baris: hijau = sudah terposting · kuning = jadwal hari ini · oranye = belum lengkap · abu = jeda · merah = gagal`));
console.log(ket(`  gagal = baca kolom catatan, perbaiki, ubah ke "siap"   ·   jeda = ditahan manual`));

judul("CARA UPLOAD (kolom cara_upload)");
console.log(`  shopee   = (bawaan) kamu upload sendiri dari aplikasi Shopee saat jadwalnya tiba:`);
console.log(ket(`             download video dari link Drive → salin caption → upload di Shopee → tandai produknya`));
console.log(ket(`             status & post_url terisi sendiri (jangan ubah kalimat pertama caption)`));
console.log(ket(`             slot yang terlewat pindah ke slot berikutnya saat npm run sync`));
console.log(`  otomatis = diposting poster lewat API (task "Affiliate FB Poster", sedang dimatikan)`);
console.log();
