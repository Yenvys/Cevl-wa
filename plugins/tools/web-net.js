import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import axios from "axios";
import fetch from "node-fetch";
import * as cheerio from "cheerio";
import { ZipArchive } from "archiver";
import { convertToMp4 } from "../../src/helper.js";
import { res } from "../../src/response.js";
import DATA_PATHS from "../../src/paths.js";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const fetchTool = {
  cmd: ["fetch", "get"],
  category: "tools",
  desc: "Ambil data atau unduh media dari URL secara otomatis",
  exec: async (m, { sock, query, command }) => {
    if (!query) return m.reply(res.format(m.prefix, command, `<url_target>`));
    if (!/^https?:\/\//i.test(query)) return m.reply(res.format(m.prefix, command, `https://...`));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const response = await fetch(query);
      const contentType = response.headers.get("content-type") || "";

      if (/image/.test(contentType)) {
        await sock.sendMessage(m.from, { image: { url: query }, caption: `*Sumber:* ${query}` }, { quoted: m });
        return await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      }

      if (/video/.test(contentType)) {
        const buffer = Buffer.from(await response.arrayBuffer());
        const mp4Buffer = await convertToMp4(buffer);
        await sock.sendMessage(
          m.from,
          { video: mp4Buffer, caption: `*Sumber:* ${query}`, mimetype: "video/mp4", fileName: "video.mp4" },
          { quoted: m }
        );
        return await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      }

      if (/audio/.test(contentType)) {
        await sock.sendMessage(m.from, { audio: { url: query }, mimetype: "audio/mp4" }, { quoted: m });
        return await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      }

      if (/pdf|zip|msword/.test(contentType)) {
        await sock.sendMessage(
          m.from,
          { document: { url: query }, fileName: query.split("/").pop() || "document", mimetype: contentType },
          { quoted: m }
        );
        return await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      }

      let txt = await response.text();
      try {
        txt = JSON.stringify(JSON.parse(txt), null, 2);
      } catch {}

      if (txt.length > 4000) {
        const fileName = `result_${Date.now()}.html`;
        const filePath = path.join(DATA_PATHS.tmpDir, fileName);
        if (!fs.existsSync(path.dirname(filePath))) fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, txt);

        await sock.sendMessage(
          m.from,
          {
            document: { url: filePath },
            mimetype: "text/html",
            fileName,
            caption: "_Hasil luaran data terlalu panjang, silakan baca melalui file._",
          },
          { quoted: m }
        );

        setTimeout(() => {
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        }, 5000);
      } else {
        await m.reply(txt);
      }

      await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
    } catch (e) {
      console.error("[FETCH_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error);
    }
  },
};

const ssweb = {
  cmd: ["ssweb", "screenshotweb", "ss"],
  category: "tools",
  desc: "Mengambil tangkapan layar (screenshot) penuh dari halaman website",
  exec: async (m, { sock, args, text, command }) => {
    const rawTarget = args[0] || (m.quoted ? m.quoted.text || "" : text);
    if (!rawTarget) {
      return m.reply(
        res.format(m.prefix, command, "https://github.com", "Kirim URL website yang ingin diambil tangkapan layarnya.", "Web Screenshot Tool")
      );
    }

    const match = rawTarget.match(/https?:\/\/[^\s]+/i);
    let targetUrl = match ? match[0] : rawTarget.trim();
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const screenshotUrl = `https://image.thum.io/get/width/1280/crop/800/${targetUrl}`;
      const response = await axios.get(screenshotUrl, {
        responseType: "arraybuffer",
        timeout: 30000,
        headers: { "User-Agent": BROWSER_UA },
      });

      const caption = `*TANGKAPAN LAYAR WEB*\n\n> *URL:* ${targetUrl}\n> *Waktu:* ${new Date().toLocaleString("id-ID")}`;
      await sock.sendMessage(m.from, { image: Buffer.from(response.data), caption }, { quoted: m });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[SSWEB ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengambil screenshot website: ${e.message}`));
    }
  },
};

const iplookup = {
  cmd: ["iplookup", "cekip", "ipinfo", "whoisip"],
  category: "tools",
  desc: "Mengecek informasi detail lokasi dan provider alamat IP",
  exec: async (m, { sock, text, command }) => {
    if (!text) {
      return m.reply(res.format(m.prefix, command, "1.1.1.1", "Ketik alamat IP publik yang ingin dicek.", "IP Lookup & Info Geolocation"));
    }

    const ip = text.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
    const waitMsg = await m.reply("_Memeriksa informasi alamat IP..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      let data = null;
      try {
        const { data: resp } = await axios.get(`http://ip-api.com/json/${ip}`, { timeout: 10000 });
        if (resp && resp.status === "success") data = resp;
      } catch {}

      if (!data) {
        const { data: resp2 } = await axios.get(`https://ipwho.is/${ip}`, { timeout: 10000 });
        if (resp2 && resp2.success !== false) {
          data = {
            query: resp2.ip,
            country: resp2.country,
            countryCode: resp2.country_code,
            regionName: resp2.region,
            city: resp2.city,
            zip: resp2.postal,
            lat: resp2.latitude,
            lon: resp2.longitude,
            timezone: resp2.timezone?.id,
            isp: resp2.connection?.isp,
            org: resp2.connection?.org,
            as: resp2.connection?.asn ? `AS${resp2.connection.asn} ${resp2.connection.org || ""}` : "-",
          };
        }
      }

      if (!data) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error(`Informasi IP *"${ip}"* tidak ditemukan atau IP tidak valid.`),
          edit: waitMsg.key,
        });
      }

      let caption = `*INFORMASI ALAMAT IP*\n\n`;
      caption += `> *IP Address:* \`${data.query || ip}\`\n`;
      caption += `> *Negara:* ${data.country || "-"} (${data.countryCode || "-"})\n`;
      caption += `> *Wilayah:* ${data.regionName || "-"}\n`;
      caption += `> *Kota:* ${data.city || "-"}\n`;
      if (data.zip) caption += `> *Kode Pos:* ${data.zip}\n`;
      if (data.lat && data.lon) caption += `> *Koordinat:* ${data.lat}, ${data.lon}\n`;
      if (data.timezone) caption += `> *Zona Waktu:* ${data.timezone}\n`;
      if (data.isp) caption += `> *ISP:* ${data.isp}\n`;
      if (data.org) caption += `> *Organisasi:* ${data.org}\n`;
      if (data.as && data.as !== "-") caption += `> *ASN:* ${data.as}\n`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, { text: caption.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[IPLOOKUP ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, { text: res.error(`Gagal mengecek IP: ${e.message}`), edit: waitMsg.key });
    }
  },
};

