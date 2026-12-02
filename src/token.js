// Ambil Page ID + Page Token dari User Token jangka panjang, lalu simpan ke .env
//   npm run token
import fs from "node:fs";
import readline from "node:readline/promises";
import { config } from "./config.js";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const graph = (path, params) => {
  const u = new URL(`https://graph.facebook.com/${config.fb.version}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return fetch(u).then((r) => r.json());
};

function setEnv(key, value) {
  const lines = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").split(/\r?\n/) : [];
  const i = lines.findIndex((l) => l.startsWith(`${key}=`));
  if (i >= 0) lines[i] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
  fs.writeFileSync(".env", lines.join("\n"));
}

try {
  const userToken = (await rl.question("Tempel User Token (yang sudah di-Extend), lalu Enter:\n> ")).trim();
  if (!userToken) throw new Error("Token kosong");

  const res = await graph("me/accounts", { fields: "id,name,access_token", access_token: userToken });
  if (res.error) throw new Error(res.error.message);
  const pages = res.data ?? [];
  if (!pages.length) throw new Error("Tidak ada Halaman yang terhubung ke token ini. Ulangi Generate Access Token dan pilih Halamanmu.");

  let page = pages[0];
  if (pages.length > 1) {
    pages.forEach((p, i) => console.log(`${i + 1}. ${p.name} (${p.id})`));
    const n = Number(await rl.question("Pilih nomor Halaman: "));
    page = pages[n - 1];
    if (!page) throw new Error("Nomor tidak valid");
  }

  const dbg = await graph("debug_token", { input_token: page.access_token, access_token: page.access_token });
  const exp = dbg.data?.expires_at;

  setEnv("FB_PAGE_ID", page.id);
  setEnv("FB_PAGE_TOKEN", page.access_token);

  console.log(`\n✅ Tersimpan ke .env untuk Halaman: ${page.name} (${page.id})`);
  if (exp === 0) console.log("✅ Token Halaman TIDAK kedaluwarsa.");
  else if (exp) {
    console.log(`⚠️  Token kedaluwarsa pada ${new Date(exp * 1000).toLocaleString("id-ID")}.`);
    console.log("   Kemungkinan User Token belum di-Extend. Ulangi langkah Extend Access Token lalu jalankan perintah ini lagi.");
  }
} catch (err) {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
