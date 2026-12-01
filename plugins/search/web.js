import axios from "axios";
import * as cheerio from "cheerio";
import fetch from "node-fetch";
import FormData from "form-data";
import { buildCarouselMessage } from "../../src/helper.js";
import { res } from "../../src/response.js";

const SEARCH_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const NEWS_HOST = Buffer.from("bmV3cy5nb29nbGUuY29t", "base64").toString("utf-8");

function decodeGoogleNewsLink(rawUrl) {
  try {
    if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
    const pointer = rawUrl.indexOf("articles/");
    if (pointer === -1) return rawUrl;

    let serialized = rawUrl.substring(pointer + 9).split("?")[0].replace(/-/g, "+").replace(/_/g, "/");
    const padMetric = serialized.length % 4;
    if (padMetric > 0) serialized += "=".repeat(4 - padMetric);

    const streamOutput = Buffer.from(serialized, "base64").toString("utf-8");
    const urlVector = streamOutput.match(/https?:\/\/[^\s"><]+/g);
    return urlVector?.length ? urlVector[0] : rawUrl;
  } catch {
    return rawUrl;
  }
}

async function googleSearchNews(searchToken) {
  if (!searchToken || !searchToken.trim()) {
    return { status: false, error: "Query tidak boleh kosong" };
  }

  const endpointUri = `https://${NEWS_HOST}/rss/search?q=${encodeURIComponent(searchToken)}&hl=id&gl=ID&ceid=ID:id`;

  try {
    const networkResponse = await axios.get(endpointUri, {
      timeout: 12000,
      headers: { "User-Agent": SEARCH_UA },
    });

    if (networkResponse.status !== 200) {
      throw new Error(`Google rejected stream with status: ${networkResponse.status}`);
    }

    const $ = cheerio.load(networkResponse.data, { xmlMode: true });
    const results = [];

    $("item").each((index, el) => {
      results.push({
        index_node: index + 1,
        resource_title: $(el).find("title").text(),
        resolved_endpoint: decodeGoogleNewsLink($(el).find("link").text()),
        temporal_stamp: $(el).find("pubDate").text(),
        origin_node: $(el).find("source").text(),
      });
    });

    return { status: true, results };
  } catch (err) {
    return { status: false, error: err.message };
  }
}

async function googleImageSearch(query) {
  try {
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`;
    const { data } = await axios.get(url, {
      headers: {
        "User-Agent": SEARCH_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      },
      timeout: 12000,
    });

    const $ = cheerio.load(data);
    const results = [];

    $(".iusc").each((_, el) => {
      try {
        const mAttr = $(el).attr("m");
        if (mAttr) {
          const m = JSON.parse(mAttr);
          if (m.murl && /^https?:\/\//i.test(m.murl)) {
            results.push({ url: m.murl, title: m.t || query, source: m.purl || "Web" });
          }
        }
      } catch {}
    });

    if (results.length === 0) {
      $("img.mimg").each((_, el) => {
        const src = $(el).attr("src") || $(el).attr("data-src");
        if (src && /^https?:\/\//i.test(src)) {
          results.push({ url: src, title: query, source: "Web" });
        }
      });
    }

    return results;
  } catch (err) {
    console.warn("[IMAGE SEARCH WARN]", err.message);
    return [];
  }
}

async function uploadMediaCatbox(buffer) {
  try {
    const form = new FormData();
    form.append("reqtype", "fileupload");
    form.append("fileToUpload", buffer, { filename: "upload.jpg", contentType: "image/jpeg" });
    const { data } = await axios.post("https://catbox.moe/user/api.php", form, {
      headers: form.getHeaders(),
      maxBodyLength: Infinity,
    });
    return data?.startsWith("http") ? data : null;
  } catch (err) {
    console.error("[UPLOAD_LENS_ERROR]", err.message);
    return null;
  }
}

const sentImageHistory = new Map();
const MAX_HISTORY_SIZE = 10;

async function getPinterestImages(query, pageCount = 1, pageSize = 30) {
  const cookie = process.env.PINTEREST_AUTH_COOKIE || "";
  if (!cookie || cookie.length < 50) {
    throw new Error("Cookie Pinterest belum diatur / tidak valid.");
  }

  const csrfMatch = cookie.match(/csrftoken=([^;]+)/);
  const csrfToken = csrfMatch ? csrfMatch[1].trim() : "";

  const baseUrl = "https://id.pinterest.com/resource/BaseSearchResource/get/";
  const encodedQuery = encodeURIComponent(query);
  const sourceUrl = `/search/pins/?q=${encodedQuery}&rs=typed`;
  const headers = {
    "X-Requested-With": "XMLHttpRequest",
    ...(csrfToken ? { "X-CSRFToken": csrfToken } : {}),
    "X-Pinterest-AppState": "active",
    "X-Pinterest-Source-Url": sourceUrl,
    "X-Pinterest-PWS-Handler": "www/search/[scope].js",
    Accept: "application/json, text/javascript, */*; q=0.01",
    "User-Agent": SEARCH_UA,
    Origin: "https://id.pinterest.com",
    Referer: `https://id.pinterest.com${sourceUrl}`,
    Cookie: cookie,
  };

  let bookmark = null;
  const allPins = [];

  for (let i = 0; i < pageCount; i++) {
    const options = {
      appliedProductFilters: "---",
      query,
      scope: "pins",
      source_url: sourceUrl,
      page_size: pageSize,
      ...(bookmark && { bookmark }),
    };

    const url = `${baseUrl}?source_url=${encodeURIComponent(sourceUrl)}&data=${encodeURIComponent(JSON.stringify({ options, context: {} }))}&_=${Date.now()}`;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Status ${response.status}`);

    const json = await response.json();
    const rawData = json.resource_response?.data?.results;
    bookmark = json.resource_response?.bookmark;
    if (!Array.isArray(rawData)) break;

    const pins = rawData
      .map((pin) => ({
        image: pin.images?.["736x"]?.url || pin.images?.orig?.url || null,
        link: pin.id ? `https://id.pinterest.com/pin/${pin.id}` : "https://id.pinterest.com",
      }))
      .filter((v) => v.image);

    allPins.push(...pins);
    if (!bookmark) break;
  }

  return [...new Map(allPins.map((v) => [v.image, v])).values()];
}

