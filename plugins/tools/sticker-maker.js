import fs from "node:fs";
import fsp from "node:fs/promises";
import sharp from "sharp";
import ffmpeg from "fluent-ffmpeg";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { downloadMediaMessage } from "baileys";
import { writeExifImg, writeExifVid, addExif } from "../../src/lib/webp.js";
import { sendCustomStickerPack, classifySticker } from "../../src/lib/stickerpack.js";
import { config } from "../../src/config.js";
import { res } from "../../src/response.js";
import { getAlbumMessages, albumCache, createTemp, cleanup } from "../../src/helper.js";

ffmpeg.setFfmpegPath(ffmpegInstaller?.path || "ffmpeg");

const getMediaBuffer = async (sock, msgObj) => {
  if (!msgObj) return null;
  try {
    if (typeof msgObj.download === "function") {
      const b = await msgObj.download().catch(() => null);
      if (b && Buffer.isBuffer(b) && b.length > 0) return b;
    }

    const realMsg = msgObj.fakeObj
      ? msgObj.fakeObj
      : msgObj.message
        ? msgObj
        : { message: msgObj.msg || msgObj, key: msgObj.key || {} };

    const b = await downloadMediaMessage(
      realMsg,
      "buffer",
      {},
      {
        reuploadRequest: sock?.updateMediaMessage,
        logger: { info: () => {}, error: () => {}, warn: () => {}, debug: () => {} },
      }
    ).catch(() => null);

    if (b && Buffer.isBuffer(b) && b.length > 0) return b;

    if (typeof sock?.downloadMediaMessage === "function") {
      return await sock.downloadMediaMessage(msgObj).catch(() => null);
    }
  } catch (err) {
    console.error("[GET MEDIA BUFFER ERROR]", err.message);
  }
  return null;
};

