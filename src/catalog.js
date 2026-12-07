// Siapkan, rapikan & validasi katalog produk.
//   npm run katalog                 (link yang sudah pernah dicek tidak dicek ulang)
//   npm run katalog -- --cek-link   (cek ulang semua link affiliate)
//
// 1. Menambah kolom "brand" di tab antrian (setelah kolom produk) kalau belum ada
// 2. Membuat tab "Produk" (katalog) dan tab "Brand" (daftar brand + alias salah eja) kalau belum ada
// 3. Mendaftarkan setiap produk di antrian yang belum ada di katalog
// 4. Mengambil link/brand yang kamu isi langsung di tab antrian ke katalog (kalau katalog masih kosong)
// 5. Validasi tiap produk: link affiliate hidup?, brand cocok?, nama produk cocok dengan judul Shopee?
// 6. Mengisi kolom brand di antrian dari katalog
// 7. Melaporkan produk yang link affiliate-nya belum diisi / bermasalah
import { config, requireConfig } from "./config.js";
import {
  readQueue, updateRows, readCatalog, createCatalogTab, appendCatalog, insertQueueColumn, productKey, CATALOG_COLUMNS,
  readTab, createTab, addTabColumns, updateTabRows, appendTab, setQueueDropdown,
} from "./google.js";
import { buildBrandList, validateProduct, resolveLink } from "./validate.js";
import { isOpenStatus, readiness, canMakeCaption, isShopeeUpload, CARA_UPLOAD } from "./status.js";
import { splitProducts, resolveRow } from "./products.js";
import { rapikanSheet } from "./rapikan.js";

requireConfig([["SHEET_ID", config.google.sheetId]]);
const CEK_LINK = process.argv.includes("--cek-link");
const BRAND_TAB = "Brand";
const EXTRA_COLUMNS = ["nama_shopee", "toko", "tipe_toko", "item_id", "validasi"];

// ---- Antrian: kolom brand ----
let { header, rows } = await readQueue();
if (!header.includes("brand")) {
  await insertQueueColumn(header, "brand", "produk");
  console.log(`+ kolom "brand" ditambahkan di tab ${config.google.sheetTab}`);
  ({ header, rows } = await readQueue());
}
if (!header.includes("cek_link")) {
  await insertQueueColumn(header, "cek_link", "link_affiliate");
  console.log(`+ kolom "cek_link" ditambahkan di tab ${config.google.sheetTab}`);
  ({ header, rows } = await readQueue());
}

// ---- Kolom cara_upload: "otomatis" (poster ini) atau "shopee" (kamu upload manual dari aplikasi Shopee) ----
if (!header.includes("cara_upload")) {
  await insertQueueColumn(header, "cara_upload", "jadwal");
  ({ header, rows } = await readQueue());
  await setQueueDropdown(header, "cara_upload", CARA_UPLOAD);
  console.log(`+ kolom "cara_upload" ditambahkan di tab ${config.google.sheetTab} (pilihan: ${CARA_UPLOAD.join(" / ")})`);
}
{
  const kosong = rows.filter((r) => r.video && isOpenStatus(r.status) && !r.cara_upload);
  if (kosong.length) {
    await updateRows(header, kosong.map((r) => ({ rowNumber: r._rowNumber, fields: { cara_upload: config.schedule.defaultCaraUpload } })));
    ({ header, rows } = await readQueue());
  }
}

