import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";
import { config } from "../../config.js";

export default {
  cmd: ["summarize", "ringkas", "rangkum", "summary"],
  category: "ai",
  desc: "Meringkas teks panjang, artikel, atau isi obrolan menggunakan kecerdasan buatan (AI)",
  exec: async (m, { sock, text, command }) => {
    const quotedText = m.quoted
      ? m.quoted.text || m.quoted.caption || m.quoted.msg?.text || m.quoted.msg?.caption || ""
      : "";
    const content = (text || quotedText || "").trim();
    const botName = config.botName || "Cevl";

    if (!content) {
      return m.reply([
        "╭─── ୨୧ AI SUMMARIZER ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა ringkas teks & artikel!",
        "╰───────────────────────────╯",
        "",
        `• Penggunaan: *${m.prefix + command} <teks panjang>* atau balas pesan teks.`,
        `• Contoh: *${m.prefix + command} Perkembangan kecerdasan buatan saat ini...*`,
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n"));
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Membaca dan merangkum poin-poin penting...");

    try {
      let summary = "";

      try {
        const apiUrl = getKyzzzUrl("/api/ai/summarize", { text: content });
        const { data } = await axios.get(apiUrl, { timeout: 35000 });
        summary = data?.summary || data?.result || data?.data || "";
      } catch {}

      if (!summary && process.env.GEMINI_API_KEY) {
        try {
          const { GoogleGenAI } = await import("@google/genai");
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const prompt = `Ringkaslah teks berikut ke dalam poin-poin penting yang padat, jelas, dan mudah dipahami dalam Bahasa Indonesia:\n\n${content}`;
          const aiRes = await ai.models.generateContent({
            model: config.geminiModel || "gemini-2.0-flash",
            contents: prompt,
          });
          summary = aiRes.text;
        } catch {}
      }

      if (!summary || typeof summary !== "string" || !summary.trim()) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal merangkum teks. Silakan coba lagi nanti."));
      }

      const textMsg = [
        "╭─── ୨୧ AI SUMMARIZER ୨୧ ───╮",
        "│ ૮₍˶ᵔ ᵕ ᵔ˶₎ა rangkuman poin penting!",
        "╰───────────────────────────╯",
        "",
        summary.trim(),
        "",
        "──────── ୨୧ ────────",
        `© ${botName}`,
      ].join("\n");

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(textMsg);
    } catch (err) {
      console.error("[SUMMARIZE ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Terjadi kesalahan saat merangkum: ${err.message}`));
    }
  },
};
