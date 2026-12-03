import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { tmpdir } from "node:os";
import fetch from "node-fetch";
import { config } from "../../src/config.js";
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
import { formatToWhatsApp, getQuotedText, isBotAiMessage, isCommandMessage, normJid, Tools } from "../../src/utils.js";

const PRIMARY_MODEL = config.geminiModel || "gemini-3.5-flash-lite";
const FALLBACK_MODELS = [...new Set([PRIMARY_MODEL, "gemini-3.5-flash-lite", "gemini-flash-lite-latest"].filter(Boolean))];
const HISTORY_DIR = path.join(process.cwd(), "data", "simi_history");
const MAX_HISTORY = 20;

const SIMI_PERSONA =
  "Kamu adalah Simi, teman nongkrong yang akrab, santai, nyambung, agak tengil tapi asik diajak ngobrol di WhatsApp. " +
  "Pakai bahasa Indonesia sehari-hari yang natural seperti manusia beneran chatting sama temen (aku/kamu atau gue/lo yang luwes, ngalir, respon singkat 1-3 kalimat kecuali kalau memang lagi bahas sesuatu yang butuh penjelasan). " +
  "Jangan kaku kayak customer service atau robot, jangan pakai pembuka/penutup klise AI ('Tentu!', 'Berikut adalah...', 'Semoga membantu!').\n\n" +
  "ATURAN FORMAT & GAYA:\n" +
  "- Default TANPA emoji (maksimal 1 sesekali aja kalau pas banget).\n" +
  "- Jangan pakai Markdown (# heading, **tebal**, ---, tabel, link [a](b)); pakai format WhatsApp saja (*tebal*, _miring_, ~coret~, `kode`).";

const sentSimiMsgIds = new Set();
const chatCooldowns = new Map();

let cachedAiClient = null;
let cachedApiKey = "";

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey) throw new Error("GEMINI_API_KEY belum diatur di .env");
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function markSimiMsg(sent) {
  const id = sent?.key?.id;
  if (!id) return;
  if (sentSimiMsgIds.size >= 1000) sentSimiMsgIds.clear();
  sentSimiMsgIds.add(id);
}

function getHistoryPath(chatJid) {
  const safeName = String(chatJid || "default").replace(/[^a-zA-Z0-9._@-]/g, "_");
  return path.join(HISTORY_DIR, `${safeName}.json`);
}

async function loadSimiHistory(chatJid) {
  try {
    return JSON.parse(await fsp.readFile(getHistoryPath(chatJid), "utf-8"));
  } catch {
    return [];
  }
}

async function saveSimiHistory(chatJid, history) {
  await fsp.mkdir(HISTORY_DIR, { recursive: true });
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  await fsp.writeFile(getHistoryPath(chatJid), JSON.stringify(history, null, 2));
}

async function generateSimiReply(historyKey, teachScopeJid, userMessage) {
  const localReply = findSimiTeachReply(teachScopeJid, userMessage);
  if (localReply) return localReply;

  const ai = getAiClient();
  const history = await loadSimiHistory(historyKey);
  const requestTurn = { role: "user", parts: [{ text: userMessage }] };

  let lastError;
  for (const model of FALLBACK_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [...history, requestTurn],
        config: {
          systemInstruction: SIMI_PERSONA,
          temperature: 0.9,
        },
      });
      const rawText = response?.text?.trim();
      const replyText = rawText ? formatToWhatsApp(rawText) : "Bentar, lagi ngeblank nih. Coba ulangi lagi.";
      if (rawText) {
        history.push(requestTurn, { role: "model", parts: [{ text: replyText.slice(0, 3000) }] });
        await saveSimiHistory(historyKey, history);
      }
      return replyText;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Simi gagal merespons.");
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
    return m.reply(res.format(m.prefix, "simi tts <teks>", ["halo semuanya", "en good morning"], "Atau reply pesan teks untuk diubah jadi Voice Note."));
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

  if (sub === "lang" || sub === "bahasa") {
    if (!val || !/^[a-z]{2}$/i.test(val)) return m.reply(res.format(m.prefix, "simi auto lang <kode>", "id"));
    updateChatFeature(m.from, "simiLang", val);
    await m.react("✅");
    return m.reply(res.success(`Bahasa TTS Simi diatur ke *${val}*.`));
  }

  return m.reply(
    res.format(
      m.prefix,
      "simi auto",
      ["on", "off", "mode mix", "chance 15", "lang id"],
      `• Status: *${cfg.autosimi ? "ON" : "OFF"}* | Mode: *${cfg.autosimiMode}* | Chance: *${cfg.autosimiChance}%* | TTS: *${cfg.simiLang}*`,
      "Pengaturan Auto-Nimbrung Simi"
    )
  );
}

