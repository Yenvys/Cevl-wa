import axios from "axios";
import { prepareWAMessageMedia } from "baileys";
import { res } from "../../src/response.js";
import {
  searchStickerPacks,
  getStickerPackDetails,
  downloadAndProcessPack,
} from "../../src/lib/stickerly.js";
import { sendCustomStickerPack } from "../../src/lib/stickerpack.js";

const activeDownloads = new Set();

async function handleAppleDownload(m, sock, query, num) {
  const downloadKey = `${m.sender}_${query}_${num}`;
  if (activeDownloads.has(downloadKey)) return m.reply(res.wait("Download sedang berlangsung, harap tunggu..."));
  activeDownloads.add(downloadKey);

  try {
    if (!global.db) global.db = { data: {} };
    const appleData = global.db.data.appleMusic?.[m.sender];
    let results = appleData?.results || [];
    let searchQuery = appleData?.query || query;

    if (!results.length) {
      const searchUrl = `https://api.omegatech.app/api/Search/Applemusic?action=search&query=${encodeURIComponent(query)}`;
      const { data } = await axios.get(searchUrl, { timeout: 30000 });
      if (!data?.success || !data.data?.results?.length) {
        return m.reply(res.empty(`Lagu "${query}" tidak ditemukan di Apple Music.`));
      }
      results = data.data.results;
      searchQuery = query;
      if (!global.db.data.appleMusic) global.db.data.appleMusic = {};
      global.db.data.appleMusic[m.sender] = { results, query, timestamp: Date.now() };
    }

    const selectedSong = results[num - 1];
    if (!selectedSong) return m.reply(res.empty(`Lagu #${num} tidak ditemukan. Silakan lakukan pencarian ulang.`));

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    const downloadUrl = `https://api.omegatech.app/api/Search/Applemusic?action=download&query=${encodeURIComponent(searchQuery)}&url=${encodeURIComponent(selectedSong.url)}`;
    const { data: dlData } = await axios.get(downloadUrl, { timeout: 60000 });

    if (!dlData?.success || !dlData.data?.downloadUrl) throw new Error("Failed to get download URL");

    const title = dlData.data.title || selectedSong.title;
    await sock.sendMessage(
      m.from,
      {
        audio: { url: dlData.data.downloadUrl },
        mimetype: "audio/mpeg",
        ptt: false,
        fileName: `${title}.mp3`,
        contextInfo: {
          forwardedNewsletterMessageInfo: {
            newsletterJid: "120363401731165846@newsletter",
            serverMessageId: 142,
            newsletterName: "Cevl",
          },
        },
      },
      { quoted: m }
    );

    delete global.db.data.appleMusic?.[m.sender];
  } catch (error) {
    console.error("Download error:", error);
    await m.reply(res.error("Gagal mengunduh lagu dari Apple Music."));
  } finally {
    activeDownloads.delete(downloadKey);
  }
}

