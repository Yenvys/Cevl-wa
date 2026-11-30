import axios from "axios";
import { downloadMediaMessage } from "baileys";
import { GoogleGenAI } from "@google/genai";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

const MODEL = config.geminiModel || "gemini-2.0-flash";

async function ocrSpace(buffer, mime = "image/jpeg", lang = "eng") {
  try {
    const { data } = await axios.post(
      "https://api.rifkyshre.biz.id/ocr/space",
      {
        base64: `data:${mime};base64,${buffer.toString("base64")}`,
        language: lang,
        ocrEngine: 2,
      },
      { timeout: 30000, headers: { "Content-Type": "application/json" } }
    );
    const parsedText = data?.ParsedResults?.[0]?.ParsedText || data?.text || "";
    return parsedText ? { status: true, text: parsedText.trim() } : { status: false };
  } catch (e) {
    return { status: false, error: e.message };
  }
}

export default {
  cmd: ["ocr", "readtext", "scan", "scantext"],
  category: "tools",
  desc: "Mengekstrak dan membaca teks dari gambar / foto dokumen secara akurat",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim atau reply foto / gambar bertuliskan teks yang ingin diekstrak.",
          "Optical Character Recognition (OCR)"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang memindai teks dari gambar..._");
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
          text: res.error("Gagal mengunduh gambar untuk dipindai."),
          edit: waitMsg.key,
        });
      }

      let detectedText = "";

      // 1. Ekstraksi utama menggunakan Gemini AI Vision
      if (process.env.GEMINI_API_KEY) {
        try {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const imagePart = {
            inlineData: {
              mimeType: mime.includes("png") ? "image/png" : "image/jpeg",
              data: buffer.toString("base64"),
            },
          };

          const aiRes = await ai.models.generateContent({
            model: MODEL,
            contents: [
              imagePart,
              "Bacalah seluruh teks yang tertulis di dalam gambar ini secara presisi, rapi, dan akurat apa adanya. Jangan tambahkan komentar pengantar, cukup tuliskan hasil teksnya.",
            ],
          });

          if (aiRes?.text) {
            detectedText = aiRes.text.trim();
          }
        } catch (aiErr) {
          console.warn("[OCR GEMINI WARN]", aiErr.message);
        }
      }

      // 2. Fallback jika Gemini belum dikonfigurasi / error
      if (!detectedText) {
        const spaceRes = await ocrSpace(buffer, mime);
        if (spaceRes.status && spaceRes.text) {
          detectedText = spaceRes.text;
        }
      }

      if (!detectedText) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Tidak ada teks yang dapat dikenali dari gambar ini. Pastikan gambar jelas dan tidak buram."),
          edit: waitMsg.key,
        });
      }

      let out = `*HASIL PEMINDAIAN TEKS (OCR)*\n\n`;
      out += `\`\`\`\n${detectedText}\n\`\`\`\n\n`;
      out += `_Dipindai secara otomatis._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, {
        text: out.trim(),
        edit: waitMsg.key,
      });
    } catch (e) {
      console.error("[OCR ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mengekstrak teks dari gambar: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