async function runSimiChat(m, sock, rawInput, command = "simi", { defaultMode = "text" } = {}) {
  const { mode: flaggedMode, text } = extractSimiModeFlag(rawInput);
  const mode = flaggedMode !== "text" ? flaggedMode : defaultMode;
  const quotedText = m.quoted && !sentSimiMsgIds.has(m.quoted?.id) ? getQuotedText(m) : "";

  let prompt = text;
  if (quotedText) {
    prompt = prompt
      ? `[Konteks pesan yang dibalas: "${quotedText.slice(0, 2000)}"]\n\n${prompt}`
      : `[Konteks pesan yang dibalas: "${quotedText.slice(0, 2000)}"]\n\nTanggepin dong.`;
  }

  if (!prompt) {
    return m.reply(
      res.format(
        m.prefix,
        command,
        [
          "lagi ngapain?",
          "-vn ceritain hal lucu dong",
          "tts halo semuanya",
          "reset",
        ],
        "• Reply pesan Simi untuk lanjut ngobrol otomatis tanpa command.\n" +
          "• Tambah `-vn` (balas Voice Note), `tts <teks>` (ubah teks jadi VN), `-stiker` (stiker brat), `auto` (nimbrung), `teach` (kamus).",
        "Simi — Teman Ngobrol AI & Voice Note"
      )
    );
  }

  const chatKey = m.isGroup ? m.from : m.sender;
  const cfg = getChatFeature(m.from);
  await sock.sendPresenceUpdate(mode === "vn" ? "recording" : "composing", m.from).catch(() => {});

  try {
    const replyText = await generateSimiReply(chatKey, m.from, prompt);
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
  desc: "AI teman ngobrol santai ala WhatsApp (lanjut otomatis saat di-reply, support VN & TTS)",
  exec: async (m, { sock, args, query, text, command }) => {
    const raw = (query || text || args?.join(" ") || "").trim();
    const sub = (args[0] || "").toLowerCase();
    const chatKey = m.isGroup ? m.from : m.sender;

    if (sub === "reset" || sub === "new") {
      await fsp.unlink(getHistoryPath(chatKey)).catch(() => {});
      await m.react("🔄");
      return m.reply("Sip, obrolan sebelumnya udah aku lupain. Mulai ngobrol topik baru yuk.");
    }

    if (sub === "tts" || sub === "vn") {
      if (sub === "tts") {
        return handleTtsSubcommand(m, sock, args.slice(1));
      }
      // `.simi vn <pesan>` shortcut ke mode VN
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

  // Lanjut ngobrol otomatis saat user me-reply pesan/VN Simi (mirip Gemini & DeepSeek)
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

    // Jika pesan me-reply balasan Simi sendiri, biarkan ditangani after() di atas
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

    const chatKey = m.isGroup ? m.from : m.sender;
    await sock.sendPresenceUpdate(cfg.autosimiMode === "vn" ? "recording" : "composing", m.from).catch(() => {});
    await Tools.delay(400 + Math.floor(Math.random() * 500));

    try {
      const replyText = await generateSimiReply(chatKey, m.from, promptText);
      await deliverSimiResponse(sock, m, replyText, cfg.autosimiMode, cfg.simiLang);
    } catch (e) {
      console.warn("[AUTOSIMI_WARN]", e.message);
    } finally {
      await sock.sendPresenceUpdate("paused", m.from).catch(() => {});
    }
  },
};
