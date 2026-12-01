import axios from "axios";
import * as cheerio from "cheerio";
import { res } from "../../src/response.js";
import { getInputText } from "../../src/utils.js";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const EXT_MIME_MAP = {
  zip: "application/zip",
  rar: "application/x-rar-compressed",
  "7z": "application/x-7z-compressed",
  tar: "application/x-tar",
  gz: "application/gzip",
  pdf: "application/pdf",
  apk: "application/vnd.android.package-archive",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  txt: "text/plain",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const formatBytes = (bytes) => {
  if (!bytes || bytes === 0) return "0 B";
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
};

function extractUrl(m, { query, text }, preferredPattern) {
  const rawInput = getInputText(m, { query, text });
  if (!rawInput) return "";
  if (preferredPattern) {
    const pref = rawInput.match(preferredPattern);
    if (pref) return pref[0];
  }
  const generic = rawInput.match(/https?:\/\/[^\s]+/i);
  return generic ? generic[0] : rawInput;
}

const mediafire = {
  cmd: ["mediafire", "mf"],
  category: "downloader",
  desc: "Mengunduh file berkas langsung dari tautan MediaFire",
  exec: async (m, { sock, query, text, command }) => {
    const targetUrl = extractUrl(m, { query, text }, /https?:\/\/(?:www\.)?mediafire\.com\/[^\s]+/i);

    if (!targetUrl || !targetUrl.includes("mediafire.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.mediafire.com/file/xxxx/file.zip/file",
          "Kirim atau reply link MediaFire yang ingin diunduh.",
          "MediaFire File Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const response = await axios.get(targetUrl, {
        headers: { "User-Agent": BROWSER_UA },
        timeout: 25000,
      });

      const $ = cheerio.load(response.data);
      const downloadLink =
        $("#downloadButton").attr("href") ||
        $("a#download_link").attr("href") ||
        $("a.inputpops").attr("href") ||
        $('a[aria-label="Download file"]').attr("href");

      if (!downloadLink) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengekstrak tombol unduh dari link MediaFire tersebut."));
      }

      const fileName =
        $(".dl-btn-label").attr("title") ||
        $("div.filename").text().trim() ||
        $(".dl-info .filename").text().trim() ||
        "mediafire_file";

      const sizeMatch =
        $("#downloadButton").text().match(/\((.*?)\)/) ||
        $(".dl-info .filesize span").text().trim() ||
        "";
      const fileSize = Array.isArray(sizeMatch) ? sizeMatch[1] : sizeMatch || "-";

      const extMatch = fileName.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : "";
      const mimetype = EXT_MIME_MAP[ext] || "application/octet-stream";

      const caption =
        `*MEDIAFIRE DOWNLOADER*\n\n` +
        `> *Nama:* ${fileName}\n` +
        `> *Ukuran:* ${fileSize}`;

      await sock.sendMessage(
        m.from,
        { document: { url: downloadLink }, fileName, mimetype, caption },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[MEDIAFIRE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh berkas MediaFire: ${e.message}`));
    }
  },
};

const pixeldrain = {
  cmd: ["pixeldrain", "pxl", "pxldl"],
  category: "downloader",
  desc: "Mengunduh file atau video langsung dari tautan Pixeldrain",
  exec: async (m, { sock, query, text, command }) => {
    const rawInput = getInputText(m, { query, text });
    const urlMatch = rawInput.match(/https?:\/\/(?:www\.)?pixeldrain\.com\/(?:u|l)\/([a-zA-Z0-9]+)/i);

    if (!urlMatch || !urlMatch[1]) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://pixeldrain.com/u/xxxx",
          "Kirim atau reply tautan Pixeldrain yang ingin diunduh.",
          "Pixeldrain File Downloader"
        )
      );
    }

    const fileId = urlMatch[1];
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(`https://pixeldrain.com/api/file/${fileId}/info`, { timeout: 15000 });

      if (data.value === "not_found" || data.success === false) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("File Pixeldrain tidak ditemukan atau telah dihapus."));
      }

      const fileName = data.name || `pixeldrain_${fileId}`;
      const fileSize = formatBytes(data.size);
      const mimeType = data.mime_type || "application/octet-stream";
      const directUrl = `https://pixeldrain.com/api/file/${fileId}?download`;

      const isVideo = mimeType.startsWith("video/") || fileName.endsWith(".mp4");
      const caption =
        `*PIXELDRAIN DOWNLOADER*\n\n` +
        `> *Nama:* ${fileName}\n` +
        `> *Ukuran:* ${fileSize}`;

      if (isVideo && data.size < 60 * 1024 * 1024) {
        await sock.sendMessage(m.from, { video: { url: directUrl }, caption }, { quoted: m });
      } else {
        await sock.sendMessage(
          m.from,
          { document: { url: directUrl }, fileName, mimetype: mimeType, caption },
          { quoted: m }
        );
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[PIXELDRAIN ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh file Pixeldrain: ${e.message}`));
    }
  },
};

const krakenfiles = {
  cmd: ["krakenfiles", "kraken", "krakendl"],
  category: "downloader",
  desc: "Mengunduh file langsung dari tautan Krakenfiles",
  exec: async (m, { sock, query, text, command }) => {
    const targetUrl = extractUrl(m, { query, text }, /https?:\/\/(?:www\.)?krakenfiles\.com\/view\/[a-zA-Z0-9]+\/file\.html/i);

    if (!targetUrl || !targetUrl.includes("krakenfiles.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://krakenfiles.com/view/xxxx/file.html",
          "Kirim atau reply link Krakenfiles yang ingin diunduh.",
          "Krakenfiles File Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const pageRes = await axios.get(targetUrl, {
        headers: { "User-Agent": BROWSER_UA },
        timeout: 15000,
      });

      const $ = cheerio.load(pageRes.data);
      const form = $("#dl-form");
      const token = form.find('input[name="token"]').val();
      const action = form.attr("action");
      const fileName = $(".coin-name, .filename, h5").first().text().trim() || "kraken_file";
      const fileSize = $(".size, .file-size").first().text().trim() || "-";

      if (!token || !action) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mengekstrak form unduhan dari link Krakenfiles tersebut."));
      }

      const downloadEndpoint = action.startsWith("http") ? action : `https://krakenfiles.com${action}`;
      const postRes = await axios.post(downloadEndpoint, new URLSearchParams({ token }).toString(), {
        headers: {
          "User-Agent": BROWSER_UA,
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          Referer: targetUrl,
        },
        timeout: 20000,
      });

      const directUrl = postRes.data?.url;
      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download langsung dari Krakenfiles."));
      }

      const caption =
        `*KRAKENFILES DOWNLOADER*\n\n` +
        `> *Nama:* ${fileName}\n` +
        `> *Ukuran:* ${fileSize}`;

      await sock.sendMessage(
        m.from,
        { document: { url: directUrl }, fileName, mimetype: "application/octet-stream", caption },
        { quoted: m }
      );

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[KRAKENFILES ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh dari Krakenfiles: ${e.message}`));
    }
  },
};

const mp4upload = {
  cmd: ["mp4upload", "mp4up"],
  category: "downloader",
  desc: "Mengunduh file video langsung dari tautan Mp4Upload",
  exec: async (m, { sock, query, text, command }) => {
    const targetUrl = extractUrl(m, { query, text }, /https?:\/\/(?:www\.)?mp4upload\.com\/[a-zA-Z0-9]+/i);

    if (!targetUrl || !targetUrl.includes("mp4upload.com")) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "https://www.mp4upload.com/xxxx",
          "Kirim atau reply link Mp4Upload yang ingin diunduh.",
          "Mp4Upload Video Downloader"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const pageRes = await axios.get(targetUrl, {
        headers: { "User-Agent": BROWSER_UA },
        timeout: 15000,
      });

      const $ = cheerio.load(pageRes.data);
      const form = $('form[name="F1"]') || $("form");
      const action = form.attr("action") || targetUrl;

      const postData = {};
      form.find("input").each((_, el) => {
        const name = $(el).attr("name");
        const val = $(el).attr("value");
        if (name && val !== undefined) postData[name] = val;
      });

      let directUrl = "";
      if (Object.keys(postData).length > 0) {
        const postRes = await axios.post(action, new URLSearchParams(postData).toString(), {
          headers: {
            "User-Agent": BROWSER_UA,
            "Content-Type": "application/x-www-form-urlencoded",
            Referer: targetUrl,
          },
          timeout: 20000,
        });

        const $post = cheerio.load(postRes.data);
        directUrl =
          $post('a[href*=".mp4"]').attr("href") ||
          $post("a.btn-download").attr("href") ||
          $post("video source").attr("src") ||
          "";
      }

      if (!directUrl) {
        const srcMatch = pageRes.data.match(/src:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
        if (srcMatch) directUrl = srcMatch[1];
      }

      if (!directUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error("Gagal mendapatkan link download langsung dari Mp4Upload."));
      }

      const fileName = postData.fname || "video.mp4";
      const caption =
        `*MP4UPLOAD DOWNLOADER*\n\n` +
        `> *Nama:* ${fileName}`;

      await sock.sendMessage(m.from, { video: { url: directUrl }, caption }, { quoted: m });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (e) {
      console.error("[MP4UPLOAD ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengunduh dari Mp4Upload: ${e.message}`));
    }
  },
};

export default [mediafire, pixeldrain, krakenfiles, mp4upload];
