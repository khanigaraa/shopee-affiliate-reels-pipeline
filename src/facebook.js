import fs from "node:fs";
import { config } from "./config.js";

const graph = (path) => `https://graph.facebook.com/${config.fb.version}/${path}`;

async function fbRequest(url, { method = "GET", params = {}, body, headers = {} } = {}) {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Cek token & halaman. Mengembalikan nama halaman. */
export async function checkPage() {
  const data = await fbRequest(graph(config.fb.pageId), { params: { fields: "id,name" } });
  return data.name;
}

/** Upload sebagai Reel (video vertikal 9:16, 3-90 detik) */
async function postReel(filePath, caption) {
  const pageId = config.fb.pageId;

  // 1-2. Mulai sesi upload & kirim file. Gagal di sini = video belum tayang, aman dicoba ulang.
  let videoId;
  try {
    videoId = await startAndUpload(pageId, filePath);
  } catch (err) {
    err.beforePublish = true;
    throw err;
  }
  return finishReel(pageId, videoId, caption);
}

async function startAndUpload(pageId, filePath) {
  const start = await fbRequest(graph(`${pageId}/video_reels`), {
    method: "POST",
    params: { upload_phase: "start" },
  });
  const videoId = start.video_id;

  // 2. Kirim file video
  const size = fs.statSync(filePath).size;
  await fbRequest(`https://rupload.facebook.com/video-upload/${config.fb.version}/${videoId}`, {
    method: "POST",
    body: fs.readFileSync(filePath),
    headers: {
      Authorization: `OAuth ${config.fb.token}`,
      offset: "0",
      file_size: String(size),
    },
  });

  return videoId;
}

async function finishReel(pageId, videoId, caption) {
  // 3. Publikasikan dengan caption
  await fbRequest(graph(`${pageId}/video_reels`), {
    method: "POST",
    params: {
      upload_phase: "finish",
      video_id: videoId,
      video_state: "PUBLISHED",
      description: caption,
    },
  });

  // 4. Tunggu sampai video selesai diproses (maks ~10 menit)
  for (let i = 0; i < 60; i++) {
    await sleep(10_000);
    // Video sudah dipublikasikan; gangguan jaringan saat mengecek status tidak membatalkan posting
    const st = await fbRequest(graph(videoId), { params: { fields: "status" } }).catch(() => ({}));
    const s = st.status ?? {};
    if (s.video_status === "error" || s.processing_phase?.status === "error") {
      throw new Error(`Facebook gagal memproses video: ${JSON.stringify(s)}`);
    }
    if (s.video_status === "ready" || s.publishing_phase?.status === "complete") break;
  }
  return videoId;
}

/** Upload sebagai video biasa */
async function postVideo(filePath, caption) {
  const form = new FormData();
  form.set("description", caption);
  form.set("source", new Blob([fs.readFileSync(filePath)]), "video.mp4");
  const data = await fbRequest(
    `https://graph-video.facebook.com/${config.fb.version}/${config.fb.pageId}/videos`,
    { method: "POST", body: form },
  );
  return data.id;
}

/** Posting video ke Halaman. Mengembalikan { videoId, url } */
export async function publishVideo(filePath, caption) {
  const videoId =
    config.fb.postType === "video" ? await postVideo(filePath, caption) : await postReel(filePath, caption);
  const url =
    config.fb.postType === "video"
      ? `https://www.facebook.com/${config.fb.pageId}/videos/${videoId}`
      : `https://www.facebook.com/reel/${videoId}`;
  return { videoId, url };
}

/** Tulis komentar pertama (berisi link affiliate) di video */
export async function commentOnVideo(videoId, message) {
  // Komentar kadang baru bisa masuk setelah video benar-benar tayang, jadi coba beberapa kali
  let lastErr;
  for (let i = 0; i < 6; i++) {
    try {
      return await fbRequest(graph(`${videoId}/comments`), { method: "POST", params: { message } });
    } catch (err) {
      lastErr = err;
      await sleep(15_000);
    }
  }
  throw lastErr;
}
