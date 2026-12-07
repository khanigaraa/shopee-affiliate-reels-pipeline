import fs from "node:fs";
import dns from "node:dns";

// Utamakan IPv4: jaringan ini kadang memberi alamat IPv6 yang tidak bisa dihubungi
dns.setDefaultResultOrder("ipv4first");

if (fs.existsSync(".env")) process.loadEnvFile(".env");

// Error yang tidak tertangkap: cetak pesannya saja. Objek error Google (gaxios) berisi
// seluruh request, termasuk token akses, dan tidak boleh tercetak di log (misalnya log GitHub Actions).
function pesanError(err) {
  const data = err?.response?.data;
  const detail = typeof data?.error === "string"
    ? `${data.error}${data.error_description ? `: ${data.error_description}` : ""}`
    : data?.error?.message;
  return [err?.message ?? String(err), detail].filter((x, i, a) => x && a.indexOf(x) === i).join(" | ");
}
for (const ev of ["uncaughtException", "unhandledRejection"]) {
  process.on(ev, (err) => {
    console.error(`✖ ${pesanError(err)}`);
    process.exit(1);
  });
}

const env = (name, fallback = "") => (process.env[name] ?? fallback).trim();

export const config = {
  fb: {
    pageId: env("FB_PAGE_ID"),
    token: env("FB_PAGE_TOKEN"),
    version: env("FB_GRAPH_VERSION", "v24.0"),
  },
  google: {
    credentialsFile: env("GOOGLE_CREDENTIALS_FILE", "credentials/google-service-account.json"),
    sheetId: env("SHEET_ID"),
    sheetTab: env("SHEET_TAB", "Antrian"),
    // Tab katalog: satu baris per produk (link affiliate cukup diisi sekali di sini)
    catalogTab: env("PRODUK_TAB", "Produk"),
    driveFolderId: env("DRIVE_FOLDER_ID"),
  },
  schedule: {
    // Slot upload tetap per hari (WIB). Antrian mengisi slot ini berurutan, 1 video per slot.
    slots: env("SLOT_UPLOAD", "07:00,12:00,16:30,19:30,21:30")
      .split(",")
      .map((t) => {
        const [h, m] = t.trim().split(/[:.]/).map(Number);
        return h * 60 + (m || 0);
      })
      .filter(Number.isFinite)
      .sort((a, b) => a - b),
    // Cara upload untuk video baru: "shopee" (kamu upload dari aplikasi Shopee) atau "otomatis"
    defaultCaraUpload: env("CARA_UPLOAD_DEFAULT", "shopee").toLowerCase(),
  },
  downloadDir: "downloads",
  logDir: "logs",
};

export function requireConfig(keys) {
  const missing = keys.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw new Error(`Isi dulu di file .env: ${missing.join(", ")}`);
  }
}
