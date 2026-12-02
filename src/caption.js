import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";

const SYSTEM_PROMPT = `Kamu adalah copywriter konten affiliate Shopee untuk Reels Facebook di Indonesia.
Tulis caption dalam bahasa Indonesia santai (gaya ngobrol, bukan iklan kaku) dengan struktur:

1. Hook di baris pertama: maksimal 12 kata, memancing rasa penasaran atau menyentuh masalah sehari-hari. Ini baris terpenting karena hanya baris ini yang terlihat sebelum "Lihat selengkapnya".
2. 2-3 kalimat pendek tentang manfaat nyata produk (bukan sekadar spesifikasi).
3. Ajakan bertindak: arahkan ke link di komentar pertama, misalnya "Link-nya aku taruh di komentar ya 👇".
4. Satu pertanyaan ringan yang memancing orang berkomentar.
5. Baris terakhir: 5-8 tagar. Campur tagar umum (#racunshopee #shopeefinds #rekomendasishopee), tagar kategori produk, dan tagar spesifik produk. Sertakan #ShopeeAffiliate.

Aturan:
- JANGAN menaruh link atau URL apa pun di caption.
- Jangan membuat klaim yang tidak disebutkan di info produk (misalnya harga, diskon, atau hasil medis).
- Emoji secukupnya (3-6), jangan berlebihan.
- Panjang total maksimal sekitar 600 karakter.
- Balas HANYA dengan teks caption, tanpa pembuka atau penjelasan.`;

let client;

/** Buat caption + tagar untuk satu produk */
export async function generateCaption({ produk, brand, keunggulan }) {
  client ??= new Anthropic();

  const userText = [
    `Nama produk: ${produk}`,
    ...(brand ? [`Brand: ${brand}`] : []),
    keunggulan ? `Info/keunggulan produk: ${keunggulan}` : "Info/keunggulan produk: (tidak ada, tulis secara umum dan aman)",
  ].join("\n");

  const response = await client.beta.messages.create({
    model: config.claude.model,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userText }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error(`Claude menolak membuat caption: ${response.stop_details?.explanation ?? "tanpa keterangan"}`);
  }

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  if (!text) throw new Error("Caption kosong dari Claude");
  return text;
}
