import { downloadMediaMessage } from "baileys";
import { GoogleGenAI } from "@google/genai";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

const MODEL = config.geminiModel || "gemini-2.0-flash";

export default {
  cmd: ["transcribe", "voicetotext", "suaraketeks"],
  category: "tools",
  desc: "Mentranskripsikan rekaman suara (VN / Audio) menjadi teks",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/audio|video/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim VN / Audio atau balas (reply) rekaman suara yang ingin ditranskripsikan.",
          "Transkrip Audio / Suara ke Teks"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang mentranskripsikan rekaman suara..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Gagal mengunduh rekaman audio."),
          edit: waitMsg.key,
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Kunci API Gemini (GEMINI_API_KEY) belum dikonfigurasi di file .env."),
          edit: waitMsg.key,
        });
      }

      const ai = new GoogleGenAI({ apiKey });
      const audioPart = {
        inlineData: {
          mimeType: mime.includes("ogg") ? "audio/ogg" : mime.includes("mp4") ? "video/mp4" : "audio/mp3",
          data: buffer.toString("base64"),
        },
      };

      const aiRes = await ai.models.generateContent({
        model: MODEL,
        contents: [
          audioPart,
          "Dengarkan rekaman audio ini dengan teliti. Transkripsikan seluruh isi percakapan atau suara yang terdengar menjadi teks tertulis yang rapi dan akurat apa adanya dalam Bahasa Indonesia/sesuai bahasa aslinya. Jangan tambahkan komentar pembuka atau penutup, cukup tuliskan hasil transkripnya.",
        ],
      });

      const transcriptText = aiRes?.text?.trim();

      if (!transcriptText) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.warn("Tidak ada suara percakapan yang terdeteksi dengan jelas pada rekaman ini."),
          edit: waitMsg.key,
        });
      }

      const caption =
        `*TRANSKRIP REKAMAN SUARA*\n\n` +
        `"${transcriptText}"\n\n` +
        `_Ditranskripsikan secara otomatis oleh AI._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: caption.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[TRANSCRIBE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mentranskripsi audio: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
