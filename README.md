# PLST — YouTube Playlist Downloader

A clean, one-click local web app to download entire YouTube playlists as MP4 or MP3.

---

## Prerequisites

### 1. Install yt-dlp
```bash
pip install yt-dlp          # Universal (Python)
brew install yt-dlp         # macOS
winget install yt-dlp       # Windows
sudo apt install yt-dlp     # Ubuntu/Debian
```

### 2. Install ffmpeg (required for video merging)
```bash
brew install ffmpeg          # macOS
sudo apt install ffmpeg      # Ubuntu/Debian
```
For Windows: download from https://ffmpeg.org/download.html and add to PATH.

### 3. Install Node.js (v16+)
https://nodejs.org

---

## Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start

# 3. Open in browser
http://localhost:3131
```

---

## Usage

1. Paste any YouTube playlist or channel URL
2. Click **Inspect Playlist** — see video count, title, uploader
3. Choose **MP4** (video) or **MP3** (audio only)
4. Select quality (Best / 1080p / 720p / 480p)
5. Optionally set a custom output folder
6. Click **Download Entire Playlist** — real-time progress streams in

Files are saved to `~/Downloads/YT-Playlists/<Playlist Name>/` by default.

---

## Notes

- Downloads run in the background even if you close the browser tab
- The app respects YouTube's rate limits — avoid running multiple downloads simultaneously
- Some videos may be skipped if they are private, age-restricted, or region-blocked
- ffmpeg must be installed for formats that require merging (1080p+)
