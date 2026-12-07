<div align="center">

<img src="docs/assets/logo.svg" alt="FB Reels Affiliate Autoposter logo" width="120" height="120">

# FB Reels Affiliate Autoposter

**Turn a Google Drive folder of product videos into a scheduled Facebook Reels queue with Shopee affiliate links, captions and stats, all managed from one Google Sheet.**

[Features](#features) · [How it works](#how-it-works) · [Commands](#commands) · [Quick start](#quick-start) · [Panduan (ID)](docs/PANDUAN.md)

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-5FA04E?logo=nodedotjs&logoColor=white)
![Google Sheets](https://img.shields.io/badge/Google-Sheets%20%2B%20Drive%20API-34A853?logo=googlesheets&logoColor=white)
![Facebook](https://img.shields.io/badge/Facebook-Graph%20API%20Reels-0866FF?logo=facebook&logoColor=white)
![Whisper](https://img.shields.io/badge/Whisper-local%20transcription-FFD21E?logo=huggingface&logoColor=black)
![Claude](https://img.shields.io/badge/Claude-captions%20%28optional%29-D97757?logo=claude&logoColor=white)

![Scheduler](https://img.shields.io/badge/scheduler-Windows%20Task%20Scheduler-0078D4)
![Status](https://img.shields.io/badge/status-in%20daily%20use-brightgreen)
![License](https://img.shields.io/badge/license-MIT-yellow)

</div>

---

Automated pipeline that turns a Google Drive folder of short product-review videos into a scheduled **Facebook Reels** queue with product data, captions and **Shopee affiliate links**, then pulls the performance stats back into Google Sheets. Videos are either published by the tool through the Graph API, or uploaded by hand from the Shopee app (native product tag) and detected on the Page automatically.

Built for a real Indonesian affiliate creator who publishes 7–15 videos a day. It replaced a fully manual workflow (download → write caption → upload → paste link) with a queue in Google Sheets.

> 🇮🇩 Full setup guide in Bahasa Indonesia: [`docs/PANDUAN.md`](docs/PANDUAN.md)

---

## Features

- **Drive → Sheet sync.** Scans daily folders (`1 Des`, `2 Des`, ...) and adds every new video to a Google Sheet queue. The sync is idempotent, so it never adds the same video twice.
- **Slot scheduler.** Unposted videos queue into fixed daily slots (default 5/day: `07:00, 12:00, 16:30, 19:30, 21:30` WIB, at least 2 h apart so a new Page is not flagged as spam). Missed slots roll forward, and the same product is never scheduled twice in a row or twice in one day.
- **Two publishing modes per video (`cara_upload`).** `otomatis`: Reels published through the official Graph API (resumable upload → publish → wait for processing). `shopee` (default): the creator uploads from the Shopee app, and the tool finds the new Reel on the Page (by caption prefix, or by resolving the Shopee link in its description to the catalog item ID) and marks the row posted.
- **Drive housekeeping.** After every sync, videos are renamed to their product name (`Parfum BSP For Him 5.mov`), moved to the date folder of their current slot, and posted videos are filed under `Sudah Diupload/<date>`. Videos not in the Sheet are never touched. Existing file numbers are kept, so names stay stable when rows move. The Sheet itself is re-sorted by schedule after every sync.
- **Phone-friendly Sheet.** Status/upload-mode dropdowns, row colours per status (posted, due today, incomplete, paused, failed), compact rows, frozen date/status columns and a collapsible stats group.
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
    B -->|due rows, cara_upload = shopee| S[Creator uploads<br/>from Shopee app]
    S --> D
    D -->|npm run cek-upload<br/>every 15 min| B
    B -->|due rows, cara_upload = otomatis| C[Poster<br/>every 15 min]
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
| `produk`, `keunggulan` | you / AI | Product name and highlights. Several products in one video: `A + B` (one link line per product in the first comment) |
| `brand` | katalog | Brand, copied from the product catalog |
| `cek_link` | katalog | Which link will be used at post time (catalog / row override / missing / broken) |
| `link_affiliate` | catalog / you | Optional per-video override. Empty = taken from the **Produk** catalog tab; filled with the link actually used after posting |
| `caption` | you / Claude | Caption + hashtags |
| `jadwal` | sync | Scheduled time `YYYY-MM-DD HH:mm` |
| `cara_upload` | you / sync | `shopee` (default: uploaded by hand from the Shopee app with a native product tag; `cek-upload` finds the Reel on the Page by caption or product link and marks the row posted) or `otomatis` (posted by this tool via the Graph API) |
| `status` | poster / katalog | `belum lengkap` (what is missing is shown in `cek_link`) ⇄ `siap` → `proses` → `terposting` / `gagal`; `jeda` = manual pause |
| `post_url`, `catatan` | poster | Reel link, notes and errors |
| `transkrip` | transkrip | Timestamped transcript |
| `views` … `stat_update` | statistik | Performance metrics |

A second tab, **Produk**, is the product catalog (`produk`, `brand`, `link_affiliate`, `link_shopee`, `catatan`). Each affiliate link is entered once per product and resolved at post time by product name, so changing a link is a one-cell edit. `npm run katalog` also validates every product: it resolves the short link to a Shopee item ID (dead links block posting, duplicate IDs are flagged), and checks the brand against a **Brand** tab with aliases and fuzzy matching (Levenshtein) to catch transcription misspellings. Shop names count as brand evidence only for official/mall stores, since resellers use their own names.

## Commands

```bash
npm run cek          # check Google, Facebook and Claude connections
npm run token        # exchange a long-lived user token for a Page token and save it to .env
npm run sync         # add new Drive videos, reschedule into daily slots, sort the Sheet, tidy Drive
npm run katalog      # register products in the Produk tab, fill brands, list missing affiliate links
npm run bantuan      # print the daily workflow and all commands (Indonesian)
npm run transkrip    # transcribe video audio with local Whisper
npm run dry-run      # download + caption without posting
npm start            # post due videos (max MAX_POST_PER_RUN per run)
npm run statistik    # pull Reels insights into the Sheet
npm run cek-upload   # mark rows whose video was uploaded from the Shopee app
npm run rapikan      # dropdowns, row colours, column widths (add -- --susun-kolom to reorder columns)
node scripts/rapikan-drive.mjs   # preview the Drive rename/move plan (--jalankan to apply)
```

Install the scheduled tasks (posting every 15 minutes, Shopee-upload detection every 15 minutes, statistics at 12:00 and 23:30; a poster task you disabled stays disabled):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1
```

## Quick start

1. `npm install`
2. Copy `.env.example` to `.env`.
3. Create a Google Cloud service account with the Drive and Sheets APIs enabled. Save its key to `credentials/google-service-account.json` and share your Sheet (Editor) and video folder (Editor, so the tool can rename, move and trash files; note that a service account cannot upload new files to a personal Drive because it has no storage quota) with it.
4. Create a Meta app with the *Manage everything on your Page* use case. Generate a token with `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement` and `read_insights`, extend it, then run `npm run token`.
5. `npm run cek`, then `npm run sync`, then `npm run dry-run`.

Detailed, screenshot-level steps (in Indonesian) are in [`docs/PANDUAN.md`](docs/PANDUAN.md).

## Project structure

```
src/
  index.js        poster: picks due rows, uploads Reels, comments the link
  sync.js         Drive → Sheet sync + slot scheduler
  shopee-upload.js  detects Reels uploaded from the Shopee app
  cek-upload.js   CLI for the detector above
  drive-tidy.js   rename + move videos in Drive to match the Sheet
  rapikan.js      Sheet formatting (dropdowns, colours, column order)
  catalog.js      product catalog + link/brand validation
  status.js       status values and readiness rules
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
  rapikan-drive.mjs   preview/apply the Drive tidy-up
  sheet-tool.mjs      read/summarise/write queue rows as JSON
run-hidden.vbs        launches Node without a console window
template-sheet.csv    Sheet header template
```

## Design decisions

- **Sheet as the control panel.** Non-technical users can review, edit and reschedule everything without touching code.
- **Official APIs only.** Posting goes to a Facebook *Page* through the Graph API. There is no browser automation on personal profiles, which would risk the account.
- **Local transcription** keeps creator audio private and costs nothing per minute.
- **Idempotent, restart-safe jobs.** Every command can be re-run. Missed slots roll forward to the next free slot instead of being posted in a burst, because a burst of uploads from a new Page sharply reduced reach.
- **Human-in-the-loop upload.** Uploading from the Shopee app attaches a native product tag, which the Graph API cannot do; the tool handles everything around that one manual step.

## Notes

- Only post content you own. Follow Meta's Platform Terms and the Shopee Affiliate Program rules.
- Secrets live only in `.env` and `credentials/`, both of which are git-ignored.

## License

[MIT](LICENSE)
