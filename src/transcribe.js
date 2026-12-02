// Ubah suara video menjadi teks (Whisper, berjalan di laptop sendiri) lalu simpan ke kolom "transkrip".
//   npm run transkrip                 -> semua baris yang transkripnya masih kosong
//   npm run transkrip -- --baris=3-9  -> hanya baris tertentu
//   npm run transkrip -- --ulang      -> timpa transkrip yang sudah ada
import fs from "node:fs";
import { spawn } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { pipeline, env } from "@huggingface/transformers";
import { config, requireConfig } from "./config.js";
import { readQueue, updateRow, addColumns, downloadVideo } from "./google.js";

const MODEL = process.env.WHISPER_MODEL || "onnx-community/whisper-small";
env.cacheDir = "./models";

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const OVERWRITE = process.argv.includes("--ulang");

function parseRange(spec) {
  if (!spec) return null;
  const set = new Set();
  for (const part of spec.split(",")) {
    const [a, b] = part.split("-").map(Number);
    for (let i = a; i <= (b || a); i++) set.add(i);
  }
  return set;
}

/** Ambil audio mono 16 kHz sebagai Float32Array */
function extractAudio(file) {
  return new Promise((resolve, reject) => {
    const ff = spawn(ffmpegPath, ["-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks = [];
    let errText = "";
    ff.stdout.on("data", (c) => chunks.push(c));
    ff.stderr.on("data", (c) => (errText += c));
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg gagal: ${errText.slice(-300)}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4)));
    });
  });
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Satu baris per potongan kalimat, diawali detik ke berapa: "[0:05] teks..." */
function formatTranscript(out) {
  let chunks = out.chunks?.filter((c) => c.text?.trim()) ?? [];
  if (!chunks.length) return (out.text ?? "").replace(/\s+/g, " ").trim();

  // Buang potongan panjang yang hanya mengulang kalimat di sekitarnya (sering terjadi di sambungan audio)
  const words = (t) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  chunks = chunks.filter((c, i) => {
    const w = words(c.text);
    if (w.length < 10) return true;
    const around = new Set(chunks.slice(Math.max(0, i - 4), i).concat(chunks.slice(i + 1, i + 5)).flatMap((x) => words(x.text)));
    const repeated = w.filter((x) => around.has(x)).length / w.length;
    return repeated < 0.7;
  });
  return chunks.map((c) => `[${mmss(c.timestamp?.[0] ?? 0)}] ${c.text.replace(/\s+/g, " ").trim()}`).join("\n");
}

async function main() {
  requireConfig([["SHEET_ID", config.google.sheetId]]);
  const only = parseRange(arg("baris"));

  let { header, rows } = await readQueue();
  if (!header.includes("transkrip")) {
    await addColumns(header, ["transkrip"]);
    ({ header, rows } = await readQueue());
  }

  const targets = rows.filter(
    (r) => r.video && (only ? only.has(r._rowNumber) : true) && (OVERWRITE || only || !r.transkrip),
  );
  if (!targets.length) {
    console.log("Tidak ada video yang perlu ditranskrip.");
    return;
  }

  console.log(`Memuat model ${MODEL} (pertama kali akan mengunduh model)...`);
  const t0 = Date.now();
  const asr = await pipeline("automatic-speech-recognition", MODEL, { dtype: "q8" });
  console.log(`Model siap (${((Date.now() - t0) / 1000).toFixed(0)} detik). ${targets.length} video akan diproses.\n`);

  for (const row of targets) {
    const label = `Baris ${row._rowNumber}`;
    let video;
    try {
      const start = Date.now();
      video = await downloadVideo(row.video);
      const audio = await extractAudio(video.path);
      const out = await asr(audio, {
        language: "indonesian",
        task: "transcribe",
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });
      const text = formatTranscript(Array.isArray(out) ? out[0] : out);
      await updateRow(header, row._rowNumber, { transkrip: text });
      console.log(`✅ ${label} (${(audio.length / 16000).toFixed(0)} dtk audio, ${((Date.now() - start) / 1000).toFixed(0)} dtk proses)`);
      console.log(text.split("\n").slice(0, 3).map((l) => `   ${l}`).join("\n") + "\n   ...\n");
    } catch (err) {
      console.log(`✖ ${label}: ${err.message}\n`);
    } finally {
      if (video) fs.rmSync(video.path, { force: true });
    }
  }
}

main().catch((err) => {
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
});
