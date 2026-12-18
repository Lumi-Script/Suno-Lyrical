# Suno-Lyrical — Timed Lyrics Music Player

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Lumi-Script/Suno-Lyrical)

A sleek Vite + React + TypeScript music player that scans your local album folders, reads embedded audio metadata (`album artist`, `album`, `title`, `track`, `year`), loads `Cover.png/webp/jpg/jpeg/gif` artwork from each album folder, and plays songs alongside syllable-synced timed lyrics (`songname.json`).

## Features

- **Automatic Folder Scanner (`vite-plugin-music-library`)**
  - Scans `./music` (or any path set via `MUSIC_DIR`) recursively for audio files (`.mp3`, `.flac`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.webm`).
  - Reads embedded metadata using `music-metadata` and sorts/groups albums by **`album artist`** metadata.
  - Detects album artwork named `Cover.png`, `Cover.webp`, `Cover.jpg`, `Cover.jpeg`, or `Cover.gif` in the same folder.
  - Matches each song (`songname.<ext>`) with its timed lyrics file (`songname.json`) in the same folder.
  - Supports HTTP `Range` (`206 Partial Content`) streaming for instant seeking and live file-watching with HMR library updates.
- **Syllable-Accurate Timed Lyrics**
  - Parses both `alignedLyrics` (line & sub-word/syllable timings) and `alignmentData` (section markers like `[Verse 1]`, `[Chorus]`, `[Outro]` and stanza breaks).
  - 60/120fps `requestAnimationFrame` karaoke fill sweep, click-any-line to seek, instrumental interlude indicators, manual-scroll auto-pause, timing offset adjustment (`±0.05s`), and Cinema Focus Mode.
- **Dynamic Ambient Visuals**
  - Extracts an adaptive color palette from each album's `Cover.*` image to drive the ambient mesh backdrop.
- **Cloudflare Workers Ready**
  - Includes [`wrangler.toml`](./wrangler.toml) and a Cloudflare Worker entry point ([`worker/index.ts`](./worker/index.ts)) that serves the built frontend and bundled `./dist/library` assets from Cloudflare's edge with SPA fallback and `/@library/manifest.json` support.

## Folder Structure

Drop your album folders into `./music` (or point `MUSIC_DIR` at an existing directory):

```text
music/
├── Chasing the Sun/
│   ├── Cover.jpg
│   ├── Chasing the Sun.mp3
│   └── Chasing the Sun.json
└── Gemini Flash Flow/
    ├── Cover.jpg
    ├── Gemini Flash Flow.mp3
    └── Gemini Flash Flow.json
```

## Getting Started

```bash
npm install
npm run dev
```

To scan a custom music directory on Windows PowerShell:

```powershell
$env:MUSIC_DIR = "D:\Music\Suno"
npm run dev
```

Or on macOS / Linux:

```bash
MUSIC_DIR="/path/to/music" npm run dev
```

To generate the bundled demo tracks and artwork:

```bash
npm run generate:demo
```

To build a standalone bundle (copies scanned albums & manifest into `dist/library`):

```bash
npm run build
npm run preview
```

## Deploy to Cloudflare Workers

Click the button below to clone and deploy this repository directly to your Cloudflare account:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Lumi-Script/Suno-Lyrical)

### Manual CLI Deployment

1. Install dependencies and authenticate Wrangler:

   ```bash
   npm install
   npx wrangler login
   ```

2. Test locally with Cloudflare Workers runtime:

   ```bash
   npm run cf:dev
   ```

3. Build and deploy to Cloudflare Workers:

   ```bash
   npm run deploy
   ```

`wrangler.toml` automatically runs `npm run build`, bundles `./dist` (including `dist/library/` audio, artwork, lyrics JSON, and `manifest.json`) as Worker Static Assets, and routes `/@library/*` requests through `worker/index.ts`.

> **Note:** Cloudflare Workers Static Assets enforce a 25 MiB per-file size limit. Compressed formats such as `.mp3`, `.m4a`, or `.opus` are recommended when deploying large audio libraries.

## Keyboard Shortcuts

- `Space` — Play / Pause
- `←` / `→` — Seek backward / forward 5s
- `↑` / `↓` — Volume up / down
- `N` / `P` — Next / Previous track
- `M` — Mute / Unmute
- `L` — Toggle Cinema Lyrics Focus Mode
