import axios from "axios";
import * as cheerio from "cheerio";
import zlib from "node:zlib";
import { res } from "../../src/response.js";
import { OmDownloader } from "../../src/omdown.js";
import { getInputText } from "../../src/utils.js";

const omDownloader = new OmDownloader();
const NEWSLETTER_CONTEXT = {
  forwardedNewsletterMessageInfo: {
    newsletterJid: "120363401731165846@newsletter",
    serverMessageId: 142,
    newsletterName: "Cevl",
  },
};

function extractUrl(m, { query, text }, preferredPattern) {
  const rawInput = getInputText(m, { query, text });
  if (!rawInput) return "";
  if (preferredPattern) {
    const pref = rawInput.match(preferredPattern);
    if (pref) return pref[0];
  }
  const urlMatch = rawInput.match(/(https?:\/\/[^\s]+)/i);
  return urlMatch ? urlMatch[0] : rawInput;
}

const findVideoFormat = (data) =>
  (data?.formats || []).find((f) => f.dl && (f.kind === "video" || f.id.includes("video") || f.id.includes("sd") || f.id.includes("hd")));

async function sendSlidesFromOm(sock, m, data, caption) {
  for (let i = 0; i < data.slides.length; i++) {
    const slide = data.slides[i];
    const imgUrl = slide.downloadUrl || slide.imageUrl;
    const imgBuffer = await omDownloader.downloadBuffer(imgUrl, { cookies: data.sessionCookies });
    await sock.sendMessage(
      m.from,
      { image: imgBuffer, caption: i === 0 ? caption : undefined, contextInfo: NEWSLETTER_CONTEXT },
      { quoted: i === 0 ? m : undefined }
    );
  }
}

async function fallbackFbDownloader(url) {
  try {
    const response = await axios.post(
      "https://savefbs.com/api/v1/aio/html",
      { vid: url, prefix: "savefbs.com", ex: "", format: "" },
      {
        responseType: "arraybuffer",
        headers: {
          "content-type": "application/json",
          "accept-encoding": "gzip, deflate, br",
          "user-agent": "Mozilla/5.0",
          origin: "https://savefbs.com",
          referer: "https://savefbs.com/",
        },
        timeout: 30000,
      }
    );

    let html;
    try {
      html = zlib.gunzipSync(response.data).toString();
    } catch {
      html = response.data.toString();
    }

    const $ = cheerio.load(html);
    const links = [];
    $("a.download-btn").each((_, el) => {
      const link = $(el).attr("href");
      if (link?.startsWith("http")) {
        links.push({ quality: $(el).text().trim(), url: link });
      }
    });

    return links.length ? { links } : null;
  } catch {
    return null;
  }
}

async function fallbackTiktokDL(url) {
  try {
    const { data } = await axios.get(`https://api.siputzx.my.id/api/d/tiktok/v2?url=${encodeURIComponent(url)}`, { timeout: 30000 });
    if (!data?.status || !data?.data) return null;
    const d = data.data;

    const links = [];
    if (d.slides?.length) {
      d.slides.forEach((img) => links.push({ text: "photo", link: img }));
    } else {
      if (d.no_watermark_link_hd) links.push({ text: "hd", link: d.no_watermark_link_hd });
      if (d.no_watermark_link) links.push({ text: "sd", link: d.no_watermark_link });
      if (d.watermark_link) links.push({ text: "wm", link: d.watermark_link });
    }

    return {
      title: d.text || "TikTok Content",
      author: d.author_nickname || "Unknown",
      links,
      music: d.music_link,
    };
  } catch {
    return null;
  }
}

const ig = {
  cmd: ["instagram", "igdl", "reels", "ig"],
  category: "downloader",
  desc: "Download video/foto dari Instagram (reel/post/tv)",
  exec: async (m, { sock, query, text, command }) => {
    const url = extractUrl(m, { query, text });
    if (!/^https?:\/\//i.test(url)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.instagram.com/reel/...",
          "Kirim atau reply link Instagram (reels, post, video, atau carousel slide foto).",
          "Download video/foto dari Instagram"
        )
      );
    }

    if (!/instagram\.com/i.test(url)) return m.reply(res.invalidUrl("Instagram (reel/post/tv)"));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await omDownloader.resolve(url);
      if (!data?.success) throw new Error("Gagal mengambil media Instagram.");

      let capt = `*INSTAGRAM DOWNLOADER*\n`;
      if (data.author) capt += `> *Author:* ${data.author}\n`;
      if (data.title) capt += `> *Deskripsi:* ${data.title.slice(0, 300)}\n`;

      const videoFmt = findVideoFormat(data);
      if (videoFmt) {
        const videoBuffer = await omDownloader.downloadBuffer(videoFmt.dl, { cookies: data.sessionCookies });
        await sock.sendMessage(
          m.from,
          { video: videoBuffer, caption: capt.trim(), mimetype: "video/mp4", contextInfo: NEWSLETTER_CONTEXT },
          { quoted: m }
        );
      } else if (data.slides?.length) {
        await sendSlidesFromOm(sock, m, data, capt.trim());
      } else {
        throw new Error("Tidak ada berkas video atau foto yang dapat diunduh.");
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[IG_DL_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error(`Gagal download media Instagram: ${e.message}`));
    }
  },
};