const sticker = {
  cmd: ["sticker", "stiker", "s", "spack", "stickerpack"],
  category: "tools",
  desc: "Mengonversi media gambar, video, atau album menjadi stiker / sticker pack",
  exec: async (m, { sock, command, args, query }) => {
    let packName = config.botName || "Cevl";
    let authorName = config.ownerName || "Yenvys";

    const text = String(query || args.join(" ") || "").trim();
    if (text) {
      const parts = text.split("|");
      packName = parts[0]?.trim() || packName;
      authorName = parts[1]?.trim() || authorName;
    }

    let targetMessages = [];

    if (m.quoted) {
      const qId = m.quoted.id || m.quoted.key?.id;
      const qFake = m.quoted.fakeObj || {};
      const qFakeMsg = qFake.message || qFake.msg || {};
      const qMsgObj = m.quoted.message || m.quoted.msg || {};

      const cachedAlbum = qId ? (albumCache?.get?.(qId) || global.albumCache?.get?.(qId)) : null;
      const isExplicitSpackCmd = command === "spack" || command === "stickerpack";

      const isAlbumReply =
        m.quoted.mtype === "albumMessage" ||
        m.quoted.type === "albumMessage" ||
        Boolean(qMsgObj?.albumMessage) ||
        Boolean(qFakeMsg?.albumMessage) ||
        Boolean(m.quoted.albumMessage) ||
        (Array.isArray(m.quoted.messages) && m.quoted.messages.length > 1) ||
        (Array.isArray(m.quoted.medias) && m.quoted.medias.length > 1) ||
        (Array.isArray(m.quoted.album) && m.quoted.album.length > 1) ||
        (Boolean(cachedAlbum?.isAlbum) &&
          (cachedAlbum.parentId === qId || m.quoted.mtype === "albumMessage" || m.quoted.type === "albumMessage" || isExplicitSpackCmd));

      const detectedAlbum = getAlbumMessages(m.from, qId, m.quoted);

      if (isAlbumReply || (detectedAlbum && detectedAlbum.length > 1) || isExplicitSpackCmd) {
        if (detectedAlbum && Array.isArray(detectedAlbum) && detectedAlbum.length > 0) {
          targetMessages = detectedAlbum;
        } else if (cachedAlbum && Array.isArray(cachedAlbum.messages) && cachedAlbum.messages.length > 0) {
          targetMessages = cachedAlbum.messages;
        } else if (Array.isArray(m.quoted.album) && m.quoted.album.length > 0) {
          targetMessages = m.quoted.album;
        } else if (Array.isArray(m.quoted.messages) && m.quoted.messages.length > 0) {
          targetMessages = m.quoted.messages;
        } else if (Array.isArray(m.quoted.medias) && m.quoted.medias.length > 0) {
          targetMessages = m.quoted.medias;
        } else if (qFakeMsg?.albumMessage?.messages || qMsgObj?.albumMessage?.messages) {
          targetMessages = qFakeMsg?.albumMessage?.messages || qMsgObj?.albumMessage?.messages;
        } else {
          targetMessages = [m.quoted];
        }
      } else {
        targetMessages = [m.quoted];
      }
    } else {
      const directAlbum = getAlbumMessages(m.from, m.id, m);
      targetMessages = directAlbum && directAlbum.length > 1 ? directAlbum : [m];
    }

    const validMediaList = [];
    for (const msg of targetMessages) {
      const msgBody = msg.message || msg.msg || msg;
      const imgMsg = msgBody.imageMessage || msg.imageMessage;
      const vidMsg = msgBody.videoMessage || msg.videoMessage;
      const stcMsg = msgBody.stickerMessage || msg.stickerMessage;

      const mtype =
        msg.mtype || (imgMsg ? "imageMessage" : vidMsg ? "videoMessage" : stcMsg ? "stickerMessage" : "");

      const mime =
        msgBody.mimetype ||
        msg.mimetype ||
        imgMsg?.mimetype ||
        vidMsg?.mimetype ||
        (mtype === "imageMessage"
          ? "image/jpeg"
          : mtype === "videoMessage"
            ? "video/mp4"
            : mtype === "stickerMessage"
              ? "image/webp"
              : "");

      if (
        /image|video|sticker/.test(mime) ||
        /imageMessage|videoMessage|stickerMessage/.test(mtype) ||
        imgMsg ||
        vidMsg ||
        stcMsg
      ) {
        validMediaList.push({ msgObj: msg, mime: mime || "image/jpeg" });
      }
    }

    if (validMediaList.length === 0) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} [PackName|Author]`,
          ["", "PackName|Author"],
          "• Kirim foto/video dengan caption perintah ini\n" +
          "• Balas (reply) foto/video/stiker dengan perintah ini\n" +
          "• Balas (reply) Album foto/video untuk membuat Sticker Pack (spack) otomatis 📦✨",
          "Membuat stiker atau sticker pack WhatsApp dari gambar/video/album"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const stickerBuffers = [];

      for (const { msgObj, mime } of validMediaList) {
        const inner = msgObj.message || msgObj.msg || msgObj;
        if (/video/.test(mime) && (inner.seconds || msgObj.seconds || 0) > 15) continue;

        const buff = await getMediaBuffer(sock, msgObj);
        if (!buff || !Buffer.isBuffer(buff) || buff.length === 0) continue;

        let webpRes = null;
        if (/image/.test(mime)) {
          webpRes = await writeExifImg(buff, { packname: packName, author: authorName }).catch(() => null);
        } else if (/video/.test(mime)) {
          webpRes = await writeExifVid(buff, { packname: packName, author: authorName }).catch(() => null);
        } else if (/sticker|webp/.test(mime)) {
          webpRes = await addExif(buff, packName, authorName).catch(() => buff);
        }

        if (webpRes) {
          let finalWebpBuffer = null;
          if (Buffer.isBuffer(webpRes)) {
            finalWebpBuffer = webpRes;
          } else if (typeof webpRes === "string" && fs.existsSync(webpRes)) {
            finalWebpBuffer = fs.readFileSync(webpRes);
            try { fs.unlinkSync(webpRes); } catch {}
          }

          if (finalWebpBuffer) {
            const info = classifySticker(finalWebpBuffer, inner);
            stickerBuffers.push({ buffer: finalWebpBuffer, ...info });
          }
        }
      }

      if (stickerBuffers.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengonversi media menjadi stiker."));
      }

      if (stickerBuffers.length > 1) {
        await sendCustomStickerPack(sock, m.from, stickerBuffers, {
          name: packName,
          publisher: authorName,
          quoted: m,
        });
      } else {
        await sock.sendMessage(
          m.from,
          { sticker: stickerBuffers[0].buffer, isAnimated: Boolean(stickerBuffers[0].isAnimated) },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[STICKER ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat membuat stiker: ${err.message}`));
    }
  },
};

