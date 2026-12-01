import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { downloadMediaMessage } from "baileys";
import FormData from "form-data";
import { res } from "../../src/response.js";

const execFileAsync = promisify(execFile);
const ffmpegPath = ffmpegInstaller.path || "ffmpeg";

const PRODUCT_CODE = "067003";
const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];

const pickUA = () => USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function downloadVideoBuffer(m, q) {
  return (
    (await q.download?.()) ||
    (await downloadMediaMessage(
      { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
      "buffer"
    ).catch(() => null))
  );
}

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return "0 B";
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
};

const formatDuration = (seconds) => {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m ? `${m}m ` : ""}${s}s`;
};

const baseHeaders = (ua) => ({
  "user-agent": ua,
  accept: "application/json, text/plain, */*",
  "accept-language": "en-US,en;q=0.9",
  origin: "https://unblurimage.ai",
  referer: "https://unblurimage.ai/",
  "product-serial": "fallback_" + Math.random().toString(36).substring(2, 11),
  "product-code": PRODUCT_CODE,
});

async function jsonRequest(url, options) {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) throw new Error(`${options?.method || "GET"} -> ${response.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function pollJob(jobId, headers) {
  const url = `https://api.unwatermark.ai/api/web/unblurimage/v2/video-enhancer/get-job/${jobId}`;
  let delay = 2000;
  for (let i = 0; i < 30; i++) {
    const data = await jsonRequest(url, { headers });
    const r = data?.result;
    if (r?.status === 1 && r?.output_url?.length) return r;
    if (r?.status === 2) throw new Error("Job ditolak server AI.");
    await sleep(delay);
    delay = Math.min(delay + 500, 4000);
  }
  throw new Error("Timeout polling job AI.");
}

async function enhanceVideoAI(videoBuffer, resolution = "2k") {
  const ua = pickUA();
  const headers = baseHeaders(ua);

  const upForm = new FormData();
  upForm.append("video_file_name", `video_${Date.now()}.mp4`);

  const upRes = await jsonRequest("https://api.unwatermark.ai/api/web/common/upload/video", {
    method: "POST",
    headers,
    body: upForm,
  });

  const uploadUrl = upRes?.result?.url;
  if (!uploadUrl) throw new Error("Gagal mendapatkan storage upload URL.");

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "user-agent": ua, "content-type": "video/mp4", referer: "https://unblurimage.ai/" },
    body: videoBuffer,
  });
  if (!putRes.ok) throw new Error(`Upload video gagal: ${putRes.status}`);

  const targetRes = resolution === "4k" ? "2k" : resolution;
  const jobForm = new FormData();
  jobForm.append("original_video_url", uploadUrl.split("?")[0]);
  jobForm.append("resolution", targetRes);
  jobForm.append("is_preview", "false");

  const jobRes = await jsonRequest("https://api.unwatermark.ai/api/web/unblurimage/v2/video-enhancer/create-job", {
    method: "POST",
    headers,
    body: jobForm,
  });

  if (jobRes?.code !== 100000 && !jobRes?.result?.job_id) {
    throw new Error(`AI Job Gagal: ${jobRes?.message?.id || jobRes?.message?.en || "Unknown error"}`);
  }

  const done = await pollJob(jobRes.result.job_id, headers);
  const outUrl = done?.output_url?.[0];
  if (!outUrl) throw new Error("URL output AI tidak ditemukan.");

  const outRes = await fetch(outUrl, { headers: { "user-agent": ua } });
  return {
    buffer: Buffer.from(await outRes.arrayBuffer()),
    originalRes: "Auto",
    targetRes: targetRes.toUpperCase(),
    duration: "Auto",
    resolution: targetRes.toUpperCase(),
    engine: "V2 Ultra HD (Cloud AI)",
  };
}

async function getVideoInfo(filePath) {
  try {
    const resInfo = await execFileAsync(ffmpegPath, ["-i", filePath]).catch((err) => err);
    const text = (resInfo.stderr || "") + (resInfo.stdout || "");
    const durMatch = text.match(/Duration:\s*(\d+):(\d+):([\d\.]+)/);
    const duration = durMatch
      ? parseInt(durMatch[1]) * 3600 + parseInt(durMatch[2]) * 60 + parseFloat(durMatch[3])
      : null;
    const resMatch = text.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/);
    return {
      width: resMatch ? parseInt(resMatch[1]) : null,
      height: resMatch ? parseInt(resMatch[2]) : null,
      duration,
    };
  } catch {
    return { width: null, height: null, duration: null };
  }
}

