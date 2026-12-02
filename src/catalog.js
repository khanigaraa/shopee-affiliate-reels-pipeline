// Siapkan & rapikan katalog produk.
//   npm run katalog
// 1. Menambah kolom "brand" di tab antrian (setelah kolom produk) kalau belum ada
// 2. Membuat tab "Produk" kalau belum ada
// 3. Mendaftarkan setiap produk di antrian yang belum ada di katalog
// 4. Mengisi kolom brand di antrian dari katalog
// 5. Melaporkan produk yang link affiliate-nya belum diisi
import { config, requireConfig } from "./config.js";
import {
  readQueue, updateRows, readCatalog, createCatalogTab, appendCatalog, insertQueueColumn, productKey, CATALOG_COLUMNS,
} from "./google.js";

requireConfig([["SHEET_ID", config.google.sheetId]]);

let { header, rows } = await readQueue();
if (!header.includes("brand")) {
  await insertQueueColumn(header, "brand", "produk");
  console.log(`+ kolom "brand" ditambahkan di tab ${config.google.sheetTab}`);
  ({ header, rows } = await readQueue());
}

let catalog = await readCatalog();
if (!catalog) {
  await createCatalogTab();
  console.log(`+ tab "${config.google.catalogTab}" dibuat`);
  catalog = await readCatalog();
}
const catHeader = catalog.header.length ? catalog.header : CATALOG_COLUMNS;

// Daftarkan produk baru (urut sesuai kemunculan pertama di antrian)
const baru = new Map();
for (const r of rows) {
  const key = productKey(r.produk);
  if (!key || catalog.map.has(key) || baru.has(key)) continue;
  baru.set(key, { produk: r.produk, brand: r.brand ?? "", link_affiliate: r.link_affiliate ?? "" });
}
if (baru.size) {
  await appendCatalog(catHeader, [...baru.values()]);
  console.log(`+ ${baru.size} produk baru didaftarkan di tab ${config.google.catalogTab}:`);
  for (const p of baru.values()) console.log(`    - ${p.produk}`);
  catalog = await readCatalog();
}

// Isi brand di antrian dari katalog
const updates = [];
for (const r of rows) {
  const c = catalog.map.get(productKey(r.produk));
  if (c?.brand && r.brand !== c.brand && !r.brand) updates.push({ rowNumber: r._rowNumber, fields: { brand: c.brand } });
}
await updateRows(header, updates);
if (updates.length) console.log(`+ brand diisi di ${updates.length} baris antrian`);

// Laporan link yang belum ada
const open = rows.filter((r) => r.video && !["terposting", "proses"].includes(r.status.toLowerCase()));
const kurang = [];
for (const c of catalog.rows) {
  if (!c.produk || c.link_affiliate) continue;
  const n = open.filter((r) => productKey(r.produk) === productKey(c.produk) && !r.link_affiliate).length;
  if (n) kurang.push(`    - ${c.produk} (${n} video menunggu)`);
}
const tanpaProduk = open.filter((r) => !r.produk).length;

console.log(`\nKatalog: ${catalog.rows.filter((c) => c.produk).length} produk.`);
if (kurang.length) console.log(`Link affiliate belum diisi di tab ${config.google.catalogTab}:\n${kurang.join("\n")}`);
else console.log("Semua produk di antrian sudah punya link affiliate.");
if (tanpaProduk) console.log(`${tanpaProduk} video di antrian belum diisi nama produknya.`);
