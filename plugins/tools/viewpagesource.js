import axios from "axios";
import { res } from "../../src/response.js";
import { getKyzzzUrl } from "../../src/kyzzz.js";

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
    const targetUrl = match ? match[0] : (rawTarget.startsWith("http") ? rawTarget : `https://${rawTarget}`);

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      let htmlContent = "";
      try {
        const apiUrl = getKyzzzUrl("/api/tools/view-page-source", { url: targetUrl });
        const { data } = await axios.get(apiUrl, { timeout: 25000 });
        if (data?.result?.html) htmlContent = data.result.html;
      } catch {}

      if (!htmlContent) {
        const direct = await axios.get(targetUrl, {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          timeout: 20000,
        });
        htmlContent = typeof direct.data === "string" ? direct.data : JSON.stringify(direct.data, null, 2);
      }

      if (!htmlContent) throw new Error("Source code kosong.");

      const hostname = new URL(targetUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
      const buffer = Buffer.from(htmlContent, "utf-8");

      if (buffer.length < 2500) {
        await m.reply(`\`\`\`html\n${htmlContent}\n\`\`\``);
      } else {
        await sock.sendMessage(
          m.from,
          {
            document: buffer,
            mimetype: "text/html",
            fileName: `${hostname}.html`,
            caption: `📄 *Page Source Code:* \`${targetUrl}\`\nUkuran: ${(buffer.length / 1024).toFixed(1)} KB`,
          },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[VIEW PAGE SOURCE ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melihat page source: ${e.message}`));
    }
  },
};
