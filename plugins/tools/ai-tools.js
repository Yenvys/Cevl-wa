import axios from "axios";
import fetch from "node-fetch";
import { downloadMediaMessage } from "baileys";
import { GoogleGenAI } from "@google/genai";
import { convertToOpus } from "../../src/helper.js";
import { res } from "../../src/response.js";
import { config } from "../../src/config.js";

const MODEL = config.geminiModel || "gemini-3.5-flash-lite";

const LANGUAGES = {
  id: "Indonesia",
  en: "Inggris",
  ja: "Jepang",
  ko: "Korea",
  zh: "Mandarin",
  ar: "Arab",
  es: "Spanyol",
  fr: "Prancis",
  de: "Jerman",
  ru: "Rusia",
  jw: "Jawa",
  su: "Sunda",
  it: "Italia",
  pt: "Portugis",
  nl: "Belanda",
  th: "Thailand",
  vi: "Vietnam",
  tr: "Turki",
  hi: "Hindi",
  ms: "Melayu",
};

async function downloadQuotedOrSelfBuffer(m, q) {
  return (
    (await q.download?.()) ||
    (await downloadMediaMessage(
      { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
      "buffer"
    ).catch(() => null))
  );
}

async function ocrSpace(buffer, mime = "image/jpeg", lang = "eng") {
  try {
    const { data } = await axios.post(
      "https://api.rifkyshre.biz.id/ocr/space",
      {
        base64: `data:${mime};base64,${buffer.toString("base64")}`,
        language: lang,
        ocrEngine: 2,
      },
      { timeout: 30000, headers: { "Content-Type": "application/json" } }
    );
    const parsedText = data?.ParsedResults?.[0]?.ParsedText || data?.text || "";
    return parsedText ? { status: true, text: parsedText.trim() } : { status: false };
  } catch (e) {
    return { status: false, error: e.message };
  }
}

const ocr = {
  cmd: ["ocr", "readtext", "scan", "scantext"],
  category: "tools",
  desc: "Mengekstrak dan membaca teks dari gambar / foto dokumen secara akurat",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim atau reply foto / gambar bertuliskan teks yang ingin diekstrak.",
          "Optical Character Recognition (OCR)"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang memindai teks dari gambar..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await downloadQuotedOrSelfBuffer(m, q);
      if (!buffer) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Gagal mengunduh gambar untuk dipindai."),
          edit: waitMsg.key,
        });
      }

      let detectedText = "";

      if (process.env.GEMINI_API_KEY) {
        try {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const imagePart = {
            inlineData: {
              mimeType: mime.includes("png") ? "image/png" : "image/jpeg",
              data: buffer.toString("base64"),
            },
          };

          const aiRes = await ai.models.generateContent({
            model: MODEL,
            contents: [
              imagePart,
              "Bacalah seluruh teks yang tertulis di dalam gambar ini secara presisi, rapi, dan akurat apa adanya. Jangan tambahkan komentar pengantar, cukup tuliskan hasil teksnya.",
            ],
          });

          if (aiRes?.text) detectedText = aiRes.text.trim();
        } catch (aiErr) {
          console.warn("[OCR GEMINI WARN]", aiErr.message);
        }
      }

      if (!detectedText) {
        const spaceRes = await ocrSpace(buffer, mime);
        if (spaceRes.status && spaceRes.text) detectedText = spaceRes.text;
      }

      if (!detectedText) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Tidak ada teks yang dapat dikenali dari gambar ini. Pastikan gambar jelas dan tidak buram."),
          edit: waitMsg.key,
        });
      }

      const out = `*HASIL PEMINDAIAN TEKS (OCR)*\n\n\`\`\`\n${detectedText}\n\`\`\`\n\n_Dipindai secara otomatis._`;

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, { text: out.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[OCR ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mengekstrak teks dari gambar: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};

const transcribe = {
  cmd: ["transcribe", "voicetotext", "suaraketeks"],
  category: "tools",
  desc: "Mentranskripsikan rekaman suara (VN / Audio) menjadi teks",
  exec: async (m, { sock, command }) => {
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";

    if (!/audio|video/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "",
          "Kirim VN / Audio atau balas (reply) rekaman suara yang ingin ditranskripsikan.",
          "Transkrip Audio / Suara ke Teks"
        )
      );
    }

    const waitMsg = await m.reply("_Sedang mentranskripsikan rekaman suara..._");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const buffer = await downloadQuotedOrSelfBuffer(m, q);
      if (!buffer) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Gagal mengunduh rekaman audio."),
          edit: waitMsg.key,
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.error("Kunci API Gemini (GEMINI_API_KEY) belum dikonfigurasi di file .env."),
          edit: waitMsg.key,
        });
      }

      const ai = new GoogleGenAI({ apiKey });
      const audioPart = {
        inlineData: {
          mimeType: mime.includes("ogg") ? "audio/ogg" : mime.includes("mp4") ? "video/mp4" : "audio/mp3",
          data: buffer.toString("base64"),
        },
      };

      const aiRes = await ai.models.generateContent({
        model: MODEL,
        contents: [
          audioPart,
          "Dengarkan rekaman audio ini dengan teliti. Transkripsikan seluruh isi percakapan atau suara yang terdengar menjadi teks tertulis yang rapi dan akurat apa adanya dalam Bahasa Indonesia/sesuai bahasa aslinya. Jangan tambahkan komentar pembuka atau penutup, cukup tuliskan hasil transkripnya.",
        ],
      });

      const transcriptText = aiRes?.text?.trim();
      if (!transcriptText) {
        await sock.sendMessage(m.from, { react: { text: "⚠️", key: m.key } });
        return sock.sendMessage(m.from, {
          text: res.warn("Tidak ada suara percakapan yang terdeteksi dengan jelas pada rekaman ini."),
          edit: waitMsg.key,
        });
      }

      const caption = `*TRANSKRIP REKAMAN SUARA*\n\n"${transcriptText}"\n\n_Ditranskripsikan secara otomatis oleh AI._`;
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return sock.sendMessage(m.from, { text: caption.trim(), edit: waitMsg.key });
    } catch (e) {
      console.error("[TRANSCRIBE ERROR]", e.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return sock.sendMessage(m.from, {
        text: res.error(`Gagal mentranskripsi audio: ${e.message}`),
        edit: waitMsg.key,
      });
    }
  },
};

