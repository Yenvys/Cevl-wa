import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import axios from "axios";
import * as cheerio from "cheerio";
import * as archiver from "archiver";
import { res } from "../../src/response.js";

export default {
  cmd: ["getweb", "cloneweb", "ripweb", "downloadweb"],
  category: "tools",
  desc: "Menyerap (clone) HTML dan aset web lalu dikemas menjadi berkas ZIP",
  exec: async (m, { sock, args, query, text, command }) => {
    const rawTarget = (args?.[0] || query || text || (m.quoted ? m.quoted.text : "") || "").trim();

    if (!rawTarget) {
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

    const match = rawTarget.match(/https?:\/\/[^\s]+/i);
    let targetUrl = match ? match[0] : rawTarget;
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = "https://" + targetUrl;
    }

    let domainName = "website";
    try {
      domainName = new URL(targetUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "_");
    } catch {
      return m.reply(res.warn("URL yang dimasukkan tidak valid. Harap periksa kembali."));
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const zipPath = path.join(os.tmpdir(), `${domainName}_${Date.now()}.zip`);

    try {
      const resp = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 25000,
      });

      const html = typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data, null, 2);
      const $ = cheerio.load(html);

      const output = fs.createWriteStream(zipPath);
      const archive = new archiver.ZipArchive({ zlib: { level: 9 } });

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
      const addedNames = new Set(["index.html"]);

      await Promise.allSettled(
        assets.map(async (assetHref, idx) => {
          try {
            const absoluteUrl = new URL(assetHref, targetUrl).href;
            const assetRes = await axios.get(absoluteUrl, { responseType: "arraybuffer", timeout: 8000 });
            let cleanPath = new URL(absoluteUrl).pathname.replace(/^\/+/, "");
            if (!cleanPath || addedNames.has(cleanPath)) {
              cleanPath = `assets/asset_${idx + 1}_${Date.now()}`;
            }
            addedNames.add(cleanPath);
            archive.append(Buffer.from(assetRes.data), { name: cleanPath });
          } catch {}
        })
      );

      await archive.finalize();
      await streamPromise;

      const fileBuffer = await fs.promises.readFile(zipPath);
      const sizeMb = (fileBuffer.length / (1024 * 1024)).toFixed(2);

      const caption =
        `*WEB ASSET CLONER*\n\n` +
        `> *Domain:* ${domainName}\n` +
        `> *Target:* ${targetUrl}\n` +
        `> *Ukuran:* ${sizeMb} MB\n\n` +
        `_Arsip ZIP berisi file index.html dan aset halaman._`;

      await sock.sendMessage(
        m.from,
        {
          document: fileBuffer,
          mimetype: "application/zip",
          fileName: `${domainName}.zip`,
          caption: caption.trim(),
        },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GETWEB ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menyerap aset website: ${err.message}`));
    } finally {
      if (fs.existsSync(zipPath)) {
        await fs.promises.unlink(zipPath).catch(() => {});
      }
    }
  },
};
