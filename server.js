const express = require("express");
const { execSync, spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const app = express();
const PORT = 3131;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ── Helpers ──────────────────────────────────────────────────────────────────
function ytdlpPath() {
  try { execSync("yt-dlp --version", { stdio: "ignore" }); return "yt-dlp"; } catch {}
  try { execSync("python -m yt_dlp --version", { stdio: "ignore" }); return "python -m yt_dlp"; } catch {}
  try { execSync("python3 -m yt_dlp --version", { stdio: "ignore" }); return "python3 -m yt_dlp"; } catch {}
  return null;
}

function resolveOutputDir(custom) {
  if (custom && custom.trim()) return custom.trim();
  return path.join(os.homedir(), "Downloads", "YT-Playlists");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// ── Routes ───────────────────────────────────────────────────────────────────

// Health / yt-dlp check
app.get("/api/check", (req, res) => {
  const bin = ytdlpPath();
  if (!bin) {
    return res.json({ ok: false, message: "yt-dlp not found. Install it: https://github.com/yt-dlp/yt-dlp#installation" });
  }
  let version = "";
  try { version = execSync(`${bin} --version`).toString().trim(); } catch {}
  res.json({ ok: true, version });
});

// Fetch playlist metadata
app.get("/api/playlist", (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: "URL required" });

  const bin = ytdlpPath();
  if (!bin) return res.status(500).json({ error: "yt-dlp not installed" });

  try {
    const raw = execSync(
      `${bin} --flat-playlist --dump-single-json --no-warnings "${url}"`,
      { timeout: 30000, maxBuffer: 10 * 1024 * 1024 }
    ).toString();

    const data = JSON.parse(raw);

    const playlist = {
      title: data.title || "Untitled Playlist",
      uploader: data.uploader || data.channel || "Unknown",
      count: data.entries ? data.entries.length : 0,
      thumbnail: data.thumbnails ? data.thumbnails[data.thumbnails.length - 1]?.url : null,
      entries: (data.entries || []).map((e) => ({
        id: e.id,
        title: e.title || e.id,
        duration: e.duration,
        url: e.url || `https://www.youtube.com/watch?v=${e.id}`,
      })),
    };

    res.json(playlist);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch playlist. Check the URL and try again.", detail: err.message });
  }
});

// Download playlist — SSE stream for real-time progress
app.get("/api/download", (req, res) => {
  const { url, format = "mp4", quality = "best", outputDir } = req.query;
  if (!url) return res.status(400).json({ error: "URL required" });

  const bin = ytdlpPath();
  if (!bin) return res.status(500).json({ error: "yt-dlp not installed" });

  const outDir = resolveOutputDir(outputDir);
  ensureDir(outDir);

  // SSE headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  const send = (type, data) => {
    res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);
  };

  send("start", { outputDir: outDir });

  // Build yt-dlp args
  const args = [];

  if (format === "mp3") {
    args.push("-x", "--audio-format", "mp3", "--audio-quality", "0");
  } else {
    // Video format selection
    const fmtMap = {
      best: "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
      "1080p": "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]",
      "720p": "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720]",
      "480p": "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480]",
    };
    args.push("-f", fmtMap[quality] || fmtMap["best"]);
    args.push("--merge-output-format", "mp4");
  }

  args.push(
    "--newline",
    "--progress",
    "--no-warnings",
    "--ignore-errors",
    "--ffmpeg-location", "D:\\Clever Creative\\YouTube-Playlist-Downloader",
    "-o", `${outDir}/%(playlist_title).60B/%(playlist_index)s - %(title).80B.%(ext)s`,
    url
  );

  const proc = spawn(bin.split(" ")[0], [...bin.split(" ").slice(1), ...args]);

  let currentVideo = "";
  let videoIndex = 0;

  proc.stdout.on("data", (chunk) => {
    const lines = chunk.toString().split("\n").filter(Boolean);
    for (const line of lines) {
      // Detect new video
      if (line.startsWith("[download] Destination:") || line.includes("Downloading item")) {
        const match = line.match(/(\d+) of (\d+)/);
        if (match) {
          videoIndex = parseInt(match[1]);
          send("video_start", { index: videoIndex, total: parseInt(match[2]) });
        }
      }

      // Title detection
      if (line.includes("[youtube]") && line.includes(": Downloading")) {
        const title = line.split(": Downloading")[0].replace("[youtube]", "").trim();
        currentVideo = title;
      }

      // Progress line — e.g. "[download]  45.3% of  123.45MiB at  2.34MiB/s ETA 00:32"
      const progressMatch = line.match(
        /\[download\]\s+([\d.]+)%\s+of\s+([\d.]+\w+)\s+at\s+([\d.]+\w+\/s)(?:\s+ETA\s+(\S+))?/
      );
      if (progressMatch) {
        send("progress", {
          percent: parseFloat(progressMatch[1]),
          size: progressMatch[2],
          speed: progressMatch[3],
          eta: progressMatch[4] || "",
          video: currentVideo,
          index: videoIndex,
        });
      }

      // Merger / post-processing
      if (line.includes("[Merger]") || line.includes("[ffmpeg]") || line.includes("Merging")) {
        send("merging", { index: videoIndex });
      }
    }
  });

  proc.stderr.on("data", (chunk) => {
    const txt = chunk.toString();
    if (txt.includes("ERROR")) {
      send("error", { message: txt.trim() });
    }
  });

  proc.on("close", (code) => {
    send("done", { code, outputDir: outDir });
    res.end();
  });

  req.on("close", () => {
    proc.kill("SIGTERM");
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n🎬  YT Playlist Downloader running at http://localhost:${PORT}\n`);
});