function formatBytes(bytes) {
  if (!bytes || isNaN(bytes) || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function parseCropArgs(args = []) {
  const rawArgs = args.join(" ").toLowerCase();
  const asSticker = rawArgs.includes("-s") || rawArgs.includes("--sticker") || rawArgs.includes("stiker");
  const rangeMatch = rawArgs.match(/(\d+(?:\.\d+)?)\s*[-~:]\s*(\d+(?:\.\d+)?)/);

  let startTime = null;
  let endTime = null;
  let targetDuration = null;
  let isRange = false;

  if (rangeMatch) {
    let s = parseFloat(rangeMatch[1]);
    let e = parseFloat(rangeMatch[2]);
    if (!isNaN(s) && !isNaN(e)) {
      if (s > e) [s, e] = [e, s];
      startTime = s;
      endTime = e;
      targetDuration = Math.max(0.01, e - s);
      isRange = true;
    }
  } else {
    const singleMatch = rawArgs.match(/(?:^|\s)(\d+(?:\.\d+)?)(?:\s|$)/);
    if (singleMatch) {
      const val = parseFloat(singleMatch[1]);
      if (!isNaN(val) && val > 0) {
        startTime = 0;
        endTime = val;
        targetDuration = val;
      }
    }
  }

  return { asSticker, startTime, endTime, targetDuration, isRange };
}

const crop = {
  cmd: ["crop", "square", "kotak", "cropcenter", "crop11"],
  category: "tools",
  desc: "Crop media gambar atau video lonjong menjadi kotak presisi (1:1 / 2:2) dengan opsi potong durasi / rentang detik",
  exec: async (m, { sock, args, command }) => {
    const q = m.quoted || m;
    const msg = q.msg || q;
    const mime = msg.mimetype || q.mimetype || "";
    const mtype = q.type || q.mtype || "";

    const isImage = mime.startsWith("image/") || mtype === "imageMessage";
    const isVideo = mime.startsWith("video/") || mtype === "videoMessage";
    const isSticker = mime === "image/webp" || mtype === "stickerMessage";

    if (!isImage && !isVideo && !isSticker) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} [durasi / rentang] [-s]`,
          ["", "10", "5-10", "5-10.15", "5-10 -s", "-s"],
          "Reply gambar atau video yang lonjong (persegi panjang / 2:3 / 9:16 / 16:9) untuk di-crop menjadi kotak (rasio 1:1).\n" +
          "Pilihan opsi:\n" +
          "• angka         : Potong durasi video dari awal (contoh: 10 untuk 10 detik pertama)\n" +
          "• rentang (s-e) : Potong video di detik tertentu (contoh: 5-10 atau desimal 5-10.15)\n" +
          "• -s            : Langsung mengonversi hasil crop menjadi stiker WhatsApp",
          "Crop media gambar atau video lonjong menjadi kotak presisi (1:1)"
        )
      );
    }

    const { asSticker, startTime, endTime, targetDuration, isRange } = parseCropArgs(args);
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await q.download?.();
      if (!buffer || !buffer.length) throw new Error("Gagal mengunduh berkas media target.");

      if ((isImage && !isVideo) || isSticker) {
        const meta = await sharp(buffer, { animated: true }).metadata().catch(() => ({}));
        const width = meta.width || 0;
        const height = meta.height || 0;
        const isAnimated = (meta.pages || 1) > 1;

        if (isAnimated) {
          const tmpIn = createTemp("in_anim.webp");
          const tmpOut = createTemp("out_anim.webp");
          await fsp.writeFile(tmpIn, buffer);

          try {
            const animTimeOpts = [];
            if (startTime !== null && startTime > 0) animTimeOpts.push("-ss", String(startTime));
            if (targetDuration && targetDuration > 0) animTimeOpts.push("-t", String(targetDuration));

            await new Promise((resolve, reject) => {
              ffmpeg(tmpIn)
                .outputOptions([
                  ...animTimeOpts,
                  "-vf", "crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,format=rgba,setsar=1",
                  "-c:v", "libwebp", "-lossless", "0", "-q:v", "75", "-loop", "0", "-an",
                ])
                .save(tmpOut)
                .on("end", resolve)
                .on("error", reject);
            });

            const croppedBuf = await fsp.readFile(tmpOut);
            if (asSticker || isSticker) {
              await sock.sendSticker(m.from, croppedBuf, m, { isAnimated: true });
            } else {
              let caption = `*CROP MEDIA SELESAI*\n> • Tipe: GIF Animasi\n> • Rasio: Kotak Presisi (1:1)\n> • Pemotongan: Tengah (Center Crop)`;
              if (isRange && startTime !== null && endTime !== null) {
                caption += `\n> • Rentang: Detik ${startTime} - ${endTime} (${targetDuration.toFixed(2).replace(/\.?0+$/, "")} detik)`;
              } else if (targetDuration) {
                caption += `\n> • Durasi: Dipotong ke ${targetDuration.toFixed(2).replace(/\.?0+$/, "")} detik`;
              }

              await sock.sendMessage(m.from, { video: croppedBuf, gifPlayback: true, caption }, { quoted: m });
            }
          } finally {
            cleanup(tmpIn, tmpOut);
          }
        } else {
          const side = Math.min(width, height) || 512;
          const croppedBuf = await sharp(buffer).rotate().resize(side, side, { fit: "cover", position: "center" }).toBuffer();

          if (asSticker || isSticker) {
            await sock.sendSticker(m.from, croppedBuf, m, { isAnimated: false });
          } else {
            const caption =
              `*CROP MEDIA SELESAI*\n` +
              `> • Tipe      : Gambar\n` +
              `> • Dimensi   : ${width}x${height} ➔ ${side}x${side} (Kotak 1:1)\n` +
              `> • Pemotongan: Tengah (Center Crop)\n` +
              `> • Ukuran    : ${formatBytes(croppedBuf.length)}`;

            await sock.sendMessage(m.from, { image: croppedBuf, caption }, { quoted: m });
          }
        }
      } else if (isVideo) {
        const tmpIn = createTemp("in_crop.mp4");
        const tmpOut = createTemp(asSticker ? "out_crop.webp" : "out_crop.mp4");
        await fsp.writeFile(tmpIn, buffer);

        try {
          const timeOpts = [];
          if (startTime !== null && startTime > 0) timeOpts.push("-ss", String(startTime));
          if (targetDuration && targetDuration > 0) {
            timeOpts.push("-t", String(asSticker ? Math.min(targetDuration, 8) : targetDuration));
          } else if (asSticker) {
            timeOpts.push("-t", "7");
          }

          const ffOpts = [...timeOpts];
          if (asSticker) {
            ffOpts.push(
              "-vf", "fps=10,crop=min(iw\\,ih):min(iw\\,ih),scale=512:512,format=rgba,setsar=1",
              "-c:v", "libwebp", "-lossless", "0", "-q:v", "45", "-loop", "0", "-an"
            );
          } else {
            ffOpts.push(
              "-vf", "crop=min(iw\\,ih):min(iw\\,ih),setsar=1",
              "-vcodec", "libx264", "-pix_fmt", "yuv420p", "-preset", "faster", "-acodec", "aac", "-b:a", "128k", "-movflags", "+faststart"
            );
          }

          await new Promise((resolve, reject) => {
            ffmpeg(tmpIn).outputOptions(ffOpts).save(tmpOut).on("end", resolve).on("error", reject);
          });

          const croppedBuf = await fsp.readFile(tmpOut);
          if (asSticker) {
            await sock.sendSticker(m.from, croppedBuf, m, { isAnimated: true });
          } else {
            let caption =
              `*CROP MEDIA SELESAI*\n` +
              `> • Tipe      : Video\n` +
              `> • Rasio     : Kotak Presisi (1:1 / Center)\n` +
              `> • Pemotongan: Tengah (Center Crop)`;

            if (isRange && startTime !== null && endTime !== null) {
              caption += `\n> • Rentang   : Detik ${startTime} - ${endTime} (${targetDuration.toFixed(2).replace(/\.?0+$/, "")} detik)`;
            } else if (targetDuration) {
              caption += `\n> • Durasi    : Dipotong ke ${targetDuration.toFixed(2).replace(/\.?0+$/, "")} detik`;
            }

            await sock.sendMessage(m.from, { video: croppedBuf, caption }, { quoted: m });
          }
        } finally {
          cleanup(tmpIn, tmpOut);
        }
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[CROP_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melakukan crop media: ${err.message}`));
    }
  },
};

export default [sticker, crop];
