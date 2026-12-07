// Rapikan video di Google Drive sesuai Sheet antrian (logika ada di src/drive-tidy.js).
//   node scripts/rapikan-drive.mjs                       -> hanya tampilkan rencana (tidak mengubah apa pun)
//   node scripts/rapikan-drive.mjs --rencana=file.md     -> tulis rencana lengkap ke file
//   node scripts/rapikan-drive.mjs --jalankan            -> jalankan rencana
// npm run sync juga menjalankan ini otomatis setelah menyusun jadwal.
import fs from "node:fs";
import { config, requireConfig } from "../src/config.js";
import { tidyDrive } from "../src/drive-tidy.js";

requireConfig([["SHEET_ID", config.google.sheetId], ["DRIVE_FOLDER_ID", config.google.driveFolderId]]);
const run = process.argv.includes("--jalankan");
const outFile = process.argv.find((a) => a.startsWith("--rencana="))?.split("=")[1];

const res = await tidyDrive({ run });
if (outFile) fs.writeFileSync(outFile, res.report);
if (run) {
  console.log(`✅ ${res.changed} video diganti nama / dipindah${res.unmatched.length ? `, ${res.unmatched.length} video tidak cocok dengan Sheet (tidak diubah)` : ""}.`);
} else {
  console.log(outFile ? res.report.split("\n").slice(0, 4).join("\n") + `\n\nRencana lengkap ditulis ke ${outFile}.` : res.report);
  console.log("\nJalankan dengan --jalankan untuk mengeksekusi.");
}
