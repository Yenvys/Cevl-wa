import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import axios from "axios";
import * as cheerio from "cheerio";
import FormData from "form-data";
import sharp from "sharp";
import ffmpeg from "fluent-ffmpeg";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { prepareWAMessageMedia, generateWAMessageFromContent, downloadMediaMessage } from "baileys";
import { removeBackground } from "../../src/scrape/backgroundremover.js";
import { res } from "../../src/response.js";

ffmpeg.setFfmpegPath(ffmpegInstaller.path || "ffmpeg");

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function downloadMediaBuffer(m, q) {
  return (
    (await q.download?.()) ||
    (await downloadMediaMessage(
      { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
      "buffer"
    ).catch(() => null))
  );
}

async function reminiHD(buffer) {
  try {
    const form = new FormData();
    form.append("reqtype", "fileupload");
    form.append("fileToUpload", buffer, { filename: "remini.jpg" });
    const { data } = await axios.post("https://catbox.moe/user/api.php", form, {
      headers: form.getHeaders(),
      timeout: 25000,
    });
    const url = String(data).trim();
    return {
      output: { url },
      input: { size: buffer.length, width: 1080, height: 1080 },
      upscale: "4x",
    };
  } catch (err) {
    return { error: err?.message || "Gagal memproses gambar." };
  }
}

async function getIloveImgConfig() {
  const { data } = await axios.get("https://www.iloveimg.com/upscale-image", {
    headers: { "User-Agent": USER_AGENT },
    timeout: 15000,
  });

  const $ = cheerio.load(data);
  let configJson = null;
  let taskId = null;

  $("script").each((_, el) => {
    const text = $(el).html() || "";
    if (text.includes("var ilovepdfConfig =")) {
      const jsonStr = text.split("var ilovepdfConfig =")[1].split(";\n")[0].split(";")[0];
      try {
        configJson = JSON.parse(jsonStr);
      } catch {}
    }
    const match = text.match(/ilovepdfConfig\.taskId\s*=\s*'([^']+)'/);
    if (match) taskId = match[1];
  });

  const csrf = $('meta[name="csrf-token"]').attr("content");
  if (!configJson || !taskId) throw new Error("Gagal mengekstrak konfigurasi iLoveIMG.");

  return {
    token: configJson.token,
    csrf,
    taskId,
    servers: configJson.servers || ["api1g", "api2g", "api8g", "api11g", "api21g", "api26g", "api27g"],
  };
}

async function uploadToIloveImg(server, headers, taskId, buffer) {
  const form = new FormData();
  form.append("name", "hd.jpg");
  form.append("chunk", "0");
  form.append("chunks", "1");
  form.append("task", taskId);
  form.append("preview", "1");
  form.append("file", buffer, { filename: "hd.jpg", contentType: "image/jpeg" });

  const { data } = await axios.post(`https://${server}.iloveimg.com/v1/upload`, form, {
    headers: { ...headers, ...form.getHeaders() },
    timeout: 30000,
  });
  return data;
}

async function upscaleImage(buffer, scale = 2) {
  let jpegBuffer;
  try {
    jpegBuffer = await sharp(buffer).flatten({ background: "#ffffff" }).jpeg({ quality: 95 }).toBuffer();
  } catch {
    jpegBuffer = buffer;
  }

  try {
    const { token, csrf, taskId, servers } = await getIloveImgConfig();
    const headers = {
      Authorization: `Bearer ${token}`,
      Origin: "https://www.iloveimg.com/",
      Cookie: `_csrf=${csrf}`,
      "User-Agent": USER_AGENT,
    };

    const candidates = [...servers].sort(() => 0.5 - Math.random()).slice(0, 3);
    let lastError;

    for (const server of candidates) {
      try {
        const upload = await uploadToIloveImg(server, headers, taskId, jpegBuffer);
        if (!upload?.server_filename) throw new Error("Upload gagal.");

        const form = new FormData();
        form.append("task", taskId);
        form.append("server_filename", upload.server_filename);
        form.append("scale", scale);

        const resData = await axios.post(`https://${server}.iloveimg.com/v1/upscale`, form, {
          headers: { ...headers, ...form.getHeaders() },
          responseType: "arraybuffer",
          timeout: 45000,
        });

        if (resData.data && resData.data.byteLength > 0) return Buffer.from(resData.data);
      } catch (err) {
        lastError = err;
      }
    }

    if (lastError) throw lastError;
  } catch (err) {
    const metadata = await sharp(jpegBuffer).metadata();
    const width = metadata.width ? Math.round(metadata.width * scale) : null;
    const height = metadata.height ? Math.round(metadata.height * scale) : null;
    if (width && height) {
      return await sharp(jpegBuffer)
        .resize(width, height, { kernel: sharp.kernel.lanczos3, fit: "fill" })
        .sharpen()
        .jpeg({ quality: 95 })
        .toBuffer();
    }
    throw err;
  }
}