async function searchPinterestFallback(query) {
  const results = await googleImageSearch(`${query} site:pinterest.com`);
  return results
    .filter((r) => /^https?:\/\//i.test(r.url))
    .slice(0, 15)
    .map((r) => ({
      image: r.url,
      link: /^https?:\/\//i.test(r.source) ? r.source : "https://id.pinterest.com",
    }));
}

function pickUniquePin(chatId, pins) {
  if (!sentImageHistory.has(chatId)) sentImageHistory.set(chatId, new Set());
  const historySet = sentImageHistory.get(chatId);
  const available = pins.filter((p) => !historySet.has(p.image));

  const selected = available.length > 0
    ? available[Math.floor(Math.random() * available.length)]
    : pins[Math.floor(Math.random() * pins.length)];

  if (selected) {
    historySet.add(selected.image);
    if (historySet.size > MAX_HISTORY_SIZE) {
      historySet.delete(historySet.values().next().value);
    }
  }
  return selected;
}

const google = {
  cmd: ["google", "googlesearch", "gsearch", "gnews"],
  category: "search",
  desc: "Pencarian informasi dan berita Google",
  exec: async (m, { sock, text, query, args, command }) => {
    const queryText = (query || text || args?.join(" ") || m.query || "").trim();
    if (!queryText) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "teknologi AI terbaru",
          "Ketik kata kunci yang ingin dicari di Google.",
          "Pencarian Google & Berita"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang mencari di Google..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const searchRes = await googleSearchNews(queryText);

      if (!searchRes.status || !searchRes.results || searchRes.results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.empty(`Tidak ditemukan hasil untuk "*${queryText}*".`),
          edit: waitMsg.key,
        });
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

      const items = searchRes.results.slice(0, 8);
      let caption = `*HASIL PENCARIAN GOOGLE*\n\n> *Kata Kunci:* ${queryText}\n> *Ditemukan:* ${searchRes.results.length} hasil\n\n`;
      items.forEach((item, idx) => {
        caption += `*${idx + 1}. ${item.resource_title}*\n`;
        if (item.origin_node) caption += `   • Sumber: ${item.origin_node}\n`;
        if (item.temporal_stamp) caption += `   • Waktu: ${item.temporal_stamp}\n`;
        caption += `   • Link: ${item.resolved_endpoint}\n\n`;
      });

      return sock.sendMessage(m.from, { text: caption.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[GOOGLE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Terjadi kesalahan saat mencari di Google: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};

const gimage = {
  cmd: ["gimage", "googleimage", "gimg"],
  category: "search",
  desc: "Mencari gambar dari Google / Web Image beresolusi tinggi",
  exec: async (m, { sock, text, query, args, command }) => {
    const searchQuery = (query || text || args?.join(" ") || m.query || "").trim();
    if (!searchQuery) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "kucing anggora lucu",
          "Ketik kata kunci gambar yang ingin dicari di Google.",
          "Google Image Search"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const results = await googleImageSearch(searchQuery);
      if (!results || results.length === 0) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gambar tidak ditemukan untuk pencarian "*${searchQuery}*".`));
      }

      const sample = results.slice(0, 8);
      const item = sample[Math.floor(Math.random() * sample.length)] || results[0];

      const caption =
        `*GOOGLE IMAGE SEARCH*\n\n` +
        `> *Kata Kunci:* ${searchQuery}\n` +
        `> *Judul:* ${item.title || searchQuery}\n` +
        `> *Tautan:* ${item.url}`;

      let sent = false;
      try {
        const imgBuffer = await axios.get(item.url, {
          responseType: "arraybuffer",
          headers: { "User-Agent": SEARCH_UA },
          timeout: 15000,
        });
        await sock.sendMessage(m.from, { image: Buffer.from(imgBuffer.data), caption: caption.trim() }, { quoted: m });
        sent = true;
      } catch {}

      if (!sent) {
        await sock.sendMessage(m.from, { image: { url: item.url }, caption: caption.trim() }, { quoted: m });
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[GIMAGE ERROR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mencari gambar: ${err.message}`));
    }
  },
};

const jurnal = {
  cmd: ["jurnal", "gscholar", "scholar"],
  category: "search",
  desc: "Mencari referensi jurnal akademis di Google Scholar.",
  exec: async (m, { sock, query, command }) => {
    if (!query) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "data driven ui/ux design",
          "Pencarian referensi jurnal ilmiah dan publikasi akademis dari Google Scholar",
          "Cari artikel atau topik penelitian ilmiah"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const { data } = await axios.get(`https://scholar.google.com/scholar?q=${encodeURIComponent(query)}&hl=id`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "id,en-US;q=0.7,en;q=0.3",
        },
      });

      const $ = cheerio.load(data);
      const results = [];

      $(".gs_r.gs_or.gs_scl").each((i, el) => {
        if (i < 5) {
          const title = $(el).find(".gs_rt a").text() || $(el).find(".gs_rt").text();
          const link = $(el).find(".gs_rt a").attr("href") || "#";
          const info = $(el).find(".gs_a").text();
          if (title) results.push({ title, link, info });
        }
      });

      if (!results.length) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.empty(`Jurnal penelitian dengan topik "${query}" tidak ditemukan.`));
      }

      let teks = `『 *GOOGLE SCHOLAR RESULTS* 』\n\n> *Kata Kunci:* "${query}"\n\n`;
      results.forEach((r, i) => {
        teks += `*${i + 1}. ${r.title}*\n   ◦ *Penerbit:* _${r.info}_\n   ◦ *Tautan:* ${r.link}\n\n`;
      });
      teks += `*Catatan :* _Beberapa dokumen mungkin membutuhkan akses institusi untuk Full PDF._`;

      await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      return m.reply(teks);
    } catch (e) {
      console.error("[SCHOLAR_ERR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error);
    }
  },
};

