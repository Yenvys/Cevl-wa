import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import axios from "axios";
import sharp from "sharp";
import {
  downloadContentFromMessage,
  downloadMediaMessage,
  generateWAMessageFromContent,
  jidNormalizedUser,
  prepareWAMessageMedia,
} from "baileys";
import { config } from "../../src/config.js";
import { audioStickerCache, ensureAudioStickerPatched, getRawMessageFromStoreById, store } from "../../src/helper.js";
import { res } from "../../src/response.js";
import { getInputText } from "../../src/utils.js";

const SETTINGS_FILE = path.join(process.cwd(), "data", "broadcast_gc.json");
const DEFAULT_NEWSLETTER_JID = "120363401731165846@newsletter";
const STICKER_WEBP_PATH = path.join(process.cwd(), "data", "rc-sticker.webp");
const DB_PATH = path.join(process.cwd(), "data", "rc-sticker.json");

let cachedStickerMessage = null;
let cachedStickerTime = 0;

function getBcSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
  } catch {}
  return { excluded: [] };
}

function saveBcSettings(data) {
  try {
    const dir = path.dirname(SETTINGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("[BROADCAST SETTINGS SAVE ERROR]", err.message);
  }
}

const broadcastgcPlugin = {
  cmd: ["broadcastgc", "bcgc"],
  category: "owner",
  desc: "Siarkan pesan/media ke seluruh grup bot beserta pengaturan daftar grup",
  exec: async (m, { sock, text, query, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const sub = (args?.[0] || "").toLowerCase();
    const settings = getBcSettings();

    if (sub === "list" || sub === "--list") {
      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      try {
        const groups = await sock.groupFetchAllParticipating();
        const groupList = Object.values(groups || {});
        if (!groupList.length) {
          await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
          return m.reply(res.warn("Bot belum bergabung ke grup manapun."));
        }

        let out = `*DAFTAR GRUP AKTIF BOT (${groupList.length} Grup)*\n\n`;
        groupList.forEach((g, idx) => {
          const status = settings.excluded.includes(g.id) ? "[Dikecualikan]" : "[Aktif Siaran]";
          out += `*${idx + 1}. ${g.subject || "Tanpa Nama"}*\n> JID: \`${g.id}\`\n> Member: ${g.participants?.length || 0} | Status: ${status}\n\n`;
        });
        out += `_Gunakan \`${m.prefix + command} toggle <nomor/JID>\` untuk mengaktifkan/mengecualikan grup._`;

        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(out.trim());
      } catch (err) {
        console.error("[BROADCAST GC LIST ERROR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal memuat daftar grup: ${err.message}`));
      }
    }

    if (["toggle", "exclude", "include"].includes(sub)) {
      const targetParam = (args[1] || "").trim();
      if (!targetParam) {
        return m.reply(res.format(m.prefix, `${command} toggle`, "1 atau 120363xxx@g.us", "Ketik nomor urut dari daftar grup (.broadcastgc list) atau langsung masukkan JID grup.", "Toggle Pengecualian Grup Broadcast"));
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      try {
        const groups = await sock.groupFetchAllParticipating();
        const groupList = Object.values(groups || {});
        let targetJid = "";
        let targetSubject = "";

        if (/^\d+$/.test(targetParam)) {
          const idx = parseInt(targetParam, 10) - 1;
          if (idx >= 0 && idx < groupList.length) {
            targetJid = groupList[idx].id;
            targetSubject = groupList[idx].subject;
          }
        } else if (targetParam.endsWith("@g.us")) {
          targetJid = targetParam;
          targetSubject = groups[targetParam]?.subject || targetParam;
        }

        if (!targetJid) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply(res.warn(`Grup dengan target "${targetParam}" tidak ditemukan di daftar grup bot.`));
        }

        if (settings.excluded.includes(targetJid)) {
          settings.excluded = settings.excluded.filter((id) => id !== targetJid);
          saveBcSettings(settings);
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return m.reply(res.success(`Grup *${targetSubject}* berhasil diaktifkan kembali untuk menerima broadcast.`));
        }

        settings.excluded.push(targetJid);
        saveBcSettings(settings);
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success(`Grup *${targetSubject}* berhasil dikecualikan dari daftar broadcast.`));
      } catch (err) {
        console.error("[BROADCAST GC TOGGLE ERROR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal mengubah status grup: ${err.message}`));
      }
    }

    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";
    const isMedia = /image|video|audio/.test(mime);
    const rawContent = getInputText(m, { query, text, args });

    if (!rawContent && !isMedia) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Halo semuanya! Ada pengumuman penting hari ini.",
          "Opsi perintah:\n• .broadcastgc list (Melihat daftar & status grup)\n• .broadcastgc toggle <no/JID> (Kecualikan/aktifkan grup)",
          "Broadcast Pesan ke Grup"
        )
      );
    }

    const waitMsg = await m.reply("_Memulai pengiriman siaran ke grup aktif..._");

    try {
      const groups = await sock.groupFetchAllParticipating();
      const groupList = Object.values(groups || {});
      if (!groupList.length) return sock.sendMessage(m.from, { text: res.warn("Bot belum bergabung ke grup manapun."), edit: waitMsg.key });

      const eligibleGroups = groupList.filter((g) => !settings.excluded.includes(g.id));
      if (!eligibleGroups.length) {
        return sock.sendMessage(m.from, { text: res.warn("Semua grup sedang dalam status dikecualikan pada daftar pengaturan."), edit: waitMsg.key });
      }

      let success = 0;
      let failed = 0;
      const botName = config.botName || "Cevl";
      const broadcastCaption = [`*PENGUMUMAN RESMI [ ${botName.toUpperCase()} ]*`, "", rawContent, "", "> Disiarkan langsung oleh Owner Bot"].join("\n");

      let mediaBuffer = null;
      let mediaType = "";
      if (isMedia && q) {
        mediaBuffer = await downloadMediaMessage({ key: { id: q.id, remoteJid: m.from }, message: q.message || q }, "buffer").catch(() => null);
        if (/image/.test(mime)) mediaType = "image";
        else if (/video/.test(mime)) mediaType = "video";
        else if (/audio/.test(mime)) mediaType = "audio";
      }

      for (const g of eligibleGroups) {
        try {
          if (mediaBuffer && mediaType === "image") await sock.sendMessage(g.id, { image: mediaBuffer, caption: broadcastCaption });
          else if (mediaBuffer && mediaType === "video") await sock.sendMessage(g.id, { video: mediaBuffer, caption: broadcastCaption });
          else if (mediaBuffer && mediaType === "audio") {
            await sock.sendMessage(g.id, { audio: mediaBuffer, mimetype: mime, ptt: false });
            if (rawContent) await sock.sendMessage(g.id, { text: broadcastCaption });
          } else {
            await sock.sendMessage(g.id, { text: broadcastCaption });
          }
          success++;
          await new Promise((r) => setTimeout(r, 900));
        } catch {
          failed++;
        }
      }

      const report =
        `*LAPORAN SIARAN GRUP*\n\n` +
        `> *Total Grup:* ${groupList.length}\n` +
        `> *Target Aktif:* ${eligibleGroups.length}\n` +
        `> *Dikecualikan:* ${settings.excluded.length}\n` +
        `> *Terkirim:* ${success}\n` +
        `> *Gagal:* ${failed}`;

      return sock.sendMessage(m.from, { text: report.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[BROADCAST GC ERROR]", e);
      return sock.sendMessage(m.from, { text: res.error(`Terjadi kesalahan saat broadcast: ${e.message}`), edit: waitMsg.key });
    }
  },
};

const unwrapMessage = (obj) => {
  let cur = obj;
  for (let i = 0; i < 6 && cur; i++) {
    const next =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.viewOnceMessage?.message ||
      cur.documentWithCaptionMessage?.message ||
      cur.editedMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur || {};
};

const dlStream = async (msgNode, type) => {
  const stream = await downloadContentFromMessage(msgNode, type);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
};

const tochannelPlugin = {
  cmd: ["tochannel", "tch", "saluran", "toch"],
  category: "owner",
  desc: "Meneruskan pesan, media, atau stiker audio ke saluran (newsletter)",
  exec: async (m, { sock, command }) => {
    if (!m.isOwner) return m.reply(res.owner);
    if (!m.quoted) {
      return m.reply(res.format(m.prefix, command, ["", "caption baru", "120363xxx@newsletter"], "Reply pesan, media, atau stiker audio yang ingin diteruskan ke saluran", "Meneruskan pesan, media, atau stiker audio ke saluran (newsletter)"));
    }

    const defaultChannel = config.newsletterJid || global.idch || DEFAULT_NEWSLETTER_JID;
    let chJid = defaultChannel;
    let customCaption = (m.query || "").trim();

    const firstArg = (m.args[0] || "").trim();
    if (firstArg.endsWith("@newsletter")) {
      chJid = firstArg;
      customCaption = m.args.slice(1).join(" ").trim();
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const q = m.quoted;
      const rawMessage = q.message || {};
      const unwrapped = unwrapMessage(rawMessage);
      const qMsg = q.msg || unwrapped[q.type] || unwrapped;

      let stc = unwrapped.stickerMessage || (q.type === "stickerMessage" ? qMsg : null) || unwrapped.audioStickerMessage?.message?.stickerMessage || rawMessage.stickerMessage;
      let aud = stc?.audioMessage || unwrapped.audioStickerMessage?.message?.stickerMessage?.audioMessage || rawMessage.audioStickerMessage?.message?.stickerMessage?.audioMessage || qMsg?.audioMessage;

      let cachedAudioInfo = null;
      if (stc) {
        if (q.id && (audioStickerCache?.has(q.id) || global.audioStickerCache?.has(q.id))) {
          cachedAudioInfo = audioStickerCache?.get(q.id) || global.audioStickerCache?.get(q.id);
        }
        const sha = stc.fileSha256;
        if (!cachedAudioInfo && sha) {
          const shaHex = Buffer.isBuffer(sha) ? sha.toString("hex") : Buffer.from(sha, "base64").toString("hex");
          if (audioStickerCache?.has(shaHex) || global.audioStickerCache?.has(shaHex)) {
            cachedAudioInfo = audioStickerCache?.get(shaHex) || global.audioStickerCache?.get(shaHex);
          }
        }
      }

      if (cachedAudioInfo) {
        stc = cachedAudioInfo.stickerMessage || stc;
        aud = cachedAudioInfo.audioMessage || aud;
      }

      if (stc) {
        let sBuf = cachedAudioInfo?.stickerBuffer || null;
        if (!sBuf) {
          sBuf = await dlStream(stc, "sticker").catch(() => q.download?.());
          if (!sBuf) {
            sBuf = await downloadMediaMessage({ key: { remoteJid: m.from, id: q.id }, message: { stickerMessage: stc } }, "buffer", {}, { reuploadRequest: sock?.updateMediaMessage }).catch(() => null);
          }
        }

        let aBuf = cachedAudioInfo?.audioBuffer || null;
        if (!aBuf && aud) {
          aBuf = await dlStream(aud, "audio").catch(() => null);
          if (!aBuf) {
            aBuf = await downloadMediaMessage({ key: { remoteJid: m.from, id: q.id }, message: { audioMessage: aud } }, "buffer", {}, { reuploadRequest: sock?.updateMediaMessage }).catch(() => null);
          }
        }

        if (!sBuf) throw new Error("Gagal mengunduh berkas stiker.");
        const isAnimated = Boolean(stc.isAnimated || cachedAudioInfo?.isAnimated);

        if (aud || aBuf) {
          if (!aBuf) throw new Error("Gagal mengunduh audio dari stiker audio.");
          await ensureAudioStickerPatched();

          const [sMed, aMed] = await Promise.all([
            prepareWAMessageMedia({ sticker: sBuf, isAnimated }, { upload: sock.waUploadToServer, jid: chJid }),
            prepareWAMessageMedia({ audio: aBuf, mimetype: aud?.mimetype || "audio/ogg; codecs=opus", ptt: aud?.ptt ?? true }, { upload: sock.waUploadToServer, jid: chJid }),
          ]);

          sMed.stickerMessage.isAnimated = isAnimated;
          sMed.stickerMessage.audioMessage = aMed.audioMessage;

          const payload = { _proto_: sMed, audioStickerMessage: { message: sMed }, messageContextInfo: { messageSecret: randomBytes(32) } };
          Object.setPrototypeOf(payload, sMed);

          await sock.relayMessage(chJid, payload, {});
          await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
          return m.reply(res.success("Stiker audio berhasil diteruskan ke saluran!"));
        }

        const sMed = await prepareWAMessageMedia({ sticker: sBuf, isAnimated }, { upload: sock.waUploadToServer, jid: chJid });
        sMed.stickerMessage.isAnimated = isAnimated;
        const msg = generateWAMessageFromContent(chJid, { stickerMessage: sMed.stickerMessage }, { userJid: sock.user?.id });
        await sock.relayMessage(chJid, msg.message, { messageId: msg.key.id });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success("Stiker berhasil diteruskan ke saluran!"));
      }

      if (q.type === "imageMessage" || unwrapped.imageMessage) {
        const imgNode = unwrapped.imageMessage || qMsg;
        const buf = await q.download?.();
        if (!buf) throw new Error("Gagal mengunduh berkas gambar.");
        await sock.sendMessage(chJid, { image: buf, caption: customCaption || imgNode.caption || "" });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success("Gambar berhasil diteruskan ke saluran!"));
      }

      if (q.type === "videoMessage" || unwrapped.videoMessage) {
        const vidNode = unwrapped.videoMessage || qMsg;
        const buf = await q.download?.();
        if (!buf) throw new Error("Gagal mengunduh berkas video.");
        await sock.sendMessage(chJid, { video: buf, caption: customCaption || vidNode.caption || "", gifPlayback: Boolean(vidNode.gifPlayback) });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success("Video berhasil diteruskan ke saluran!"));
      }

      if (q.type === "audioMessage" || unwrapped.audioMessage) {
        const audNode = unwrapped.audioMessage || qMsg;
        const buf = await q.download?.();
        if (!buf) throw new Error("Gagal mengunduh berkas audio.");
        await sock.sendMessage(chJid, { audio: buf, mimetype: audNode.mimetype || "audio/ogg; codecs=opus", ptt: audNode.ptt ?? true });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success("Audio berhasil diteruskan ke saluran!"));
      }

      if (q.type === "documentMessage" || unwrapped.documentMessage) {
        const docNode = unwrapped.documentMessage || qMsg;
        const buf = await q.download?.();
        if (!buf) throw new Error("Gagal mengunduh berkas dokumen.");
        await sock.sendMessage(chJid, {
          document: buf,
          mimetype: docNode.mimetype || "application/octet-stream",
          fileName: docNode.fileName || "file",
          caption: customCaption || docNode.caption || "",
        });
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
        return m.reply(res.success("Dokumen berhasil diteruskan ke saluran!"));
      }

      let text = q.text || qMsg?.text || unwrapped.conversation || "";
      if (customCaption) text = text ? `${customCaption}\n\n${text}` : customCaption;
      if (!text) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.empty("Tidak ada teks, media, atau stiker audio yang dapat diteruskan."));
      }

      await sock.sendMessage(chJid, { text });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success("Pesan teks berhasil diteruskan ke saluran!"));
    } catch (err) {
      console.error("[TOCHANNEL_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      if (err.message?.includes("not-authorized") || err.message?.includes("403")) {
        return m.reply(res.warn("Bot bukan admin di saluran tujuan! Pastikan bot sudah menjadi admin di saluran tersebut."));
      }
      return m.reply(res.error(`Gagal meneruskan ke saluran: ${err.message || "Terjadi kesalahan internal"}`));
    }
  },
};