const song = {
  cmd: ["song", "apple"],
  category: "search",
  desc: "Search and play music from Apple Music",
  exec: async (m, { sock, query, command }) => {
    if (!query) {
      return m.reply(
        res.format(
          m.prefix ?? ".",
          command,
          "Marshmello Alone",
          "Masukkan judul lagu atau nama musisi yang ingin diputar",
          "Pencarian dan pemutar lagu dari Apple Music"
        )
      );
    }

    const parts = query.split(" ");
    const lastPart = parts[parts.length - 1];
    if (/^\d+$/.test(lastPart)) {
      return await handleAppleDownload(m, sock, parts.slice(0, -1).join(" "), parseInt(lastPart, 10));
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const searchUrl = `https://api.omegatech.app/api/Search/Applemusic?action=search&query=${encodeURIComponent(query)}`;
      const { data } = await axios.get(searchUrl, { timeout: 30000 });
      if (!data?.success || !data.data?.results?.length) {
        return m.reply(res.empty(`Lagu "${query}" tidak ditemukan di Apple Music.`));
      }

      const results = data.data.results;
      const total = data.data.total || results.length;

      if (!global.db) global.db = { data: {} };
      if (!global.db.data.appleMusic) global.db.data.appleMusic = {};
      global.db.data.appleMusic[m.sender] = { results, query, timestamp: Date.now() };

      const buttons = [
        {
          name: "single_select",
          buttonParamsJson: JSON.stringify({
            title: "Select a Song",
            sections: [{
              title: "Select to Download",
              rows: results.slice(0, 5).map((item, i) => ({
                id: `${m.prefix ?? ""}${command} ${query} ${i + 1}`,
                title: `${item.title} - ${item.artist}`,
              })),
            }],
          }),
        },
        {
          name: "cta_url",
          buttonParamsJson: JSON.stringify({
            display_text: "📢 Channel",
            url: "https://whatsapp.com/channel/0029Vb6O1mk6GcGKNYa8yC3J",
            webview_interaction: true,
            icon: "default",
          }),
        },
      ];

      let imageMessage;
      try {
        if (results[0]?.cover) {
          const resp = await axios.get(results[0].cover.replace(".webp", ".jpg"), { responseType: "arraybuffer" });
          const media = await prepareWAMessageMedia({ image: Buffer.from(resp.data) }, { upload: sock.waUploadToServer });
          imageMessage = media.imageMessage;
        }
      } catch {}

      const interactiveMsg = {
        interactiveMessage: {
          header: { title: `${total} Results for "${query}"`, hasMediaAttachment: !!imageMessage, ...(imageMessage && { imageMessage }) },
          body: {
            text: `📌 *Select a song to download:*\n${results.slice(0, 5).map((s, i) => `> ${i + 1}. *${s.title}* - ${s.artist}`).join("\n")}`,
          },
          footer: { text: "_Cevl_" },
          contextInfo: {
            mentionedJid: [m.sender],
            forwardedNewsletterMessageInfo: {
              newsletterJid: "120363401731165846@newsletter",
              serverMessageId: 142,
              newsletterName: "Cevl",
            },
          },
          nativeFlowMessage: { buttons },
        },
      };

      await sock.relayMessage(m.from, interactiveMsg, {
        additionalNodes: [{
          tag: "biz",
          attrs: {},
          content: [{
            tag: "interactive",
            attrs: { type: "native_flow", v: "1" },
            content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }],
          }],
        }],
      });
    } catch (error) {
      console.error("Apple Music Error:", error);
      await m.reply("❌ Error searching Apple Music. Please try again later.");
    }
  },
};

const stickerSessions = new Map();

async function sendStickerPackResult(sock, m, packDetails, metaFallback = {}) {
  const stickerBuffers = await downloadAndProcessPack(packDetails, { maxStickers: 60, concurrency: 5 });
  if (!stickerBuffers || stickerBuffers.length === 0) {
    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
    return m.reply(res.error(`Gagal mengunduh atau mengonversi stiker dari pack *${packDetails.name || metaFallback.name}*.`));
  }

  await sendCustomStickerPack(sock, m.from, stickerBuffers, {
    name: packDetails.name || metaFallback.name,
    publisher: packDetails.author || metaFallback.author,
    quoted: m,
  });

  await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => {});
}

