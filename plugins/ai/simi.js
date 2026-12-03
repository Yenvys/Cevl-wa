import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { tmpdir } from "node:os";
import fetch from "node-fetch";
import { simsimiChat } from "../../src/scrape/simsimi.js";
import {
  addSimiTeach,
  deleteSimiTeach,
  findSimiTeachReply,
  getChatFeature,
  isMessageAllowedByMode,
  listSimiTeach,
  updateChatFeature,
} from "../../src/database.js";
import { cleanup, convertToOpus, convertToStickerWebp } from "../../src/helper.js";
import { res } from "../../src/response.js";
import { getQuotedText, isBotAiMessage, isCommandMessage, normJid, Tools } from "../../src/utils.js";

const sentSimiMsgIds = new Set();
const chatCooldowns = new Map();

function markSimiMsg(sent) {
  const id = sent?.key?.id;
  if (!id) return;
  if (sentSimiMsgIds.size >= 1000) sentSimiMsgIds.clear();
  sentSimiMsgIds.add(id);
}

async function resolveSimiReply(chatJid, message, cfg) {
  const localReply = findSimiTeachReply(chatJid, message);
  if (localReply) return localReply;

  const reply = await simsimiChat(message, {
    lc: cfg.simiLang || "id",
    free_level: cfg.simiLevel || 4,
  });

  if (!reply) throw new Error("SimSimi belum ngasih balasan, coba lagi bentar.");
  return reply;
}

async function createTtsVnBuffer(text, lang = "id") {
  const clean = String(text || "").replace(/[*_~`]/g, "").trim().slice(0, 220);
  if (!clean) throw new Error("Teks kosong untuk Voice Note.");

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

function extractSimiModeFlag(rawInput) {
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

async function handleTtsSubcommand(m, sock, args) {
  const cfg = getChatFeature(m.from);
  let lang = cfg.simiLang || "id";
  let text = "";

  if (args.length >= 2 && /^[a-z]{2}$/i.test(args[0])) {
    lang = args[0].toLowerCase();
    text = args.slice(1).join(" ").trim();
  } else {
    text = args.join(" ").trim();
  }

  if (!text) text = getQuotedText(m);
  if (!text) {
    return m.reply(
      res.format(
        m.prefix,
        "simi tts <teks>",
        ["halo semuanya", "en good morning"],
        "Atau reply pesan teks untuk diubah jadi Voice Note."
      )
    );
  }

  await sock.sendPresenceUpdate("recording", m.from).catch(() => {});
  const opusBuffer = await createTtsVnBuffer(text, lang);
  await sock.sendMessage(m.from, { audio: opusBuffer, mimetype: "audio/ogg; codecs=opus", ptt: true }, { quoted: m });
  await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
}

async function handleTeachSubcommand(m, args, rawRest) {
  const sub = (args[0] || "").toLowerCase();

  if (sub === "list") {
    const rows = listSimiTeach(m.from);
    if (!rows.length) return m.reply(res.empty("Belum ada kamus custom di chat ini."));
    const lines = rows.slice(0, 40).map((r) => `• *#${r.id}* \`${r.trigger_raw}\` → ${r.reply}`);
    return m.reply(`*KAMUS SIMI (${rows.length})*\n\n${lines.join("\n")}\n\n_Hapus: ${m.prefix}simi teach del <id>_`);
  }

  if (sub === "del" || sub === "hapus") {
    const target = args.slice(1).join(" ").trim();
    if (!target) return m.reply(res.format(m.prefix, "simi teach del <id|pemicu>", "1"));
    const deleted = deleteSimiTeach(m.from, target);
    if (!deleted) return m.reply(res.empty("Data kamus tidak ditemukan."));
    await m.react("🗑️");
    return m.reply(res.success(`Berhasil menghapus *${deleted}* entri.`));
  }

  let scope = m.from;
  let body = rawRest;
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
    triggerPart = body;
    replyPart = getQuotedText(m);
  }

  if (!triggerPart || !replyPart) {
    return m.reply(
      res.format(
        m.prefix,
        "simi teach <pemicu> | <balasan>",
        ["pagi | pagi juga bre", "list", "del 1"],
        "Atau reply pesan target lalu ketik `.simi teach <pemicu>`."
      )
    );
  }

  const id = addSimiTeach(scope, triggerPart, replyPart, m.sender);
  await m.react("✅");
  return m.reply(res.success(`Tersimpan (#${id}): \`${triggerPart}\` → ${replyPart}`));
}

