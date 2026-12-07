// Arti kolom "status" di tab antrian:
//   belum lengkap        data belum lengkap; apa yang kurang tertulis di kolom cek_link (diisi otomatis)
//   siap                 data lengkap, tinggal diupload saat jadwal tiba (shopee: kamu, otomatis: poster) (diisi otomatis)
//   jeda                 kamu sendiri yang mengisi: video ditahan, tidak diposting & tidak dijadwal ulang
//   proses               sedang di-upload
//   terposting           sudah tayang
//   gagal                gagal diposting, alasan di kolom catatan. Ubah ke "siap" untuk mencoba lagi.

export const SIAP = "siap";
export const BELUM = "belum lengkap";

/** Status yang dikelola otomatis (boleh dihitung ulang oleh sistem) */
export function isOpenStatus(status) {
  const s = String(status ?? "").trim().toLowerCase();
  return s === "" || s === SIAP || s.startsWith(BELUM) || s === "cadangan";
}

/**
 * Hitung status sebuah baris yang masih terbuka.
 * row.link_affiliate harus sudah diisi dari katalog kalau kolomnya kosong.
 * blocked = teks validasi ❌ dari katalog (kalau ada).
 */
export function readiness(row, { blocked = "", canMakeCaption = false } = {}) {
  return blocked || missingOf(row, { canMakeCaption }).length ? BELUM : SIAP;
}

/** Data yang masih kurang: ["produk", "link", "caption"] */
export function missingOf(row, { canMakeCaption = false } = {}) {
  const kurang = [];
  if (!row.produk) kurang.push("produk");
  if (!row.link_affiliate) kurang.push("link");
  // Caption buatan Claude hanya untuk poster otomatis. Upload Shopee selalu butuh caption untuk kamu salin.
  if (!row.caption && !(canMakeCaption && !isShopeeUpload(row))) kurang.push("caption");
  return kurang;
}

/** Pilihan dropdown kolom status */
export const STATUS_LIST = [BELUM, SIAP, "proses", "terposting", "jeda", "gagal"];

/** Apakah caption boleh kosong karena akan dibuat otomatis (khusus cara_upload = otomatis) */
let captionAI = () => false;
export const canMakeCaption = () => captionAI();

// Kolom "cara_upload" di tab antrian:
//   otomatis  diposting poster ini lewat Graph API (link affiliate di komentar pertama)
//   shopee    kamu upload sendiri dari aplikasi Shopee (produk ditandai di video); poster melewatinya
export const OTOMATIS = "otomatis";
export const SHOPEE = "shopee";
export const CARA_UPLOAD = [OTOMATIS, SHOPEE];
export const isShopeeUpload = (row) => String(row.cara_upload ?? "").trim().toLowerCase() === SHOPEE;