const toWebp = (input) =>
  sharp(input, { animated: true })
    .resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90 })
    .toBuffer();

const loadStickerJson = () => {
  try {
    if (!fs.existsSync(DB_PATH)) return null;
    const s = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    for (const k of ["mediaKey", "fileSha256", "fileEncSha256"]) if (s[k]) s[k] = Buffer.from(s[k], "base64");
    if (s.audioMessage) {
      for (const k of ["mediaKey", "fileSha256", "fileEncSha256"]) {
        if (s.audioMessage[k]) s.audioMessage[k] = Buffer.from(s.audioMessage[k], "base64");
      }
    }
    return s;
  } catch {
    return null;
  }
};

const saveStickerJson = (st) => {
  const serializeNode = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v == null || k === "contextInfo" || k === "pngThumbnail") continue;
      if (k === "audioMessage" && typeof v === "object") out[k] = serializeNode(v);
      else out[k] = Buffer.isBuffer(v) || v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v;
    }
    return out;
  };
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(serializeNode(st), null, 2));
};

const getQuotedSticker = (q) => {
  if (!q) return null;
  if (q.type === "stickerMessage" && q.msg) return q.msg;
  const raw = q.message || {};
  return raw.stickerMessage || q.msg?.stickerMessage || raw.audioStickerMessage?.message?.stickerMessage || (q.mimetype?.includes("webp") ? q.msg : null);
};

