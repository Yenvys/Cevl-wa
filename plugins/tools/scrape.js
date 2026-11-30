import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";

export default {
  cmd: ["scrape", "webscrape", "fetchweb"],
  category: "tools",
  desc: "Mengekstrak informasi konten, metadata, judul, dan struktur teks dari URL website",
  exec: async (m, { sock, args, text, command }) => {
    const rawTarget = args[0] || (m.quoted ? m.quoted.text || "" : text);

    if (!rawTarget) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://wikipedia.org",
          "Kirim URL atau domain website yang ingin diekstrak datanya.",
          "Web Content Scraper"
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
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 15000,
      });

      const $ = cheerio.load(response.data);

      const title = $("title").first().text().trim() || $('meta[property="og:title"]').attr("content") || "-";
      const description =
        $('meta[name="description"]').attr("content") ||
        $('meta[property="og:description"]').attr("content") ||
        "-";
      const siteName = $('meta[property="og:site_name"]').attr("content") || "-";
      const ogImage = $('meta[property="og:image"]').attr("content") || null;

      // Ambil headings
      const headings = [];
      $("h1, h2").slice(0, 5).each((i, el) => {
        const hText = $(el).text().trim().replace(/\s+/g, " ");
        if (hText && hText.length < 80) headings.push(hText);
      });

      // Ambil tautan penting
      const links = new Set();
      $("a[href^='http']").each((i, el) => {
        const href = $(el).attr("href");
        if (href && !href.includes("javascript:") && links.size < 5) {
          links.add(href);
        }
      });

      // Ambil cuplikan teks utama
      $("script, style, nav, footer, header, noscript").remove();
      const bodyText = $("body").text().replace(/\s+/g, " ").trim().slice(0, 400);

      let out = `🌐 *HASIL SCRAPE WEB*\n\n`;
      out += `• 🔗 *URL:* ${targetUrl}\n`;
      out += `• 📌 *Judul:* ${title}\n`;
      if (siteName !== "-") out += `• 🏢 *Situs:* ${siteName}\n`;
      if (description !== "-") out += `• 📝 *Deskripsi:* ${description}\n`;

      if (headings.length > 0) {
        out += `\n*Struktur Heading:*\n`;
        headings.forEach((h, idx) => {
          out += `  ${idx + 1}. ${h}\n`;
        });
      }

      if (bodyText) {
        out += `\n*Cuplikan Konten:*\n"${bodyText}..."\n`;
      }

      if (links.size > 0) {
        out += `\n*Tautan Terkait:*\n`;
        Array.from(links).forEach((link) => {
          out += `• ${link}\n`;
        });
      }

      if (ogImage && /^https?:\/\//i.test(ogImage)) {
        await sock.sendMessage(
          m.from,
          {
            image: { url: ogImage },
            caption: out.trim(),
          },
          { quoted: m }
        );
      } else {
        await m.reply(out.trim());
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[SCRAPE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal melakukan scrape website: ${e.message}`));
    }
  },
};
