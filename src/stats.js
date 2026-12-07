// Tarik statistik setiap Reels yang sudah terposting ke kolom-kolom di Sheet.
//   npm run statistik
import { config, requireConfig } from "./config.js";
import { readQueue, updateRow, addColumns } from "./google.js";
import { detectShopeeUploads } from "./shopee-upload.js";

const STAT_COLUMNS = [
  "views",
  "replay",
  "rata_tonton_detik",
  "retensi_%",
  "reaksi",
  "komentar",
  "share",
  "follower_baru",
  "stat_update",
];

const graph = async (path) => {
  const url = `https://graph.facebook.com/${config.fb.version}/${path}${path.includes("?") ? "&" : "?"}access_token=${config.fb.token}`;
  const data = await (await fetch(url)).json();
  if (data.error) {
    const err = new Error(data.error.message);
    err.code = data.error.code;
    throw err;
  }
  return data;
};

const INSIGHT_METRICS = [
  "blue_reels_play_count",
  "fb_reels_replay_count",
  "post_video_avg_time_watched",
  "post_video_followers",
  "post_video_social_actions",
];

// Video yang kamu upload sendiri dari aplikasi Shopee (cara_upload = shopee) belum punya post_url.
// Cari Reels-nya di Page: caption Reels harus diawali kalimat pertama caption di Sheet.
const normCap = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
async function findShopeeReels(header, rows) {
  const need = rows.filter((r) => r.status.toLowerCase() === "terposting" && !videoIdFromUrl(r.post_url) && r.caption);
  if (!need.length) return;
  const used = new Set(rows.map((r) => videoIdFromUrl(r.post_url)).filter(Boolean));
  const reels = (await graph(`${config.fb.pageId}/video_reels?fields=id,description&limit=100`)).data ?? [];
  for (const row of need) {
    const head = normCap(row.caption.split(/\r?\n/)[0]).slice(0, 40);
    const hit = reels.find((v) => !used.has(v.id) && head && normCap(v.description).startsWith(head));
    if (!hit) {
      console.log(`⚠ Baris ${row._rowNumber}: Reels-nya tidak ketemu di Page. Tempel link Reels-nya (facebook.com/reel/...) di kolom post_url.`);
      continue;
    }
    used.add(hit.id);
    row.post_url = `https://www.facebook.com/reel/${hit.id}`;
    await updateRow(header, row._rowNumber, { post_url: row.post_url });
    console.log(`+ Baris ${row._rowNumber}: Reels upload Shopee ditemukan -> ${row.post_url}`);
  }
}

function videoIdFromUrl(url) {
  return url.match(/\/(?:reel|videos)\/(\d+)/)?.[1] ?? null;
}

let insightsMissing = false;

async function collect(videoId) {
  const stat = {};
  const video = await graph(`${videoId}?fields=length,post_id`);
  const lengthSec = Number(video.length) || 0;

  // Reaksi, komentar (selain komentar link dari Halaman sendiri), share
  if (video.post_id) {
    const pid = `${config.fb.pageId}_${video.post_id}`;
    const post = await graph(`${pid}?fields=shares,reactions.summary(true).limit(0)`);
    stat.reaksi = post.reactions?.summary?.total_count ?? 0;
    stat.share = post.shares?.count ?? 0;

    let komentar = 0;
    let next = `${pid}/comments?fields=from&limit=100&filter=stream`;
    for (let page = 0; next && page < 10; page++) {
      const c = await graph(next);
      komentar += (c.data ?? []).filter((x) => x.from?.id !== config.fb.pageId).length;
      next = c.paging?.next ? c.paging.next.replace(/^https:\/\/graph\.facebook\.com\/[^/]+\//, "").replace(/&?access_token=[^&]+/, "") : null;
    }
    stat.komentar = komentar;
  }

  // Insights (butuh izin read_insights)
  if (!insightsMissing) {
    try {
      const ins = await graph(`${videoId}/video_insights?metric=${INSIGHT_METRICS.join(",")}`);
      const val = (name) => ins.data?.find((d) => d.name === name)?.values?.[0]?.value;
      stat.views = val("blue_reels_play_count") ?? "";
      stat.replay = val("fb_reels_replay_count") ?? "";
      const avgMs = Number(val("post_video_avg_time_watched") ?? 0);
      stat.rata_tonton_detik = avgMs ? (avgMs / 1000).toFixed(1) : "";
      stat["retensi_%"] = avgMs && lengthSec ? Math.round((avgMs / 1000 / lengthSec) * 100) : "";
      stat.follower_baru = val("post_video_followers") ?? "";
      const social = val("post_video_social_actions");
      if (social && typeof social === "object" && social.SHARE != null) stat.share = social.SHARE;
    } catch (err) {
      if (err.code === 200) {
        insightsMissing = true;
        console.log("⚠️  Izin read_insights belum ada: views/retensi belum bisa diambil (komentar, reaksi, share tetap diisi).");
      } else throw err;
    }
  }
  return stat;
}

async function main() {
  requireConfig([
    ["SHEET_ID", config.google.sheetId],
    ["FB_PAGE_ID", config.fb.pageId],
    ["FB_PAGE_TOKEN", config.fb.token],
  ]);

  let { header, rows } = await readQueue();
  if (STAT_COLUMNS.some((c) => !header.includes(c))) {
    await addColumns(header, STAT_COLUMNS.filter((c) => !header.includes(c)));
    ({ header, rows } = await readQueue());
  }

  await detectShopeeUploads(header, rows).catch((err) => console.log(`⚠ cek upload Shopee gagal: ${err.message}`));
  await findShopeeReels(header, rows);

  const posted = rows.filter((r) => r.status.toLowerCase() === "terposting" && videoIdFromUrl(r.post_url));
  if (!posted.length) {
    console.log("Belum ada Reels yang terposting.");
    return;
  }

  const stamp = new Date().toLocaleString("id-ID");
  for (const row of posted) {
    const id = videoIdFromUrl(row.post_url);
    try {
      const stat = await collect(id);
      await updateRow(header, row._rowNumber, { ...stat, stat_update: stamp });
      console.log(
        `Baris ${row._rowNumber} (${row.produk}): views ${stat.views ?? "-"}, retensi ${stat["retensi_%"] || "-"}%, ` +
          `reaksi ${stat.reaksi ?? "-"}, komentar ${stat.komentar ?? "-"}, share ${stat.share ?? "-"}`,
      );
    } catch (err) {
      console.log(`✖ Baris ${row._rowNumber}: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
