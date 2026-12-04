import { downloadMediaMessage } from "baileys";
import { res } from "../../src/response.js";
import deepseek from "../../src/scrape/deepseek.js";
import { formatToWhatsApp, trackBotAiMessage, WHATSAPP_CHAT_PERSONA } from "../../src/utils.js";

const sessions = new Map();
const sentBotMsgIds = new Set();

function getSessionKey(m) {
  return m.isGroup ? `${m.from}:${m.sender}` : m.sender;
}

function getQuotedText(q) {
  return (
    q?.text ||
    q?.caption ||
    q?.description ||
    q?.body ||
    q?.msg?.text ||
    q?.msg?.caption ||
    q?.msg?.conversation ||
    ""
  );
}

function parsePromptAndFlags(rawInput, command) {
  let text = String(rawInput || "").trim();
  const isR1Alias = /r1/i.test(command || "");
  let thinking = isR1Alias;
  let search = false;

  if (/(?:^|\s)(?:--think|-think|-t|--r1)(?=\s|$)/i.test(text)) {
    thinking = true;
    text = text.replace(/(?:^|\s)(?:--think|-think|-t|--r1)(?=\s|$)/gi, " ").trim();
  }

  if (/(?:^|\s)(?:--search|-search|-s|--web)(?=\s|$)/i.test(text)) {
    search = true;
    text = text.replace(/(?:^|\s)(?:--search|-search|-s|--web)(?=\s|$)/gi, " ").trim();
  }

  return { prompt: text, thinking, search };
}

function getExtensionFromMime(mime = "", fileName = "") {
  if (fileName && fileName.includes(".")) return fileName;
  if (/jpeg|jpg/i.test(mime)) return "image.jpg";
  if (/png/i.test(mime)) return "image.png";
  if (/webp/i.test(mime)) return "image.webp";
  if (/pdf/i.test(mime)) return "document.pdf";
  if (/javascript|js/i.test(mime)) return "script.js";
  if (/json/i.test(mime)) return "data.json";
  if (/text|plain/i.test(mime)) return "text.txt";
  return "attachment.bin";
}

async function runDeepSeek(m, sock, rawInput, command = "deepseek") {
  const token = deepseek.readToken();
  if (!token) {
    return m.reply(
      res.warn(
        `Token DeepSeek belum diatur.\n\n` +
        `Owner dapat mengaturnya lewat:\n` +
        `• *${m.prefix}ds settoken <userToken>*\n` +
        `atau mengisi \`DS_TOKEN\` di file \`.env\`.`
      )
    );
  }

  const q = m.msg?.mimetype || m.mimetype ? m : m.quoted || m;
  const msgData = q.msg || q;
  const mime = msgData.mimetype || q.mimetype || "";
  const isSupportedMedia = /image\/(jpe?g|png|webp)|application\/(pdf|json|javascript)|text\//i.test(mime) || Boolean(msgData.fileName);

  const { prompt: parsedPrompt, thinking, search } = parsePromptAndFlags(rawInput, command);
  const quotedText = m.quoted ? getQuotedText(m.quoted) : "";

  let finalPrompt = parsedPrompt;
  if (quotedText && !sentBotMsgIds.has(m.quoted?.id)) {
    finalPrompt = quotedText
      ? `[Konteks pesan yang dibalas: "${quotedText.slice(0, 3000)}"]\n\n${parsedPrompt || "Jelaskan atau tanggapi pesan ini."}`
      : parsedPrompt;
  }

  if (!finalPrompt && !isSupportedMedia) {
    return m.reply(
      res.format(
        m.prefix,
        command,
        [
          "jelaskan teori kuantum dengan sederhana",
          "--think selesaikan persamaan x^2 - 5x + 6 = 0",
          "--search berita teknologi hari ini",
          "reset (mulai sesi chat baru)",
        ],
        "Mendukung mode DeepThink (`--think` / `.dsr1`), Web Search (`--search`), analisis gambar/file (reply media), dan lanjutan chat (reply balasan bot).",
        "DeepSeek AI Assistant"
      )
    );
  }

  const sessionKey = getSessionKey(m);
  let waitMsg = null;

  await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
  const modeLabel = [thinking ? "DeepThink" : null, search ? "Web Search" : null].filter(Boolean).join(" + ") || "Chat";
  waitMsg = await m.reply(`_DeepSeek (${modeLabel}) sedang berpikir..._`);

  try {
    let sess = sessions.get(sessionKey);
    if (!sess) {
      const sessionId = await deepseek.createSession(token);
      sess = { sessionId, parentMessageId: null };
      sessions.set(sessionKey, sess);
    }

    let promptToSend = finalPrompt || "Analisis dan jelaskan isi berkas/gambar ini dengan gaya santai.";
    if (!sess.parentMessageId) {
      promptToSend = `[Instruksi Gaya Bicara:\n${WHATSAPP_CHAT_PERSONA}]\n\nPesan user: ${promptToSend}`;
    }

    let result;
    if (isSupportedMedia) {
      const buffer =
        (await q.download?.()) ||
        (await downloadMediaMessage(
          { key: m.quoted ? { id: m.quoted.id, remoteJid: m.from } : m.key, message: q.message || q },
          "buffer"
        ).catch(() => null));

      if (!buffer?.length) throw new Error("Gagal mengunduh media/berkas untuk dikirim ke DeepSeek.");
      const fileName = getExtensionFromMime(mime, msgData.fileName || "");
      result = await deepseek.chatWithBuffer(
        token,
        buffer,
        fileName,
        promptToSend,
        sess.sessionId,
        sess.parentMessageId,
        { thinking, search }
      );
    } else {
      result = await deepseek.chat(token, promptToSend, sess.sessionId, sess.parentMessageId, { thinking, search });
    }

    if (result.message_id) {
      sess.parentMessageId = result.message_id;
    }

    let output = "";
    if (thinking && result.thinking) {
      const thinkSnippet = result.thinking.length > 700 ? result.thinking.slice(0, 700) + "..." : result.thinking;
      output += `*💭 Proses Berpikir:*\n> _${thinkSnippet.replace(/\n+/g, "\n> ")}_\n\n`;
    }

    const replyBody = result.reply ? formatToWhatsApp(result.reply) : "_Lagi bingung nih, nggak keluar jawabannya._";
    output += replyBody;

    if (search && result.search_results?.length) {
      const topSources = result.search_results
        .slice(0, 5)
        .map((s, idx) => `${idx + 1}. ${s.title || s.site_name || "Sumber"} — ${s.url}`)
        .join("\n");
      output += `\n\n*🌐 Sumber Pencarian:*\n${topSources}`;
    }

    await sock.sendMessage(m.from, { text: output.trim(), edit: waitMsg.key });
    if (waitMsg?.key?.id) {
      if (sentBotMsgIds.size >= 500) sentBotMsgIds.clear();
      sentBotMsgIds.add(waitMsg.key.id);
      trackBotAiMessage(waitMsg.key.id);
    }

    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
  } catch (err) {
    console.error("[DEEPSEEK ERROR]", err);
    // Reset session jika error sesi tidak ditemukan atau expired
    if (/session|not found|expired|401|403/i.test(err.message || "")) {
      sessions.delete(sessionKey);
    }

    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
    const msg = /token|401|403|unauthorized/i.test(err.message || "")
      ? `Token DeepSeek tidak valid atau sudah kedaluwarsa. Silakan perbarui via *${m.prefix}ds settoken <token>*.`
      : err.message || "Gagal memproses permintaan DeepSeek.";

    if (waitMsg?.key) {
      await sock.sendMessage(m.from, { text: res.error(msg), edit: waitMsg.key }).catch(() => { });
    } else {
      await m.reply(res.error(msg));
    }
  }
}

