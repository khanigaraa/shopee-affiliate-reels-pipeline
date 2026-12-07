// Deteksi video yang sudah kamu upload lewat aplikasi Shopee (cara_upload = shopee).
// Shopee meneruskan videonya ke Page Facebook, jadi kita cari Reels-nya di Page lalu
// tandai barisnya "terposting" + isi post_url. Kamu tidak perlu mengubah status sendiri.
//
// Cocok kalau salah satu terpenuhi (Reels harus tayang paling cepat 24 jam sebelum jadwal):
//   1. caption Reels berisi link Shopee yang mengarah ke produk yang sama (item_id katalog).
//      Ini cara utama: Shopee tidak membawa caption ke Facebook, deskripsi Reels hanya berisi link produk.
//   2. (cadangan) caption Reels diawali kalimat pertama caption di Sheet, untuk upload langsung di Facebook.
import { config } from "./config.js";
import { updateRows, readCatalog, productKey } from "./google.js";
import { isOpenStatus, isShopeeUpload } from "./status.js";
import { splitProducts } from "./products.js";
import { resolveLink } from "./validate.js";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const reelId = (url) => String(url ?? "").match(/\/(?:reel|videos)\/(\d+)/)?.[1] ?? null;

async function graph(path) {
  const url = `https://graph.facebook.com/${config.fb.version}/${path}${path.includes("?") ? "&" : "?"}access_token=${config.fb.token}`;
  const data = await (await fetch(url)).json();
  if (data.error) throw new Error(data.error.message);
  return data;
}

function parseJadwal(s) {
  const m = String(s ?? "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2})[:.](\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) : null;
}

/** Mengubah rows di tempat dan menulis ke Sheet. Mengembalikan jumlah baris yang ditandai. */
export async function detectShopeeUploads(header, rows, { log = console.log } = {}) {
  // Baris yang belum terposting, plus baris yang kamu tandai "terposting" sendiri tapi belum punya link Reels
  const open = rows.filter((r) =>
    r.video && isShopeeUpload(r) &&
    (isOpenStatus(r.status) || (r.status.toLowerCase() === "terposting" && !reelId(r.post_url))));
  if (!open.length || !config.fb.token || !config.fb.pageId) return 0;

  const used = new Set(rows.map((r) => reelId(r.post_url)).filter(Boolean));
  const reels = ((await graph(`${config.fb.pageId}/video_reels?fields=id,description,created_time&limit=100`)).data ?? [])
    .filter((v) => !used.has(v.id))
    .map((v) => ({ ...v, created: new Date(v.created_time), text: norm(v.description) }));
  if (!reels.length) return 0;

  // Link Shopee di caption Reels -> item_id (hanya kalau perlu, karena butuh request)
  const catalog = await readCatalog().catch(() => null);
  const itemOf = new Map(); // reel id -> "shopId/itemId"
  const itemFor = async (v) => {
    if (itemOf.has(v.id)) return itemOf.get(v.id);
    const link = String(v.description ?? "").match(/https?:\/\/(?:s\.)?shopee\.co\.id\/\S+/)?.[0];
    let id = null;
    if (link) {
      try {
        const { shopId, itemId } = await resolveLink(link);
        id = `${shopId}/${itemId}`;
      } catch {}
    }
    itemOf.set(v.id, id);
    return id;
  };

  const updates = [];
  const stamp = new Date().toLocaleString("id-ID");
  // Urut jadwal, supaya Reels dipasangkan ke baris paling awal yang cocok
  open.sort((a, b) => String(a.jadwal).localeCompare(String(b.jadwal)) || a._rowNumber - b._rowNumber);
  for (const row of open) {
    const jadwal = parseJadwal(row.jadwal);
    const earliest = jadwal ? new Date(jadwal.getTime() - 24 * 3600e3) : new Date(0);
    const head = norm(String(row.caption ?? "").split(/\r?\n/)[0]).slice(0, 40);
    const items = splitProducts(row.produk)
      .map((p) => catalog?.map.get(productKey(p))?.item_id)
      .filter(Boolean);

    let hit = null;
    for (const v of reels) {
      if (used.has(v.id) || v.created < earliest) continue;
      if (head.length >= 15 && v.text.startsWith(head)) { hit = v; break; }
      if (items.length && items.includes(await itemFor(v))) { hit = v; break; }
    }
    if (!hit) continue;
    used.add(hit.id);
    if (row.status.toLowerCase() === "terposting") {
      row.post_url = `https://www.facebook.com/reel/${hit.id}`;
      updates.push({ rowNumber: row._rowNumber, fields: { post_url: row.post_url } });
      log(`📱 Baris ${row._rowNumber} (${row.produk}): link Reels ditemukan -> ${row.post_url}`);
      continue;
    }
    row.status = "terposting";
    row.post_url = `https://www.facebook.com/reel/${hit.id}`;
    updates.push({
      rowNumber: row._rowNumber,
      fields: { status: row.status, post_url: row.post_url, catatan: `Upload via Shopee terdeteksi ${stamp}` },
    });
    log(`📱 Baris ${row._rowNumber} (${row.produk}): sudah kamu upload via Shopee -> ${row.post_url}`);
  }
  await updateRows(header, updates);
  return updates.length;
}