const tts = {
  cmd: ["text2speech", "tts", "gtts"],
  category: "tools",
  desc: "Mengonversi teks ke audio suara (Text to Speech)",
  exec: async (m, { sock, args, command }) => {
    let lang = "id";
    let text = "";

    if (args.length >= 2 && args[0].length === 2) {
      lang = args[0].toLowerCase();
      text = args.slice(1).join(" ");
    } else {
      text = args.join(" ");
    }

    if (!text && m.quoted?.text) text = m.quoted.text;
    if (!text) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          ["id Halo semuanya", "en Hello world"],
          "Kode bahasa bersifat opsional (default: id)"
        )
      );
    }

    if (text.length > 250) return m.reply(res.warn("Teks terlalu panjang! Maksimal 250 karakter."));

    await sock.sendMessage(m.from, { react: { text: "🗣️", key: m.key } });

    try {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=tw-ob&q=${encodeURIComponent(text)}`;
      const response = await fetch(ttsUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/91.0.4472.124 Safari/537.36",
          Referer: "https://translate.google.com/",
        },
      });

      if (!response.ok) throw new Error(`Google TTS HTTP ${response.status}`);

      const mp3Buffer = Buffer.from(await response.arrayBuffer());
      const opusBuffer = await convertToOpus(mp3Buffer);

      await sock.sendMessage(
        m.from,
        { audio: opusBuffer, mimetype: "audio/ogg; codecs=opus", ptt: true },
        { quoted: m }
      );
    } catch (e) {
      console.error("[TTS_ERR]", e.message);
      await m.reply(res.error("Terjadi kesalahan saat memproses text-to-speech."));
    }
  },
};

async function translateText(text, targetLang = "id", sourceLang = "autodetect") {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${sourceLang}|${targetLang}`;
  const { data } = await axios.get(url, { timeout: 15000 });
  const translated = data?.responseData?.translatedText;
  if (!translated) throw new Error("Terjemahan tidak menghasilkan teks.");
  return translated;
}

const translate = {
  cmd: ["translate", "tr", "tr?"],
  category: "tools",
  desc: "Menerjemahkan teks ke berbagai bahasa",
  exec: async (m, { command, args, query, sock }) => {
    if (command === "tr?" || command === "translate?" || query === "?" || query === "list") {
      const list = Object.entries(LANGUAGES)
        .map(([code, name]) => `> • \`${code}\` : ${name}`)
        .join("\n");
      return m.reply(
        `*🌐 DAFTAR BAHASA PENERJEMAH*\n_Gunakan kode bahasa di bawah ini saat menerjemahkan_\n\n` +
          list +
          `\n\n_Contoh: ${m.prefix}tr en Selamat pagi_`
      );
    }

    let targetLang = "id";
    let textToTranslate = "";

    const firstArg = (args[0] || "").toLowerCase();
    if (LANGUAGES[firstArg]) {
      targetLang = firstArg;
      textToTranslate = args.slice(1).join(" ").trim();
    } else {
      textToTranslate = query;
    }

    if (!textToTranslate && m.quoted) {
      textToTranslate = m.quoted.text || m.quoted.body || m.quoted.caption || "";
    }

    if (!textToTranslate) {
      return m.reply(
        res.format(
          m.prefix,
          "tr [bahasa] <teks>",
          ["en Halo dunia", "id Good morning", "ja (sambil reply pesan)", "? (melihat daftar kode bahasa)"],
          "Bisa langsung mengetik teks atau me-reply pesan yang ingin diterjemahkan",
          "Menerjemahkan teks ke berbagai bahasa"
        )
      );
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const translated = await translateText(textToTranslate, targetLang);
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(
        `*🌐 HASIL TERJEMAHAN [${targetLang.toUpperCase()}]*\n\n> ${translated}\n\n_Bahasa tujuan: ${LANGUAGES[targetLang] || targetLang}_`
      );
    } catch (err) {
      console.error("[TRANSLATE_ERR]", err.message);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menerjemahkan teks: ${err.message}`));
    }
  },
};

export default [ocr, transcribe, tts, translate];