const spsearch = {
  cmd: ["spsearch", "packsearch", "stickerly", "sps", "caristicker", "spacksearch"],
  category: "search",
  desc: "Mencari dan mengunduh sticker pack dari Sticker.ly secara interaktif",

  exec: async (m, { sock, args, query, command }) => {
    const q = String(query || args.join(" ") || "").trim();

    if (!q) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} <kata kunci | link>`,
          ["kucing", "lucu", "https://sticker.ly/s/WTKUQD"],
          "• Bot akan mencari sticker pack di Sticker.ly\n" +
          "• Balas (reply) pesan hasil pencarian dengan nomor urut (1 - 10) untuk mengunduh sticker pack secara otomatis",
          "Mencari dan mengunduh sticker pack dari Sticker.ly"
        )
      );
    }

    let directPackId = null;
    if (q.includes("sticker.ly/s/")) {
      const parts = q.split("sticker.ly/s/")[1];
      directPackId = parts?.split(/[\/\?#\s]/)[0]?.trim().toUpperCase();
    }

    if (directPackId) {
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});

      const packDetails = await getStickerPackDetails(directPackId).catch(() => null);
      if (!packDetails || (packDetails.stickers?.length === 0 && packDetails.resourceFiles?.length === 0)) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
        return m.reply(res.error(`Gagal menemukan sticker pack dengan ID/link *${directPackId}*.`));
      }

      await sock.sendMessage(
        m.from,
        { text: `📦 Menyiapkan dan mengunduh sticker pack *"${packDetails.name}"* (${packDetails.count} stiker) oleh *${packDetails.author}*...\nHarap tunggu sebentar ✨` },
        { quoted: m }
      );

      return sendStickerPackResult(sock, m, packDetails);
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});

    const packs = await searchStickerPacks(q, 10);
    if (!packs || packs.length === 0) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
      return m.reply(res.error(`Tidak ditemukan sticker pack dengan kata kunci *"${q}"* di Sticker.ly. Silakan coba kata kunci lain.`));
    }

    let listText = `📦 HASIL PENCARIAN STICKER.LY\n> Kata Kunci: ${q}\n> Ditemukan: ${packs.length} Sticker Pack\n\n`;
    packs.forEach((p, idx) => {
      const type = p.isAnimated ? "Animasi" : "Statis";
      const cleanName = (p.name || "Sticker Pack").replace(/\*/g, "").replace(/\s+/g, " ").trim();
      const cleanAuthor = (p.author || "Unknown").replace(/\*/g, "").replace(/\s+/g, " ").trim();
      listText += `*${idx + 1}. ${cleanName}*\n> • Author: ${cleanAuthor}\n> • Tipe: ${type} (${p.count} stiker)\n> • ID: ${p.id}\n\n`;
    });
    listText += `> ────────────────────────\n> Balas (reply) pesan ini dengan nomor pilihan (1 - ${packs.length}) untuk mengunduh sticker pack!\n> ⏱️ Sesi pemilihan berlaku selama 2 menit.`;

    const sent = await sock.sendMessage(m.from, { text: listText }, { quoted: m });

    if (stickerSessions.has(m.from)) {
      clearTimeout(stickerSessions.get(m.from).timeout);
    }

    const timeout = setTimeout(() => {
      stickerSessions.delete(m.from);
    }, 120000);

    stickerSessions.set(m.from, {
      messageId: sent?.key?.id,
      sender: m.sender,
      keyword: q,
      packs,
      timeout,
    });

    await sock.sendMessage(m.from, { react: { text: "🔍", key: m.key } }).catch(() => {});
  },

  after: async (m, { sock }) => {
    if (!stickerSessions.has(m.from)) return;
    const session = stickerSessions.get(m.from);

    const quotedId = m.quoted?.id || m.quoted?.key?.id;
    if (!quotedId || quotedId !== session.messageId) return;

    const choice = parseInt(String(m.body || "").trim(), 10);
    if (isNaN(choice) || choice < 1 || choice > session.packs.length) {
      return m.reply(res.warn(`Pilihan tidak valid! Balas dengan nomor urut antara *1 sampai ${session.packs.length}*.`));
    }

    clearTimeout(session.timeout);
    stickerSessions.delete(m.from);

    const selected = session.packs[choice - 1];
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});

    await sock.sendMessage(
      m.from,
      { text: `📦 Menyiapkan dan mengunduh sticker pack *"${selected.name}"* (${selected.count} stiker) oleh *${selected.author}*...\nHarap tunggu sebentar, pack sedang diproses ✨` },
      { quoted: m }
    );

    try {
      let packDetails = await getStickerPackDetails(selected.id).catch(() => null);
      if (!packDetails || (!packDetails.stickers?.length && !packDetails.resourceFiles?.length)) {
        packDetails = selected;
      }
      await sendStickerPackResult(sock, m, packDetails, selected);
    } catch (err) {
      console.error("[STICKERLY DOWNLOAD ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
      return m.reply(res.error(`Terjadi kesalahan saat memproses sticker pack: ${err.message}`));
    }
  },
};

export default [song, spsearch];