async function handleAutoSubcommand(m, args) {
  if (m.isGroup && !m.isOwner && !m.isAdmin) return m.reply(res.admin);
  const cfg = getChatFeature(m.from);
  const sub = (args[0] || "").toLowerCase();
  const val = (args[1] || "").toLowerCase();

  if (sub === "on" || sub === "off") {
    updateChatFeature(m.from, "autosimi", sub === "on" ? 1 : 0);
    await m.react("✅");
    return m.reply(res.success(`Auto-nimbrung Simi sekarang *${sub.toUpperCase()}*.`));
  }

  if (sub === "mode") {
    if (!["text", "vn", "sticker", "stiker", "mix"].includes(val)) {
      return m.reply(res.format(m.prefix, "simi auto mode <text|vn|sticker|mix>", "mix"));
    }
    const normMode = val === "stiker" ? "sticker" : val;
    updateChatFeature(m.from, "autosimiMode", normMode);
    await m.react("✅");
    return m.reply(res.success(`Mode balasan auto Simi diatur ke *${normMode}*.`));
  }

  if (sub === "chance" || sub === "nimbrung") {
    const pct = Number(args[1]);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return m.reply(res.format(m.prefix, "simi auto chance <0-100>", "15"));
    }
    const rounded = Math.round(pct);
    updateChatFeature(m.from, "autosimiChance", rounded);
    await m.react("✅");
    return m.reply(res.success(`Peluang nimbrung random diatur ke *${rounded}%*.`));
  }

  if (sub === "level") {
    const lvl = Number(args[1]);
    if (!Number.isInteger(lvl) || lvl < 1 || lvl > 4) {
      return m.reply(res.format(m.prefix, "simi auto level <1-4>", "4"));
    }
    updateChatFeature(m.from, "simiLevel", lvl);
    await m.react("✅");
    return m.reply(res.success(`Level Simi diatur ke *${lvl}*.`));
  }

  if (sub === "lang" || sub === "bahasa") {
    if (!val || !/^[a-z]{2}$/i.test(val)) return m.reply(res.format(m.prefix, "simi auto lang <kode>", "id"));
    updateChatFeature(m.from, "simiLang", val);
    await m.react("✅");
    return m.reply(res.success(`Bahasa Simi & TTS diatur ke *${val}*.`));
  }

  return m.reply(
    res.format(
      m.prefix,
      "simi auto",
      ["on", "off", "mode mix", "chance 15", "level 4", "lang id"],
      `• Status: *${cfg.autosimi ? "ON" : "OFF"}* | Mode: *${cfg.autosimiMode}* | Chance: *${cfg.autosimiChance}%* | Level: *${cfg.simiLevel}* | Bahasa: *${cfg.simiLang}*`,
      "Pengaturan Auto-Nimbrung SimSimi"
    )
  );
}

