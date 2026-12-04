import axios from "axios";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import util from "node:util";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";

const execFileAsync = util.promisify(execFile);
const BIN_DIR = path.join(process.cwd(), "data", "bin");
const COOKIES_PATH = path.join(process.cwd(), "data", "yt_cookies.txt");

let cachedBinPath = null;
let pendingDownload = null;

function resolveAssetForPlatform() {
  const plat = process.platform;
  const arch = process.arch;

  if (plat === "win32") {
    return arch === "arm64" ? "yt-dlp_arm64.exe" : "yt-dlp.exe";
  }
  if (plat === "darwin") {
    return "yt-dlp_macos";
  }
  if (plat === "linux") {
    const isMusl = fs.existsSync("/etc/alpine-release");
    if (arch === "arm64") {
      return isMusl ? "yt-dlp_musllinux_aarch64" : "yt-dlp_linux_aarch64";
    }
    return isMusl ? "yt-dlp_musllinux" : "yt-dlp_linux";
  }
  return "yt-dlp";
}

function formatDurationSeconds(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  if (!total) return null;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export async function ensureYtDlpBinary() {
  if (cachedBinPath && (cachedBinPath === "yt-dlp" || fs.existsSync(cachedBinPath))) {
    return cachedBinPath;
  }

  try {
    await execFileAsync("yt-dlp", ["--version"], { timeout: 8000 });
    cachedBinPath = "yt-dlp";
    return cachedBinPath;
  } catch {}

  const assetName = resolveAssetForPlatform();
  const localFileName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const localPath = path.join(BIN_DIR, localFileName);

  if (fs.existsSync(localPath) && fs.statSync(localPath).size > 1_000_000) {
    cachedBinPath = localPath;
    return localPath;
  }

  if (pendingDownload) return pendingDownload;

  pendingDownload = (async () => {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const tmpFile = `${localPath}.tmp`;
    const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`;

    try {
      const resp = await axios.get(url, {
        responseType: "stream",
        timeout: 120000,
        maxRedirects: 5,
        headers: { "User-Agent": "Mozilla/5.0" },
      });

      const writer = fs.createWriteStream(tmpFile);
      resp.data.pipe(writer);
      await new Promise((resolve, reject) => {
        writer.on("finish", resolve);
        writer.on("error", reject);
        resp.data.on("error", reject);
      });

      fs.renameSync(tmpFile, localPath);
      if (process.platform !== "win32") {
        fs.chmodSync(localPath, 0o755);
      }
      cachedBinPath = localPath;
      return localPath;
    } catch (err) {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {}
      throw err;
    } finally {
      pendingDownload = null;
    }
  })();

  return pendingDownload;
}

function getBaseArgs() {
  const args = ["--no-playlist", "--no-warnings", "--no-check-certificates"];
  if (ffmpegInstaller?.path && fs.existsSync(ffmpegInstaller.path)) {
    args.push("--ffmpeg-location", ffmpegInstaller.path);
  }
  if (fs.existsSync(COOKIES_PATH)) {
    args.push("--cookies", COOKIES_PATH);
  }
  return args;
}

export async function ytDlpSearch(query, limit = 5) {
  const bin = await ensureYtDlpBinary();
  const { stdout } = await execFileAsync(
    bin,
    [...getBaseArgs(), "--dump-single-json", "--flat-playlist", `ytsearch${limit}:${query}`],
    { timeout: 35000, maxBuffer: 4 * 1024 * 1024 }
  );

  const parsed = JSON.parse(stdout || "{}");
  const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  return entries
    .filter((e) => e?.id)
    .map((e) => ({
      videoId: e.id,
      title: e.title || "YouTube Video",
      channel: e.uploader || e.channel || "YouTube",
      duration: formatDurationSeconds(e.duration) || "0:00",
      url: e.url?.startsWith("http") ? e.url : `https://youtube.com/watch?v=${e.id}`,
      thumbnail: e.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`,
    }));
}

export async function ytDlpInfo(youtubeUrl) {
  const bin = await ensureYtDlpBinary();
  const { stdout } = await execFileAsync(
    bin,
    [...getBaseArgs(), "--dump-single-json", "--skip-download", youtubeUrl],
    { timeout: 35000, maxBuffer: 4 * 1024 * 1024 }
  );
  const info = JSON.parse(stdout || "{}");
  return {
    videoId: info.id || "",
    title: info.title || "YouTube Video",
    channel: info.uploader || info.channel || "YouTube Channel",
    duration: formatDurationSeconds(info.duration) || "0:00",
    views: info.view_count || 0,
    thumbnail: info.thumbnail || (info.id ? `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg` : ""),
    url: info.webpage_url || youtubeUrl,
  };
}

export async function ytDlpDownload(youtubeUrl, targetType = "mp3") {
  const bin = await ensureYtDlpBinary();
  const jobId = crypto.randomBytes(4).toString("hex");
  const prefix = `ytdlp_${jobId}`;
  const outTemplate = path.join(tmpdir(), `${prefix}.%(ext)s`);
  const isAudio = targetType === "mp3";

  const formatArgs = isAudio
    ? ["-x", "--audio-format", "mp3", "--audio-quality", "128K"]
    : [
        "-f",
        "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b",
        "--merge-output-format",
        "mp4",
      ];

  const cleanProduced = () => {
    try {
      for (const f of fs.readdirSync(tmpdir())) {
        if (f.startsWith(`${prefix}.`)) {
          try {
            fs.unlinkSync(path.join(tmpdir(), f));
          } catch {}
        }
      }
    } catch {}
  };

  try {
    const { stdout } = await execFileAsync(
      bin,
      [...getBaseArgs(), ...formatArgs, "--no-simulate", "--print-json", "-o", outTemplate, youtubeUrl],
      { timeout: 150000, maxBuffer: 8 * 1024 * 1024 }
    );

    const producedName = fs
      .readdirSync(tmpdir())
      .find((f) => f.startsWith(`${prefix}.`) && !f.endsWith(".part") && !f.endsWith(".ytdl"));
    if (!producedName) throw new Error("Berkas output yt-dlp tidak ditemukan.");

    const producedPath = path.join(tmpdir(), producedName);
    const sizeMb = fs.statSync(producedPath).size / (1024 * 1024);
    if (sizeMb > 99) {
      throw new Error(`Ukuran file terlalu besar (${sizeMb.toFixed(1)} MB) untuk dikirim via WhatsApp.`);
    }
    let title = "YouTube Media";
    try {
      const lastJsonLine = String(stdout || "")
        .trim()
        .split(/\r?\n/)
        .reverse()
        .find((l) => l.startsWith("{"));
      if (lastJsonLine) {
        const meta = JSON.parse(lastJsonLine);
        if (meta?.title) title = meta.title;
      }
    } catch {}

    return {
      filePath: producedPath,
      title,
      cleanup: cleanProduced,
    };
  } catch (err) {
    cleanProduced();
    throw err;
  }
}
