import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { google } from "googleapis";
import { config } from "./config.js";

// Kolom yang dipakai di Sheet (baris 1 = judul kolom, urutan bebas)
export const COLUMNS = [
  "video",
  "produk",
  "keunggulan",
  "link_affiliate",
  "caption",
  "jadwal",
  "status",
  "post_url",
  "catatan",
];

let authClient;
function auth() {
  if (!authClient) {
    const key = JSON.parse(fs.readFileSync(config.google.credentialsFile, "utf8"));
    authClient = new google.auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: [
        "https://www.googleapis.com/auth/spreadsheets",
        // Baca & tulis Drive: service account sudah jadi Editor di folder video
        "https://www.googleapis.com/auth/drive",
      ],
    });
  }
  return authClient;
}

const sheets = () => google.sheets({ version: "v4", auth: auth() });
/** Klien Sheets API mentah, untuk keperluan format (src/rapikan.js) */
export const sheetsApi = sheets;
const drive = () => google.drive({ version: "v3", auth: auth() });

function colLetter(index) {
  let s = "";
  let n = index + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Baca semua baris di tab antrian. Mengembalikan { header, rows } */
export async function readQueue() {
  const res = await sheets().spreadsheets.values.get({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.sheetTab}'`,
  });
  const values = res.data.values ?? [];
  if (!values.length) throw new Error(`Tab "${config.google.sheetTab}" kosong. Baris 1 harus berisi judul kolom.`);

  const header = values[0].map((h) => String(h).trim().toLowerCase());
  const missing = COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) {
    throw new Error(`Kolom berikut belum ada di baris 1 Sheet: ${missing.join(", ")}`);
  }

  const rows = values.slice(1).map((cells, i) => {
    const row = { _rowNumber: i + 2 };
    header.forEach((name, idx) => (row[name] = String(cells[idx] ?? "").trim()));
    return row;
  });
  return { header, rows };
}

/** Update beberapa kolom di satu baris */
export async function updateRow(header, rowNumber, fields) {
  const data = Object.entries(fields).map(([name, value]) => {
    const idx = header.indexOf(name);
    if (idx < 0) throw new Error(`Kolom "${name}" tidak ditemukan`);
    return {
      range: `'${config.google.sheetTab}'!${colLetter(idx)}${rowNumber}`,
      values: [[value]],
    };
  });
  await sheets().spreadsheets.values.batchUpdate({
    spreadsheetId: config.google.sheetId,
    // RAW: teks disimpan apa adanya (caption yang diawali "+" atau "=" tidak dianggap rumus)
    requestBody: { valueInputOption: "RAW", data },
  });
}

/** Update banyak baris sekaligus (satu request). list = [{ rowNumber, fields }] */
export async function updateRows(header, list) {
  const data = list.flatMap(({ rowNumber, fields }) =>
    Object.entries(fields).map(([name, value]) => {
      const idx = header.indexOf(name);
      if (idx < 0) throw new Error(`Kolom "${name}" tidak ditemukan`);
      return { range: `'${config.google.sheetTab}'!${colLetter(idx)}${rowNumber}`, values: [[value]] };
    }),
  );
  if (!data.length) return;
  await sheets().spreadsheets.values.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: { valueInputOption: "RAW", data },
  });
}

/** Tambah baris baru di bawah. rows = array of { kolom: nilai } */
export async function appendRows(header, rows) {
  if (!rows.length) return;
  await sheets().spreadsheets.values.append({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.sheetTab}'!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows.map((r) => header.map((h) => r[h] ?? "")) },
  });
}

/** Tambah judul kolom baru di kanan kolom terakhir (baris 1) */
export async function addColumns(header, names) {
  if (!names.length) return;
  const start = header.length;
  await sheets().spreadsheets.values.update({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.sheetTab}'!${colLetter(start)}1`,
    valueInputOption: "RAW",
    requestBody: { values: [names] },
  });
}

/** Kosongkan satu baris */
export async function clearRow(header, rowNumber) {
  await sheets().spreadsheets.values.clear({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.sheetTab}'!A${rowNumber}:${colLetter(header.length - 1)}${rowNumber}`,
  });
}

