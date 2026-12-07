// Rapikan video di Google Drive sesuai Sheet antrian.
// Dipakai oleh scripts/rapikan-drive.mjs dan otomatis di akhir npm run sync.
//
// 1. Ganti nama video jadi "[Nama Produk].mov" (ekstensi asli dipertahankan;
//    nama sama -> "Nama Produk 2.mov", dst., urut nomor baris)
// 2. Video yang belum terposting -> folder tanggal sesuai jadwal ("18 Des"); folder dibuat kalau belum ada
// 3. Video yang sudah terposting -> "Sudah Diupload/<tanggal posting>"
// Video di Drive yang tidak ada di Sheet (atau belum diberi nama produk) tidak diubah, hanya dilaporkan.
import fs from "node:fs";
import path from "node:path";
import { google } from "googleapis";
import { config } from "./config.js";
import { readQueue, extractDriveId } from "./google.js";

const DONE_NAME = "Sudah Diupload";
const FOLDER = "application/vnd.google-apps.folder";
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const BULAN_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, agu: 7, agt: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11 };

let driveClient;
function drive() {
  if (!driveClient) {
    const key = JSON.parse(fs.readFileSync(path.resolve(config.google.credentialsFile), "utf8"));
    const auth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ["https://www.googleapis.com/auth/drive"] });
    driveClient = google.drive({ version: "v3", auth });
  }
  return driveClient;
}

