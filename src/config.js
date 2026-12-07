import fs from "node:fs";
import dns from "node:dns";

// Utamakan IPv4: jaringan ini kadang memberi alamat IPv6 yang tidak bisa dihubungi
dns.setDefaultResultOrder("ipv4first");

if (fs.existsSync(".env")) process.loadEnvFile(".env");

const env = (name, fallback = "") => (process.env[name] ?? fallback).trim();

export const config = {
  fb: {
    pageId: env("FB_PAGE_ID"),
    token: env("FB_PAGE_TOKEN"),
    version: env("FB_GRAPH_VERSION", "v24.0"),
    postType: env("FB_POST_TYPE", "reel").toLowerCase(),
    commentTemplate: env("FB_COMMENT_TEMPLATE", "🛒 Beli di sini 👉 {link}"),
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
    // Rentang jam ramai (WIB). Semua video sehari dibagi rata di dalam rentang-rentang ini.
    windows: env("JAM_RAMAI", "06:00-08:30,11:00-13:30,18:00-22:30")
      .split(",")
      .map((w) => w.trim().split("-").map((t) => {
        const [h, m] = t.trim().split(/[:.]/).map(Number);
        return h * 60 + (m || 0);
      }))
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
      .sort((x, y) => x[0] - y[0]),
  },
  claude: {
    model: env("CLAUDE_MODEL", "claude-opus-5-5"),
  },
  maxPostPerRun: Number(env("MAX_POST_PER_RUN", "1")) || 1,
  downloadDir: "downloads",
  logDir: "logs",
};

export function requireConfig(keys) {
  const missing = keys.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw new Error(`Isi dulu di file .env: ${missing.join(", ")}`);
  }
}