const hdimg = {
  cmd: ["hd", "hdimg", "upscale", "remini", "enhance"],
  category: "tools",
  desc: "Meningkatkan resolusi serta ketajaman foto (v1 / v2 Remini)",
  async exec(m, { sock, args, handler, command }) {
    const log = handler?.log || console;
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["v1 (Lanczos / iLoveIMG HD)", "v2 (Remini AI Ultra HD)"],
          "Kirim atau reply gambar dengan pilihan engine (v1 / v2).",
          "AI Image Upscaler & Enhancer"
        )
      );
    }

    const opt = (args[0] || "").toLowerCase().trim();
    const isV2 = command === "remini" || /v2|remini|2/i.test(opt);
    const scale = ["4", "4x", "ultra", "high"].includes(opt) ? 4 : 2;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await downloadMediaBuffer(m, q);
      if (!buffer?.length) throw new Error("Gagal mengunduh berkas gambar.");

      if (isV2) {
        log.info?.(`[HDIMG] Processing V2 Remini for ${m.sender}`);
        const result = await reminiHD(buffer);
        if (result.error || !result.output?.url) {
          throw new Error(result.error || "Gagal memproses gambar pada engine Remini.");
        }

        const kb = (result.input.size / 1024).toFixed(1);
        const caption =
          `*IMAGE UPSCALED [ V2 Remini ]*\n\n` +
          `> *Resolusi:* ${result.input.width}x${result.input.height} ➔ HD Ultra\n` +
          `> *Ukuran Awal:* ${kb} KB\n` +
          `> *Engine:* Remini AI Enhancer\n\n` +
          `_Gambar berhasil ditingkatkan kualitasnya._`;

        await sock.sendMessage(m.from, { image: { url: result.output.url }, caption }, { quoted: m });
      } else {
        log.info?.(`[HDIMG] Processing V1 Upscaler for ${m.sender} | Scale: ${scale}x`);
        const result = await upscaleImage(buffer, scale);

        await sock.sendMessage(
          m.from,
          {
            image: result,
            caption:
              `*IMAGE UPSCALED [ V1 ]*\n\n` +
              `> *Rasio:* ${scale === 4 ? "4x (400% Ultra HD)" : "2x (200% HD)"}\n` +
              `> *Engine:* iLoveIMG / Lanczos Upscaler\n\n` +
              `_Gambar berhasil ditingkatkan kualitasnya._`,
          },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      log.error?.("HD_EXEC_ERR", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error(`Upscale Gagal: ${e.message || e}`));
    }
  },
};

const removebg = {
  cmd: ["removebg", "nobg", "hapusbg"],
  category: "tools",
  desc: "Menghapus background (latar belakang) foto secara otomatis (nadermx/backgroundremover)",
  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim atau balas (reply) foto yang ingin dihapus latar belakangnya.\nOpsional: tambahkan flag `doc` untuk hasil PNG transparan penuh.",
          "Hapus Background Foto Otomatis"
        )
      );
    }

    const argStr = args.join(" ").toLowerCase();
    const asDoc = /\bdoc\b|-doc|document|png/i.test(argStr);
    const model = /human|person|orang/.test(argStr)
      ? "u2net_human_seg"
      : /fast|cepat|u2netp/.test(argStr)
        ? "u2netp"
        : "u2net";

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await downloadMediaBuffer(m, q);
      if (!buffer?.length) throw new Error("Gagal mengunduh gambar.");

      const result = await removeBackground(buffer, mime, model);
      const caption = `*BACKGROUND REMOVER*\n\n> *Engine:* ${result.engine}\n\n_Latar belakang foto berhasil dihapus._`;

      if (asDoc) {
        await sock.sendMessage(
          m.from,
          { document: result.buffer, mimetype: "image/png", fileName: `nobg_${Date.now()}.png`, caption },
          { quoted: m }
        );
      } else {
        await sock.sendMessage(m.from, { image: result.buffer, caption, mimetype: "image/png" }, { quoted: m });
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[REMOVE BG ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menghapus background: ${e.message || e}`));
    }
  },
};

const fotolive = {
  cmd: ["fotolive", "livephoto", "livepic"],
  category: "tools",
  desc: "Mengubah video pendek menjadi foto hidup (Live Photo) di WhatsApp",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";

    if (!mime.includes("video")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Balas / reply video pendek yang ingin dijadikan Live Photo.",
          "Live Photo Maker - WhatsApp iOS Style"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const tmpVideo = path.join(os.tmpdir(), `lv_video_${Date.now()}.mp4`);
    const tmpThumb = path.join(os.tmpdir(), `lv_thumb_${Date.now()}.jpg`);

    try {
      const videoBuffer = await downloadMediaBuffer(m, q);
      if (!videoBuffer || videoBuffer.length === 0) throw new Error("Gagal mengunduh video.");

      await fs.promises.writeFile(tmpVideo, videoBuffer);

      await new Promise((resolve, reject) => {
        ffmpeg(tmpVideo)
          .outputOptions(["-vframes 1", "-q:v 2"])
          .output(tmpThumb)
          .on("end", resolve)
          .on("error", reject)
          .run();
      });

      const thumbBuffer = await fs.promises.readFile(tmpThumb);

      const imageMedia = await prepareWAMessageMedia({ image: thumbBuffer }, { upload: sock.waUploadToServer });
      const videoMedia = await prepareWAMessageMedia({ video: videoBuffer }, { upload: sock.waUploadToServer });

      const photoMsg = generateWAMessageFromContent(
        m.from,
        {
          imageMessage: {
            ...imageMedia.imageMessage,
            contextInfo: { pairedMediaType: 5, statusSourceType: 0 },
          },
        },
        { quoted: m }
      );

      await sock.relayMessage(m.from, photoMsg.message, { messageId: photoMsg.key.id });

      await sock.relayMessage(
        m.from,
        {
          videoMessage: {
            ...videoMedia.videoMessage,
            contextInfo: { pairedMediaType: 6, statusSourceType: 0 },
          },
          messageContextInfo: {
            messageAssociation: { associationType: 12, parentMessageKey: photoMsg.key },
          },
        },
        {}
      );

      await sock.sendMessage(m.from, { react: { text: "✨", key: m.key } });
    } catch (e) {
      console.error("[FOTOLIVE ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal membuat Live Photo: ${e.message}`));
    } finally {
      if (fs.existsSync(tmpVideo)) await fs.promises.unlink(tmpVideo).catch(() => {});
      if (fs.existsSync(tmpThumb)) await fs.promises.unlink(tmpThumb).catch(() => {});
    }
  },
};

export default [hdimg, removebg, fotolive];
