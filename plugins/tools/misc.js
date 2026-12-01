import { downloadContentFromMessage, downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import {
  getViewOnceFromStoreById,
  getRawMessageFromStoreById,
  getMessageFromStoreById,
  toBuffer,
} from "../../src/helper.js";

const DEFAULT_PP = "https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png";

const getpp = {
  cmd: ["getpp", "pp", "foto"],
  category: "tools",
  desc: "Mengambil foto profil target WhatsApp",
  exec: async (m, { sock }) => {
    const target = m.quoted ? m.quoted.sender : m.mentionedJid?.[0] || m.sender;
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      let ppUrl;
      try {
        ppUrl = await sock.profilePictureUrl(target, "image");
      } catch {
        ppUrl = DEFAULT_PP;
      }

      await sock.sendMessage(
        m.from,
        {
          image: { url: ppUrl },
          caption: `_JID:* @${target.split("@")[0]}_`,
          mentions: [target],
        },
        { quoted: m }
      );
      await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
    } catch (e) {
      console.error("[GETPP_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error);
    }
  },
};

function extractMediaFromObject(obj) {
  if (!obj || typeof obj !== "object") return null;

  if (obj.deviceSentMessage?.message) return extractMediaFromObject(obj.deviceSentMessage.message);
  if (obj.viewOnceMessage?.message) return extractMediaFromObject(obj.viewOnceMessage.message);
  if (obj.viewOnceMessageV2?.message) return extractMediaFromObject(obj.viewOnceMessageV2.message);
  if (obj.viewOnceMessageV2Extension?.message) return extractMediaFromObject(obj.viewOnceMessageV2Extension.message);
  if (obj.ephemeralMessage?.message) return extractMediaFromObject(obj.ephemeralMessage.message);
  if (obj.documentWithCaptionMessage?.message) return extractMediaFromObject(obj.documentWithCaptionMessage.message);

  if (obj.imageMessage) return { type: "image", node: obj.imageMessage, fullType: "imageMessage" };
  if (obj.videoMessage) return { type: "video", node: obj.videoMessage, fullType: "videoMessage" };
  if (obj.audioMessage) return { type: "audio", node: obj.audioMessage, fullType: "audioMessage" };
  if (obj.documentMessage) return { type: "document", node: obj.documentMessage, fullType: "documentMessage" };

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

const rvo = {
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
          "Membongkar isi pesan media sekali lihat (View Once)"
        )
      );
    }

    const stanzaId = m.quoted.id || m.quoted.key?.id;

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

    const isAllZeros = (buf) => {
      if (!buf) return false;
      const b = toBuffer(buf);
      return b && b.length === 32 && b.every((byte) => byte === 0);
    };

    let mediaData = null;
    for (const cand of candidates) {
      const extracted = extractMediaFromObject(cand);
      if (!extracted || !extracted.node) continue;

      const node = extracted.node;
      const hasKey = Boolean(node.mediaKey);
      const hasUrl = Boolean(node.url || node.directPath);
      const isStub = isAllZeros(node.fileSha256);

      if (hasKey && hasUrl && !isStub) {
        mediaData = extracted;
        break;
      }
      if (hasKey && !isStub && !mediaData) {
        mediaData = extracted;
      } else if (!mediaData) {
        mediaData = extracted;
      }
    }

    if (!mediaData || !mediaData.node) {
      return m.reply(
        res.warn("Pesan yang di-reply bukan merupakan media sekali lihat (View Once) atau format media tidak dikenali.")
      );
    }

    const { type, node, fullType } = mediaData;

    if (node.mediaKey) node.mediaKey = toBuffer(node.mediaKey);
    if (node.fileEncSha256) node.fileEncSha256 = toBuffer(node.fileEncSha256);
    if (node.fileSha256) node.fileSha256 = toBuffer(node.fileSha256);

    if (!node.mediaKey || (!node.url && !node.directPath)) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
      return m.reply(
        res.warn(
          "Gagal membongkar pesan View Once!\n\n" +
          "> *Penyebab:* Kunci dekripsi (`mediaKey`) tidak tersedia dari server WhatsApp.\n" +
          "> *Catatan:* Pembaruan server WhatsApp Multi-Device membatasi pengiriman kunci View Once ke perangkat tertaut / bot."
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});

    try {
      let buffer = null;

      try {
        const stream = await downloadContentFromMessage(node, type);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        buffer = Buffer.concat(chunks);
      } catch {
        const dummyMsg = {
          key: m.quoted.key || { remoteJid: m.from, id: stanzaId },
          message: { [fullType]: node },
        };
        buffer = await downloadMediaMessage(
          dummyMsg,
          "buffer",
          {},
          { reuploadRequest: sock?.updateMediaMessage, logger: sock?.logger }
        );
      }

      if (!buffer || buffer.length === 0) throw new Error("Hasil download media kosong.");

      const captionText = node.caption ? `*View Once Opened*\n\n${node.caption}` : "*View Once Opened*";

      if (type === "image") {
        await sock.sendMessage(m.from, { image: buffer, caption: captionText }, { quoted: m });
      } else if (type === "video") {
        await sock.sendMessage(m.from, { video: buffer, caption: captionText }, { quoted: m });
      } else if (type === "audio") {
        await sock.sendMessage(
          m.from,
          { audio: buffer, mimetype: node.mimetype || "audio/ogg; codecs=opus", ptt: Boolean(node.ptt) },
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

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => {});
    } catch (e) {
      console.error("[RVO_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
      return m.reply(res.error(`Gagal membongkar View Once: ${e.message || String(e)}`));
    }
  },
};

export default [getpp, rvo];
