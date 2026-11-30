import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpeg from "fluent-ffmpeg";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { prepareWAMessageMedia, generateWAMessageFromContent, downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";

ffmpeg.setFfmpegPath(ffmpegInstaller.path || "ffmpeg");

export default {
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
    await m.reply(res.wait("Sedang memproses Live Photo, silakan tunggu sebentar..."));

    const tmpVideo = path.join(os.tmpdir(), `lv_video_${Date.now()}.mp4`);
    const tmpThumb = path.join(os.tmpdir(), `lv_thumb_${Date.now()}.jpg`);

    try {
      const videoBuffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!videoBuffer || videoBuffer.length === 0) {
        throw new Error("Gagal mengunduh video.");
      }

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

      const imageMedia = await prepareWAMessageMedia(
        { image: thumbBuffer },
        { upload: sock.waUploadToServer }
      );
      const videoMedia = await prepareWAMessageMedia(
        { video: videoBuffer },
        { upload: sock.waUploadToServer }
      );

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
