import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";

const execFileAsync = promisify(execFile);
const ffmpegPath = ffmpegInstaller.path || "ffmpeg";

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

export default {
  cmd: ["stabilize", "stabilvid", "stabilin", "stabil", "stabi", "vidstab"],
  category: "tools",
  desc: "Menstabilkan video yang goyang/shaky menggunakan analisis pergerakan frame FFmpeg",
  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/video/.test(mime)) {
      return m.reply(
        `🎬 *VIDEO STABILIZER (Anti Goyang)* ✨\n\n` +
        `Kirim atau reply video dengan perintah: \`${m.prefix + command}\`\n\n` +
        `*Pilihan Mode:* \`ringan\`, \`sedang\`, \`kuat\`, \`tripod\`\n` +
        `*Contoh:* \`${m.prefix + command} sedang\``
      );
    }

    const opt = (args[0] || "sedang").toLowerCase();
    let smoothing = 10;
    let shakiness = 5;
    let accuracy = 15;
    let maxshift = 30;
    let maxangle = 0.03;
    let zoom = 3;
    let isTripod = false;
    let presetName = "Sedang (Default)";

    if (opt === "ringan" || opt === "low") {
      smoothing = 6;
      shakiness = 4;
      accuracy = 10;
      maxshift = 15;
      maxangle = 0.015;
      zoom = 2;
      presetName = "Ringan (Subtle)";
    } else if (opt === "kuat" || opt === "high" || opt === "hard") {
      smoothing = 20;
      shakiness = 8;
      accuracy = 15;
      maxshift = 40;
      maxangle = 0.05;
      zoom = 5;
      presetName = "Kuat (Aggressive)";
    } else if (opt === "tripod" || opt === "diam" || opt === "lock") {
      isTripod = true;
      smoothing = 30;
      shakiness = 8;
      accuracy = 15;
      maxshift = 40;
      maxangle = 0.05;
      zoom = 6;
      presetName = "Tripod (Static Lock)";
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Sedang menganalisis guncangan dan menstabilkan video secara natural... Mohon tunggu.");

    const id = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const tmpDir = os.tmpdir();
    const tmpIn = path.join(tmpDir, `stab_in_${id}.mp4`);
    const trfFile = path.join(tmpDir, `stab_trf_${id}.trf`);
    const tmpOut = path.join(tmpDir, `stab_out_${id}.mp4`);

    try {
      const media =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!media || !Buffer.isBuffer(media)) {
        throw new Error("Gagal mengunduh video.");
      }

      if (media.length > 50 * 1024 * 1024) {
        return m.reply(res.warn("Ukuran video terlalu besar! Maksimal ukuran adalah 50 MB."));
      }

      await fs.promises.writeFile(tmpIn, media);

      // Cek durasi video
      let duration = 0;
      try {
        const probeRes = await execFileAsync("ffprobe", [
          "-v",
          "quiet",
          "-print_format",
          "json",
          "-show_format",
          "-show_streams",
          tmpIn,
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

      // Pass 1: Analisis getaran frame
      await execFileAsync(ffmpegPath, [
        "-y",
        "-loglevel",
        "error",
        "-i",
        tmpIn,
        "-vf",
        `vidstabdetect=stepsize=6:shakiness=${shakiness}:accuracy=${accuracy}:result=${trfFile}`,
        "-f",
        "null",
        "-",
      ], { maxBuffer: 10 * 1024 * 1024 });

      if (!fs.existsSync(trfFile)) {
        // Fallback jika libvidstab tidak didukung: gunakan deshake filter bawaan
        await execFileAsync(ffmpegPath, [
          "-y",
          "-loglevel",
          "error",
          "-i",
          tmpIn,
          "-vf",
          "deshake=edge=mirror",
          "-c:v",
          "libx264",
          "-preset",
          "fast",
          "-crf",
          "22",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          tmpOut,
        ], { maxBuffer: 10 * 1024 * 1024 });
      } else {
        // Pass 2: vidstabtransform
        const transformFilter = isTripod
          ? `vidstabtransform=input=${trfFile}:tripod=1:crop=keep:optzoom=0:zoom=${zoom}:interpol=bilinear`
          : `vidstabtransform=input=${trfFile}:smoothing=${smoothing}:optalgo=gauss:maxshift=${maxshift}:maxangle=${maxangle}:crop=keep:optzoom=0:zoom=${zoom}:interpol=bilinear`;

        await execFileAsync(ffmpegPath, [
          "-y",
          "-loglevel",
          "error",
          "-i",
          tmpIn,
          "-vf",
          transformFilter,
          "-c:v",
          "libx264",
          "-preset",
          "fast",
          "-crf",
          "22",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          tmpOut,
        ], { maxBuffer: 10 * 1024 * 1024 });
      }

      if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size === 0) {
        throw new Error("Hasil video stabilisasi kosong atau tidak terbentuk.");
      }

      const outBuffer = await fs.promises.readFile(tmpOut);
      const sizeBefore = formatBytes(media.length);
      const sizeAfter = formatBytes(outBuffer.length);

      const caption =
        `🎬 *VIDEO STABILIZER SUCCESS* ✨\n\n` +
        `• ⚙️ *Mode:* \`${presetName}\`\n` +
        `• 🔄 *Smoothing:* \`${isTripod ? "Tripod" : smoothing}\`\n` +
        `• 📐 *Zoom Crop:* \`${zoom}%\`\n` +
        (duration > 0 ? `• ⏱️ *Durasi:* \`${formatDuration(duration)}\`\n` : "") +
        `• 📦 *Ukuran:* \`${sizeBefore} ➔ ${sizeAfter}\`\n\n` +
        `_Video kini lebih stabil dan nyaman ditonton!_`;

      await sock.sendMessage(
        m.from,
        {
          video: outBuffer,
          mimetype: "video/mp4",
          caption,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[STABILIZE ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menstabilkan video: ${err.message}`));
    } finally {
      if (fs.existsSync(tmpIn)) await fs.promises.unlink(tmpIn).catch(() => {});
      if (fs.existsSync(trfFile)) await fs.promises.unlink(trfFile).catch(() => {});
      if (fs.existsSync(tmpOut)) await fs.promises.unlink(tmpOut).catch(() => {});
    }
  },
};