const tt = {
  cmd: ["tiktok", "tt", "ttdl"],
  category: "downloader",
  desc: "Download TikTok Video / Photo Slideshow",
  exec: async (m, { sock, query, text, command }) => {
    const url = extractUrl(m, { query, text });
    if (!/^https?:\/\//i.test(url)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://vt.tiktok.com/...",
          "Kirim atau reply link video/foto TikTok (tanpa watermark dan slideshow).",
          "Download video/foto TikTok"
        )
      );
    }

    if (!/tiktok\.com|douyin\.com/i.test(url)) return m.reply(res.invalidUrl("TikTok"));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await omDownloader.resolve(url);
      if (data?.success) {
        const capt = `*TIKTOK DOWNLOADER*\n> *Author:* ${data.author || "Unknown"}\n> ${data.title ? data.title.slice(0, 300) : ""}`;
        const videoFmt = findVideoFormat(data);

        if (videoFmt) {
          const buf = await omDownloader.downloadBuffer(videoFmt.dl, { cookies: data.sessionCookies });
          await sock.sendMessage(m.from, { video: buf, caption: capt.trim(), mimetype: "video/mp4", contextInfo: NEWSLETTER_CONTEXT }, { quoted: m });
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return;
        }

        if (data.slides?.length) {
          await m.reply(`*TIKTOK SLIDESHOW*\n_Mengirim ${data.slides.length} foto slideshow..._`);
          await sendSlidesFromOm(sock, m, data, capt.trim());
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return;
        }
      }
    } catch (omErr) {
      console.warn("[TT_OMDOWN_FALLBACK]", omErr.message);
    }

    try {
      const data = await fallbackTiktokDL(url);
      if (!data?.links?.length) throw new Error("Media tidak ditemukan.");

      const capt = `*TIKTOK DOWNLOADER*\n> ${data.title?.substring(0, 200) || ""}`;
      const photoLinks = data.links.filter((l) => l.text === "photo");

      if (photoLinks.length) {
        await m.reply(`${capt}\n\n_Mengirim berkas slideshow (${photoLinks.length} foto)..._`);
        for (const photo of photoLinks) {
          await sock.sendMessage(m.from, { image: { url: photo.link }, contextInfo: NEWSLETTER_CONTEXT }, { quoted: m });
        }
      } else {
        const videoUrl = data.links.find((l) => l.text === "hd")?.link || data.links[0].link;
        await sock.sendMessage(m.from, { video: { url: videoUrl }, caption: capt, mimetype: "video/mp4", contextInfo: NEWSLETTER_CONTEXT }, { quoted: m });
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[TIKTOK_DL_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error(`Gagal download media TikTok: ${err.message}`));
    }
  },
};

const fb = {
  cmd: ["facebook", "fb", "fesnuk"],
  category: "downloader",
  desc: "Download video Facebook (Reels, Watch, Post)",
  exec: async (m, { sock, query, text, command }) => {
    const url = extractUrl(m, { query, text });
    if (!/^https?:\/\//i.test(url)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.facebook.com/watch?v=...",
          "Kirim atau reply link video Facebook (Reels, Watch, atau Post).",
          "Download video Facebook"
        )
      );
    }

    if (!/facebook\.com|fb\.watch/i.test(url)) return m.reply(res.invalidUrl("Facebook"));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await omDownloader.resolve(url);
      if (data?.success) {
        const capt = `*FACEBOOK DOWNLOADER*\n> *Title:* ${data.title?.slice(0, 200) || "Video Facebook"}\n${data.author ? `> *Author:* ${data.author}\n` : ""}`;
        const videoFmt = findVideoFormat(data);

        if (videoFmt) {
          const buf = await omDownloader.downloadBuffer(videoFmt.dl, { cookies: data.sessionCookies });
          await sock.sendMessage(m.from, { video: buf, caption: capt.trim(), mimetype: "video/mp4", contextInfo: NEWSLETTER_CONTEXT }, { quoted: m });
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return;
        }
      }
    } catch (omErr) {
      console.warn("[FB_OMDOWN_FALLBACK]", omErr.message);
    }

    try {
      const data = await fallbackFbDownloader(url);
      if (!data?.links?.length) throw new Error("Media tidak ditemukan.");

      await sock.sendMessage(m.from, { video: { url: data.links[0].url }, mimetype: "video/mp4", contextInfo: NEWSLETTER_CONTEXT }, { quoted: m });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[FB_DL_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error(`Gagal download video Facebook: ${err.message}`));
    }
  },
};

