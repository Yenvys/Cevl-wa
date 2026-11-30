import { downloadContentFromMessage, downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import {
  store,
  viewOnceCache,
  getViewOnceFromStoreById,
  getRawMessageFromStoreById,
  getMessageFromStoreById,
  toBuffer,
} from "../../src/helper.js";

function extractMediaFromObject(obj) {
  if (!obj || typeof obj !== "object") return null;

  // 1. Unwrap View Once, Ephemeral & DeviceSent wrappers
  if (obj.deviceSentMessage?.message) return extractMediaFromObject(obj.deviceSentMessage.message);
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

    const vo = getViewOnceFromStoreById(stanzaId);
    const raw = getRawMessageFromStoreById(stanzaId);
    const storeMsg = getMessageFromStoreById(stanzaId);

    const candidates = [
      { name: "viewOnceCache.message", obj: vo?.message },
      { name: "viewOnceCache.rawMessage", obj: vo?.rawMessage },
      { name: "store.rawMessages.message", obj: raw?.message },
      { name: "store.rawMessages", obj: raw },
      { name: "store.messages", obj: storeMsg },
      { name: "m.quoted.message", obj: m.quoted.message },
      { name: "m.quoted.msg", obj: m.quoted.msg },
      { name: "m.quoted.fakeObj.message", obj: m.quoted.fakeObj?.message },
    ].filter((c) => Boolean(c.obj));

    const isAllZeros = (buf) => {
      if (!buf) return false;
      const b = toBuffer(buf);
      return b && b.length === 32 && b.every((byte) => byte === 0);
    };

    const debugItems = [];
    let mediaData = null;
    let chosenSource = null;

    for (const cand of candidates) {
      const extracted = extractMediaFromObject(cand.obj);
      if (!extracted || !extracted.node) {
        debugItems.push({
          source: cand.name,
          status: "Bukan media / tidak bisa di-ekstrak",
        });
        continue;
      }

      const node = extracted.node;
      const mk = node.mediaKey ? toBuffer(node.mediaKey) : null;
      const sha = node.fileSha256 ? toBuffer(node.fileSha256) : null;
      const hasKey = Boolean(mk && mk.length > 0);
      const hasUrl = Boolean(node.url || node.directPath);
      const isStub = isAllZeros(sha);

      debugItems.push({
        source: cand.name,
        type: extracted.type,
        fullType: extracted.fullType,
        mediaKey: hasKey ? `${mk.length} B` : "TIDAK ADA",
        url: Boolean(node.url),
        directPath: Boolean(node.directPath),
        isStub,
        fileSha256: sha ? (isStub ? "32 ZERO (STUB QUOTE)" : `${sha.toString("hex").slice(0, 8)}...`) : "TIDAK ADA",
      });

      // Prioritas 1: Memiliki mediaKey valid, URL/path, dan hash bukan stub 32 nol
      if (hasKey && hasUrl && !isStub && !mediaData) {
        mediaData = extracted;
        chosenSource = cand.name;
        break;
      }
      // Prioritas 2: Memiliki mediaKey dan bukan stub
      if (hasKey && !isStub && !mediaData) {
        mediaData = extracted;
        chosenSource = cand.name;
      } else if (!mediaData) {
        mediaData = extracted;
        chosenSource = cand.name;
      }
    }

    const buildDebugText = () => {
      const recentKeys = Array.from(viewOnceCache.keys()).slice(-5);
      const recentStoreKeys = Array.from(store.messages.keys()).slice(-5);
      return [
        `\n\n📋 *[DEBUG INFO VIEW ONCE]*`,
        `• *Target ID:* \`${stanzaId}\``,
        `• *From Me:* \`${Boolean(m.quoted.fromMe)}\``,
        `• *Quoted Type:* \`${m.quoted.type || m.quoted.mtype || "unknown"}\``,
        `• *isViewOnce:* \`${Boolean(m.quoted.isViewOnce)}\``,
        ``,
        `🗄️ *Status Penyimpanan Bot:*`,
        `• *viewOnceCache:* ${vo ? "✅ ADA" : "❌ TIDAK ADA"} (Total: ${viewOnceCache.size})`,
        `  _5 ID Terakhir Cache:_ ${recentKeys.length ? recentKeys.map((k) => `\`${k}\``).join(", ") : "kosong"}`,
        `• *store.messages:* ${storeMsg ? "✅ ADA" : "❌ TIDAK ADA"} (Total: ${store.messages.size})`,
        `  _5 ID Terakhir Store:_ ${recentStoreKeys.length ? recentStoreKeys.map((k) => `\`${k}\``).join(", ") : "kosong"}`,
        ``,
        `🔍 *Kandidat Media Dievaluasi:*`,
        ...debugItems.map((d, i) =>
          `*${i + 1}. [${d.source}]*` +
          (d.status
            ? ` -> ${d.status}`
            : `\n   - Tipe: \`${d.fullType}\`` +
              `\n   - MediaKey: ${d.mediaKey}` +
              `\n   - URL: ${d.url ? "✅" : "❌"} | DirectPath: ${d.directPath ? "✅" : "❌"}` +
              `\n   - Hash: ${d.fileSha256}`)
        ),
        chosenSource ? `\n🎯 *Sumber Terpilih:* \`${chosenSource}\`` : "",
      ].filter(Boolean).join("\n");
    };

    console.log(`[RVO_DEBUG] Invoked for stanzaId: ${stanzaId}`);
    console.log(`[RVO_DEBUG] Candidates evaluated:`, JSON.stringify(debugItems, null, 2));

    if (!mediaData || !mediaData.node) {
      const debugText = buildDebugText();
      console.warn("[RVO_DEBUG] Format media tidak dikenali:\n" + debugText);
      return m.reply(
        res.warn(
          "Pesan yang di-reply bukan merupakan media sekali lihat (View Once) atau format media tidak dikenali." +
          debugText
        )
      );
    }

    const { type, node, fullType } = mediaData;

    // Normalisasi mediaKey, fileEncSha256, fileSha256 ke Buffer
    if (node.mediaKey) node.mediaKey = toBuffer(node.mediaKey);
    if (node.fileEncSha256) node.fileEncSha256 = toBuffer(node.fileEncSha256);
    if (node.fileSha256) node.fileSha256 = toBuffer(node.fileSha256);

    // Validasi apakah kunci dekripsi dan URL media tersedia
    if (!node.mediaKey || (!node.url && !node.directPath)) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => { });
      const debugText = buildDebugText();
      console.warn("[RVO_DEBUG] Validasi mediaKey/URL gagal:\n" + debugText);

      const isFromMe = Boolean(m.quoted.fromMe);
      const explanation = isFromMe
        ? "> *Penyebab Khusus (Pesan dari Nomor Sendiri / fromMe):* Anda me-reply View Once yang dikirim dari nomor HP bot sendiri (`fromMe: true`). Berdasarkan protokol keamanan WhatsApp Multi-Device, server WhatsApp **tidak pernah mengirimkan `mediaKey`** ke perangkat tertaut (WhatsApp Web/Bot) untuk View Once milik sendiri.\n" +
          "> *Solusi:* Fitur `.rvo` bekerja untuk pesan View Once yang dikirim oleh **orang lain / nomor lain** ke bot atau grup. Silakan tes dengan mengirim View Once dari akun/nomor WhatsApp lain!"
        : "> *Penyebab:* Pesan ini masuk saat bot sedang offline / restart, atau WhatsApp menyensor kunci dekripsi (`mediaKey`) pada kutipan pesan.\n" +
          "> *Solusi:* Bot hanya dapat membuka View Once yang diterima ketika bot dalam kondisi aktif/online di chat.";

      return m.reply(
        res.warn(
          `Gagal membongkar pesan View Once!\n\n${explanation}${debugText}`
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => { });

    try {
      let buffer = null;
      let downloadErr1 = null;

      // Cara 1: Unduh langsung via stream downloadContentFromMessage
      try {
        const stream = await downloadContentFromMessage(node, type);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        buffer = Buffer.concat(chunks);
      } catch (errStream) {
        downloadErr1 = errStream;
        console.warn("[RVO_DEBUG] downloadContentFromMessage gagal, mencoba fallback downloadMediaMessage...", errStream.message);
      }

      // Cara 2: Fallback ke downloadMediaMessage Baileys (bisa meminta reupload jika token kadaluarsa)
      if (!buffer || buffer.length === 0) {
        const dummyMsg = {
          key: m.quoted.key || { remoteJid: m.from, id: stanzaId },
          message: { [fullType]: node },
        };
        try {
          buffer = await downloadMediaMessage(
            dummyMsg,
            "buffer",
            {},
            {
              reuploadRequest: sock?.updateMediaMessage,
              logger: sock?.logger,
            }
          );
        } catch (errFallback) {
          console.warn("[RVO_DEBUG] downloadMediaMessage fallback gagal:", errFallback.message);
          throw new Error(`Stream download: ${downloadErr1?.message || "fail"} | Fallback download: ${errFallback.message}`);
        }
      }

      if (!buffer || buffer.length === 0) {
        throw new Error("Hasil download media kosong (0 bytes).");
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
      console.log(`[RVO_DEBUG] Berhasil membongkar View Once (${type}) untuk ID: ${stanzaId}`);
    } catch (e) {
      console.error("[RVO_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => { });
      const debugText = buildDebugText();
      return m.reply(
        res.error(
          `Gagal membongkar View Once: ${e.message || String(e)}\n\n` +
          `*Stack trace:*\n\`\`\`${(e.stack || "").slice(0, 400)}\`\`\`` +
          debugText
        )
      );
    }
  },
};