const rcPlugin = {
  cmd: ["reactsticker", "rc", "rsticker", "stikerreact"],
  category: "owner",
  desc: "Kirim stiker reply (Sticker Reaction / STICKER_ANNOTATION) ke pesan target",
  exec: async (m, { sock, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    let input = (m.query || "").trim();
    let count = 1;
    const mc = input.match(/(?:^|\s)(\d{1,3})x?(?=\s|$)/i);
    if (mc && !/^set$/i.test(input)) {
      count = Math.min(Math.max(parseInt(mc[1], 10), 1), 50);
      input = input.replace(mc[0], " ").trim();
    }

    if (/^set$/i.test(input)) {
      const targetNode = m.quoted || m;
      const isStickerMsg =
        targetNode?.type === "stickerMessage" ||
        targetNode?.mtype === "stickerMessage" ||
        Boolean(targetNode?.msg?.mimetype?.includes("webp")) ||
        Boolean(targetNode?.mimetype?.includes("webp"));
      const isImageMsg =
        targetNode?.type === "imageMessage" ||
        targetNode?.mtype === "imageMessage" ||
        Boolean(targetNode?.msg?.mimetype?.includes("image")) ||
        Boolean(targetNode?.mimetype?.includes("image"));
      const st = getQuotedSticker(targetNode);

      if (!st && !isStickerMsg && !isImageMsg) {
        return m.reply(res.warn(`Reply stiker atau foto yang ingin disimpan sebagai default dengan perintah *${m.prefix ?? "."}${command} set*`));
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});
      try {
        let buffer = typeof targetNode.download === "function" ? await targetNode.download().catch(() => null) : null;
        if (buffer && Buffer.isBuffer(buffer) && buffer.length > 0) {
          if (!buffer.toString("ascii", 0, 4).includes("RIFF")) buffer = await toWebp(buffer);
          fs.mkdirSync(path.dirname(STICKER_WEBP_PATH), { recursive: true });
          fs.writeFileSync(STICKER_WEBP_PATH, buffer);
          const media = await prepareWAMessageMedia({ sticker: buffer }, { upload: sock.waUploadToServer }).catch(() => null);
          const chosen = media?.stickerMessage || st;
          if (chosen) {
            cachedStickerMessage = chosen;
            cachedStickerTime = Date.now();
            saveStickerJson(chosen);
          }
        } else if (st) {
          saveStickerJson(st);
          cachedStickerMessage = st;
          cachedStickerTime = Date.now();
        }
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => {});
        return m.reply(res.success("Stiker default reaction (*.rc*) berhasil disimpan!"));
      } catch (e) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
        return m.reply(res.error(`Gagal menyimpan stiker: ${e.message}`));
      }
    }

    if (!m.quoted) {
      return m.reply(
        res.format(
          m.prefix,
          `${command} [jumlah / url / set]`,
          ["", "5", "https://.../stiker.webp", "set"],
          "• Balas (reply) pesan target untuk mengirim stiker reply (Sticker Reaction)\n" +
            "• Balas (reply) stiker dengan `.rc set` untuk mengatur stiker default\n" +
            "• Tambahkan angka (misal `.rc 5`) untuk mengirim stiker berulang",
          "Kirim stiker reply (Sticker Reaction) ke pesan target"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => {});

    try {
      let stickerMessage = null;
      let stickerBuffer = null;

      if (/^https?:\/\//i.test(input)) {
        if (/mmg\.whatsapp\.net|\.enc(\?|$)/i.test(input)) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
          return m.reply(res.warn("Tautan .enc WhatsApp terenkripsi (membutuhkan mediaKey). Kirim stiker ke chat lalu reply dengan .rc set."));
        }
        const resp = await axios.get(input, { responseType: "arraybuffer", timeout: 30000, headers: { "User-Agent": "Mozilla/5.0" } });
        try {
          stickerBuffer = await toWebp(Buffer.from(resp.data));
        } catch {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
          return m.reply(res.warn("Berkas dari URL bukan berkas gambar atau stiker yang valid."));
        }
        const media = await prepareWAMessageMedia({ sticker: stickerBuffer }, { upload: sock.waUploadToServer }).catch(() => null);
        stickerMessage = media?.stickerMessage;
      } else {
        if (fs.existsSync(STICKER_WEBP_PATH)) stickerBuffer = fs.readFileSync(STICKER_WEBP_PATH);
        if (cachedStickerMessage && Date.now() - cachedStickerTime < 24 * 3600 * 1000) stickerMessage = cachedStickerMessage;
        if (!stickerMessage) {
          stickerMessage = loadStickerJson();
          if (stickerMessage) {
            cachedStickerMessage = stickerMessage;
            cachedStickerTime = Date.now();
          }
        }
        if (!stickerMessage && stickerBuffer) {
          const media = await prepareWAMessageMedia({ sticker: stickerBuffer }, { upload: sock.waUploadToServer }).catch(() => null);
          if (media?.stickerMessage) {
            stickerMessage = media.stickerMessage;
            cachedStickerMessage = media.stickerMessage;
            cachedStickerTime = Date.now();
            saveStickerJson(media.stickerMessage);
          }
        }
        if (!stickerBuffer && !stickerMessage) {
          await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } }).catch(() => {});
          return m.reply(res.warn(`Belum ada stiker default. Reply sebuah stiker lalu ketik *${m.prefix ?? "."}${command} set* terlebih dahulu.`));
        }
      }

      const botJid = jidNormalizedUser(sock.user?.id);
      const stanzaId = m.quoted.id || m.quoted.key?.id;
      const rawStore = getRawMessageFromStoreById(stanzaId);

      let isFromMe = false;
      if (rawStore?.key?.fromMe !== undefined) isFromMe = Boolean(rawStore.key.fromMe);
      else if (typeof m.quoted.fromMe === "boolean") isFromMe = m.quoted.fromMe;
      else if (m.quoted.key?.fromMe !== undefined) isFromMe = Boolean(m.quoted.key.fromMe);
      else if (m.quoted.sender && jidNormalizedUser(m.quoted.sender) === botJid) isFromMe = true;
      else if (m.quoted.participant && jidNormalizedUser(m.quoted.participant) === botJid) isFromMe = true;
      else if (!m.isGroup) isFromMe = stanzaId?.startsWith("3EB0") || stanzaId?.startsWith("BAE5") || Boolean(m.quoted.fromMe);

      const parentKey = { remoteJid: m.from, fromMe: isFromMe, id: stanzaId };
      if (m.isGroup && !isFromMe) {
        const participant = m.quoted.participant || m.quoted.sender || m.quoted.key?.participant;
        if (participant) parentKey.participant = participant;
      }

      const finalBuffer = stickerBuffer || (fs.existsSync(STICKER_WEBP_PATH) ? fs.readFileSync(STICKER_WEBP_PATH) : null);
      if (!stickerMessage && finalBuffer) {
        const media = await prepareWAMessageMedia({ sticker: finalBuffer }, { upload: sock.waUploadToServer }).catch(() => null);
        if (media?.stickerMessage) {
          stickerMessage = media.stickerMessage;
          cachedStickerMessage = media.stickerMessage;
          cachedStickerTime = Date.now();
          saveStickerJson(media.stickerMessage);
        }
      }

      if (!stickerMessage) throw new Error("Gagal memuat atau menyiapkan stiker untuk reaction.");

      for (let i = 0; i < count; i++) {
        const fullMsg = generateWAMessageFromContent(
          m.from,
          { stickerMessage, messageContextInfo: { messageAssociation: { associationType: 11, parentMessageKey: parentKey } } },
          { userJid: sock.user?.id }
        );
        await sock.relayMessage(m.from, fullMsg.message, { messageId: fullMsg.key.id });
        if (fullMsg.key?.id) {
          store.messages.set(fullMsg.key.id, fullMsg.message);
          store.rawMessages.set(fullMsg.key.id, fullMsg);
        }
        if (i < count - 1) await new Promise((r) => setTimeout(r, 600));
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => {});
    } catch (err) {
      console.error("[RC_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
      return m.reply(res.error(`Gagal mengirim reply stiker: ${err.message || ""}`));
    }
  },
};

export default [broadcastgcPlugin, tochannelPlugin, rcPlugin];
