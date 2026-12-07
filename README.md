<div align="center">

<img src="docs/assets/logo.svg" alt="Shopee Affiliate Reels Pipeline logo" width="120" height="120">

# Shopee Affiliate Reels Pipeline

**Turn a Google Drive folder of product videos into a daily Reels upload plan: schedule, product data, captions and affiliate links in one Google Sheet, with uploads detected on the Facebook Page and stats pulled back automatically.**

[Features](#features) · [How it works](#how-it-works) · [Commands](#commands) · [Quick start](#quick-start) · [Panduan (ID)](docs/PANDUAN.md)

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-5FA04E?logo=nodedotjs&logoColor=white)
![Google Sheets](https://img.shields.io/badge/Google-Sheets%20%2B%20Drive%20API-34A853?logo=googlesheets&logoColor=white)
![Facebook](https://img.shields.io/badge/Facebook-Graph%20API-0866FF?logo=facebook&logoColor=white)
![Whisper](https://img.shields.io/badge/Whisper-local%20transcription-FFD21E?logo=huggingface&logoColor=black)

![GitHub Actions](https://img.shields.io/badge/runs%20on-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)
![Status](https://img.shields.io/badge/status-in%20daily%20use-brightgreen)
![License](https://img.shields.io/badge/license-MIT-yellow)

</div>

---

A workflow-automation pipeline for a Shopee affiliate creator who posts short product reviews as **Facebook Reels**. The creator uploads each video from the **Shopee app**, because only that path attaches a native, clickable product tag. Everything around that one manual step is automated: intake from Google Drive, scheduling, transcription, product and link validation, detecting the published Reel, file housekeeping and performance stats.

Built for a real Indonesian creator who publishes 5 videos a day. It replaced a manual routine (find the video → write a caption → find the link → upload → note it down) with a queue in Google Sheets that can be worked from a phone.

> 🇮🇩 Full setup guide in Bahasa Indonesia: [`docs/PANDUAN.md`](docs/PANDUAN.md)
>
> Companion repo: **[fb-reels-publisher](https://github.com/khanigaraa/fb-reels-publisher)** publishes Reels directly through the Graph API (no Shopee app), for rows marked `cara_upload = otomatis`.

---

## Features

- **Drive → Sheet intake.** Scans daily folders (`7 Des`, `8 Des`, ...) and adds every new video to the queue with its duration. Idempotent: a video is never added twice.
- **Slot scheduler.** Unposted videos fill fixed daily slots (default 5/day: `07:00, 12:00, 16:30, 19:30, 21:30` WIB, at least 2 h apart so a new Page is not flagged as spam). The same product is never scheduled twice in one day or back to back. Slots that were missed roll forward on the next `npm run sync`, and the Sheet is re-sorted by schedule.
- **Upload detection.** The Shopee app forwards the video to the Facebook Page but drops the caption; the Reel description is only a Shopee short link. The pipeline resolves that link to a Shopee item ID, matches it to the product catalog and marks the row posted with the Reel URL. Runs every 15 minutes.
- **Product catalog with validation.** One affiliate link per product in a **Produk** tab, shared by every video of that product. `npm run katalog` follows each short link to its item ID (dead links and duplicate IDs are flagged) and checks the brand against a **Brand** tab with aliases and fuzzy matching (Levenshtein) to catch transcription misspellings.
- **Local speech-to-text.** Whisper runs on-device via Transformers.js + ffmpeg (no Python, no paid API) and writes a timestamped transcript used to identify the product and write the caption in the creator's own words.
- **Drive housekeeping.** After every sync, videos are renamed to their product name (`Parfum BSP For Him 5.mov`, numbers stay stable when rows move), moved to the folder of their slot date, and posted videos are filed under `Sudah Diupload/<date>`. Videos not in the Sheet are never touched.
- **Phone-friendly Sheet.** Status and upload-mode dropdowns, row colours (posted, due today, incomplete, paused), compact rows, frozen date/status columns and a collapsed stats group.
- **Performance tracking.** Plays, replays, average watch time, retention %, reactions, comments, shares and new followers per Reel, written back to the Sheet twice a day.
- **Runs in the cloud.** A GitHub Actions workflow runs upload detection every 15 minutes, stats twice a day and the daily sync, so no PC has to stay on. Credentials come from encrypted repository secrets, the runner is pinned to WIB (`TZ=Asia/Jakarta`) and runs are serialised so two jobs never write the Sheet at once. Any job can also be started by hand from the Actions tab. Windows Task Scheduler is supported as a local alternative.

## How it works

```mermaid
flowchart LR
    A[Google Drive<br/>daily video folders] -->|npm run sync| B[(Google Sheet<br/>queue + catalog)]
    A -->|npm run transkrip<br/>Whisper, local| B
    B -->|npm run katalog<br/>validate links & brands| B
    B -->|due row: video + caption| S[Creator uploads<br/>from Shopee app]
    S --> D[Facebook Page<br/>Reels]
    D -->|npm run cek-upload<br/>every 15 min, link → item ID| B
    D -->|npm run statistik<br/>2x per day| B
    B -->|npm run sync<br/>rename & move| A
```

## Tech stack

| Area | Tools |
|---|---|
| Runtime | Node.js (ES modules), no build step |
| Google | Drive API v3, Sheets API v4 (service account) |
| Meta | Facebook Graph API: Page Reels listing, video insights |
| AI | Whisper (`onnx-community/whisper-small`) via `@huggingface/transformers` |
| Media | `ffmpeg-static` for audio extraction |
| Scheduling | GitHub Actions (cron + manual dispatch); Windows Task Scheduler as a local alternative |

## Google Sheet columns

| Column | Filled by | Purpose |
|---|---|---|
| `jadwal` | sync | Upload slot `YYYY-MM-DD HH:mm` |
| `status` | katalog / cek-upload | `belum lengkap` (what is missing is shown in `cek_link`) → `siap` → `terposting`; `jeda` = manual pause |
| `produk`, `keunggulan` | you / Claude | Product name and highlights. Several products in one video: `A + B` |
| `caption` | you / Claude | What the creator pastes in the Shopee app: max 150 characters including hashtags |
| `video` | sync | Google Drive link |
| `cara_upload` | sync | `shopee` (default) or `otomatis` (handled by fb-reels-publisher) |
| `post_url` | cek-upload | Link of the detected Reel |
| `brand` | katalog | Copied from the product catalog |
| `link_affiliate` | you (optional) | Per-video override. Empty = taken from the **Produk** tab |
| `cek_link` | katalog | Which link is used, or what is still missing (✅ / ⚠ / ❌ / ⏳) |
| `catatan` | sync / cek-upload | Source folder, duration, detection time |
| `views` … `stat_update` | statistik | Performance metrics |
| `transkrip` | transkrip | Timestamped transcript |

## Commands

```bash
npm run cek          # check Google and Facebook connections
npm run token        # exchange a long-lived user token for a Page token and save it to .env
npm run sync         # add new Drive videos, schedule into daily slots, sort the Sheet, tidy Drive
npm run transkrip    # transcribe video audio with local Whisper
npm run katalog      # register products, validate links and brands, set row status
npm run cek-upload   # detect Reels uploaded from the Shopee app and mark rows posted
npm run statistik    # pull Reels insights into the Sheet
npm run rapikan      # dropdowns, row colours, column widths (-- --urutkan sorts rows, -- --susun-kolom reorders columns)
npm run bantuan      # print the daily workflow and all commands (Indonesian)
node scripts/rapikan-drive.mjs   # preview the Drive rename/move plan (--jalankan to apply)
```

## Running on GitHub Actions

[`.github/workflows/otomatis.yml`](.github/workflows/otomatis.yml) runs the recurring jobs without a PC:

| Job | When (WIB) |
|---|---|
| `cek-upload` | every 15 minutes |
| `statistik` | 12:00 and 23:30 |
| `sync` | 05:30 |
| any of the above, or `katalog` | on demand: Actions → *Tugas otomatis* → Run workflow |

Add these repository secrets (Settings → Secrets and variables → Actions): `FB_PAGE_ID`, `FB_PAGE_TOKEN`, `SHEET_ID`, `DRIVE_FOLDER_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` (the whole service-account key file). Transcription stays local because it needs the Whisper model and ffmpeg.

To run the same jobs on a Windows PC instead (detection every 15 minutes, statistics at 12:00 and 23:30):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1
```

## Quick start

1. `npm install`
2. Copy `.env.example` to `.env`.
3. Create a Google Cloud service account with the Drive and Sheets APIs enabled. Save its key to `credentials/google-service-account.json` and share your Sheet and video folder with it as **Editor** (so it can rename, move and trash files; a service account cannot upload new files to a personal Drive because it has no storage quota).
4. Create a Meta app with the *Manage everything on your Page* use case. Generate a token with `pages_show_list`, `pages_read_engagement` and `read_insights`, extend it, then run `npm run token`.
5. `npm run cek`, then `npm run sync`, then `npm run katalog`.

Detailed, screenshot-level steps (in Indonesian) are in [`docs/PANDUAN.md`](docs/PANDUAN.md).

## Project structure

```
src/
  sync.js           Drive → Sheet intake + slot scheduler + sort
  shopee-upload.js  detects Reels uploaded from the Shopee app (short link → item ID)
  cek-upload.js     CLI for the detector above
  catalog.js        product catalog + link/brand validation
  validate.js       Shopee short-link resolver, brand fuzzy matching
  products.js       multi-product rows, catalog lookup
  transcribe.js     local Whisper transcription
  drive-tidy.js     rename + move videos in Drive to match the Sheet
  rapikan.js        Sheet formatting (dropdowns, colours, column order, sort)
  stats.js          Reels insights → Sheet
  status.js         status values and readiness rules
  google.js         Drive + Sheets helpers
  facebook.js       small Graph API client
  token.js          Page token helper
  check.js          connection checks
  bantuan.js        built-in help (Indonesian)
  config.js         .env loader
.github/workflows/
  otomatis.yml        cloud schedule: detection, stats, sync
scripts/
  install-tasks.ps1   registers Windows scheduled tasks (local alternative)
  rapikan-drive.mjs   preview/apply the Drive tidy-up
  sheet-tool.mjs      read/summarise/write queue rows as JSON
run-hidden.vbs        launches Node without a console window
template-sheet.csv    Sheet header template
```

## Design decisions

- **Human in the loop where the platform requires it.** Only the Shopee app can attach a native product tag to a Reel, and the Graph API cannot. The tool automates everything around that one step instead of working around it.
- **Sheet as the control panel.** A non-technical user can review, edit and reschedule everything from a phone without touching code.
- **Official APIs only.** Detection and stats read the creator's own Facebook Page through the Graph API. No scraping, no browser automation on personal accounts.
- **Paced, not burst.** Fixed slots at least 2 hours apart, because a burst of uploads from a new Page sharply reduced reach.
- **Local transcription** keeps creator audio private and costs nothing per minute.
- **Idempotent, restart-safe jobs.** Every command can be re-run; missed slots roll forward instead of piling up. That is also what makes the cloud move safe: a delayed or repeated cron run does no harm.

## Notes

- Only post content you own. Follow Meta's Platform Terms and the Shopee Affiliate Program rules.
- Secrets live only in `.env` and `credentials/`, both of which are git-ignored.

## License

[MIT](LICENSE)