const wikipedia = {
  cmd: ["wiki", "wikipedia"],
  category: "search",
  desc: "Mencari artikel ensiklopedia di Wikipedia Indonesia.",
  exec: async (m, { sock, query, command }) => {
    if (!query) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Albert Einstein",
          "Masukkan topik atau kata kunci ensiklopedia yang ingin dicari",
          "Mencari artikel ensiklopedia di Wikipedia Indonesia"
        )
      );
    }

    try {
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      const searchRes = await fetch(`https://id.wikipedia.org/w/api.php?action=opensearch&format=json&search=${encodeURIComponent(query)}&limit=1`);
      const searchData = await searchRes.json();

      if (!searchData[1]?.length) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.empty(`Topik "${query}" tidak ditemukan di Wikipedia.`));
      }

      const title = searchData[1][0];
      const detailRes = await fetch(`https://id.wikipedia.org/w/api.php?action=query&format=json&prop=extracts|pageimages&exintro&explaintext&exsentences=5&pithumbsize=1000&titles=${encodeURIComponent(title)}`);
      const detailData = await detailRes.json();
      const pages = detailData.query?.pages || {};
      const result = pages[Object.keys(pages)[0]] || {};

      const thumb = result.thumbnail?.source || null;
      const articleUrl = `https://id.wikipedia.org/wiki/${encodeURIComponent(title)}`;

      const teks =
        `『 *WIKIPEDIA* 』\n\n` +
        `📌 ${result.title || title}\n` +
        `${result.extract || "Tidak ada ringkasan teks deskripsi yang tersedia."}\n\n` +
        `🔗 *Tautan Artikel:* ${articleUrl}`;

      if (thumb) {
        await sock.sendMessage(m.from, { image: { url: thumb }, caption: teks }, { quoted: m });
      } else {
        await m.reply(teks);
      }
      await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
    } catch (e) {
      console.error("[WIKI_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply("_Terjadi kendala teknis saat memproses data Wikipedia._");
    }
  },
};

