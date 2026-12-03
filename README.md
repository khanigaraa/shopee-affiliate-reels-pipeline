# FB Reels Affiliate Autoposter

Automated pipeline that turns a Google Drive folder of short product-review videos into scheduled **Facebook Reels** with an AI-written caption and a **Shopee affiliate link** in the first comment, then pulls the performance stats back into Google Sheets.

Built for a real Indonesian affiliate creator who publishes 7–15 videos a day. It replaced a fully manual workflow (download → write caption → upload → paste link) with a queue in Google Sheets.

> 🇮🇩 Full setup guide in Bahasa Indonesia: [`docs/PANDUAN.md`](docs/PANDUAN.md)

---

## Features

- **Drive → Sheet sync.** Scans daily folders (`1 Des`, `2 Des`, ...) and adds every new video to a Google Sheet queue. The sync is idempotent, so it never adds the same video twice.
- **Peak-hour scheduler.** All videos of a day are spread evenly inside configurable peak windows (default `06:00–08:30, 11:00–13:30, 18:00–22:30` WIB). Slots that have already passed today are skipped.
- **Reels publishing** through the official Facebook Graph API (resumable upload → publish → wait for processing).
- **Affiliate link as the first comment**, not in the caption, to avoid the reach penalty on posts with outbound links.
- **Local speech-to-text.** Whisper runs on-device via Transformers.js + ffmpeg, with no Python and no paid API. It writes a timestamped transcript (`[0:03] ...`) used to identify products and write captions in the creator's own words.
- **AI captions (optional).** Claude writes a hook-first caption with a CTA and hashtags from the product notes.
- **Performance tracking.** Views, replays, average watch time, retention %, reactions, comments and shares are written back to the Sheet twice a day.
- **Safe automation.** A status lock (`proses` → `terposting` / `gagal`) prevents double posting. Failures are logged to the Sheet and to daily log files.
- **Runs unattended** on Windows Task Scheduler through a hidden launcher (no console pop-ups).

## How it works

```mermaid
flowchart LR
    A[Google Drive<br/>daily video folders] -->|npm run sync| B[(Google Sheet<br/>queue)]
    A -->|npm run transkrip<br/>Whisper, local| B
    B -->|due + complete rows| C[Poster<br/>every 15 min]
    C -->|download| A
    C -->|caption<br/>Claude, optional| C
    C -->|Graph API<br/>video_reels| D[Facebook Page<br/>Reels]
    C -->|first comment| E[Shopee affiliate link]
    D -->|npm run statistik<br/>2x per day| B
```

## Tech stack

| Area | Tools |
|---|---|
| Runtime | Node.js (ES modules), no build step |
| Google | Drive API v3, Sheets API v4 (service account) |
| Meta | Facebook Graph API: Reels publishing, comments, video insights |
| AI | Whisper (`onnx-community/whisper-small`) via `@huggingface/transformers`, Claude via `@anthropic-ai/sdk` |
| Media | `ffmpeg-static` for audio extraction |
| Scheduling | Windows Task Scheduler + VBScript hidden launcher |

## Google Sheet columns

| Column | Filled by | Purpose |
|---|---|---|
| `video` | sync | Google Drive link |
| `produk`, `keunggulan` | you / AI | Product name and highlights |
| `brand` | katalog | Brand, copied from the product catalog |
| `cek_link` | katalog | Which link will be used at post time (catalog / row override / missing / broken) |
| `link_affiliate` | catalog / you | Optional per-video override. Empty = taken from the **Produk** catalog tab; filled with the link actually used after posting |
| `caption` | you / Claude | Caption + hashtags |
| `jadwal` | sync | Scheduled time `YYYY-MM-DD HH:mm` |
| `status` | poster / katalog | `belum lengkap (…what is missing)` ⇄ `siap` → `proses` → `terposting` / `gagal`; `jeda` = manual pause |
| `post_url`, `catatan` | poster | Reel link, notes and errors |
| `transkrip` | transkrip | Timestamped transcript |
| `views` … `stat_update` | statistik | Performance metrics |

A second tab, **Produk**, is the product catalog (`produk`, `brand`, `link_affiliate`, `link_shopee`, `catatan`). Each affiliate link is entered once per product and resolved at post time by product name, so changing a link is a one-cell edit. `npm run katalog` also validates every product: it resolves the short link to a Shopee item ID (dead links block posting, duplicate IDs are flagged), and checks the brand against a **Brand** tab with aliases and fuzzy matching (Levenshtein) to catch transcription misspellings. Shop names count as brand evidence only for official/mall stores, since resellers use their own names.

## Commands

```bash
npm run cek          # check Google, Facebook and Claude connections
npm run token        # exchange a long-lived user token for a Page token and save it to .env
npm run sync         # add new Drive videos to the Sheet and schedule them
npm run katalog      # register products in the Produk tab, fill brands, list missing affiliate links
npm run bantuan      # print the daily workflow and all commands (Indonesian)
npm run transkrip    # transcribe video audio with local Whisper
npm run dry-run      # download + caption without posting
npm start            # post due videos (max MAX_POST_PER_RUN per run)
npm run statistik    # pull Reels insights into the Sheet
```

Install the scheduled tasks (posting every 15 minutes, statistics at 12:00 and 23:30):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1
```

## Quick start

1. `npm install`
2. Copy `.env.example` to `.env`.
3. Create a Google Cloud service account with the Drive and Sheets APIs enabled. Save its key to `credentials/google-service-account.json` and share your Sheet (Editor) and video folder (Viewer) with it.
4. Create a Meta app with the *Manage everything on your Page* use case. Generate a token with `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement` and `read_insights`, extend it, then run `npm run token`.
5. `npm run cek`, then `npm run sync`, then `npm run dry-run`.

Detailed, screenshot-level steps (in Indonesian) are in [`docs/PANDUAN.md`](docs/PANDUAN.md).

## Project structure

```
src/
  index.js        poster: picks due rows, uploads Reels, comments the link
  sync.js         Drive → Sheet sync + peak-hour scheduler
  transcribe.js   local Whisper transcription
  caption.js      Claude caption generator
  facebook.js     Graph API client (Reels upload, comments)
  google.js       Drive + Sheets helpers
  stats.js        Reels insights → Sheet
  token.js        Page token helper
  check.js        connection checks
  config.js       .env loader
scripts/
  install-tasks.ps1   registers Windows scheduled tasks
run-hidden.vbs        launches Node without a console window
template-sheet.csv    Sheet header template
```

## Design decisions

- **Sheet as the control panel.** Non-technical users can review, edit and reschedule everything without touching code.
- **Official APIs only.** Posting goes to a Facebook *Page* through the Graph API. There is no browser automation on personal profiles, which would risk the account.
- **Local transcription** keeps creator audio private and costs nothing per minute.
- **Idempotent, restart-safe jobs.** Every command can be re-run, and missed slots are picked up when the PC wakes up.

## Notes

- Only post content you own. Follow Meta's Platform Terms and the Shopee Affiliate Program rules.
- Secrets live only in `.env` and `credentials/`, both of which are git-ignored.

## License

[MIT](LICENSE)
