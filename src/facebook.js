// Klien kecil Graph API Facebook: request dengan coba-ulang + cek Halaman.
import { config } from "./config.js";

export const graph = (path) => `https://graph.facebook.com/${config.fb.version}/${path}`;

export async function fbRequest(url, { method = "GET", params = {}, body, headers = {} } = {}) {
  const u = new URL(url);
  let finalBody = body;
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  } else if (!body) {
    finalBody = new URLSearchParams(params);
  }
  if (!headers.Authorization) u.searchParams.set("access_token", config.fb.token);

  // Jaringan putus sesaat (misalnya PC baru menyala): coba lagi sampai 4x
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(u, { method, body: finalBody, headers });
      break;
    } catch (err) {
      if (attempt >= 4) throw new Error(`koneksi gagal setelah ${attempt}x mencoba: ${err.cause?.code ?? err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 15_000));
    }
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok || data.error) {
    const msg = data.error?.error_user_msg || data.error?.message || text;
    throw new Error(`Facebook API error (${res.status}): ${msg}`);
  }
  return data;
}

/** Cek token & halaman. Mengembalikan nama halaman. */
export async function checkPage() {
  const data = await fbRequest(graph(config.fb.pageId), { params: { fields: "id,name" } });
  return data.name;
}
