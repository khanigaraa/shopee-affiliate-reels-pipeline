// Isi Sheet otomatis dari folder Drive harian ("1 Des", "2 Des", ...).
// Semua video dalam satu folder dijadwalkan di tanggal folder itu, dibagi rata
// di dalam rentang jam ramai (JAM_RAMAI). Tidak ada video yang dicadangkan.
//
//   npm run sync                  -> tambah video baru (folder hari ini dan seterusnya)
//   npm run sync -- --semua       -> termasuk folder tanggal yang sudah lewat
//   npm run sync -- --atur-ulang  -> susun ulang jadwal semua video yang belum terposting
//
// Catatan: kalau ada video baru di suatu tanggal, jadwal video lain yang belum
// terposting di tanggal itu ikut disusun ulang supaya jaraknya tetap rata.
import { config, requireConfig } from "./config.js";
import { readQueue, appendRows, clearRow, updateRows, listFolder, extractDriveId } from "./google.js";
import { isOpenStatus, readiness, canMakeCaption } from "./status.js";

const INCLUDE_PAST = process.argv.includes("--semua");
const RESCHEDULE = process.argv.includes("--atur-ulang");
const WINDOWS = config.schedule.windows;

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

/**
 * Buat n jam posting untuk tanggal `key`, dibagi rata di dalam rentang jam ramai.
 * Untuk hari ini, hanya memakai sisa rentang setelah sekarang + 10 menit.
 */
function spreadTimes(n, key) {
  if (!n) return [];
  const now = new Date();
  const start = key === dateKey(now) ? now.getHours() * 60 + now.getMinutes() + 10 : 0;
  let wins = WINDOWS.map(([a, b]) => [Math.max(a, start), b]).filter(([a, b]) => b > a);
  if (!wins.length) {
    // Semua jam ramai hari ini sudah lewat: bagi rata sampai 23:45
    const end = Math.max(23 * 60 + 45, start + 15 * n);
    wins = [[start, end]];
  }
  const total = wins.reduce((s, [a, b]) => s + (b - a), 0);
  return Array.from({ length: n }, (_, i) => {
    let pos = ((i + 0.5) * total) / n;
    for (const [a, b] of wins) {
      if (pos <= b - a) {
        const t = Math.min(Math.round((a + pos) / 5) * 5, 23 * 60 + 55);
        return hhmm(t);
      }
      pos -= b - a;
    }
    return hhmm(wins.at(-1)[1]);
  });
}

const cleanNote = (catatan) => catatan.replace(/\s*—\s*CADANGAN.*$/, "");

async function main() {
  requireConfig([
    ["SHEET_ID", config.google.sheetId],
    ["DRIVE_FOLDER_ID", config.google.driveFolderId],
  ]);
  console.log(`Jam ramai: ${WINDOWS.map(([a, b]) => `${hhmm(a)}-${hhmm(b)}`).join(", ")}\n`);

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
        catatan: `Folder ${folderName}${secs ? `, ${secs} detik` : ""}${secs > 90 ? " — LEBIH DARI 90 DETIK, tidak bisa jadi Reels" : ""}`,
      });
    }
    newByDate.set(key, list);
  }

  // Baris lama yang belum terposting, per tanggal
  const openByDate = new Map();
  for (const r of rows) {
    if (!r.video || !isOpen(r)) continue;
    const key = rowDateKey(r);
    if (!key) continue;
    if (!openByDate.has(key)) openByDate.set(key, []);
    openByDate.get(key).push(r);
  }

  // Tanggal yang perlu disusun: semua (kalau --atur-ulang) atau yang mendapat video baru.
  // Tanggal yang sudah lewat tidak disentuh, kecuali ada video cadangan dari versi lama.
  const dates = new Set(newByDate.keys());
  for (const [key, list] of openByDate) {
    if (key < todayKey) continue;
    if (RESCHEDULE || list.some((r) => r.status.toLowerCase() === "cadangan")) dates.add(key);
  }

  const updates = [];
  const appended = [];
  for (const key of [...dates].sort()) {
    const oldRows = openByDate.get(key) ?? [];
    const fresh = newByDate.get(key) ?? [];
    const times = spreadTimes(oldRows.length + fresh.length, key);
    oldRows.forEach((r, i) => {
      updates.push({
        rowNumber: r._rowNumber,
        fields: {
          jadwal: `${key} ${times[i]}`,
          status: ["", "cadangan"].includes(r.status.toLowerCase()) ? readiness(r, { canMakeCaption: canMakeCaption() }) : r.status,
          catatan: cleanNote(r.catatan),
        },
      });
    });
    fresh.forEach((row, i) => appended.push({ ...row, jadwal: `${key} ${times[oldRows.length + i]}` }));
    console.log(
      `${key}: ${times.length} video → ${times[0]} s/d ${times.at(-1)}` +
        (fresh.length ? ` (${fresh.length} baru)` : ""),
    );
  }

  await updateRows(header, updates);
  await appendRows(header, appended);
  console.log(`\n✅ ${appended.length} video baru ditambahkan, ${updates.length} jadwal lama disusun ulang.`);
  if (appended.length) {
    console.log("Isi kolom produk, keunggulan, dan link_affiliate. Video tanpa data itu tidak akan diposting.");
  }
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
