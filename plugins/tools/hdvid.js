import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { downloadMediaMessage } from "baileys";
import axios from "axios";
import FormData from "form-data";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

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
    engine: "Cloud AI Model (Engine Lama)",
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

  await fs.writeFile(inputPath, videoBuffer);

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
      "-y",
      "-i",
      inputPath,
      "-vf",
      filterComplex,
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      outputPath,
    ];

    await execFileAsync(ffmpegPath, ffmpegArgs);
    const outputBuffer = await fs.readFile(outputPath);

    return {
      buffer: outputBuffer,
      originalRes: `${origWidth}x${origHeight}`,
      targetRes: `${targetW}x${targetH}`,
      duration: `${duration ? duration.toFixed(1) + " detik" : "N/A"}`,
      resolution: resolution.toUpperCase(),
      engine: "FFmpeg Lanczos HQ Upscaler (Engine Lama)",
    };
  } finally {
    await fs.unlink(inputPath).catch(() => {});
    await fs.unlink(outputPath).catch(() => {});
  }
}

// Engine Baru: Fast Kyzzz Cloud Enhancer
async function enhanceVideoKyzzz(videoBuffer) {
  const form = new FormData();
  form.append("file", videoBuffer, { filename: "input.mp4", contentType: "video/mp4" });

  const apiUrl = getKyzzzUrl("/api/tools/hdvid");
  const resApi = await axios.post(apiUrl, form, {
    headers: { ...form.getHeaders() },
    responseType: "arraybuffer",
    timeout: 120000,
  });

  const contentType = resApi.headers["content-type"] || "";
  if (contentType.includes("application/json")) {
    const json = JSON.parse(Buffer.from(resApi.data).toString("utf-8"));
    const outUrl = json.video_url || json.url || json.result;
    if (outUrl && typeof outUrl === "string" && outUrl.startsWith("http")) {
      const getVid = await axios.get(outUrl, { responseType: "arraybuffer", timeout: 60000 });
      return {
        buffer: Buffer.from(getVid.data),
        engine: "Kyzzz Fast Cloud API (Engine Baru)",
        resolution: "HD 1080p",
      };
    }
    throw new Error(json.message || "Gagal memproses video via API Kyzzz.");
  }

  return {
    buffer: Buffer.from(resApi.data),
    engine: "Kyzzz Fast Cloud API (Engine Baru)",
    resolution: "HD 1080p",
  };
}

export default {
  cmd: ["hdvid", "enhancevid", "hdvideo"],
  category: "tools",
  desc: "Meningkatkan resolusi serta kejernihan video (Pilihan Engine Lama / Baru)",

  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";

    if (!/video/.test(mime)) {
      return m.reply(
        `🎬 *HD VIDEO ENHANCER (Dua Pilihan Engine)* 🪄\n\n` +
        `Kirim atau reply video dengan perintah:\n` +
        `• *${m.prefix + command} lama* atau *${m.prefix + command} v1* (Engine Lama: Ultra HD AI & FFmpeg Lanczos 2K/4K)\n` +
        `• *${m.prefix + command} baru* atau *${m.prefix + command} v2* (Engine Baru: Kyzzz Fast Cloud HD)\n\n` +
        `*Contoh:* Balas video dengan \`${m.prefix + command} baru\``
      );
    }

    const inputParam = args.join(" ").toLowerCase();

    // Jika user belum memilih engine lama atau baru
    const isLama = /lama|v1|old|4k|2k|ai|local/.test(inputParam);
    const isBaru = /baru|v2|new|fast|kyzzz/.test(inputParam);

    if (!isLama && !isBaru) {
      return m.reply(
        `🎬 *PILIHAN ENGINE HD VIDEO*\n\n` +
        `Silakan pilih engine peningkatan kualitas video yang kamu inginkan:\n\n` +
        `1️⃣ *Engine Lama (AI Ultra HD & FFmpeg)*\n` +
        `   Ketik: \`${m.prefix + command} lama\` atau \`${m.prefix + command} 4k\`\n` +
        `   _Kelebihan: Resolusi hingga 2K/4K, filter ketajaman detail tinggi._\n\n` +
        `2️⃣ *Engine Baru (Kyzzz Fast Cloud)*\n` +
        `   Ketik: \`${m.prefix + command} baru\` atau \`${m.prefix + command} v2\`\n` +
        `   _Kelebihan: Proses cloud cepat, optimal untuk video sedang._\n\n` +
        `_Balas video ini kembali dengan pilihan di atas ya!_`
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const selectedEngineName = isBaru ? "Engine Baru (Kyzzz Fast Cloud)" : "Engine Lama (AI/FFmpeg Ultra HD)";
    const sentLoading = await sock.sendMessage(
      m.from,
      { text: `_Mengunduh video dan memproses via *${selectedEngineName}*..._` },
      { quoted: m }
    );

    try {
      const mediaBuffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!mediaBuffer?.length) {
        return sock.sendMessage(m.from, {
          text: "_Gagal mengunduh berkas video, silakan kirim ulang._",
          edit: sentLoading.key,
        });
      }

      let result;

      if (isBaru) {
        try {
          result = await enhanceVideoKyzzz(mediaBuffer);
        } catch (errBaru) {
          console.warn("[HDVID] Engine baru gagal, fallback ke Engine Lama:", errBaru.message);
          result = await enhanceVideoLocal(mediaBuffer, "2k");
        }
      } else {
        const resolution = inputParam.includes("4k") ? "4k" : /hd|1080|720/.test(inputParam) ? "hd" : "2k";
        const isAI = inputParam.includes("ai");
        if (isAI) {
          try {
            result = await enhanceVideoAI(mediaBuffer, resolution);
          } catch (aiErr) {
            result = await enhanceVideoLocal(mediaBuffer, resolution);
          }
        } else {
          result = await enhanceVideoLocal(mediaBuffer, resolution);
        }
      }

      if (!result?.buffer) throw new Error("Output video kosong.");

      await sock.sendMessage(
        m.from,
        {
          video: result.buffer,
          caption:
            `✨ *VIDEO UPSCALED [ ${result.resolution || "HD"} ]*\n\n` +
            (result.originalRes ? `> 📐 *Resolusi:* ${result.originalRes} ➔ ${result.targetRes}\n` : "") +
            (result.duration ? `> ⏱ *Durasi:* ${result.duration}\n` : "") +
            `> ⚙ *Engine:* ${result.engine}\n\n` +
            `_Video sukses ditingkatkan ke kualitas jernih!_`,
          mimetype: "video/mp4",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return await sock.sendMessage(m.from, {
        text: `_Selesai diproses dengan ${result.engine}!_`,
        edit: sentLoading.key,
      });
    } catch (e) {
      console.error("[HDVID ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, { text: `*Upscale Error:*\n\`\`\`${e.message || e}\`\`\``, edit: sentLoading.key });
    }
  },
};
