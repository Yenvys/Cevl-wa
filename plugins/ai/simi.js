import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { tmpdir } from "node:os";
import fetch from "node-fetch";
import { GoogleGenAI } from "@google/genai";
import { simsimiChat } from "../../src/scrape/simsimi.js";
import { convertToOpus, convertToStickerWebp, cleanup } from "../../src/helper.js";
import { res } from "../../src/response.js";
import { config } from "../../src/config.js";
import {
  getChatFeature,
  updateChatFeature,
  addSimiTeach,
  findSimiTeachReply,
  listSimiTeach,
  deleteSimiTeach,
  isMessageAllowedByMode,
} from "../../src/database.js";
import { normJid, getQuotedText, isBotAiMessage, isCommandMessage, Tools } from "../../src/utils.js";

const sentSimiMsgIds = new Set();
const chatCooldowns = new Map();

function markSimiMsg(sent) {
  const id = sent?.key?.id;
  if (!id) return;
  if (sentSimiMsgIds.size >= 1000) sentSimiMsgIds.clear();
  sentSimiMsgIds.add(id);
}

async function generateSimiAiFallback(message) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return "";

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = config.geminiModel || "gemini-3.5-flash-lite";
    const resp = await ai.models.generateContent({
      model,
      contents: message,
      config: {
        systemInstruction:
          "Kamu berperan sebagai SimSimi versi teman nongkrong WA Indonesia: ceplas-ceplos, receh, agak tengil tapi lucu, singkat (1-2 kalimat pendek), bahasa gaul santai tanpa markdown/bintang.",
        temperature: 0.95,
      },
    });
    return resp?.text?.trim() || "";
  } catch {
    return "";
  }
}

async function resolveSimiReply(chatJid, message, cfg) {
  const localReply = findSimiTeachReply(chatJid, message);
  if (localReply) return { text: localReply, source: "local" };

  try {
    const remote = await simsimiChat(message, {
      lc: cfg.simiLang || "id",
      free_level: cfg.simiLevel || 4,
    });
    if (remote) return { text: remote, source: "simsimi" };
  } catch (err) {
    console.warn("[SIMI_API_WARN]", err.message);
  }

  const aiReply = await generateSimiAiFallback(message);
  if (aiReply) return { text: aiReply, source: "ai" };

  return { text: "Lagi loading nih otaknya, coba chat lagi bentar ya.", source: "empty" };
}

async function createTtsVnBuffer(text, lang = "id") {
  const clean = String(text || "").replace(/[*_~`]/g, "").trim().slice(0, 200);
  if (!clean) throw new Error("Teks kosong");

  const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang || "id")}&client=tw-ob&q=${encodeURIComponent(clean)}`;
  const response = await fetch(ttsUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
      Referer: "https://translate.google.com/",
    },
  });
  if (!response.ok) throw new Error(`TTS HTTP ${response.status}`);

  const mp3Buffer = Buffer.from(await response.arrayBuffer());
  return convertToOpus(mp3Buffer);
}