// ---- Link Shopee yang salah masuk ke kolom post_url (baris belum terposting) -> pindahkan ----
const salahKolom = rows.filter((r) => r.video && isOpenStatus(r.status) && /^https?:\/\/(s\.)?shopee\.co\.id\//.test(r.post_url ?? ""));
if (salahKolom.length) {
  await updateRows(header, salahKolom.map((r) => ({
    rowNumber: r._rowNumber,
    fields: { post_url: "", ...(r.link_affiliate ? {} : { link_affiliate: r.post_url }) },
  })));
  console.log(`+ link Shopee di kolom post_url dipindah ke link_affiliate: baris ${salahKolom.map((r) => r._rowNumber).join(", ")}`);
  ({ header, rows } = await readQueue());
}

// ---- Katalog ----
let catalog = await readCatalog();
if (!catalog) {
  await createCatalogTab();
  console.log(`+ tab "${config.google.catalogTab}" dibuat`);
  catalog = await readCatalog();
}
let catHeader = catalog.header.length ? catalog.header : CATALOG_COLUMNS;
const newHeader = await addTabColumns(config.google.catalogTab, catHeader, EXTRA_COLUMNS);
if (newHeader.length !== catHeader.length) {
  console.log(`+ kolom validasi ditambahkan di tab ${config.google.catalogTab}: ${newHeader.slice(catHeader.length).join(", ")}`);
  catHeader = newHeader;
}

// ---- Tab Brand ----
let brandTab = await readTab(BRAND_TAB);
if (!brandTab) {
  await createTab(BRAND_TAB, ["brand", "alias", "catatan"], [
    { brand: "Heura", alias: "hiura", catatan: "alias = salah eja / salah dengar transkrip, pisahkan dengan koma" },
    { brand: "Octarine" },
    { brand: "SKMEI" },
  ]);
  console.log(`+ tab "${BRAND_TAB}" dibuat`);
  brandTab = await readTab(BRAND_TAB);
}

// ---- Daftarkan produk baru dari antrian ----
const baru = new Map();
for (const r of rows) {
  const names = splitProducts(r.produk); // "A + B" = dua produk dalam satu video
  for (const name of names) {
    const key = productKey(name);
    if (!key || catalog.map.has(key) || baru.has(key)) continue;
    const single = names.length === 1;
    baru.set(key, { produk: name, brand: single ? r.brand ?? "" : "", link_affiliate: single ? r.link_affiliate ?? "" : "" });
  }
}
if (baru.size) {
  await appendCatalog(catHeader, [...baru.values()]);
  console.log(`+ ${baru.size} produk baru didaftarkan di tab ${config.google.catalogTab}:`);
  for (const p of baru.values()) console.log(`    - ${p.produk}`);
}
catalog = await readCatalog();

// ---- Ambil link & brand yang diisi langsung di antrian ----
const learn = [];
for (const c of catalog.rows) {
  if (!c.produk) continue;
  const same = rows.filter((r) => productKey(r.produk) === productKey(c.produk));
  const fields = {};
  const links = [...new Set(same.map((r) => r.link_affiliate).filter(Boolean))];
  if (!c.link_affiliate && links.length === 1) fields.link_affiliate = links[0];
  if (!c.link_affiliate && links.length > 1) console.log(`⚠ ${c.produk}: di antrian ada ${links.length} link berbeda, isi satu link di katalog`);
  const bs = [...new Set(same.map((r) => r.brand).filter(Boolean))];
  if (!c.brand && bs.length === 1) fields.brand = bs[0];
  if (Object.keys(fields).length) {
    learn.push({ rowNumber: c._rowNumber, fields });
    console.log(`+ ${c.produk}: ${Object.keys(fields).join(" & ")} diambil dari tab ${config.google.sheetTab}`);
  }
}
await updateTabRows(config.google.catalogTab, catHeader, learn);
if (learn.length) catalog = await readCatalog();

// ---- Brand di katalog yang belum terdaftar di tab Brand -> daftarkan ----
const known = new Set(brandTab.rows.map((r) => r.brand.toLowerCase()).filter(Boolean));
const newBrands = [...new Set(catalog.rows.map((c) => c.brand).filter((b) => b && !known.has(b.toLowerCase())))];
if (newBrands.length) {
  await appendTab(BRAND_TAB, brandTab.header, newBrands.map((brand) => ({ brand })));
  console.log(`+ brand baru di tab ${BRAND_TAB}: ${newBrands.join(", ")}`);
  brandTab = await readTab(BRAND_TAB);
}
const brands = buildBrandList(brandTab.rows);

// ---- Validasi tiap produk ----
const catUpdates = [];
const report = [];
const byItem = new Map(); // item_id -> [produk]
for (const c of catalog.rows) {
  if (!c.produk) continue;
  const fields = {};
  let linkError = "";

  // Link affiliate: ikuti sekali untuk mendapat ID produk (disimpan di item_id)
  if (c.link_affiliate && (!c.item_id || CEK_LINK)) {
    try {
      const { shopId, itemId } = await resolveLink(c.link_affiliate);
      c.item_id = `${shopId}/${itemId}`;
      fields.item_id = c.item_id;
    } catch (err) {
      linkError = err.message;
    }
  }
  if (!c.link_affiliate) c.item_id = "";
  if (c.item_id) byItem.set(c.item_id, [...(byItem.get(c.item_id) ?? []), c.produk]);

  const v = validateProduct(c, brands);
  if (!c.brand && v.brand) fields.brand = c.brand = v.brand; // brand kosong -> isi otomatis
  if (linkError) {
    v.status = "error";
    v.messages.unshift(`link affiliate bermasalah: ${linkError}`);
  }
  c._v = v;
  report.push(c);
  catUpdates.push({ rowNumber: c._rowNumber, fields });
}

// Dua produk berbeda memakai link ke barang yang sama -> kemungkinan salah tempel
for (const [item, names] of byItem) {
  if (new Set(names.map(productKey)).size < 2) continue;
  for (const c of report) {
    if (c.item_id !== item) continue;
    c._v.messages.push(`link sama dengan produk lain: ${names.filter((n) => n !== c.produk).join(", ")}`);
    if (c._v.status === "ok") c._v.status = "warn";
  }
}

const ICON = { ok: "✅", warn: "⚠", error: "❌" };
for (const c of report) {
  const u = catUpdates.find((x) => x.rowNumber === c._rowNumber);
  const text = c.link_affiliate
    ? `${ICON[c._v.status]} ${c._v.messages.join("; ") || "cocok"}`.trim()
    : `⏳ belum ada link${c._v.messages.length ? "; " + c._v.messages.join("; ") : ""}`;
  if (text !== c.validasi) u.fields.validasi = text;
  c._text = text;
}
await updateTabRows(config.google.catalogTab, catHeader, catUpdates.filter((u) => Object.keys(u.fields).length));
catalog = await readCatalog();

/** Penanda per baris antrian: link apa yang akan dipakai saat posting */
function linkStatus(r, c) {
  if (!r.produk) return "⏳ isi nama produk";
  if (r.link_affiliate && r.link_affiliate === c?.link_affiliate) return "✅ sama dengan link di tab Produk";
  if (r.link_affiliate) return "🔗 link khusus baris ini (beda dengan tab Produk)";
  if (!c) return "⏳ jalankan npm run katalog";
  if (!c.link_affiliate) return "⏳ isi link di tab Produk";
  const v = c.validasi ?? "";
  if (v.startsWith("❌")) return "❌ link di tab Produk bermasalah, tidak akan diposting";
  if (v.startsWith("⚠")) return "⚠ dari katalog, cek tab Produk";
  return "✅ dari katalog";
}

/** Penanda untuk video berisi beberapa produk */
function multiLinkStatus(res) {
  if (res.blocked) return `❌ link bermasalah (${res.blocked.split(":")[0]}), tidak akan diposting`;
  if (res.missing.length) return `⏳ isi link di tab Produk: ${res.missing.join(", ")}`;
  return `✅ ${res.items.length} produk, ${res.items.length} link dari katalog`;
}

// ---- Samakan brand di antrian (yang belum terposting) dengan katalog ----
const updates = [];
for (const r of rows) {
  if (["terposting", "proses"].includes(r.status.toLowerCase())) {
    if (r.cek_link) updates.push({ rowNumber: r._rowNumber, fields: { cek_link: "" } });
    continue;
  }
  const fields = {};
  const multi = splitProducts(r.produk).length > 1;
  const res = resolveRow(r, catalog);
  const c = multi ? null : catalog.map.get(productKey(r.produk));
  const brand = multi ? res.brand : c?.brand;
  if (brand && r.brand !== brand) fields.brand = brand;
  let cek = !r.video ? "" : multi ? multiLinkStatus(res) : linkStatus(r, c);
  if (r.video && r.produk && !r.caption && (!canMakeCaption() || isShopeeUpload(r))) cek += " · ⏳ caption kosong";
  if (cek !== r.cek_link) fields.cek_link = cek;
  if (r.video && isOpenStatus(r.status)) {
    const st = readiness(
      { ...r, link_affiliate: res.items.length && !res.missing.length ? "ada" : "" },
      { blocked: res.blocked, canMakeCaption: canMakeCaption() },
    );
    if (st !== r.status) fields.status = st;
  }
  if (Object.keys(fields).length) updates.push({ rowNumber: r._rowNumber, fields });
}
await updateRows(header, updates);
if (updates.length) console.log(`+ brand / cek_link / status diperbarui di ${updates.length} baris antrian`);

// ---- Laporan ----
const open = rows.filter((r) => r.video && !["terposting", "proses"].includes(r.status.toLowerCase()));
const waiting = (c) =>
  open.filter((r) => splitProducts(r.produk).some((n) => productKey(n) === productKey(c.produk)) && !r.link_affiliate).length;
console.log(`\nKatalog: ${report.length} produk, ${brands.length} brand dikenal.\n`);
for (const c of report) {
  const n = c.link_affiliate ? 0 : waiting(c);
  console.log(`${c.produk}${c.brand ? ` [${c.brand}]` : ""}${n ? ` (${n} video menunggu)` : ""}\n    ${c._text}`);
}
const tanpaProduk = open.filter((r) => !r.produk).length;
if (tanpaProduk) console.log(`\n${tanpaProduk} video di antrian belum diisi nama produknya.`);
console.log("\nProduk dengan ❌ tidak akan diposting sampai link-nya diperbaiki.");

// ---- Rapikan tampilan antrian (dropdown, warna baris, baris rapat) ----
await rapikanSheet().catch((err) => console.log(`⚠ tampilan Sheet gagal dirapikan: ${err.message}`));
