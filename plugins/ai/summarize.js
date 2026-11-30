import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleGenAI } from "@google/genai";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

const MODEL = config.geminiModel || "gemini-2.0-flash";

export default {
  cmd: ["summarize", "ringkas", "rangkum", "summary"],
  category: "ai",
  desc: "Meringkas teks panjang, artikel, atau URL website menggunakan kecerdasan buatan",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.msg?.text || m.quoted.msg?.caption || ""
      : "";
    let content = (text || quotedText || "").trim();

    if (!content) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://id.wikipedia.org/wiki/Kecerdasan_buatan",
          "Ketik teks panjang, URL artikel, atau balas (reply) pesan yang ingin dirangkum.",
          "AI Summarizer - Ringkas Teks & Artikel"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      // Jika input berupa URL, fetch konten artikelnya terlebih dahulu
      const urlMatch = content.match(/https?:\/\/[^\s]+/i);
      let pageTitle = "";
      if (urlMatch) {
        try {
          const pageRes = await axios.get(urlMatch[0], {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            },
            timeout: 15000,
          });
          const $ = cheerio.load(pageRes.data);
          pageTitle = $("title").first().text().trim();
          $("script, style, noscript, nav, footer, header").remove();
          const extractedText = $("article, main, body").text().replace(/\s+/g, " ").trim();
          if (extractedText.length > 100) {
            content = `[Judul Halaman: ${pageTitle}]\n\n[Isi Teks Halaman]:\n${extractedText.slice(0, 8000)}`;
          }
        } catch {}
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Kunci API Gemini (GEMINI_API_KEY) belum dikonfigurasi di file .env."));
      }

      const ai = new GoogleGenAI({ apiKey });
      const prompt =
        `Kamu adalah asisten perangkum profesional. Ringkaslah teks atau artikel berikut ke dalam poin-poin penting yang padat, terstruktur rapi, jelas, dan mudah dipahami dalam Bahasa Indonesia.\n\n` +
        `Format keluaran:\n` +
        `• Poin utama / kesimpulan umum\n` +
        `• Poin-poin penting (gunakan bullet point •)\n\n` +
        `Teks yang akan dirangkum:\n${content}`;

      const aiRes = await ai.models.generateContent({
        model: MODEL,
        contents: prompt,
      });

      const summary = aiRes?.text?.trim();
      if (!summary) throw new Error("AI tidak menghasilkan teks rangkuman.");

      let out = `📝 *RANGKUMAN TEKS (AI SUMMARY)*\n\n`;
      if (pageTitle) out += `📌 *Sumber:* ${pageTitle}\n\n`;
      out += `${summary}\n\n`;
      out += `_Dirangkum secara otomatis oleh AI._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(out.trim());
    } catch (err) {
      console.error("[SUMMARIZE ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal merangkum: ${err.message}`));
    }
  },
};