const twitter = {
  cmd: ["twitter", "twit", "x", "xdl"],
  category: "downloader",
  desc: "Mengunduh media video atau gambar dari postingan Twitter / X",
  exec: async (m, { sock, query, text, command }) => {
    const targetUrl = extractUrl(m, { query, text }, /https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/[^\s]+/i);

    if (!targetUrl || !targetUrl.match(/(?:twitter\.com|x\.com)/i)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://x.com/user/status/123456789",
          "Kirim atau reply tautan postingan Twitter/X yang ingin diunduh.",
          "Twitter / X Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const data = await omDownloader.parse(targetUrl);
      const rawFormats = data.formats || [];

      const videos = rawFormats.filter((f) => f.kind === "video" || (f.dl && !f.id.includes("audio")));
      const photos = (data.slides || []).map((s) => s.downloadUrl || s.imageUrl);

      const title = data.title || "Twitter / X Media";
      const author = data.author ? `@${data.author}` : "X User";
      const caption = `*TWITTER / X*\n\n> *Penulis:* ${author}\n> *Konten:* ${title}`.trim();

      if (videos.length > 0) {
        const bestVideo = videos[0];
        const videoBuffer = await omDownloader.downloadBuffer(bestVideo.dl || bestVideo.downloadUrl, {
          cookies: data.sessionCookies,
        });

        await sock.sendMessage(m.from, { video: videoBuffer, caption }, { quoted: m });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      if (photos.length > 0) {
        for (const photoUrl of photos.slice(0, 5)) {
          await sock.sendMessage(m.from, { image: { url: photoUrl }, caption }, { quoted: m });
        }
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return;
      }

      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.empty("Tidak ditemukan media video atau foto pada tautan Twitter tersebut."));
    } catch (e) {
      console.error("[TWITTER ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh media Twitter: ${e.message}`));
    }
  },
};

const threads = {
  cmd: ["threads", "thread", "threadsmate"],
  category: "downloader",
  desc: "Download media (video/photo/GIF) dari Threads",
  exec: async (m, { sock, query, text, command }) => {
    const targetUrl = extractUrl(m, { query, text });

    if (!targetUrl || !/threads\.(net|net\/|com)/i.test(targetUrl)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.threads.net/@user/post/...",
          "Kirim atau reply link postingan Threads (video/foto/GIF).",
          "Threads Media Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const apiKey = process.env.JEREXD_API_KEY;
      if (!apiKey) return m.reply(res.warn("JEREXD_API_KEY tidak dikonfigurasi di .env"));

      const { data } = await axios.get(`https://api.jerexd.my.id/api/downloader/sssthreads?apikey=${apiKey}&url=${encodeURIComponent(targetUrl)}`);
      if (!data?.status || !data.result?.media) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal mengambil media: ${data?.error || "Respons API tidak valid."}`));
      }

      const medias = (data.result.media || [])
        .filter((item) => typeof item.download === "string" && item.download.startsWith("http"))
        .map((item) => ({ url: item.download, isVideo: item.type === "video" || item.download.includes(".mp4") }));

      if (!medias.length) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.empty("Media tidak ditemukan atau akun di-private."));
      }

      const authorText = data.result.author ? `*@${data.result.author.username}*: ${data.result.author.caption}\n\n` : "";
      const capt = `*THREADS DOWNLOADER*\n\n${authorText}_Diproses dari sssthreads._`;

      if (medias.length > 1) {
        await m.reply(`${capt}\n\n_Mengirim album (${medias.length} media)..._`);
        for (const item of medias) {
          await sock.sendMessage(
            m.from,
            item.isVideo ? { video: { url: item.url }, mimetype: "video/mp4" } : { image: { url: item.url }, mimetype: "image/jpeg" },
            { quoted: m }
          );
        }
      } else {
        const item = medias[0];
        await sock.sendMessage(
          m.from,
          item.isVideo ? { video: { url: item.url }, caption: capt, mimetype: "video/mp4" } : { image: { url: item.url }, caption: capt },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[THREADS_DL_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(`_Terjadi kesalahan API:_ ${err.response?.data?.error || err.message}`);
    }
  },
};

export default [ig, tt, fb, twitter, threads];