async function enhanceVideoLocal(videoBuffer, resolution = "2k") {
  const tmpId = crypto.randomBytes(6).toString("hex");
  const inputPath = path.join(os.tmpdir(), `hdvid_in_${tmpId}.mp4`);
  const outputPath = path.join(os.tmpdir(), `hdvid_out_${tmpId}.mp4`);

  await fsp.writeFile(inputPath, videoBuffer);

  try {
    const info = await getVideoInfo(inputPath);
    const origWidth = info.width || 640;
    const origHeight = info.height || 360;
    const duration = info.duration || 0;

    if (duration > 180) throw new Error("Durasi video terlalu panjang (maksimal 3 menit).");

    const scaleFactor = resolution === "4k" ? 4 : resolution === "2k" ? 2.5 : 2;
    const targetMax = resolution === "4k" ? 3840 : resolution === "2k" ? 2560 : 1920;

    let targetW = Math.round(origWidth * scaleFactor);
    let targetH = Math.round(origHeight * scaleFactor);

    const maxSide = Math.max(targetW, targetH);
    if (maxSide > targetMax) {
      const ratio = targetMax / maxSide;
      targetW = Math.round(targetW * ratio);
      targetH = Math.round(targetH * ratio);
    }

    targetW = Math.max(2, Math.round(targetW / 2) * 2);
    targetH = Math.max(2, Math.round(targetH / 2) * 2);

    const filterComplex = [
      `scale=${targetW}:${targetH}:flags=lanczos`,
      "unsharp=5:5:0.8:5:5:0.0",
      "eq=contrast=1.05:saturation=1.05:brightness=0.01",
      "hqdn3d=1.5:1.5:4:4",
    ].join(",");

    const ffmpegArgs = [
      "-y", "-i", inputPath, "-vf", filterComplex,
      "-c:v", "libx264", "-preset", "fast", "-crf", "18",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
      "-movflags", "+faststart", outputPath,
    ];

    await execFileAsync(ffmpegPath, ffmpegArgs);
    const outputBuffer = await fsp.readFile(outputPath);

    return {
      buffer: outputBuffer,
      originalRes: `${origWidth}x${origHeight}`,
      targetRes: `${targetW}x${targetH}`,
      duration: `${duration ? duration.toFixed(1) + " detik" : "N/A"}`,
      resolution: resolution.toUpperCase(),
      engine: "V2 Ultra HD (FFmpeg Lanczos)",
    };
  } finally {
    await fsp.unlink(inputPath).catch(() => {});
    await fsp.unlink(outputPath).catch(() => {});
  }
}

async function enhanceVideoFast(videoBuffer) {
  const inputId = crypto.randomUUID();
  const inputPath = path.join(os.tmpdir(), `hdvid_fast_in_${inputId}.mp4`);
  const outputPath = path.join(os.tmpdir(), `hdvid_fast_out_${inputId}.mp4`);

  await fsp.writeFile(inputPath, videoBuffer);

  try {
    const ffmpegArgs = [
      "-y", "-i", inputPath,
      "-vf", "scale=w=min(1280\\,iw*1.5):h=-2:flags=bicubic,unsharp=5:5:0.8:5:5:0.0",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
      "-c:a", "copy", outputPath,
    ];

    await execFileAsync(ffmpegPath, ffmpegArgs, { timeout: 120000 });
    const outputBuffer = await fsp.readFile(outputPath);

    return { buffer: outputBuffer, engine: "V1 Fast HD Enhancer", resolution: "HD 720p/1080p" };
  } finally {
    await fsp.unlink(inputPath).catch(() => {});
    await fsp.unlink(outputPath).catch(() => {});
  }
}

