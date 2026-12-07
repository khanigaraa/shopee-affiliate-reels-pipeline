// Isi Sheet otomatis dari folder Drive harian ("1 Des", "2 Des", ...) dan susun jadwal.
// Semua video yang belum terposting antre berurutan mengisi slot tetap per hari
// (SLOT_UPLOAD, bawaan 5 slot: 07:00, 12:00, 16:30, 19:30, 21:30), 1 video per slot.
// Video yang slotnya terlewat (belum diupload) otomatis pindah ke slot kosong berikutnya.
//
//   npm run sync                  -> tambah video baru (folder hari ini dan seterusnya) + susun ulang jadwal
//   npm run sync -- --semua       -> termasuk folder tanggal yang sudah lewat
//   npm run sync -- --tanpa-drive -> jangan rapikan nama & folder video di Drive
//
// Setelah jadwal disusun, video di Drive diganti nama sesuai produk dan dipindah ke folder
// tanggal jadwalnya; video yang sudah terposting ke "Sudah Diupload/<tanggal posting>".
// Terakhir, baris di Sheet diurutkan berdasarkan jadwal (paling awal di atas).
import { config, requireConfig } from "./config.js";
import { readQueue, appendRows, clearRow, updateRows, listFolder, extractDriveId } from "./google.js";
import { isOpenStatus, readiness, canMakeCaption } from "./status.js";
import { detectShopeeUploads } from "./shopee-upload.js";
import { tidyDrive } from "./drive-tidy.js";
import { urutkanJadwal } from "./rapikan.js";

const INCLUDE_PAST = process.argv.includes("--semua");
const SLOTS = config.schedule.slots;

const BULAN = {
  jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6,
  agu: 7, agt: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11,
};
const pad = (n) => String(n).padStart(2, "0");
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** "3  Des" -> Date(tahun ini, 11, 3). null kalau bukan tanggal. */
function folderDate(name) {
  const m = name.trim().match(/^(\d{1,2})\s+([a-zA-Z]{3})/);
  if (!m) return null;
  const month = BULAN[m[2].toLowerCase()];
  if (month === undefined) return null;
  return new Date(new Date().getFullYear(), month, Number(m[1]));
}

/** Tanggal (YYYY-MM-DD) milik sebuah baris: dari kolom jadwal, atau dari "Folder 3 Des" di catatan */
function rowDateKey(row) {
  const j = row.jadwal.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (j) return `${j[1]}-${j[2]}-${j[3]}`;
  const d = row.jadwal.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (d) return `${d[3]}-${pad(d[2])}-${pad(d[1])}`;
  const f = row.catatan.match(/Folder (\d{1,2}\s+[a-zA-Z]{3})/);
  const fd = f && folderDate(f[1]);
  return fd ? dateKey(fd) : null;
}

const cleanNote = (catatan) => catatan.replace(/\s*—\s*CADANGAN.*$/, "");

