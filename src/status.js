// Arti kolom "status" di tab antrian:
//   belum lengkap (...)  data belum lengkap, di dalam kurung tertulis apa yang kurang (diisi otomatis)
//   siap                 data lengkap, akan diposting saat jadwal tiba (diisi otomatis)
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
  if (blocked) return `${BELUM} (link di tab Produk bermasalah)`;
  const kurang = [];
  if (!row.produk) kurang.push("produk");
  if (!row.link_affiliate) kurang.push("link");
  if (!row.caption && !canMakeCaption) kurang.push("caption");
  return kurang.length ? `${BELUM} (${kurang.join(", ")})` : SIAP;
}

/** Caption bisa dibuat otomatis kalau ada API key Claude */
export const canMakeCaption = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());