const hdvid = {
  cmd: ["hdvid", "enhancevid", "hdvideo"],
  category: "tools",
  desc: "Meningkatkan resolusi serta kejernihan video (v1 / v2)",
  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";

    if (!/video/.test(mime)) {
      return m.reply(
        `🎬 *HD VIDEO ENHANCER (v1 / v2)*\n\n` +
        `Kirim atau reply video dengan opsi engine:\n` +
        `> • *${m.prefix + command} v1* (Fast HD Enhancer - Proses Cepat)\n` +
        `> • *${m.prefix + command} v2* (Ultra HD 2K/4K - Kualitas Maksimal)\n\n` +
        `*Contoh:* Balas video dengan \`${m.prefix + command} v1\``
      );
    }

    const inputParam = args.join(" ").toLowerCase();
    const isV2 = /v2|2|ultra|4k|2k/.test(inputParam);
    const isV1 = /v1|1|fast|cepat/.test(inputParam);

    if (!isV1 && !isV2) {
      return m.reply(
        `🎬 *PILIHAN VERSI HD VIDEO*\n\n` +
        `Silakan tentukan versi engine yang ingin digunakan:\n\n` +
        `1️⃣ *V1 (Fast HD)*\n` +
        `   Ketik: \`${m.prefix + command} v1\`\n` +
        `   _Proses cepat, optimal untuk video durasi sedang._\n\n` +
        `2️⃣ *V2 (Ultra HD 2K/4K)*\n` +
        `   Ketik: \`${m.prefix + command} v2\`\n` +
        `   _Filter ketajaman multi-pass dengan resolusi hingga 2K/4K._\n\n` +
        `_Balas video kembali dengan pilihan di atas._`
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const selectedEngineName = isV2 ? "V2 (Ultra HD)" : "V1 (Fast HD)";
    const sentLoading = await sock.sendMessage(
      m.from,
      { text: `_Mengunduh video dan memproses via *${selectedEngineName}*..._` },
      { quoted: m }
    );

    try {
      const mediaBuffer = await downloadVideoBuffer(m, q);
      if (!mediaBuffer?.length) {
        return sock.sendMessage(m.from, {
          text: "_Gagal mengunduh berkas video, silakan kirim ulang._",
          edit: sentLoading.key,
        });
      }

      let result;
      if (isV2) {
        const resolution = inputParam.includes("4k") ? "4k" : "2k";
        if (inputParam.includes("ai")) {
          try {
            result = await enhanceVideoAI(mediaBuffer, resolution);
          } catch {
            result = await enhanceVideoLocal(mediaBuffer, resolution);
          }
        } else {
          result = await enhanceVideoLocal(mediaBuffer, resolution);
        }
      } else {
        try {
          result = await enhanceVideoFast(mediaBuffer);
        } catch (errFast) {
          console.warn("[HDVID] V1 gagal, fallback ke V2 local:", errFast.message);
          result = await enhanceVideoLocal(mediaBuffer, "2k");
        }
      }

      if (!result?.buffer) throw new Error("Output video kosong.");

      await sock.sendMessage(
        m.from,
        {
          video: result.buffer,
          caption:
            `*VIDEO UPSCALED [ ${result.resolution || "HD"} ]*\n\n` +
            (result.originalRes ? `> *Resolusi:* ${result.originalRes} ➔ ${result.targetRes}\n` : "") +
            (result.duration ? `> *Durasi:* ${result.duration}\n` : "") +
            `> *Engine:* ${result.engine}\n\n` +
            `_Video berhasil ditingkatkan kualitasnya._`,
          mimetype: "video/mp4",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return await sock.sendMessage(m.from, { delete: sentLoading.key }).catch(() => {});
    } catch (e) {
      console.error("[HDVID ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, { text: res.error(`Upscale Error: ${e.message || e}`), edit: sentLoading.key });
    }
  },
};

const stabilize = {
  cmd: ["stabilize", "stabilvid", "stabilin", "stabil", "stabi", "vidstab"],
  category: "tools",
  desc: "Menstabilkan video yang goyang/shaky menggunakan analisis pergerakan frame FFmpeg",
  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/video/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["ringan", "sedang", "kuat", "tripod"],
          "Balas / reply video yang ingin distabilkan gerakannya.",
          "Video Stabilizer - FFmpeg Natural Motion Smoothing"
        )
      );
    }

    const opt = (args[0] || "sedang").toLowerCase();
    let smoothing = 10, shakiness = 5, accuracy = 15, maxshift = 30, maxangle = 0.03, zoom = 3, isTripod = false, presetName = "Sedang (Default)";

    if (opt === "ringan" || opt === "low") {
      smoothing = 6; shakiness = 4; accuracy = 10; maxshift = 15; maxangle = 0.015; zoom = 2; presetName = "Ringan (Subtle)";
    } else if (opt === "kuat" || opt === "high" || opt === "hard") {
      smoothing = 20; shakiness = 8; accuracy = 15; maxshift = 40; maxangle = 0.05; zoom = 5; presetName = "Kuat (Aggressive)";
    } else if (opt === "tripod" || opt === "diam" || opt === "lock") {
      isTripod = true; smoothing = 30; shakiness = 8; accuracy = 15; maxshift = 40; maxangle = 0.05; zoom = 6; presetName = "Tripod (Static Lock)";
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const id = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const tmpDir = os.tmpdir();
    const tmpIn = path.join(tmpDir, `stab_in_${id}.mp4`);
    const trfFile = path.join(tmpDir, `stab_trf_${id}.trf`);
    const tmpOut = path.join(tmpDir, `stab_out_${id}.mp4`);

    try {
      const media = await downloadVideoBuffer(m, q);
      if (!media || !Buffer.isBuffer(media)) throw new Error("Gagal mengunduh video.");

      if (media.length > 50 * 1024 * 1024) {
        return m.reply(res.warn("Ukuran video terlalu besar! Maksimal ukuran adalah 50 MB."));
      }

      await fsp.writeFile(tmpIn, media);

      let duration = 0;
      try {
        const probeRes = await execFileAsync("ffprobe", [
          "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", tmpIn,
        ]).catch(() => null);

        if (probeRes?.stdout) {
          const probeData = JSON.parse(probeRes.stdout || "{}");
          duration = parseFloat(
            probeData.format?.duration ||
            (probeData.streams || []).find((s) => s.codec_type === "video")?.duration ||
            0
          );
        }
      } catch {}

      if (duration > 120) {
        return m.reply(res.warn(`Durasi video terlalu panjang (${formatDuration(duration)})! Maksimal 2 menit.`));
      }

      await execFileAsync(ffmpegPath, [
        "-y", "-loglevel", "error", "-i", tmpIn,
        "-vf", `vidstabdetect=stepsize=6:shakiness=${shakiness}:accuracy=${accuracy}:result=${trfFile}`,
        "-f", "null", "-",
      ], { maxBuffer: 10 * 1024 * 1024 });

      if (!fs.existsSync(trfFile)) {
        await execFileAsync(ffmpegPath, [
          "-y", "-loglevel", "error", "-i", tmpIn,
          "-vf", "deshake=edge=mirror",
          "-c:v", "libx264", "-preset", "fast", "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
          tmpOut,
        ], { maxBuffer: 10 * 1024 * 1024 });
      } else {
        const transformFilter = isTripod
          ? `vidstabtransform=input=${trfFile}:tripod=1:crop=keep:optzoom=0:zoom=${zoom}:interpol=bilinear`
          : `vidstabtransform=input=${trfFile}:smoothing=${smoothing}:optalgo=gauss:maxshift=${maxshift}:maxangle=${maxangle}:crop=keep:optzoom=0:zoom=${zoom}:interpol=bilinear`;

        await execFileAsync(ffmpegPath, [
          "-y", "-loglevel", "error", "-i", tmpIn,
          "-vf", transformFilter,
          "-c:v", "libx264", "-preset", "fast", "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
          tmpOut,
        ], { maxBuffer: 10 * 1024 * 1024 });
      }

      if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        throw new Error("Hasil video stabilisasi kosong atau tidak terbentuk.");
      }

      const outBuffer = await fsp.readFile(tmpOut);
      const caption =
        `*VIDEO STABILIZER*\n\n` +
        `> *Mode:* ${presetName}\n` +
        `> *Smoothing:* ${isTripod ? "Tripod" : smoothing}\n` +
        `> *Zoom Crop:* ${zoom}%\n` +
        (duration > 0 ? `> *Durasi:* ${formatDuration(duration)}\n` : "") +
        `> *Ukuran:* ${formatBytes(media.length)} ➔ ${formatBytes(outBuffer.length)}\n\n` +
        `_Video berhasil distabilkan._`;

      await sock.sendMessage(m.from, { video: outBuffer, mimetype: "video/mp4", caption }, { quoted: m });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[STABILIZE ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menstabilkan video: ${err.message}`));
    } finally {
      if (fs.existsSync(tmpIn)) await fsp.unlink(tmpIn).catch(() => {});
      if (fs.existsSync(trfFile)) await fsp.unlink(trfFile).catch(() => {});
      if (fs.existsSync(tmpOut)) await fsp.unlink(tmpOut).catch(() => {});
    }
  },
};

export default [hdvid, stabilize];
