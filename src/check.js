// Cek semua koneksi: Google Sheet, Facebook, Claude. Tidak memposting apa pun.
import fs from "node:fs";
import { config } from "./config.js";
import { readQueue } from "./google.js";
import { checkPage } from "./facebook.js";

const ok = (m) => console.log(`✅ ${m}`);
const bad = (m) => console.log(`❌ ${m}`);

if (!fs.existsSync(".env")) bad("File .env belum ada. Salin .env.example menjadi .env lalu isi.");

if (!fs.existsSync(config.google.credentialsFile)) {
  bad(`File kredensial Google tidak ditemukan: ${config.google.credentialsFile}`);
} else {
  try {
    const { rows } = await readQueue();
    ok(`Google Sheet terbaca: ${rows.length} baris di tab "${config.google.sheetTab}"`);
  } catch (err) {
    bad(`Google Sheet: ${err.message}`);
  }
}

if (!config.fb.pageId || !config.fb.token) {
  bad("FB_PAGE_ID / FB_PAGE_TOKEN belum diisi");
} else {
  try {
    ok(`Facebook terhubung ke Halaman: ${await checkPage()}`);
  } catch (err) {
    bad(`Facebook: ${err.message}`);
  }
}

if (process.env.ANTHROPIC_API_KEY) ok("API key Claude terisi (caption otomatis aktif)");
else console.log("ℹ️  API key Claude kosong — kolom caption harus diisi manual");
