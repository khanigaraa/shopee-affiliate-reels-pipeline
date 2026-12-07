// Tandai video yang sudah kamu upload lewat aplikasi Shopee sebagai "terposting".
//   npm run cek-upload
// Berjalan otomatis setiap 15 menit (task "Affiliate FB Cek Upload"), juga di npm run statistik dan npm run sync.
import { config, requireConfig } from "./config.js";
import { readQueue } from "./google.js";
import { detectShopeeUploads } from "./shopee-upload.js";

requireConfig([
  ["SHEET_ID", config.google.sheetId],
  ["FB_PAGE_ID", config.fb.pageId],
  ["FB_PAGE_TOKEN", config.fb.token],
]);
const { header, rows } = await readQueue();
const n = await detectShopeeUploads(header, rows);
console.log(n ? `✅ ${n} video ditandai terposting.` : "Belum ada upload Shopee baru yang terdeteksi di Page.");