const getweb = {
  cmd: ["getweb", "cloneweb", "ripweb", "downloadweb"],
  category: "tools",
  desc: "Menyerap (clone) HTML dan aset web lalu dikemas menjadi berkas ZIP",
  exec: async (m, { sock, args, query, text, command }) => {
    const rawTarget = (args?.[0] || query || text || (m.quoted ? m.quoted.text : "") || "").trim();
    if (!rawTarget) {
      return m.reply(
        res.format(m.prefix, command, "https://example.com", "Ketik URL website yang ingin disedot asetnya.", "Download Web Page Assets (ZIP)")
      );
    }

    const match = rawTarget.match(/https?:\/\/[^\s]+/i);
    let targetUrl = match ? match[0] : rawTarget;
    if (!/^https?:\/\//i.test(targetUrl)) targetUrl = "https://" + targetUrl;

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
          "User-Agent": BROWSER_UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeout: 25000,
      });

      const html = typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data, null, 2);
      const $ = cheerio.load(html);

      const output = fs.createWriteStream(zipPath);
      const archive = new ZipArchive({ zlib: { level: 9 } });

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
            if (!cleanPath || addedNames.has(cleanPath)) cleanPath = `assets/asset_${idx + 1}_${Date.now()}`;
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
        { document: fileBuffer, mimetype: "application/zip", fileName: `${domainName}.zip`, caption: caption.trim() },
        { quoted: m }
      );
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GETWEB ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menyerap aset website: ${err.message}`));
    } finally {
      if (fs.existsSync(zipPath)) await fs.promises.unlink(zipPath).catch(() => {});
    }
  },
};

const speedtest = {
  cmd: ["speedtest", "speed", "uji-kecepatan"],
  category: "tools",
  desc: "Menguji kecepatan unduh dan latensi koneksi internet server bot",
  exec: async (m, { sock }) => {
    const waitMsg = await m.reply("_Menguji kecepatan koneksi server..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    const pingStart = Date.now();
    try {
      await axios.get("https://1.1.1.1/cdn-cgi/trace", { timeout: 5000 });
      const pingMs = Date.now() - pingStart;

      const dlStart = Date.now();
      const testChunk = await axios.get("https://speed.cloudflare.com/__down?bytes=10000000", {
        responseType: "arraybuffer",
        timeout: 25000,
      });
      const dlDurationSec = (Date.now() - dlStart) / 1000;
      const bytes = testChunk.data.length;
      const mbps = ((bytes * 8) / (dlDurationSec * 1024 * 1024)).toFixed(2);

      const caption =
        `*HASIL SPEEDTEST SERVER*\n\n` +
        `> *Latensi (Ping):* ${pingMs} ms\n` +
        `> *Kecepatan Unduh:* ${mbps} Mbps\n` +
        `> *Ukuran Data:* ${(bytes / (1024 * 1024)).toFixed(2)} MB\n` +
        `> *Durasi:* ${dlDurationSec.toFixed(2)} detik\n` +
        `> *Provider:* Cloudflare CDN\n\n` +
        `_Koneksi server bot beroperasi normal._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, { text: caption.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[SPEEDTEST ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, { text: res.error(`Gagal melakukan speedtest: ${e.message}`), edit: waitMsg.key });
    }
  },
};

export default [fetchTool, ssweb, iplookup, getweb, speedtest];
