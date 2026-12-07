// Rapikan tampilan tab antrian supaya enak dibaca, juga di HP.
//   npm run rapikan        (juga dijalankan otomatis di akhir npm run katalog)
//
// - Dropdown di kolom status dan cara_upload
// - Warna baris: hijau = terposting, kuning tebal = jadwal hari ini (belum diupload),
//   oranye = belum lengkap, abu-abu = jeda, merah = gagal, biru = proses
// - Teks panjang (caption, transkrip) tidak dibungkus, jadi setiap baris tetap rapat
// - Baris judul dibekukan
import { pathToFileURL } from "node:url";
import { config, requireConfig } from "./config.js";
import { readQueue, sheetsApi } from "./google.js";
import { STATUS_LIST, CARA_UPLOAD } from "./status.js";

const rgb = (hex) => ({
  red: parseInt(hex.slice(1, 3), 16) / 255,
  green: parseInt(hex.slice(3, 5), 16) / 255,
  blue: parseInt(hex.slice(5, 7), 16) / 255,
});
const col = (i) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

export async function rapikanSheet() {
  const api = sheetsApi();
  const spreadsheetId = config.google.sheetId;
  const { header } = await readQueue();
  const meta = await api.spreadsheets.get({
    spreadsheetId,
    fields: "properties(locale),sheets(properties(sheetId,title,gridProperties),conditionalFormats)",
  });
  // Pemisah argumen rumus ikut bahasa Sheet: "," (en, ja, ...) atau ";" (id, de, ...)
  const sep = /^(en|ja|zh|ko|th|hi|ms|he|fil|iw)/.test(meta.data.properties?.locale ?? "en") ? "," : ";";
  const sheet = meta.data.sheets.find((s) => s.properties.title === config.google.sheetTab);
  const sheetId = sheet.properties.sheetId;
  const rowCount = sheet.properties.gridProperties.rowCount;
  const colCount = sheet.properties.gridProperties.columnCount;
  const st = col(header.indexOf("status"));
  const jd = col(header.indexOf("jadwal"));
  const data = { sheetId, startRowIndex: 1, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: colCount };

  const requests = [];
  // Hapus aturan warna lama (supaya tidak dobel), dari indeks terbesar
  for (let i = (sheet.conditionalFormats ?? []).length - 1; i >= 0; i--) {
    requests.push({ deleteConditionalFormatRule: { sheetId, index: i } });
  }

  // Dropdown
  const dropdown = (name, values) => {
    const c = header.indexOf(name);
    if (c < 0) return;
    requests.push({
      setDataValidation: {
        range: { sheetId, startRowIndex: 1, endRowIndex: rowCount, startColumnIndex: c, endColumnIndex: c + 1 },
        rule: {
          condition: { type: "ONE_OF_LIST", values: values.map((v) => ({ userEnteredValue: v })) },
          showCustomUi: true,
          strict: false,
        },
      },
    });
  };
  dropdown("status", STATUS_LIST);
  dropdown("cara_upload", CARA_UPLOAD);

  // Warna baris per status (urutan = prioritas)
  const rules = [
    [`=$${st}2="terposting"`, "#d9ead3"],
    [`=AND($${st}2="siap"${sep}LEFT($${jd}2${sep}10)=TEXT(TODAY()${sep}"yyyy-mm-dd"))`, "#fff2cc", true],
    [`=$${st}2="gagal"`, "#f4cccc"],
    [`=$${st}2="jeda"`, "#e7e6e6"],
    [`=$${st}2="proses"`, "#cfe2f3"],
    [`=LEFT($${st}2${sep}13)="belum lengkap"`, "#fce5cd"],
  ];
  rules.forEach(([formula, color, bold], index) => {
    requests.push({
      addConditionalFormatRule: {
        index,
        rule: {
          ranges: [data],
          booleanRule: {
            condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: formula }] },
            format: { backgroundColor: rgb(color), ...(bold ? { textFormat: { bold: true } } : {}) },
          },
        },
      },
    });
  });

  // Baris rapat: teks tidak dibungkus, tinggi baris tetap
  requests.push({
    repeatCell: {
      range: data,
      cell: { userEnteredFormat: { wrapStrategy: "CLIP", verticalAlignment: "MIDDLE" } },
      fields: "userEnteredFormat.wrapStrategy,userEnteredFormat.verticalAlignment",
    },
  });
  requests.push({
    updateDimensionProperties: {
      range: { sheetId, dimension: "ROWS", startIndex: 1, endIndex: rowCount },
      properties: { pixelSize: 24 },
      fields: "pixelSize",
    },
  });

  // Lebar kolom (piksel), supaya kolom penting tidak terpotong dan yang panjang tidak memakan layar
  const WIDTH = {
    jadwal: 120, status: 105, produk: 230, caption: 320, video: 110, cara_upload: 90, post_url: 120,
    brand: 100, keunggulan: 220, link_affiliate: 160, cek_link: 200, catatan: 200, transkrip: 260,
  };
  header.forEach((name, i) => {
    const px = WIDTH[name] ?? (STAT_COLS.includes(name) ? 80 : null);
    if (!px) return;
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 },
        properties: { pixelSize: px },
        fields: "pixelSize",
      },
    });
  });

  // Bekukan baris judul, plus kolom jadwal & status kalau keduanya ada di paling kiri
  const frozenCols = header[0] === "jadwal" && header[1] === "status" ? 2 : 0;
  requests.push({
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: 1, frozenColumnCount: frozenCols } },
      fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
    },
  });

  await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
}

