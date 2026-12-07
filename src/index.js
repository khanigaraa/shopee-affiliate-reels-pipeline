import fs from "node:fs";
import path from "node:path";
import { config, requireConfig } from "./config.js";
import { readQueue, updateRow, updateRows, downloadVideo, readCatalog, productKey } from "./google.js";
import { isOpenStatus, readiness, canMakeCaption, isShopeeUpload, SIAP } from "./status.js";
import { resolveRow, buildComment } from "./products.js";
import { generateCaption } from "./caption.js";
import { publishVideo, commentOnVideo } from "./facebook.js";

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const limitArg = args.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : config.maxPostPerRun;

function log(msg) {
  const now = new Date();
  const line = `[${now.toLocaleString("id-ID")}] ${msg}`;
  console.log(line);
  fs.mkdirSync(config.logDir, { recursive: true });
  const p2 = (n) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
  const file = path.join(config.logDir, `${day}.log`);
  fs.appendFileSync(file, line + "\n");
}

/** Terima "2026-12-03 19:30", "2026-12-03T19:30", "03/12/2026 19:30" atau "03/12/2026 19.30" (waktu lokal) */
function parseJadwal(s) {
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2})[:.](\d{2}))?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})[:.](\d{2}))?/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 0), +(m[5] ?? 0));
  return undefined; // format tidak dikenali
}

const nowStamp = () => new Date().toLocaleString("id-ID");

async function processRow(header, row) {
  const label = `Baris ${row._rowNumber} (${row.produk || "tanpa nama"})`;
  log(`▶ ${label}: mulai`);

  if (!row.video) throw new Error("Kolom video kosong");
  if (!row.link_affiliate) throw new Error("Kolom link_affiliate kosong");

  // 1. Caption
  let caption = row.caption;
  if (!caption) {
    log(`  membuat caption dengan Claude...`);
    caption = await generateCaption(row);
    await updateRow(header, row._rowNumber, { caption });
  }

  if (DRY_RUN) {
    log(`  [uji coba] caption:\n${caption}\n`);
  }

  // 2. Download dari Drive
  log(`  download video dari Google Drive...`);
  const video = await downloadVideo(row.video);
  log(`  terunduh: ${video.name} (${(video.size / 1024 / 1024).toFixed(1)} MB)`);

  try {
    if (DRY_RUN) {
      log(`  [uji coba] berhenti di sini, tidak memposting ke Facebook`);
      return;
    }

    await updateRow(header, row._rowNumber, { status: "proses" });

    // 3. Posting ke Facebook
    log(`  upload ke Facebook (${config.fb.postType})...`);
    const { videoId, url } = await publishVideo(video.path, caption);
    log(`  terposting: ${url}`);
    // Catat link & brand yang benar-benar dipakai, supaya riwayat tetap jelas walau katalog diubah
    const done = { status: "terposting", post_url: url, catatan: `Diposting ${nowStamp()}`, link_affiliate: row.link_affiliate };
    if (header.includes("brand") && row.brand) done.brand = row.brand;
    await updateRow(header, row._rowNumber, done);

    // 4. Komentar pertama berisi link
    const comment = buildComment(config.fb.commentTemplate, row._items);
    try {
      await commentOnVideo(videoId, comment);
      log(`  komentar link affiliate terpasang`);
    } catch (err) {
      log(`  ⚠ video terposting tapi komentar gagal: ${err.message}`);
      await updateRow(header, row._rowNumber, {
        catatan: `Diposting ${nowStamp()} — KOMENTAR LINK GAGAL, pasang manual`,
      });
    }
  } finally {
    fs.rmSync(video.path, { force: true });
  }
}