/** Daftar isi folder Drive (urut dari yang paling lama dibuat) */
export async function listFolder(folderId) {
  const files = [];
  let pageToken;
  do {
    const res = await drive().files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken, files(id,name,mimeType,createdTime,videoMediaMetadata)",
      orderBy: "createdTime",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    files.push(...res.data.files);
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

/** Ambil ID file dari link Google Drive (atau ID langsung) */
export function extractDriveId(input) {
  const s = input.trim();
  const patterns = [/\/file\/d\/([a-zA-Z0-9_-]+)/, /[?&]id=([a-zA-Z0-9_-]+)/, /^([a-zA-Z0-9_-]{20,})$/];
  for (const p of patterns) {
    const m = s.match(p);
    if (m) return m[1];
  }
  throw new Error(`Link Google Drive tidak dikenali: ${input}`);
}

/** Download video dari Drive ke folder downloads/. Mengembalikan path file. */
export async function downloadVideo(driveLink) {
  const fileId = extractDriveId(driveLink);
  const meta = await drive().files.get({
    fileId,
    fields: "name,mimeType,size",
    supportsAllDrives: true,
  });
  if (!meta.data.mimeType?.startsWith("video/")) {
    throw new Error(`File "${meta.data.name}" bukan video (${meta.data.mimeType})`);
  }

  fs.mkdirSync(config.downloadDir, { recursive: true });
  const safeName = meta.data.name.replace(/[<>:"/\\|?*]/g, "_");
  const dest = path.join(config.downloadDir, `${fileId}_${safeName}`);

  const res = await drive().files.get(
    { fileId, alt: "media", supportsAllDrives: true },
    { responseType: "stream" },
  );
  await pipeline(res.data, fs.createWriteStream(dest));
  return { path: dest, name: meta.data.name, size: fs.statSync(dest).size };
}

// ===== Katalog produk (tab "Produk") =====

/** Kunci pencocokan nama produk: huruf kecil, spasi dirapikan */
export const productKey = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export const CATALOG_COLUMNS = ["produk", "brand", "link_affiliate", "link_shopee", "catatan"];

/** Daftar tab: [{ sheetId, title }] */
export async function listTabs() {
  const res = await sheets().spreadsheets.get({
    spreadsheetId: config.google.sheetId,
    fields: "sheets.properties(sheetId,title)",
  });
  return res.data.sheets.map((s) => s.properties);
}

/**
 * Baca tab katalog. Mengembalikan null kalau tab belum ada, atau
 * { header, rows, map } dengan map: productKey(produk) -> baris katalog
 */
export async function readCatalog() {
  const tab = config.google.catalogTab;
  const tabs = await listTabs();
  if (!tabs.some((t) => t.title === tab)) return null;
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: config.google.sheetId, range: `'${tab}'` });
  const values = res.data.values ?? [];
  const header = (values[0] ?? []).map((h) => String(h).trim().toLowerCase());
  const rows = values.slice(1).map((cells, i) => {
    const row = { _rowNumber: i + 2 };
    header.forEach((name, idx) => (row[name] = String(cells[idx] ?? "").trim()));
    return row;
  });
  const map = new Map();
  for (const r of rows) if (r.produk) map.set(productKey(r.produk), r);
  return { header, rows, map };
}

/** Buat tab katalog lengkap dengan judul kolom */
export async function createCatalogTab() {
  const tab = config.google.catalogTab;
  await sheets().spreadsheets.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: { requests: [{ addSheet: { properties: { title: tab, gridProperties: { frozenRowCount: 1 } } } }] },
  });
  await sheets().spreadsheets.values.update({
    spreadsheetId: config.google.sheetId,
    range: `'${tab}'!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [CATALOG_COLUMNS] },
  });
}

/** Tambah baris ke tab katalog. rows = array of { kolom: nilai } */
export async function appendCatalog(header, rows) {
  if (!rows.length) return;
  await sheets().spreadsheets.values.append({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.catalogTab}'!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows.map((r) => header.map((h) => r[h] ?? "")) },
  });
}

/** Sisipkan kolom baru di tab antrian tepat setelah kolom `after` */
export async function insertQueueColumn(header, name, after) {
  const tabs = await listTabs();
  const tab = tabs.find((t) => t.title === config.google.sheetTab);
  const at = header.indexOf(after) + 1 || header.length;
  await sheets().spreadsheets.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: {
      requests: [{
        insertDimension: {
          range: { sheetId: tab.sheetId, dimension: "COLUMNS", startIndex: at, endIndex: at + 1 },
          inheritFromBefore: true,
        },
      }],
    },
  });
  await sheets().spreadsheets.values.update({
    spreadsheetId: config.google.sheetId,
    range: `'${config.google.sheetTab}'!${colLetter(at)}1`,
    valueInputOption: "RAW",
    requestBody: { values: [[name]] },
  });
}

// ===== Helper umum untuk tab mana pun =====

/** Baca tab sebagai { header, rows } (header huruf kecil). null kalau tab belum ada. */
export async function readTab(title) {
  const tabs = await listTabs();
  if (!tabs.some((t) => t.title === title)) return null;
  const res = await sheets().spreadsheets.values.get({ spreadsheetId: config.google.sheetId, range: `'${title}'` });
  const values = res.data.values ?? [];
  const header = (values[0] ?? []).map((h) => String(h).trim().toLowerCase());
  const rows = values.slice(1).map((cells, i) => {
    const row = { _rowNumber: i + 2 };
    header.forEach((name, idx) => (row[name] = String(cells[idx] ?? "").trim()));
    return row;
  });
  return { header, rows };
}

/** Buat tab baru dengan baris judul (dan baris awal opsional) */
export async function createTab(title, columns, initialRows = []) {
  await sheets().spreadsheets.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: { requests: [{ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }] },
  });
  await sheets().spreadsheets.values.update({
    spreadsheetId: config.google.sheetId,
    range: `'${title}'!A1`,
    valueInputOption: "RAW",
    requestBody: { values: [columns, ...initialRows.map((r) => columns.map((c) => r[c] ?? ""))] },
  });
}

/** Tambah judul kolom di kanan kolom terakhir sebuah tab. Mengembalikan header baru. */
export async function addTabColumns(title, header, names) {
  const missing = names.filter((n) => !header.includes(n));
  if (!missing.length) return header;
  await sheets().spreadsheets.values.update({
    spreadsheetId: config.google.sheetId,
    range: `'${title}'!${colLetter(header.length)}1`,
    valueInputOption: "RAW",
    requestBody: { values: [missing] },
  });
  return [...header, ...missing];
}

/** Update banyak baris di tab mana pun. list = [{ rowNumber, fields }] */
export async function updateTabRows(title, header, list) {
  const data = list.flatMap(({ rowNumber, fields }) =>
    Object.entries(fields).map(([name, value]) => {
      const idx = header.indexOf(name);
      if (idx < 0) throw new Error(`Kolom "${name}" tidak ditemukan di tab ${title}`);
      return { range: `'${title}'!${colLetter(idx)}${rowNumber}`, values: [[value]] };
    }),
  );
  if (!data.length) return;
  await sheets().spreadsheets.values.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: { valueInputOption: "RAW", data },
  });
}

/** Tambah baris di bawah tab mana pun. rows = array of { kolom: nilai } */
export async function appendTab(title, header, rows) {
  if (!rows.length) return;
  await sheets().spreadsheets.values.append({
    spreadsheetId: config.google.sheetId,
    range: `'${title}'!A1`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: rows.map((r) => header.map((h) => r[h] ?? "")) },
  });
}

/** Pasang dropdown pilihan di satu kolom tab antrian (baris 2 ke bawah). */
export async function setQueueDropdown(header, name, values) {
  const tabs = await listTabs();
  const tab = tabs.find((t) => t.title === config.google.sheetTab);
  const col = header.indexOf(name);
  if (col < 0) throw new Error(`Kolom "${name}" tidak ditemukan`);
  await sheets().spreadsheets.batchUpdate({
    spreadsheetId: config.google.sheetId,
    requestBody: {
      requests: [{
        setDataValidation: {
          range: { sheetId: tab.sheetId, startRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
          rule: {
            condition: { type: "ONE_OF_LIST", values: values.map((v) => ({ userEnteredValue: v })) },
            showCustomUi: true,
            strict: false,
          },
        },
      }],
    },
  });
}