async function main() {
  requireConfig([
    ["SHEET_ID", config.google.sheetId],
    ["DRIVE_FOLDER_ID", config.google.driveFolderId],
  ]);
  console.log(`Slot upload per hari: ${SLOTS.map(hhmm).join(", ")}
`);

  const { header, rows } = await readQueue();

  // Bersihkan baris contoh dari template
  for (const row of rows) {
    if (row.video.includes("CONTOH_ID_VIDEO")) {
      await clearRow(header, row._rowNumber);
      row.video = "";
      console.log(`Baris contoh (baris ${row._rowNumber}) dihapus`);
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = dateKey(today);
  const isOpen = (r) => isOpenStatus(r.status);

  // Video baru dari Drive
  const known = new Set();
  for (const r of rows) {
    try {
      known.add(extractDriveId(r.video));
    } catch {}
  }
  const folders = (await listFolder(config.google.driveFolderId))
    .filter((f) => f.mimeType === "application/vnd.google-apps.folder")
    .map((f) => ({ ...f, date: folderDate(f.name) }))
    .filter((f) => f.date && (INCLUDE_PAST || f.date >= today))
    .sort((x, y) => x.date - y.date);

  const newByDate = new Map(); // dateKey -> [row baru]
  for (const folder of folders) {
    const videos = (await listFolder(folder.id)).filter((f) => f.mimeType.startsWith("video/") && !known.has(f.id));
    if (!videos.length) continue;
    const key = dateKey(folder.date);
    const folderName = folder.name.replace(/\s+/g, " ");
    const list = newByDate.get(key) ?? [];
    for (const v of videos) {
      const secs = Math.round((v.videoMediaMetadata?.durationMillis ?? 0) / 1000);
      list.push({
        video: `https://drive.google.com/file/d/${v.id}/view`,
        status: readiness({}, { canMakeCaption: canMakeCaption() }),
        cara_upload: config.schedule.defaultCaraUpload,
        catatan: `Folder ${folderName}${secs ? `, ${secs} detik` : ""}${secs > 90 ? " — LEBIH DARI 90 DETIK, tidak bisa jadi Reels" : ""}`,
      });
    }
    newByDate.set(key, list);
  }

  // Tandai dulu video yang sudah kamu upload via Shopee, supaya tidak ikut dijadwal ulang
  await detectShopeeUploads(header, rows).catch((err) => console.log(`⚠ cek upload Shopee gagal: ${err.message}`));

  // Antrian: video lama yang belum terposting (urut jadwal lamanya), lalu video baru (urut tanggal folder)
  const timeOf = (r) => r.jadwal.match(/(\d{1,2})[:.](\d{2})\s*$/)?.slice(1).map((x) => x.padStart(2, "0")).join(":") ?? "99:99";
  const queue = [
    ...rows.filter((r) => r.video && isOpen(r)).map((r) => ({ row: r, sort: `${rowDateKey(r) ?? "9999"} ${timeOf(r)} ${pad(r._rowNumber).padStart(6, "0")}` })),
    ...[...newByDate.entries()].flatMap(([key, list]) => list.map((row, i) => ({ row, fresh: true, sort: `${key} 99:99 9${String(i).padStart(5, "0")}` }))),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  // Isi slot tetap (SLOT_UPLOAD) mulai sekarang + 10 menit, 1 video per slot.
  // Dalam satu hari, produk yang sama diusahakan tidak muncul dua kali, dan tidak pernah
  // berurutan dengan video sebelumnya, termasuk video terakhir yang sudah terposting (lihat 10 video ke depan).
  const mainProduct = (q) => String(q.row.produk ?? "").split(/\s+\+\s+/)[0].trim().toLowerCase();
  const lastPosted = rows
    .filter((r) => r.status.toLowerCase() === "terposting" && r.produk)
    .sort((a, b) => String(a.jadwal).localeCompare(String(b.jadwal)))
    .at(-1);
  let prevProduct = lastPosted ? mainProduct({ row: lastPosted }) : "";
  const nowMin = new Date();
  nowMin.setMinutes(nowMin.getMinutes() + 10);
  const updates = [];
  const appended = [];
  const perDay = new Map();
  const day = new Date(today);
  while (queue.length) {
    const key = dateKey(day);
    const usedProducts = new Set();
    for (const slot of SLOTS) {
      if (!queue.length) break;
      const at = new Date(day);
      at.setHours(Math.floor(slot / 60), slot % 60, 0, 0);
      if (at < nowMin) continue;
      const ok = (q) => !mainProduct(q) || (!usedProducts.has(mainProduct(q)) && mainProduct(q) !== prevProduct);
      let idx = queue.slice(0, 10).findIndex(ok);
      if (idx < 0) idx = queue.slice(0, 10).findIndex((q) => mainProduct(q) !== prevProduct);
      if (idx < 0) idx = 0;
      const [q] = queue.splice(idx, 1);
      if (mainProduct(q)) usedProducts.add(mainProduct(q));
      prevProduct = mainProduct(q);
      const jadwal = `${key} ${hhmm(slot)}`;
      perDay.set(key, (perDay.get(key) ?? 0) + 1);
      if (q.fresh) {
        appended.push({ ...q.row, jadwal });
        continue;
      }
      const r = q.row;
      const fields = {};
      if (r.jadwal !== jadwal) fields.jadwal = jadwal;
      if (["", "cadangan"].includes(r.status.toLowerCase())) fields.status = readiness(r, { canMakeCaption: canMakeCaption() });
      if (cleanNote(r.catatan) !== r.catatan) fields.catatan = cleanNote(r.catatan);
      if (Object.keys(fields).length) updates.push({ rowNumber: r._rowNumber, fields });
    }
    day.setDate(day.getDate() + 1);
  }
  for (const [key, n] of perDay) console.log(`${key}: ${n} video`);

  await updateRows(header, updates);
  await appendRows(header, appended);
  console.log(`\n✅ ${appended.length} video baru ditambahkan, ${updates.length} jadwal lama diperbarui.`);
  if (appended.length) {
    console.log("Isi kolom produk, keunggulan, dan link_affiliate. Video tanpa data itu tidak akan diposting.");
  }

  // Urutkan baris Sheet berdasarkan jadwal, supaya antrian selalu urut dari atas ke bawah
  try {
    await urutkanJadwal();
    console.log("↕ Baris Sheet diurutkan berdasarkan jadwal.");
  } catch (err) {
    console.log(`⚠ Sheet tidak bisa diurutkan: ${err.message}`);
  }

  // Samakan Drive dengan jadwal: ganti nama sesuai produk, pindah ke folder tanggal jadwal,
  // video yang sudah terposting ke "Sudah Diupload/<tanggal>"
  if (!process.argv.includes("--tanpa-drive")) {
    try {
      const res = await tidyDrive({ run: true });
      console.log(
        res.changed
          ? `📁 Drive: ${res.changed} video diganti nama / dipindah ke folder sesuai jadwal.`
          : "📁 Drive: semua video sudah di folder yang sesuai.",
      );
    } catch (err) {
      console.log(`⚠ Drive tidak bisa dirapikan: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