const lens = {
  cmd: ["lens", "googlelens"],
  category: "search",
  desc: "Pencarian gambar melalui Google Lens.",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";
    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim gambar dengan caption perintah ini atau reply gambar yang sudah ada",
          "Pencarian informasi objek visual melalui Google Lens"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await q.download();
      const imageUrl = await uploadMediaCatbox(buffer);
      if (!imageUrl) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error);
      }

      const serpUrl = `https://serpapi.com/search.json?engine=google_lens&url=${encodeURIComponent(imageUrl)}&api_key=${process.env.SERPAPI_KEY}&hl=id&gl=id`;
      const { data } = await axios.get(serpUrl);

      let capt = `『 *GOOGLE LENS RESULTS* 』\n\n`;
      let hasResults = false;

      if (data.knowledge_graph?.length) {
        hasResults = true;
        const kg = data.knowledge_graph[0];
        capt += `*🧠 Knowledge Graph*\n   ◦ *Title:* ${kg.title || "-"}\n${kg.subtitle ? `   ◦ *Subtitle:* ${kg.subtitle}\n` : ""}\n`;
      }

      if (data.exact_matches?.length) {
        hasResults = true;
        capt += `*🎯 Exact Matches*\n`;
        data.exact_matches.slice(0, 3).forEach((v, i) => {
          capt += `*${i + 1}. ${v.title || "Tanpa Judul"}*\n   ◦ *Sumber:* ${v.source || "Tidak diketahui"}\n   ◦ *Tautan:* ${v.link}\n\n`;
        });
      }

      if (data.visual_matches?.length) {
        hasResults = true;
        capt += `*🔍 Visual Matches*\n`;
        data.visual_matches.slice(0, 5).forEach((v, i) => {
          capt += `*${i + 1}. ${v.title || "Tanpa Judul"}*\n   ◦ *Sumber:* ${v.source || "Tidak diketahui"}\n   ◦ *Tautan:* ${v.link}\n\n`;
        });
      }

      if (!hasResults) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply("_Pencarian selesai! Tidak ditemukan hasil yang cocok._");
      }

      await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
      return await m.reply(capt.trim());
    } catch (e) {
      console.error("[GOOGLE_LENS_ERR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(`Terjadi kesalahan sistem internal: ${e.message}`);
    }
  },
};

const pint = {
  cmd: ["pinterest", "pint"],
  category: "search",
  desc: "Cari foto/gambar di Pinterest",
  exec: async (m, { sock, args }) => {
    const query = args.join(" ").trim();
    if (!query) {
      return m.reply(
        res.format(
          m.prefix ?? ".",
          "pint",
          "Elysia",
          "Masukkan kata kunci gambar atau ilustrasi yang ingin dicari",
          "Cari gambar dan foto dari Pinterest"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "🔍", key: m.key } });

    try {
      let pins = [];
      try {
        pins = await getPinterestImages(query, 1);
      } catch (pintErr) {
        console.warn("[PINT_PRIMARY_FALLBACK]", pintErr.message);
      }

      if (!pins.length) {
        pins = await searchPinterestFallback(query);
      }

      if (!pins.length) throw new Error("Tidak ditemukan hasil");

      const used = new Set();
      const selectedPins = [];
      while (selectedPins.length < 5 && used.size < pins.length) {
        const pin = pickUniquePin(m.from, pins);
        if (pin && !used.has(pin.image)) {
          used.add(pin.image);
          selectedPins.push(pin);
        }
      }

      const carousel = await buildCarouselMessage(sock, m.from, selectedPins, query);
      await sock.relayMessage(m.from, carousel.message, {
        messageId: carousel.key.id,
        additionalNodes: [{
          tag: "biz",
          attrs: {},
          content: [{
            tag: "interactive",
            attrs: { type: "native_flow", v: "1" },
            content: [{ tag: "native_flow", attrs: { name: "quick_reply" } }],
          }],
        }],
      });

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error(err.message));
    }
  },
};

export default [google, gimage, jurnal, wikipedia, lens, pint];
