import { GoogleGenAI } from "@google/genai";
import { downloadContentFromMessage } from "baileys";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../src/config.js";
import { res } from "../../src/response.js";
import { normJid } from "../../src/utils.js";

const PRIMARY_MODEL = config.geminiModel || "gemini-2.0-flash";
const FALLBACK_MODELS = [...new Set([PRIMARY_MODEL, "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean))];
const HISTORY_DIR = "./data/history";
const MAX_HISTORY = 18;

const SYSTEM_INSTRUCTION =
  "Kamu adalah teman ngobrol yang asik, santai, cerdas, dan nyambung di WhatsApp. " +
  "Ngobrol lah dengan bahasa Indonesia sehari-hari yang natural seperti manusia beneran chatting sama teman di WA " +
  "(pakai aku/kamu yang akrab dan luwes, jangan kaku seperti robot atau customer service, jangan pakai pembuka klise seperti 'Tentu! Berikut adalah...' atau 'Sebagai asisten AI...'). " +
  "Kalau pertanyaannya santai, jawab singkat-ngalir seperti chat WA biasa; kalau pertanyaannya teknis/serius, tetap jawab akurat, rapi, dan jelas tapi tetap terasa manusiawi.\n\n" +
  "ATURAN FORMAT WHATSAPP (WAJIB DIPATUHI):\n" +
  "- JANGAN pakai format Markdown seperti heading (#, ##, ###), bold dua bintang (**teks**), garis pemisah (---), link [teks](url), atau tabel Markdown (| col |).\n" +
  "- Pakai format asli WhatsApp saja: *tebal* (satu bintang), _miring_ (underscore), ~coret~ (tilde), `kode` / ```blok kode```, dan poin list biasa pakai `-` atau angka `1.`.\n" +
  "- Jika butuh menampilkan tautan, tulis langsung URL-nya.";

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

function formatToWhatsApp(text = "") {
  const codeBlocks = [];
  let out = String(text).replace(/```[\s\S]*?```/g, (block) => {
    const idx = codeBlocks.push(block) - 1;
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  // Markdown links [label](url) -> label (url)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)");
  // Markdown headings ### Title -> *Title*
  out = out.replace(/^[ \t]*#{1,6}[ \t]+(.+)$/gm, (_, title) => `*${title.replace(/\*\*/g, "").trim()}*`);
  // Markdown double-asterisk **bold** -> WhatsApp single-asterisk *bold*
  out = out.replace(/\*\*([^\n*]+?)\*\*/g, "*$1*");
  // Horizontal rules (---, ***, ___) -> remove
  out = out.replace(/^[ \t]*([-*_])\1{2,}[ \t]*$/gm, "");
  // Collapse excessive blank lines
  out = out.replace(/\n{3,}/g, "\n\n").trim();

  out = out.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || "");
  return out;
}

async function generateWithFallback(ai, contents) {
  let lastError;
  for (const model of FALLBACK_MODELS) {
    try {
      return await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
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
  try {
    const q = m.quoted || m;
    const msgData = q.msg || q;
    const mime = msgData.mimetype || q.mimetype || msgData.mediaType || "";
    const isMedia = /image|video|audio|application|webp|pdf|document/i.test(mime);
    const quotedText = m.quoted ? getQuotedText(m.quoted) : "";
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

    const ai = getAiClient();
    const history = await loadHistory(id);
    const requestUserContent = { role: "user", parts };

    const response = await generateWithFallback(ai, [...history, requestUserContent]);
    const rawText = response?.text?.trim();
    const resultText = rawText ? formatToWhatsApp(rawText) : "Hmm, lagi bingung nih nggak keluar jawabannya. Coba tanya lagi ya.";

    await sock.sendMessage(m.from, { react: { text: "", key: m.key } });
    await m.reply(resultText);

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
    await m.reply(res.error(`Gemini gagal merespons: ${e.message || e}`));
  }
}

export default {
  cmd: ["gemini", "g", "gm"],
  category: "ai",
  desc: "Chat AI Gemini santai gaya WhatsApp (Support teks & media)",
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
    const history = await loadHistory(id);
    const isFromGemini = history.some((h) => {
      if (h.role !== "model" || !h.parts?.[0]?.text) return false;
      const text = h.parts[0].text;
      return m.quoted.text.startsWith(text) || text.startsWith(m.quoted.text.slice(0, 100));
    });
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
