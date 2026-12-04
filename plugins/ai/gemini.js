import { GoogleGenAI } from "@google/genai";
import { downloadContentFromMessage } from "baileys";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../src/config.js";
import DATA_PATHS from "../../src/paths.js";
import { res } from "../../src/response.js";
import { formatToWhatsApp, normJid, trackBotAiMessage, WHATSAPP_CHAT_PERSONA } from "../../src/utils.js";

const PRIMARY_MODEL = config.geminiModel || "gemini-3.5-flash-lite";
const FALLBACK_MODELS = [...new Set([PRIMARY_MODEL, "gemini-3.5-flash-lite", "gemini-flash-lite-latest"].filter(Boolean))];
const HISTORY_DIR = DATA_PATHS.historyDir;
const MAX_HISTORY = 18;
const sentBotMsgIds = new Set();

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

const streamToBuffer = async (stream) => {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
};

async function loadHistory(id) {
  try {
    return JSON.parse(await fs.readFile(path.join(HISTORY_DIR, `${id}.json`), "utf-8"));
  } catch {
    return [];
  }
}

async function saveHistory(id, history) {
  await fs.mkdir(HISTORY_DIR, { recursive: true });
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);
  await fs.writeFile(path.join(HISTORY_DIR, `${id}.json`), JSON.stringify(history, null, 2));
}

function getQuotedText(q) {
  return q?.text || q?.body || q?.caption || q?.msg?.text || q?.msg?.caption || q?.msg?.conversation || q?.msg?.extendedTextMessage?.text || "";
}

async function generateWithFallback(ai, contents) {
  let lastError;
  for (const model of FALLBACK_MODELS) {
    try {
      return await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: WHATSAPP_CHAT_PERSONA,
          temperature: 0.85,
        },
      });
    } catch (err) {
      lastError = err;
      console.warn(`[GEMINI WARN] Model ${model} gagal:`, err.message);
    }
  }
  throw lastError;
}

async function runGemini(m, sock, command = "gemini") {
  let waitMsg = null;
  try {
    const q = m.quoted || m;
    const msgData = q.msg || q;
    const mime = msgData.mimetype || q.mimetype || msgData.mediaType || "";
    const isMedia = /image|video|audio|application|webp|pdf|document/i.test(mime);
    const quotedText = m.quoted && !sentBotMsgIds.has(m.quoted?.id) ? getQuotedText(m.quoted) : "";
    const query = (m.query || "").trim();
    const id = m.isGroup ? m.from : m.sender;

    if (query.toLowerCase() === "reset") {
      await fs.unlink(path.join(HISTORY_DIR, `${id}.json`)).catch(() => {});
      return m.reply("_Sip, obrolan sebelumnya udah aku lupain. Mulai topik baru yuk._");
    }

    let finalQuery = query;
    if (quotedText) {
      finalQuery = `[Lagi nge-reply pesan: "${quotedText}"]\n\nPesan user: "${query || "Tanggapi pesan atau media ini"}"`;
    }

    if (!finalQuery && !isMedia) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["eh jelasin teori relativitas dong", "reset"],
          "Bisa langsung ketik pesan atau reply chat/foto/video/audio."
        )
      );
    }

    const parts = [{ text: finalQuery || "Lihat media ini terus tanggepin ya." }];

    if (isMedia) {
      let buffer = null;
      if (typeof q.download === "function") {
        buffer = await q.download().catch(() => null);
      }
      if (!buffer && (msgData.url || msgData.directPath || msgData.mediaKey)) {
        let type = "document";
        if (mime.startsWith("image/") || mime.includes("webp")) type = "image";
        else if (mime.startsWith("video/")) type = "video";
        else if (mime.startsWith("audio/")) type = "audio";
        buffer = await streamToBuffer(await downloadContentFromMessage(msgData, type)).catch(() => null);
      }

      if (buffer?.length) {
        parts.push({
          inlineData: {
            mimeType: mime.split(";")[0] || "application/octet-stream",
            data: buffer.toString("base64"),
          },
        });
      }
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    waitMsg = await m.reply("_Gemini sedang berpikir..._");

    const ai = getAiClient();
    const history = await loadHistory(id);
    const requestUserContent = { role: "user", parts };

    const response = await generateWithFallback(ai, [...history, requestUserContent]);
    const rawText = response?.text?.trim();
    const resultText = rawText ? formatToWhatsApp(rawText) : "Hmm, lagi bingung nih nggak keluar jawabannya. Coba tanya lagi ya.";

    await sock.sendMessage(m.from, { text: resultText, edit: waitMsg.key });
    if (waitMsg?.key?.id) {
      if (sentBotMsgIds.size >= 500) sentBotMsgIds.clear();
      sentBotMsgIds.add(waitMsg.key.id);
      trackBotAiMessage(waitMsg.key.id);
    }
    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

    if (rawText) {
      const historyText = finalQuery || "[User mengirim media]";
      history.push(
        { role: "user", parts: [{ text: historyText }] },
        { role: "model", parts: [{ text: resultText.slice(0, 4000) }] }
      );
      await saveHistory(id, history);
    }
  } catch (e) {
    console.error("[GEMINI_ERR]", e);
    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => {});
    const errText = res.error(`Gemini gagal merespons: ${e.message || e}`);
    if (waitMsg?.key) {
      await sock.sendMessage(m.from, { text: errText, edit: waitMsg.key }).catch(() => {});
    } else {
      await m.reply(errText);
    }
  }
}

export default {
  cmd: ["gemini", "g", "gm"],
  category: "ai",
  desc: "Chat AI Gemini cepat & santai gaya WhatsApp (Support teks & media)",
  exec: async (m, { sock, command }) => runGemini(m, sock, command),

  after: async (m, { sock, handler }) => {
    if (!m.quoted?.text) return;

    const botId = normJid(sock.user?.id);
    const botLid = normJid(sock.user?.lid);
    const quotedSender = normJid(m.quoted.sender);
    const isFromBot =
      Boolean(m.quoted.fromMe || m.quoted.key?.fromMe) ||
      (quotedSender && (quotedSender === botId || (botLid && quotedSender === botLid)));
    if (!isFromBot) return;

    const id = m.isGroup ? m.from : m.sender;
    let isFromGemini = Boolean(m.quoted?.id && sentBotMsgIds.has(m.quoted.id));
    if (!isFromGemini) {
      const history = await loadHistory(id);
      isFromGemini = history.some((h) => {
        if (h.role !== "model" || !h.parts?.[0]?.text) return false;
        const text = h.parts[0].text;
        return m.quoted.text.startsWith(text) || text.startsWith(m.quoted.text.slice(0, 100));
      });
    }
    if (!isFromGemini) return;

    const usedPrefix = handler.prefix.find((p) => p !== "" && m.body?.startsWith(p));
    if (usedPrefix !== undefined) {
      const cmdName = m.body.slice(usedPrefix.length).trim().split(/\s+/)[0]?.toLowerCase();
      if (handler.aliases.has(cmdName)) return;
    }

    m.query = m.body || "";
    await runGemini(m, sock);
  },
};
