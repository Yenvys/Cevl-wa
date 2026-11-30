import axios from "axios";
import * as cheerio from "cheerio";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const archiver = require("archiver");
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { res } from "../../src/response.js";

export default {
  cmd: ["getweb", "cloneweb", "ripweb", "downloadweb"],
  category: "tools",
  desc: "Menyerap (clone) HTML dan aset web lalu dikemas menjadi berkas ZIP",
  exec: async (m, { sock, args, command }) => {
    if (!args[0]) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://example.com",
          "Ketik URL website yang ingin disedot asetnya.",
          "Download Web Page Assets (ZIP)"
        )
      );
    }

    let targetUrl = args[0].trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = "https://" + targetUrl;
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⏳ Menyedot struktur HTML dan aset website... Mohon tunggu.");

    const domainName = new URL(targetUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
    const zipPath = path.join(os.tmpdir(), `${domainName}_${Date.now()}.zip`);

    try {
      const resp = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 25000,
      });

      const html = resp.data;
      const $ = cheerio.load(html);

      const output = fs.createWriteStream(zipPath);
      const archive = archiver("zip", { zlib: { level: 9 } });

      const streamPromise = new Promise((resolve, reject) => {
        output.on("close", resolve);
        archive.on("error", reject);
      });

      archive.pipe(output);
      archive.append(html, { name: "index.html" });

      const assetUrls = new Set();
      $('link[rel="stylesheet"]').each((_, el) => {
        const href = $(el).attr("href");
        if (href) assetUrls.add(href);
      });
      $("script[src]").each((_, el) => {
        const src = $(el).attr("src");
        if (src) assetUrls.add(src);
      });
      $("img[src]").each((_, el) => {
        const src = $(el).attr("src");
        if (src && !src.startsWith("data:")) assetUrls.add(src);
      });

      const assets = Array.from(assetUrls).slice(0, 15);
      await Promise.allSettled(
        assets.map(async (assetHref) => {
          try {
            const absoluteUrl = new URL(assetHref, targetUrl).href;
            const assetRes = await axios.get(absoluteUrl, { responseType: "arraybuffer", timeout: 8000 });
            let cleanPath = new URL(absoluteUrl).pathname;
            if (cleanPath.startsWith("/")) cleanPath = cleanPath.slice(1);
            if (!cleanPath) cleanPath = `asset_${Date.now()}`;
            archive.append(Buffer.from(assetRes.data), { name: cleanPath });
          } catch {}
        })
      );

      await archive.finalize();
      await streamPromise;

      const fileBuffer = await fs.promises.readFile(zipPath);
      const sizeMb = (fileBuffer.length / (1024 * 1024)).toFixed(2);

      await sock.sendMessage(
        m.from,
        {
          document: fileBuffer,
          mimetype: "application/zip",
          fileName: `${domainName}.zip`,
          caption: `📦 *Web Clone Selesai:* \`${domainName}\`\nUkuran: *${sizeMb} MB*`,
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GETWEB ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh aset website: ${err.message}`));
    } finally {
      if (fs.existsSync(zipPath)) {
        await fs.promises.unlink(zipPath).catch(() => {});
      }
    }
  },
};
