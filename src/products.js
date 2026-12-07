// Satu video boleh memuat lebih dari satu produk.
// Tulis di kolom produk dengan pemisah " + ", contoh:
//   Jam Tangan Casio A159 + Jam Tangan Casio A168
// Link tiap produk diambil dari tab Produk, lalu komentar pertama berisi satu baris per produk.
import { productKey } from "./google.js";

/** "A + B" -> ["A", "B"] */
export const splitProducts = (s) =>
  String(s ?? "")
    .split(/\s+\+\s+/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Link yang ditulis manual di baris (bisa beberapa, dipisah spasi/baris baru) */
const splitLinks = (s) => String(s ?? "").split(/\s+/).filter((x) => /^https?:\/\//.test(x));

/**
 * Cocokkan satu baris antrian dengan katalog.
 * Hasil: { items: [{ produk, link, brand }], missing: [nama produk tanpa link], blocked: teks validasi ❌, brand }
 * - Satu produk: kolom link_affiliate di baris (kalau diisi) mengalahkan katalog.
 * - Beberapa produk: link diambil dari katalog, kecuali baris berisi link sebanyak jumlah produk (urutannya sama).
 */
export function resolveRow(row, catalog) {
  const names = splitProducts(row.produk);
  const own = splitLinks(row.link_affiliate);
  const items = [];
  const missing = [];
  let blocked = "";
  names.forEach((name, i) => {
    const c = catalog?.map.get(productKey(name));
    const ownLink = names.length === 1 ? own[0] : own.length === names.length ? own[i] : "";
    const link = ownLink || c?.link_affiliate || "";
    if (c?.validasi?.startsWith("❌") && !ownLink) blocked ||= `${name}: ${c.validasi}`;
    if (!link) missing.push(name);
    items.push({ produk: name, link, brand: c?.brand || (names.length === 1 ? row.brand : "") || "" });
  });
  const brand = [...new Set(items.map((x) => x.brand).filter(Boolean))].join(" + ");
  return { items, missing, blocked, brand };
}

/** Isi komentar pertama: satu baris template per produk */
export function buildComment(template, items) {
  return items
    .map((it) => template.replaceAll("{link}", it.link).replaceAll("{produk}", it.produk).replaceAll("{brand}", it.brand))
    .join("\n");
}