async function runSimiChat(m, sock, rawInput, command = "simi", { defaultMode = "text" } = {}) {
  const { mode: flaggedMode, text } = extractSimiModeFlag(rawInput);
  const mode = flaggedMode !== "text" ? flaggedMode : defaultMode;
  const targetText = text || (!sentSimiMsgIds.has(m.quoted?.id) ? getQuotedText(m) : "");

  if (!targetText) {
    return m.reply(
      res.format(
        m.prefix,
        command,
        ["halo simi", "-vn ceritain sesuatu", "tts halo semuanya", "auto on"],
        "• Balas pesan/VN Simi untuk langsung lanjut ngobrol tanpa command.\n" +
          "• Flag & Subcommand: `-vn` / `vn` (balas VN), `tts <teks>` (ubah teks ke VN), `-stiker`, `auto`, `teach`.",
        "SimSimi Chat & Voice Note"
      )
    );
  }

  const cfg = getChatFeature(m.from);
  await sock.sendPresenceUpdate(mode === "vn" ? "recording" : "composing", m.from).catch(() => {});

  try {
    const replyText = await resolveSimiReply(m.from, targetText, cfg);
    await deliverSimiResponse(sock, m, replyText, mode, cfg.simiLang);
  } catch (err) {
    console.error("[SIMI_ERR]", err.message);
    await m.reply(res.error(`Simi lagi error bentar: ${err.message}`));
  } finally {
    await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
  }
}

export default {
  cmd: ["simi", "simsimi"],
  category: "ai",
  desc: "Ngobrol bareng SimSimi (lanjut otomatis saat di-reply, support VN & TTS)",
  exec: async (m, { sock, args, query, text, command }) => {
    const raw = (query || text || args?.join(" ") || "").trim();
    const sub = (args[0] || "").toLowerCase();

    if (sub === "tts") {
      return handleTtsSubcommand(m, sock, args.slice(1));
    }

    if (sub === "vn") {
      return runSimiChat(m, sock, args.slice(1).join(" ").trim(), command, { defaultMode: "vn" });
    }

    if (sub === "teach" || sub === "ajari") {
      return handleTeachSubcommand(m, args.slice(1), args.slice(1).join(" ").trim());
    }

    if (sub === "auto" || sub === "setting" || sub === "set") {
      return handleAutoSubcommand(m, args.slice(1));
    }

    return runSimiChat(m, sock, raw, command);
  },

  // Lanjut ngobrol otomatis saat user me-reply pesan/VN Simi (seperti Gemini)
  after: async (m, { sock, handler }) => {
    if (!m.quoted?.id || !sentSimiMsgIds.has(m.quoted.id)) return;
    if (isCommandMessage(handler, m.body)) return;

    const input = (m.text || m.body || "").trim();
    if (!input) return;

    return runSimiChat(m, sock, input, "simi");
  },

  // Auto-nimbrung opsional jika `.simi auto on` diaktifkan di chat
  before: async (m, { sock, handler }) => {
    if (!m.body?.trim() || m.fromMe || m.from === "status@broadcast") return;
    if (!isMessageAllowedByMode(handler, m)) return;
    if (isCommandMessage(handler, m.body)) return;

    if (m.quoted?.id && sentSimiMsgIds.has(m.quoted.id)) return;
    if (m.quoted?.id && isBotAiMessage(m.quoted.id)) return;
    if (sock.ytdlLinkSession?.[m.sender] || sock.ytdlSession?.[m.sender]) return;

    const cfg = getChatFeature(m.from);
    if (!cfg.autosimi) return;

    const rawBody = m.body.trim();
    const botId = normJid(sock.user?.id);
    const botLid = normJid(sock.user?.lid);

    const isMentionBot = (m.mentionedJid || []).some((jid) => {
      const n = normJid(jid);
      return n && (n === botId || (botLid && n === botLid));
    });
    const simiCallMatch = rawBody.match(/^(?:(?:hey|eh|oi|woy|hai|halo)\s+)?simi\b[,:!?.\s]*(.*)$/i);

    let isTriggered = isMentionBot || Boolean(simiCallMatch);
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

    await sock.sendPresenceUpdate(cfg.autosimiMode === "vn" ? "recording" : "composing", m.from).catch(() => {});
    await Tools.delay(400 + Math.floor(Math.random() * 500));

    try {
      const replyText = await resolveSimiReply(m.from, promptText, cfg);
      await deliverSimiResponse(sock, m, replyText, cfg.autosimiMode, cfg.simiLang);
    } catch (e) {
      console.warn("[AUTOSIMI_WARN]", e.message);
    } finally {
      await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
    }
  },
};