async function createBratStickerBuffer(text) {
  const clean = String(text || "").replace(/[*_~`]/g, "").trim();
  if (!clean || clean.length > 75) return null;

  const id = crypto.randomBytes(4).toString("hex");
  const tempPng = path.join(tmpdir(), `simi_brat_${id}.png`);
  let stickerPath = null;
  try {
    const { bratGen } = await import("brat-canvas");
    const buffer = await bratGen(clean, { BLUR: 0 });
    fs.writeFileSync(tempPng, buffer);
    stickerPath = await convertToStickerWebp(tempPng, false);
    return fs.readFileSync(stickerPath);
  } finally {
    cleanup(tempPng, stickerPath);
  }
}

function pickMixMode(replyText) {
  const len = replyText.length;
  const roll = Math.random();
  if (len <= 65 && roll < 0.2) return "sticker";
  if (len <= 200 && roll >= 0.2 && roll < 0.42) return "vn";
  return "text";
}

async function deliverSimiResponse(sock, m, replyText, mode = "text", lang = "id") {
  let effectiveMode = mode === "mix" ? pickMixMode(replyText) : mode;

  if (effectiveMode === "vn") {
    try {
      const opusBuffer = await createTtsVnBuffer(replyText, lang);
      const sent = await sock.sendMessage(
        m.from,
        { audio: opusBuffer, mimetype: "audio/ogg; codecs=opus", ptt: true },
        { quoted: m }
      );
      markSimiMsg(sent);
      return sent;
    } catch (e) {
      console.warn("[SIMI_VN_FALLBACK]", e.message);
      effectiveMode = "text";
    }
  }

  if (effectiveMode === "sticker") {
    try {
      const stickerBuffer = await createBratStickerBuffer(replyText);
      if (stickerBuffer) {
        const sent = await sock.sendMessage(m.from, { sticker: stickerBuffer }, { quoted: m });
        markSimiMsg(sent);
        return sent;
      }
    } catch (e) {
      console.warn("[SIMI_STICKER_FALLBACK]", e.message);
    }
    effectiveMode = "text";
  }

  const sent = await sock.sendMessage(m.from, { text: replyText }, { quoted: m });
  markSimiMsg(sent);
  return sent;
}

function extractSimiModeFlag(rawInput, forcedMode = null) {
  if (forcedMode) return { mode: forcedMode, text: rawInput.trim() };

  let text = String(rawInput || "").trim();
  let mode = "text";

  if (/(?:^|\s)(?:--?vn|-voice)(?=\s|$)/i.test(text)) {
    mode = "vn";
    text = text.replace(/(?:^|\s)(?:--?vn|-voice)(?=\s|$)/gi, " ").trim();
  } else if (/(?:^|\s)(?:--?stiker|--?sticker|-s)(?=\s|$)/i.test(text)) {
    mode = "sticker";
    text = text.replace(/(?:^|\s)(?:--?stiker|--?sticker|-s)(?=\s|$)/gi, " ").trim();
  }

  return { mode, text };
}

async function runSimiCommand(m, sock, { query, text, args, command, forcedMode = null }) {
  const rawInput = (query || text || args?.join(" ") || "").trim();
  const parsed = extractSimiModeFlag(rawInput, forcedMode);
  const targetText = parsed.text || getQuotedText(m);

  if (!targetText) {
    return m.reply(
      res.format(
        m.prefix,
        command,
        ["halo simi", "-vn nyanyi dong", "-stiker apaan sih"],
        "Bisa ketik langsung, tambah flag `-vn` / `-stiker`, atau reply pesan orang.",
        "SimSimi Chat"
      )
    );
  }

  const cfg = getChatFeature(m.from);
  await sock.sendPresenceUpdate(parsed.mode === "vn" ? "recording" : "composing", m.from).catch(() => {});

  const result = await resolveSimiReply(m.from, targetText, cfg);
  await deliverSimiResponse(sock, m, result.text, parsed.mode, cfg.simiLang);
  await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
}

const simi = {
  cmd: ["simi", "simsimi"],
  category: "ai",
  desc: "Ngobrol bareng SimSimi (support kamus lokal, -vn, -stiker, atau reply pesan)",
  exec: async (m, ctx) => runSimiCommand(m, ctx.sock, { ...ctx, forcedMode: null }),
};

const simivn = {
  cmd: ["simivn", "simivoice"],
  category: "ai",
  desc: "Ngobrol bareng SimSimi dengan balasan Voice Note",
  exec: async (m, ctx) => runSimiCommand(m, ctx.sock, { ...ctx, forcedMode: "vn" }),
};

const simistiker = {
  cmd: ["simistiker", "simisticker", "simis"],
  category: "ai",
  desc: "Ngobrol bareng SimSimi dengan balasan stiker brat",
  exec: async (m, ctx) => runSimiCommand(m, ctx.sock, { ...ctx, forcedMode: "sticker" }),
};

const autosimi = {
  cmd: ["autosimi", "simiauto"],
  category: "ai",
  desc: "Atur mode auto-reply & nimbrung SimSimi (teks / VN / stiker / mix)",
  exec: async (m, { args, command }) => {
    if (m.isGroup && !m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const cfg = getChatFeature(m.from);
    const sub = (args[0] || "").toLowerCase();
    const val = (args[1] || "").toLowerCase();

    if (sub === "on" || sub === "off") {
      updateChatFeature(m.from, "autosimi", sub === "on" ? 1 : 0);
      await m.react("✅");
      return m.reply(
        res.success(
          `AutoSimi sekarang *${sub.toUpperCase()}* di chat ini.\n` +
            `Mode: *${cfg.autosimiMode}* | Nimbrung random: *${cfg.autosimiChance}%*`
        )
      );
    }

    if (sub === "mode") {
      if (!["text", "vn", "sticker", "stiker", "mix"].includes(val)) {
        return m.reply(res.format(m.prefix, `${command} mode <text|vn|sticker|mix>`, "mix", "Pilih mode balasan AutoSimi."));
      }
      const normMode = val === "stiker" ? "sticker" : val;
      updateChatFeature(m.from, "autosimiMode", normMode);
      await m.react("✅");
      return m.reply(res.success(`Mode balasan AutoSimi diatur ke *${normMode}*.`));
    }

    if (sub === "chance" || sub === "nimbrung") {
      const pct = Number(args[1]);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return m.reply(res.format(m.prefix, `${command} chance <0-100>`, "15", "0 = hanya nyaut kalau di-reply/tag/panggil 'simi'."));
      }
      const rounded = Math.round(pct);
      updateChatFeature(m.from, "autosimiChance", rounded);
      await m.react("✅");
      return m.reply(
        res.success(
          rounded === 0
            ? "Peluang nimbrung random dimatikan (*0%*). Simi hanya nyaut jika dipanggil/di-reply."
            : `Peluang Simi nimbrung random diatur ke *${rounded}%*.`
        )
      );
    }

    if (sub === "level") {
      const lvl = Number(args[1]);
      if (!Number.isInteger(lvl) || lvl < 1 || lvl > 4) {
        return m.reply(res.format(m.prefix, `${command} level <1-4>`, "4", "1 = paling sopan, 4 = paling bebas/ceplas-ceplos."));
      }
      updateChatFeature(m.from, "simiLevel", lvl);
      await m.react("✅");
      return m.reply(res.success(`Level Simi diatur ke *${lvl}*.`));
    }

    if (sub === "lang" || sub === "bahasa") {
      if (!val || !/^[a-z]{2}$/i.test(val)) {
        return m.reply(res.format(m.prefix, `${command} lang <kode>`, "id", "Contoh: id, en, ja, ko"));
      }
      updateChatFeature(m.from, "simiLang", val);
      await m.react("✅");
      return m.reply(res.success(`Bahasa Simi diatur ke *${val}*.`));
    }

    return m.reply(
      `*STATUS AUTOSIMI*\n` +
        `> Aktif: *${cfg.autosimi ? "ON" : "OFF"}*\n` +
        `> Mode Balasan: *${cfg.autosimiMode}* (text / vn / sticker / mix)\n` +
        `> Peluang Nimbrung: *${cfg.autosimiChance}%*\n` +
        `> Level: *${cfg.simiLevel}* (1-4) | Bahasa: *${cfg.simiLang}*\n\n` +
        `_Cara atur:_\n` +
        `• \`${m.prefix}${command} on\` / \`off\`\n` +
        `• \`${m.prefix}${command} mode <text|vn|sticker|mix>\`\n` +
        `• \`${m.prefix}${command} chance <0-100>\`\n` +
        `• \`${m.prefix}${command} level <1-4>\`\n` +
        `• \`${m.prefix}${command} lang <id|en|ja|ko>\`\n\n` +
        `_Saat ON, Simi otomatis nyaut jika chat me-reply Simi, nge-tag bot, diawali "simi", atau kena peluang nimbrung._`
    );
  },

  before: async (m, { sock, handler }) => {
    if (!m.body?.trim() || m.fromMe || m.from === "status@broadcast") return;
    if (!isMessageAllowedByMode(handler, m)) return;
    if (isCommandMessage(handler, m.body)) return;

    // Jangan tabrakan dengan follow-up reply Gemini, DeepSeek, atau sesi YouTube
    if (m.quoted?.id && isBotAiMessage(m.quoted.id)) return;
    if (sock.ytdlLinkSession?.[m.sender] || sock.ytdlSession?.[m.sender]) return;

    const cfg = getChatFeature(m.from);
    if (!cfg.autosimi) return;

    const rawBody = m.body.trim();
    const botId = normJid(sock.user?.id);
    const botLid = normJid(sock.user?.lid);

    const isReplyToSimi = Boolean(m.quoted?.id && sentSimiMsgIds.has(m.quoted.id));
    const isMentionBot = (m.mentionedJid || []).some((jid) => {
      const n = normJid(jid);
      return n && (n === botId || (botLid && n === botLid));
    });
    const simiCallMatch = rawBody.match(/^(?:(?:hey|eh|oi|woy|hai|halo)\s+)?simi\b[,:!?.\s]*(.*)$/i);

    let isTriggered = isReplyToSimi || isMentionBot || Boolean(simiCallMatch);

    if (!isTriggered && cfg.autosimiChance > 0) {
      const isPureUrl = /^https?:\/\/\S+$/i.test(rawBody);
      if (!isPureUrl && rawBody.length >= 4) {
        isTriggered = Math.random() * 100 < cfg.autosimiChance;
      }
    }

    if (!isTriggered) return;

    const now = Date.now();
    const lastTime = chatCooldowns.get(m.from) || 0;
    if (now - lastTime < 2000) return;
    chatCooldowns.set(m.from, now);

    let promptText = simiCallMatch ? (simiCallMatch[1] || "halo") : rawBody;
    if (isMentionBot && botId) {
      promptText = promptText.replace(new RegExp(`@${botId}`, "g"), "").trim() || "apaan?";
    }
    if (!promptText) promptText = "apa?";

    const isRecording = cfg.autosimiMode === "vn";
    await sock.sendPresenceUpdate(isRecording ? "recording" : "composing", m.from).catch(() => {});
    await Tools.delay(450 + Math.floor(Math.random() * 550));

    const result = await resolveSimiReply(m.from, promptText, cfg);
    await deliverSimiResponse(sock, m, result.text, cfg.autosimiMode, cfg.simiLang);
    await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
  },
};