async function list(parent) {
  const out = [];
  let pageToken;
  do {
    const res = await drive().files.list({
      q: `'${parent}' in parents and trashed = false`,
      fields: "nextPageToken, files(id,name,mimeType)",
      pageSize: 1000,
      pageToken,
    });
    out.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return out;
}

/** "3  Des" -> "12-03" (bulan-tanggal), null kalau bukan nama folder tanggal */
const folderKey = (name) => {
  const m = name.trim().match(/^(\d{1,2})\s+([a-zA-Z]{3})/);
  const mon = m && BULAN_IDX[m[2].toLowerCase()];
  return mon === undefined || !m ? null : `${String(mon + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
};
const labelOf = (mmdd) => `${Number(mmdd.slice(3))} ${BULAN[Number(mmdd.slice(0, 2)) - 1]}`;
const cleanName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
const sameFolder = (a, b) => a.replace(/\s+/g, " ").trim() === b;

/** Tanggal (MM-DD) dari "2026-12-18 21:30" */
const fromJadwal = (j) => String(j ?? "").match(/^\d{4}-(\d{2})-(\d{2})/)?.slice(1).join("-") ?? null;
/** Tanggal posting (MM-DD) dari catatan: "Diposting 5/12/2026, ..." / "terdeteksi 6/12/2026" / "manual 7/12/2026" */
const fromCatatan = (c) => {
  const m = String(c ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};

/**
 * Susun rencana dan (kalau run = true) jalankan.
 * Mengembalikan { videos, plan, todo, unmatched, report, changed }.
 * todo = bagian rencana yang benar-benar mengubah sesuatu.
 */
export async function tidyDrive({ run = false, log = console.log } = {}) {
  const ROOT = config.google.driveFolderId;

  // ---- Baca Drive: folder utama, folder tanggal, "Sudah Diupload" dan subfoldernya ----
  const rootItems = await list(ROOT);
  const dateFolders = new Map(); // MM-DD -> {id, name}
  const videos = []; // {id, name, folderId, folderPath}
  let doneFolder = rootItems.find((f) => f.mimeType === FOLDER && f.name.trim().toLowerCase() === DONE_NAME.toLowerCase()) ?? null;
  const doneSub = new Map(); // MM-DD -> {id, name}

  for (const f of rootItems) {
    if (f.mimeType.startsWith("video/")) videos.push({ ...f, folderId: ROOT, folderPath: "(folder utama)" });
    if (f.mimeType !== FOLDER) continue;
    const k = folderKey(f.name);
    if (k && !dateFolders.has(k)) dateFolders.set(k, f);
    if (!k && f !== doneFolder) continue;
    for (const v of await list(f.id)) {
      if (v.mimeType.startsWith("video/")) videos.push({ ...v, folderId: f.id, folderPath: f.name.replace(/\s+/g, " ") });
      if (f === doneFolder && v.mimeType === FOLDER) {
        const sk = folderKey(v.name);
        if (sk) doneSub.set(sk, v);
        for (const w of await list(v.id)) {
          if (w.mimeType.startsWith("video/")) videos.push({ ...w, folderId: v.id, folderPath: `${DONE_NAME}/${v.name}` });
        }
      }
    }
  }

  // ---- Cocokkan dengan Sheet ----
  const { rows } = await readQueue();
  const rowById = new Map();
  for (const r of rows) {
    try { if (r.video) rowById.set(extractDriveId(r.video), r); } catch {}
  }

  // Nama baru: nama produk sama -> diberi nomor. Video yang namanya sudah "Produk" / "Produk 3"
  // tetap memakai nomornya (supaya tidak berganti nama tiap urutan baris berubah);
  // sisanya dapat nomor kosong terkecil, urut nomor baris.
  const used = new Map(); // nama produk (huruf kecil) -> Set nomor terpakai
  const plan = [];
  const unmatched = [];
  const sorted = videos
    .map((v) => ({ v, r: rowById.get(v.id) }))
    .sort((a, b) => (a.r?._rowNumber ?? 1e9) - (b.r?._rowNumber ?? 1e9));
  const numberOf = new Map(); // id video -> nomor
  const taken = (key) => used.get(key) ?? used.set(key, new Set()).get(key);
  for (const { v, r } of sorted) {
    if (!r?.produk) continue;
    const base = cleanName(r.produk);
    const stem = v.name.slice(0, v.name.length - path.extname(v.name).length);
    const rest = stem.toLowerCase().startsWith(base.toLowerCase()) ? stem.slice(base.length) : null;
    const cur = rest === "" ? 1 : /^ \d+$/.test(rest ?? "") ? Number(rest.trim()) : 0;
    if (!cur) continue;
    const set = taken(base.toLowerCase());
    if (cur >= 1 && !set.has(cur)) {
      set.add(cur);
      numberOf.set(v.id, cur);
    }
  }
  for (const { v, r } of sorted) {
    if (!r || !r.produk) {
      unmatched.push({ ...v, reason: !r ? "tidak ada di Sheet" : `baris ${r._rowNumber} belum ada nama produk` });
      continue;
    }
    const base = cleanName(r.produk);
    let n = numberOf.get(v.id);
    if (!n) {
      const set = taken(base.toLowerCase());
      n = 1;
      while (set.has(n)) n++;
      set.add(n);
    }
    const ext = (path.extname(v.name) || ".mp4").toLowerCase();
    const newName = `${base}${n > 1 ? ` ${n}` : ""}${ext}`;

    const posted = r.status.trim().toLowerCase() === "terposting";
    let target = null;
    if (posted) {
      const k = fromCatatan(r.catatan) ?? fromJadwal(r.jadwal);
      if (k) target = { kind: "done", key: k, label: `${DONE_NAME}/${labelOf(k)}` };
    } else {
      const k = fromJadwal(r.jadwal);
      if (k) target = { kind: "date", key: k, label: labelOf(k) };
    }
    const move = Boolean(target) && !sameFolder(v.folderPath, target.label);
    plan.push({ v, r, newName, target, move, rename: newName !== v.name });
  }
  const todo = plan.filter((p) => p.move || p.rename);

  // ---- Laporan ----
  const lines = ["| Baris | Status | Nama lama | Nama baru | Folder lama | Folder tujuan |", "|---|---|---|---|---|---|"];
  for (const p of plan) {
    const tujuan = !p.target ? "(tetap, tanggal tidak diketahui)" : p.move ? p.target.label : `${p.target.label} (tetap)`;
    lines.push(`| ${p.r._rowNumber} | ${p.r.status} | ${p.v.name} | ${p.rename ? p.newName : "(tetap)"} | ${p.v.folderPath} | ${tujuan} |`);
  }
  const needDate = [...new Set(todo.filter((p) => p.move && p.target.kind === "date" && !dateFolders.has(p.target.key)).map((p) => labelOf(p.target.key)))];
  const needDone = [...new Set(todo.filter((p) => p.move && p.target.kind === "done" && !doneSub.has(p.target.key)).map((p) => labelOf(p.target.key)))];
  const report = [
    `# Rencana rapikan Drive`,
    ``,
    `- Video di Drive: ${videos.length}, cocok dengan Sheet: ${plan.length}, perlu diubah: ${todo.length}, tidak cocok: ${unmatched.length}`,
    `- Folder baru: ${[
      ...(!doneFolder && todo.some((p) => p.move && p.target.kind === "done") ? [`"${DONE_NAME}"`] : []),
      ...needDone.map((d) => `${DONE_NAME}/${d}`),
      ...needDate,
    ].join(", ") || "-"}`,
    ``,
    ...lines,
    ``,
    `## Tidak cocok dengan Sheet (tidak diubah)`,
    ``,
    ...(unmatched.length ? ["| Nama | Folder | Alasan |", "|---|---|---|", ...unmatched.map((u) => `| ${u.name} | ${u.folderPath} | ${u.reason} |`)] : ["(tidak ada)"]),
  ].join("\n");

  if (!run || !todo.length) return { videos, plan, todo, unmatched, report, changed: 0 };

  // ---- Eksekusi ----
  const mkdir = async (name, parent) =>
    (await drive().files.create({ requestBody: { name, mimeType: FOLDER, parents: [parent] }, fields: "id,name" })).data;
  let changed = 0;
  for (const p of todo) {
    let folderId = p.v.folderId;
    try {
      if (p.move && p.target.kind === "date") {
        if (!dateFolders.has(p.target.key)) {
          dateFolders.set(p.target.key, await mkdir(labelOf(p.target.key), ROOT));
          log(`+ folder Drive "${labelOf(p.target.key)}" dibuat`);
        }
        folderId = dateFolders.get(p.target.key).id;
      } else if (p.move && p.target.kind === "done") {
        if (!doneFolder) {
          doneFolder = await mkdir(DONE_NAME, ROOT);
          log(`+ folder Drive "${DONE_NAME}" dibuat`);
        }
        if (!doneSub.has(p.target.key)) {
          doneSub.set(p.target.key, await mkdir(labelOf(p.target.key), doneFolder.id));
          log(`+ folder Drive "${DONE_NAME}/${labelOf(p.target.key)}" dibuat`);
        }
        folderId = doneSub.get(p.target.key).id;
      }
      await drive().files.update({
        fileId: p.v.id,
        requestBody: { name: p.newName },
        ...(folderId !== p.v.folderId ? { addParents: folderId, removeParents: p.v.folderId } : {}),
        fields: "id",
      });
      changed++;
    } catch (err) {
      log(`✖ Drive, baris ${p.r._rowNumber} (${p.v.name}): ${err.errors?.[0]?.message ?? err.message}`);
    }
  }
  return { videos, plan, todo, unmatched, report, changed };
}
