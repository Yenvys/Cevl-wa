import axios from "axios";
import * as cheerio from "cheerio";
import { GoogleGenAI } from "@google/genai";
import { res } from "../../src/response.js";
import { config } from "../../src/config.js";

const MODEL = config.geminiModel || "gemini-3.5-flash-lite";

export default {
  cmd: ["summarize", "ringkas", "rangkum", "summary"],
  category: "ai",
  desc: "Meringkas teks panjang, artikel, atau URL website menggunakan kecerdasan buatan (Gemini AI)",
  exec: async (m, { sock, text, query, args, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text ||
        m.quoted.caption ||
        m.quoted.description ||
        m.quoted.msg?.text ||
        m.quoted.msg?.caption ||
        m.quoted.msg?.conversation ||
        ""
      : "";

    const rawInput = (query || text || args?.join(" ") || m.query || "").trim();
    let content = rawInput || quotedText;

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

    const waitMsg = await m.reply("_Sedang merangkum teks..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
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
          if (extractedText.length > 80) {
            content = `[Sumber URL: ${urlMatch[0]}]\n[Judul Artikel: ${pageTitle}]\n\n[Konten Teks]:\n${extractedText.slice(0, 9000)}`;
          }
        } catch (fetchErr) {
          console.warn("[SUMMARIZE FETCH WARN]", fetchErr.message);
        }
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
      const prompt =
        `Kamu adalah asisten perangkum profesional. Buatlah rangkuman yang padat, rapi, dan mudah dipahami dalam Bahasa Indonesia dari teks/artikel berikut.\n\n` +
        `Format struktur output:\n` +
        `• *Intisari Utama*: 1-2 kalimat ringkasan inti\n` +
        `• *Poin-Poin Penting*: Daftar poin kunci (gunakan simbol •)\n` +
        `• *Kesimpulan Singkat*: 1 kalimat penutup\n\n` +
        `Teks yang akan dirangkum:\n${content}`;

      const aiRes = await ai.models.generateContent({
        model: MODEL,
        contents: prompt,
      });

      const summary = aiRes?.text?.trim();
      if (!summary) throw new Error("AI tidak menghasilkan teks rangkuman.");

      let out = `*RANGKUMAN TEKS (AI)*\n\n`;
      if (pageTitle) out += `> *Sumber:* ${pageTitle}\n\n`;
      out += `${summary}\n\n`;
      out += `_Dirangkum secara otomatis oleh AI._`;

      await sock.sendMessage(m.from, { text: out.trim(), edit: waitMsg.key });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[SUMMARIZE ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await sock.sendMessage(m.from, {
        text: res.error(`Gagal merangkum: ${err.message}`),
        edit: waitMsg.key,
      });
    }
  },
};
