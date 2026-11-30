import axios from "axios";
import { res } from "../../src/response.js";

export default {
  cmd: ["viewpagesource", "pagesource", "viewsource", "inspectweb"],
  category: "tools",
  desc: "Melihat dan mengunduh source code HTML lengkap dari suatu URL",
  exec: async (m, { sock, args, text, command }) => {
    const rawTarget = args[0] || (m.quoted ? m.quoted.text || "" : text);

    if (!rawTarget) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://example.com",
          "Kirim URL website yang ingin dilihat source code-nya.",
          "View Web Page Source Code"
        )
      );
    }

    const match = rawTarget.match(/https?:\/\/[^\s]+/i);
    let targetUrl = match ? match[0] : rawTarget.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const response = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        timeout: 25000,
      });

      const htmlContent = typeof response.data === "string" ? response.data : JSON.stringify(response.data, null, 2);
      if (!htmlContent) throw new Error("Source code kosong.");

      const hostname = new URL(targetUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
      const buffer = Buffer.from(htmlContent, "utf-8");
      const sizeKB = (buffer.length / 1024).toFixed(2);

      const snippet = htmlContent.slice(0, 500).replace(/```/g, "'''");
      const caption =
        `🌐 *SOURCE CODE: ${hostname}*\n\n` +
        `• 🔗 *URL:* ${targetUrl}\n` +
        `• 📦 *Ukuran:* ${sizeKB} KB\n\n` +
        `*Cuplikan Awal:*\n\`\`\`html\n${snippet}\n...\`\`\`\n\n` +
        `_File HTML lengkap dikirimkan di bawah._`;

      await m.reply(caption);

      await sock.sendMessage(
        m.from,
        {
          document: buffer,
          fileName: `${hostname}_source.html`,
          mimetype: "text/html",
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[VIEW SOURCE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengambil source code: ${e.message}`));
    }
  },
};