// Susunan kolom yang nyaman di HP / PC / tablet. Kolom lain (kalau ada) ditaruh sebelum transkrip.
const STAT_COLS = ["views", "replay", "rata_tonton_detik", "retensi_%", "reaksi", "komentar", "share", "follower_baru", "stat_update"];
const ORDER = [
  "jadwal", "status",
  "produk", "caption", "video", "cara_upload", "post_url",
  "brand", "keunggulan", "link_affiliate", "cek_link", "catatan",
  ...STAT_COLS,
  "transkrip",
];

/** Pindahkan kolom tab antrian ke urutan ORDER, lalu lipat kolom statistik dalam satu grup. */
export async function susunKolom() {
  const api = sheetsApi();
  const spreadsheetId = config.google.sheetId;
  const { header } = await readQueue();
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets(properties(sheetId,title),columnGroups)" });
  const sheet = meta.data.sheets.find((s) => s.properties.title === config.google.sheetTab);
  const sheetId = sheet.properties.sheetId;

  const extra = header.filter((h) => h && !ORDER.includes(h));
  const target = [...ORDER.filter((h) => header.includes(h) && h !== "transkrip"), ...extra, ...(header.includes("transkrip") ? ["transkrip"] : [])];
  const cur = [...header];
  const requests = [];
  target.forEach((name, i) => {
    const from = cur.indexOf(name);
    if (from === i) return;
    // moveDimension: destinationIndex dihitung sebelum kolom dipindah
    requests.push({
      moveDimension: {
        source: { sheetId, dimension: "COLUMNS", startIndex: from, endIndex: from + 1 },
        destinationIndex: i,
      },
    });
    cur.splice(from, 1);
    cur.splice(i, 0, name);
  });
  if (requests.length) await api.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });

  // Grup kolom statistik (dilipat), sekali saja
  const first = cur.indexOf(STAT_COLS[0]);
  const last = cur.indexOf(STAT_COLS.at(-1));
  if (first >= 0 && last >= first && !(sheet.columnGroups ?? []).length) {
    const range = { sheetId, dimension: "COLUMNS", startIndex: first, endIndex: last + 1 };
    await api.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [
          { addDimensionGroup: { range } },
          { updateDimensionGroup: { dimensionGroup: { range, depth: 1, collapsed: true }, fields: "collapsed" } },
        ],
      },
    });
  }
  return cur;
}

/** Urutkan semua baris antrian berdasarkan jadwal (paling awal di atas). Baris tanpa jadwal di bawah. */
export async function urutkanJadwal() {
  const api = sheetsApi();
  const spreadsheetId = config.google.sheetId;
  const { header } = await readQueue();
  const jd = header.indexOf("jadwal");
  if (jd < 0) return;
  const meta = await api.spreadsheets.get({ spreadsheetId, fields: "sheets(properties(sheetId,title,gridProperties))" });
  const sheet = meta.data.sheets.find((s) => s.properties.title === config.google.sheetTab);
  const { sheetId, gridProperties } = sheet.properties;
  await api.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        sortRange: {
          range: { sheetId, startRowIndex: 1, endRowIndex: gridProperties.rowCount, startColumnIndex: 0, endColumnIndex: gridProperties.columnCount },
          sortSpecs: [{ dimensionIndex: jd, sortOrder: "ASCENDING" }],
        },
      }],
    },
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  requireConfig([["SHEET_ID", config.google.sheetId]]);
  if (process.argv.includes("--urutkan")) {
    await urutkanJadwal();
    console.log("✅ Baris diurutkan berdasarkan jadwal.");
  }
  if (process.argv.includes("--susun-kolom")) {
    const cur = await susunKolom();
    console.log(`✅ Urutan kolom: ${cur.join(", ")}`);
  }
  await rapikanSheet();
  console.log("✅ Tab antrian dirapikan: dropdown status, warna baris, lebar kolom, baris rapat, judul & jadwal/status dibekukan.");
}