export default {
  cmd: ["deepseek", "ds", "dsr1", "dipsik"],
  category: "ai",
  desc: "Chat dengan DeepSeek AI (Thinking, Web Search, Analisis Gambar & File)",
  exec: async (m, { sock, query, text, args, command }) => {
    const rawInput = (query || text || args?.join(" ") || "").trim();
    const sub = (args?.[0] || "").toLowerCase();

    if (sub === "reset" || sub === "new") {
      sessions.delete(getSessionKey(m));
      await m.react("🔄");
      return m.reply(res.success("Sesi percakapan DeepSeek direset. Mulai topik baru sekarang."));
    }

    if (sub === "settoken") {
      if (!m.isOwner) return m.reply(res.owner);
      const tokenVal = args.slice(1).join(" ").trim();
      if (!tokenVal) {
        return m.reply(
          res.format(
            m.prefix,
            `${command} settoken <token>`,
            "eyJhbGci...",
            "Ambil userToken dari LocalStorage chat.deepseek.com (atau header Authorization Bearer).",
            "Atur Token DeepSeek AI"
          )
        );
      }

      try {
        deepseek.saveToken(tokenVal);
        sessions.clear();
        await m.react("✅");
        return m.reply(res.success("Token DeepSeek berhasil disimpan ke `data/config/deepseek_token.txt` dan siap digunakan."));
      } catch (e) {
        return m.reply(res.error(`Gagal menyimpan token: ${e.message}`));
      }
    }

    return runDeepSeek(m, sock, rawInput, command);
  },

  async after(m, { sock, handler }) {
    if (!m.quoted?.id || !sentBotMsgIds.has(m.quoted.id)) return;

    const usedPrefix = handler?.prefix?.find((p) => p !== "" && m.body?.startsWith(p));
    if (usedPrefix !== undefined) {
      const cmdName = m.body.slice(usedPrefix.length).trim().split(/\s+/)[0]?.toLowerCase();
      if (handler.aliases?.has(cmdName)) return;
    }

    const input = (m.text || m.body || "").trim();
    if (!input) return;

    return runDeepSeek(m, sock, input, "deepseek");
  },
};
