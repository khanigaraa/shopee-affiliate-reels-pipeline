// Alat kecil untuk membaca & mengisi data produk di Sheet (dipakai oleh skill Claude).
//
//   node scripts/sheet-tool.mjs baca --belum            baris yang produk/caption-nya belum diisi
//   node scripts/sheet-tool.mjs baca --baris=10-20      baris tertentu
//   node scripts/sheet-tool.mjs ringkas                 ringkasan status antrian per tanggal
//   node scripts/sheet-tool.mjs tulis isian.json        isi kolom dari file JSON:
//        [{ "baris": 10, "produk": "...", "keunggulan": "...", "caption": "..." }]
//
// "tulis" hanya boleh mengubah kolom produk, brand, keunggulan, caption, dan hanya di baris
// yang belum terposting.
import fs from "node:fs";
import { readQueue, updateRows, readCatalog, readTab } from "../src/google.js";
import { isOpenStatus } from "../src/status.js";

const [cmd, ...rest] = process.argv.slice(2);
const opt = (name) => rest.find((a) => a.startsWith(`--${name}`))?.split("=")[1] ?? (rest.includes(`--${name}`) ? true : null);
const WRITABLE = ["produk", "brand", "keunggulan", "caption"];

const { header, rows } = await readQueue();

if (cmd === "baca") {
  let list = rows.filter((r) => r.video);
  const range = opt("baris");
  if (range && range !== true) {
    const [a, b = a] = String(range).split("-").map(Number);
    list = list.filter((r) => r._rowNumber >= a && r._rowNumber <= b);
  }
  if (opt("belum")) list = list.filter((r) => isOpenStatus(r.status) && (!r.produk || !r.caption));
  const catalog = await readCatalog();
  const brands = await readTab("Brand");
  console.log(JSON.stringify({
    brand_dikenal: brands?.rows.filter((r) => r.brand).map((r) => ({ brand: r.brand, alias: r.alias })) ?? [],
    produk_di_katalog: catalog?.rows.filter((c) => c.produk).map((c) => ({ produk: c.produk, brand: c.brand, ada_link: Boolean(c.link_affiliate) })) ?? [],
    baris: list.map((r) => ({
      baris: r._rowNumber, jadwal: r.jadwal, cara_upload: r.cara_upload, status: r.status, catatan: r.catatan,
      produk: r.produk, brand: r.brand, keunggulan: r.keunggulan, caption: r.caption,
      transkrip: r.transkrip || "(belum ditranskrip)",
    })),
  }, null, 2));
} else if (cmd === "ringkas") {
  const byDay = new Map();
  for (const r of rows.filter((r) => r.video)) {
    const day = r.jadwal.slice(0, 10) || "(tanpa jadwal)";
    const st = r.status.startsWith("belum lengkap") ? "belum lengkap" : r.status || "(kosong)";
    const d = byDay.get(day) ?? {};
    d[st] = (d[st] ?? 0) + 1;
    byDay.set(day, d);
  }
  for (const [day, d] of [...byDay].sort()) console.log(day, JSON.stringify(d));
} else if (cmd === "tulis") {
  const file = rest.find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Pakai: node scripts/sheet-tool.mjs tulis isian.json");
  const input = JSON.parse(fs.readFileSync(file, "utf8"));
  const byRow = new Map(rows.map((r) => [r._rowNumber, r]));
  const updates = [];
  for (const item of input) {
    const r = byRow.get(Number(item.baris));
    if (!r) { console.log(`✖ baris ${item.baris} tidak ada, dilewati`); continue; }
    if (!isOpenStatus(r.status)) { console.log(`✖ baris ${item.baris} berstatus "${r.status}", dilewati`); continue; }
    const fields = {};
    for (const k of WRITABLE) if (typeof item[k] === "string" && header.includes(k)) fields[k] = item[k].trim();
    if (Object.keys(fields).length) updates.push({ rowNumber: r._rowNumber, fields });
  }
  await updateRows(header, updates);
  console.log(`✅ ${updates.length} baris diisi: ${updates.map((u) => u.rowNumber).join(", ")}`);
} else {
  console.log("Perintah: baca [--belum | --baris=A-B] | ringkas | tulis <file.json>");
}
