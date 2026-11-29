import { downloadContentFromMessage, downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import {
  getViewOnceFromStoreById,
  getRawMessageFromStoreById,
  getMessageFromStoreById,
} from "../../src/helper.js";

function extractMediaFromObject(obj) {
  if (!obj || typeof obj !== "object") return null;

  // 1. Unwrap View Once & Ephemeral wrappers
  if (obj.viewOnceMessage?.message) return extractMediaFromObject(obj.viewOnceMessage.message);
  if (obj.viewOnceMessageV2?.message) return extractMediaFromObject(obj.viewOnceMessageV2.message);
  if (obj.viewOnceMessageV2Extension?.message) return extractMediaFromObject(obj.viewOnceMessageV2Extension.message);
  if (obj.ephemeralMessage?.message) return extractMediaFromObject(obj.ephemeralMessage.message);
  if (obj.documentWithCaptionMessage?.message) return extractMediaFromObject(obj.documentWithCaptionMessage.message);

  // 2. Cek tipe media terstruktur
  if (obj.imageMessage) return { type: "image", node: obj.imageMessage, fullType: "imageMessage" };
  if (obj.videoMessage) return { type: "video", node: obj.videoMessage, fullType: "videoMessage" };
  if (obj.audioMessage) return { type: "audio", node: obj.audioMessage, fullType: "audioMessage" };
  if (obj.documentMessage) return { type: "document", node: obj.documentMessage, fullType: "documentMessage" };

  // 3. Cek jika objek itu sendiri adalah media node
  if (obj.mimetype?.startsWith("image/") || (obj.height && obj.width)) {
    return { type: "image", node: obj, fullType: "imageMessage" };
  }
  if (obj.mimetype?.startsWith("video/") || typeof obj.seconds === "number") {
    return { type: "video", node: obj, fullType: "videoMessage" };
  }
  if (obj.mimetype?.startsWith("audio/") || /ogg|opus|mp3|m4a/i.test(obj.mimetype)) {
    return { type: "audio", node: obj, fullType: "audioMessage" };
  }
  if (obj.mimetype && (obj.url || obj.directPath || obj.mediaKey)) {
    return { type: "document", node: obj, fullType: "documentMessage" };
  }

  return null;
}

export default {
  cmd: ["rvo", "readviewonce", "antiviewonce", "vv"],
  category: "tools",
  desc: "Membongkar isi pesan media sekali lihat (View Once)",

  exec: async (m, { sock, command }) => {
    if (!m.quoted) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Reply pesan media sekali lihat (View Once) dengan perintah ini",
          "Membongkar isi pesan media sekali lihat (View Once)",
        ),
      );
    }

    const stanzaId = m.quoted.id || m.quoted.key?.id;

    // Kumpulkan kandidat sumber pesan mulai dari prioritas tertinggi
    const candidates = [
      getViewOnceFromStoreById(stanzaId)?.message,
      getViewOnceFromStoreById(stanzaId)?.rawMessage,
      getRawMessageFromStoreById(stanzaId)?.message,
      getRawMessageFromStoreById(stanzaId),
      getMessageFromStoreById(stanzaId),
      m.quoted.message,
      m.quoted.msg,
      m.quoted.fakeObj?.message,
    ].filter(Boolean);

    let mediaData = null;
    for (const cand of candidates) {
      const extracted = extractMediaFromObject(cand);
      if (extracted?.node?.mediaKey || extracted?.node?.url || extracted?.node?.directPath) {
        mediaData = extracted;
        break;
      }
      if (!mediaData && extracted) {
        mediaData = extracted;
      }
    }

    if (!mediaData || !mediaData.node) {
      return m.reply(res.warn("Pesan yang di-reply bukan merupakan media sekali lihat (View Once) atau format media tidak dikenali."));
    }

    const { type, node, fullType } = mediaData;

    // Normalisasi mediaKey ke Buffer
    if (node.mediaKey) {
      if (!Buffer.isBuffer(node.mediaKey)) {
        if (node.mediaKey.data) {
          node.mediaKey = Buffer.from(node.mediaKey.data);
        } else if (typeof node.mediaKey === "string") {
          node.mediaKey = Buffer.from(node.mediaKey, "base64");
        }
      }
    }

    // Normalisasi fileEncSha256 dan fileSha256 jika terserialisasi JSON
    for (const k of ["fileEncSha256", "fileSha256"]) {
      if (node[k] && !Buffer.isBuffer(node[k])) {
        if (node[k].data) node[k] = Buffer.from(node[k].data);
        else if (typeof node[k] === "string") node[k] = Buffer.from(node[k], "base64");
      }
    }

    // Validasi apakah kunci dekripsi dan URL media tersedia
    if (!node.mediaKey || (!node.url && !node.directPath)) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => { });
      return m.reply(
        res.warn(
          "Gagal membongkar pesan View Once!\n\n" +
          "> *Penyebab:* Pesan ini masuk saat bot sedang offline / restart, sehingga WhatsApp tidak menyertakan kunci dekripsi (`mediaKey`) pada kutipan pesan.\n" +
          "> *Solusi:* Bot hanya dapat membuka View Once yang diterima ketika bot dalam kondisi aktif/online di chat."
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => { });

    try {
      let buffer = null;

      // Cara 1: Unduh langsung via stream downloadContentFromMessage
      try {
        const stream = await downloadContentFromMessage(node, type);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        buffer = Buffer.concat(chunks);
      } catch (errStream) {
        // Cara 2: Fallback ke downloadMediaMessage Baileys (bisa meminta reupload jika token kadaluarsa)
        const dummyMsg = {
          key: m.quoted.key || { remoteJid: m.from, id: stanzaId },
          message: { [fullType]: node },
        };
        buffer = await downloadMediaMessage(
          dummyMsg,
          "buffer",
          {},
          {
            reuploadRequest: sock?.updateMediaMessage,
            logger: sock?.logger,
          }
        );
      }

      if (!buffer || buffer.length === 0) {
        throw new Error("Hasil download media kosong.");
      }

      const captionText = node.caption ? `*View Once Opened*\n\n${node.caption}` : "*View Once Opened*";

      if (type === "image") {
        await sock.sendMessage(m.from, { image: buffer, caption: captionText }, { quoted: m });
      } else if (type === "video") {
        await sock.sendMessage(m.from, { video: buffer, caption: captionText }, { quoted: m });
      } else if (type === "audio") {
        await sock.sendMessage(
          m.from,
          {
            audio: buffer,
            mimetype: node.mimetype || "audio/ogg; codecs=opus",
            ptt: Boolean(node.ptt),
          },
          { quoted: m }
        );
      } else if (type === "document") {
        await sock.sendMessage(
          m.from,
          {
            document: buffer,
            mimetype: node.mimetype || "application/octet-stream",
            fileName: node.fileName || `rvo_${Date.now()}`,
            caption: captionText,
          },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => { });
    } catch (e) {
      console.error("[RVO_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => { });
      return m.reply(res.error(`Gagal membongkar View Once: ${e.message || String(e)}`));
    }
  },
};
