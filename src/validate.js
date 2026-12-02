// Validasi nama produk & brand di katalog.
//
// Sumber bukti (urut dari paling dipercaya):
//   1. Judul produk di Shopee (kolom nama_shopee, disalin dari dashboard Shopee Affiliate)
//   2. Nama toko, HANYA kalau tipe_toko = official/mall (toko reseller tidak dipakai sebagai brand)
//   3. Nama produk di katalog (bisa salah dengar dari transkrip, misalnya "Hiura" padahal "Heura")
// Brand dicocokkan ke tab "Brand" (brand + alias/salah eja), termasuk kemiripan ejaan (typo 1-2 huruf).

/** Huruf kecil, selain huruf/angka jadi spasi */
export const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const words = (s) => norm(s).split(" ").filter(Boolean);

/** Jarak edit Levenshtein */
export function lev(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Toleransi typo menurut panjang kata */
const maxTypo = (len) => (len >= 8 ? 2 : len >= 4 ? 1 : 0);

/** Kata umum yang tidak dihitung saat mencocokkan nama produk */
const UMUM = new Set(
  ("parfum perfume edp edt ml original ori pria wanita cowok cewek cowo cewe men man women unisex murah " +
    "promo baru new viral best seller cod gratis ongkir free official shop store indonesia tahan lama " +
    "wangi aroma botol pcs size ukuran warna jam tangan kaos baju dan & the of for with untuk")
    .split(" "),
);

/** Daftar brand dari tab Brand: [{ brand, names: ["heura","hiura",...] }] */
export function buildBrandList(rows) {
  return rows
    .filter((r) => r.brand)
    .map((r) => ({
      brand: r.brand,
      names: [r.brand, ...String(r.alias ?? "").split(",")].map(norm).filter(Boolean),
    }));
}

/**
 * Cari brand di dalam sebuah teks.
 * Hasil: { brand, found, exact } atau null. exact=false berarti ketemu lewat kemiripan ejaan.
 */
export function findBrand(text, brands) {
  const t = ` ${norm(text)} `;
  const toks = words(text);
  // 1. Persis (nama brand atau alias, boleh lebih dari satu kata)
  for (const b of brands) {
    for (const n of b.names) if (t.includes(` ${n} `)) return { brand: b.brand, found: n, exact: n === norm(b.brand) };
  }
  // 2. Mirip (salah eja 1-2 huruf), hanya untuk brand satu kata
  let best = null;
  for (const b of brands) {
    for (const n of b.names) {
      if (n.includes(" ")) continue;
      for (const tok of toks) {
        const d = lev(tok, n);
        if (d > 0 && d <= maxTypo(n.length) && (!best || d < best.d)) best = { brand: b.brand, found: tok, exact: false, d };
      }
    }
  }
  return best && { brand: best.brand, found: best.found, exact: false };
}

/** Apakah toko ini resmi (official / mall)? */
export const isOfficial = (tipe) => /official|mall|resmi/i.test(tipe ?? "");

/** "HEURA Official Shop" -> "heura" */
export const cleanShopName = (s) =>
  norm(s).replace(/\b(official|shop|store|mall|indonesia|id|resmi|toko|flagship)\b/g, " ").replace(/\s+/g, " ").trim();

/** Seberapa banyak kata penting di nama produk katalog muncul di judul Shopee (0..1) */
export function nameOverlap(produk, judul, brand) {
  const skip = new Set([...UMUM, ...words(brand)]);
  const key = words(produk).filter((w) => !skip.has(w) && w.length > 1);
  if (!key.length) return 1;
  const tj = words(judul);
  const hit = key.filter((w) => tj.some((x) => x === w || lev(x, w) <= maxTypo(w.length)));
  return hit.length / key.length;
}

/**
 * Ikuti short link affiliate satu kali untuk mendapatkan ID toko & produk.
 * Tidak membaca halaman / API Shopee, hanya alamat tujuan redirect.
 */
export async function resolveLink(link) {
  const res = await fetch(link, { redirect: "manual" });
  const loc = res.headers.get("location") ?? "";
  if (!loc) throw new Error(`link tidak mengarah ke produk (HTTP ${res.status})`);
  const p = new URL(loc, link).pathname;
  const m = p.match(/-i\.(\d+)\.(\d+)/) ?? p.match(/\/(\d{3,})\/(\d{3,})(?:\/|$)/);
  if (!m) throw new Error("link tidak mengarah ke halaman produk Shopee");
  return { shopId: m[1], itemId: m[2] };
}

/**
 * Validasi satu baris katalog.
 * Mengembalikan { brand, status: "ok"|"warn"|"error", messages: [] }
 * brand = brand yang disarankan (atau brand katalog kalau tidak ada bukti lain).
 */
export function validateProduct(c, brands) {
  const msgs = [];
  let status = "ok";
  const warn = (m) => { msgs.push(m); if (status === "ok") status = "warn"; };

  const official = isOfficial(c.tipe_toko);
  const fromTitle = c.nama_shopee ? findBrand(c.nama_shopee, brands) : null;
  const fromShop = c.toko && official ? findBrand(cleanShopName(c.toko), brands) : null;
  const fromName = findBrand(c.produk, brands);

  // Brand terkuat: judul Shopee > toko official > nama produk
  const best = fromTitle ?? fromShop ?? fromName;
  const brand = best?.brand ?? c.brand;

  if (fromName && !fromName.exact) {
    warn(`nama produk menulis "${fromName.found}", mungkin maksudnya ${fromName.brand}`);
  }
  if (fromTitle && fromShop && fromTitle.brand !== fromShop.brand) {
    warn(`judul Shopee menyebut ${fromTitle.brand} tapi toko official-nya ${fromShop.brand}`);
  }
  if (c.brand && best && norm(c.brand) !== norm(best.brand)) {
    warn(`brand di katalog "${c.brand}" tidak cocok, bukti menunjukkan ${best.brand}`);
  }
  if (c.toko && !official) {
    msgs.push(`toko non-official: brand diambil dari judul produk, bukan nama toko`);
    if (c.nama_shopee && !fromTitle) warn("judul Shopee tidak menyebut brand yang dikenal, cek manual");
  }
  if (c.nama_shopee) {
    const ov = nameOverlap(c.produk, c.nama_shopee, brand);
    if (ov < 0.5) warn(`nama produk tidak mirip judul Shopee (cocok ${Math.round(ov * 100)}%), pastikan link-nya benar`);
  } else if (c.link_affiliate) {
    msgs.push("isi nama_shopee untuk validasi penuh");
  }
  if (!brand) warn("brand belum diketahui, tambahkan di tab Brand");

  return { brand, status, messages: msgs };
}