async function main() {
  requireConfig([
    ["SHEET_ID", config.google.sheetId],
    ["GOOGLE_CREDENTIALS_FILE", config.google.credentialsFile],
    ...(DRY_RUN
      ? []
      : [
          ["FB_PAGE_ID", config.fb.pageId],
          ["FB_PAGE_TOKEN", config.fb.token],
        ]),
  ]);

  log(DRY_RUN ? "=== Mode uji coba (tidak memposting) ===" : "=== Mulai ===");
  const { header, rows } = await readQueue();
  const now = new Date();

  // Link affiliate per produk dari tab katalog. Kalau kolom link_affiliate di baris
  // antrian diisi, itu yang dipakai (untuk pengecualian); kalau kosong, ambil dari katalog.
  const catalog = await readCatalog().catch((err) => {
    log(`⚠ tab katalog tidak bisa dibaca: ${err.message}`);
    return null;
  });
  // Satu video bisa berisi beberapa produk ("A + B"): setiap produk dapat link-nya sendiri.
  for (const row of rows) {
    if (!row.video || !isOpenStatus(row.status)) continue;
    const res = resolveRow(row, catalog);
    row._items = res.items;
    row._blocked = res.blocked;
    row.link_affiliate = res.items.length && !res.missing.length ? res.items.map((it) => it.link).join("\n") : "";
    if (res.brand) row.brand = res.brand;
  }

  // Perbarui kolom status: "siap" kalau data lengkap, "belum lengkap" kalau ada yang kurang
  const statusUpdates = [];
  const due = [];
  const manual = []; // cara_upload = shopee: kamu upload sendiri dari aplikasi Shopee
  for (const row of rows) {
    if (!row.video || !isOpenStatus(row.status)) continue;
    const st = readiness(row, { blocked: row._blocked, canMakeCaption: canMakeCaption() });
    if (st !== row.status) statusUpdates.push({ rowNumber: row._rowNumber, fields: { status: st } });
    if (st !== SIAP) continue;
    const jadwal = parseJadwal(row.jadwal);
    if (jadwal === undefined) {
      log(`Baris ${row._rowNumber}: format jadwal "${row.jadwal}" tidak dikenali, dilewati`);
      continue;
    }
    if (jadwal && jadwal > now) continue;
    if (isShopeeUpload(row)) {
      manual.push(row);
      continue;
    }
    due.push(row);
  }

  if (statusUpdates.length && !DRY_RUN) {
    await updateRows(header, statusUpdates);
    log(`Status diperbarui di ${statusUpdates.length} baris`);
  }

  if (manual.length) {
    log(`📱 ${manual.length} video menunggu kamu upload lewat aplikasi Shopee: baris ${manual.map((r) => r._rowNumber).join(", ")}`);
  }

  if (!due.length) {
    log("Tidak ada video yang perlu diposting sekarang.");
    return;
  }
  log(`${due.length} video siap, akan diproses maksimal ${LIMIT}.`);

  for (const row of due.slice(0, LIMIT)) {
    // Cek ulang status tepat sebelum upload, supaya dua proses tidak memposting video yang sama
    if (!DRY_RUN) {
      const fresh = (await readQueue()).rows.find((r) => r._rowNumber === row._rowNumber);
      if (!fresh || !isOpenStatus(fresh.status)) {
        log(`Baris ${row._rowNumber}: sudah diproses proses lain (${fresh?.status}), dilewati`);
        continue;
      }
    }
    try {
      await processRow(header, row);
    } catch (err) {
      // Koneksi putus SEBELUM video tayang: kembalikan ke "siap" supaya dicoba lagi di putaran berikutnya (maks 3x)
      const prev = Number(row.catatan.match(/percobaan (\d+)\/3/)?.[1] ?? 0);
      const retry = err.beforePublish && prev < 3;
      log(`✖ Baris ${row._rowNumber} gagal: ${err.message}${retry ? ` (akan dicoba lagi, percobaan ${prev + 1}/3)` : ""}`);
      if (!DRY_RUN) {
        await updateRow(header, row._rowNumber, retry
          ? { status: "siap", catatan: `${nowStamp()}: koneksi ke Facebook bermasalah, dicoba lagi otomatis (percobaan ${prev + 1}/3)` }
          : { status: "gagal", catatan: `${nowStamp()}: ${err.message}`.slice(0, 500) },
        ).catch(() => {});
      }
    }
  }
  log("=== Selesai ===");
}

main().catch((err) => {
  log(`✖ Error: ${err.message}`);
  process.exitCode = 1;
});