const simiteach = {
  cmd: ["simiteach", "teachsimi", "ajarinsimi", "similist"],
  category: "ai",
  desc: "Ajari Simi inside-joke lokal per chat (cek kamus lokal dulu sebelum ke SimSimi)",
  exec: async (m, { args, query, command }) => {
    const raw = (query || args?.join(" ") || "").trim();
    const sub = (args[0] || "").toLowerCase();

    if (command === "similist" || sub === "list") {
      const rows = listSimiTeach(m.from);
      if (!rows.length) {
        return m.reply(res.empty(`Belum ada kamus lokal di chat ini.\nTambah pakai: *${m.prefix}simiteach kata pemicu | balasan*`));
      }
      const lines = rows.slice(0, 40).map((r) => `• *#${r.id}* \`${r.trigger_raw}\` → ${r.reply}`);
      return m.reply(`*KAMUS SIMI LOKAL (${rows.length})*\n\n${lines.join("\n")}\n\n_Hapus: ${m.prefix}simiteach del <id>_`);
    }

    if (sub === "del" || sub === "hapus" || sub === "delete") {
      const target = args.slice(1).join(" ").trim();
      if (!target) return m.reply(res.format(m.prefix, `${command} del <id|pemicu>`, "1"));
      const deleted = deleteSimiTeach(m.from, target);
      if (!deleted) return m.reply(res.empty("Data kamus tidak ditemukan."));
      await m.react("🗑️");
      return m.reply(res.success(`Berhasil menghapus *${deleted}* entri dari kamus Simi.`));
    }

    let scope = m.from;
    let body = raw;
    if (/^-global\b/i.test(body)) {
      if (!m.isOwner) return m.reply(res.owner);
      scope = "GLOBAL";
      body = body.replace(/^-global\b/i, "").trim();
    }

    let triggerPart = "";
    let replyPart = "";

    const sepMatch = body.match(/^([\s\S]+?)\s*(?:\||=>)\s*([\s\S]+)$/);
    if (sepMatch) {
      triggerPart = sepMatch[1].trim();
      replyPart = sepMatch[2].trim();
    } else if (m.quoted && body) {
      // Reply pesan target lalu ketik: .simiteach pemicu
      triggerPart = body;
      replyPart = getQuotedText(m);
    }

    if (!triggerPart || !replyPart) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["pagi | pagi juga bre, udah ngopi?", "info mabar => gasken jam 8 malam"],
          "Atau reply pesan balasan lalu ketik `.simiteach <kata pemicu>`.\n" +
            `• Lihat daftar: \`${m.prefix}${command} list\`\n` +
            `• Hapus entri: \`${m.prefix}${command} del <id>\``,
          "Ajari Simi Kamus Lokal"
        )
      );
    }

    const id = addSimiTeach(scope, triggerPart, replyPart, m.sender);
    await m.react("✅");
    return m.reply(
      res.success(
        `Simi udah hapal${scope === "GLOBAL" ? " (Global)" : ""}!\n` +
          `> *ID:* #${id}\n` +
          `> *Kalau ada yg bilang:* ${triggerPart}\n` +
          `> *Simi jawab:* ${replyPart}`
      )
    );
  },
};

export default [simi, simivn, simistiker, autosimi, simiteach];
