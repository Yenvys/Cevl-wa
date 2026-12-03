import crypto from "node:crypto";
import path from "node:path";
import mime from "mime-types";
import { getMedia } from "../../src/helper.js";
import { res } from "../../src/response.js";
import { getQuotedText, isCommandMessage, trackBotAiMessage } from "../../src/utils.js";
import {
  cleanModelDisplayId,
  DEFAULT_NEW_CHAT_PROMPT,
  deleteConversation,
  discoverOrgId,
  downloadOutputFile,
  ensureActiveMetaLoaded,
  ensureConfigReady,
  extractModelAndEffort,
  extractUuid,
  fetchConversations,
  fetchModelsList,
  formatClaudeError,
  formatStatusLine,
  formatWib,
  loadClaudeConfig,
  pinConversation,
  renameConversation,
  saveClaudeConfig,
  sendClaudeCompletion,
  uploadFileToClaude,
  VALID_EFFORTS,
} from "../../src/scrape/claude.js";

const sentBotMsgIds = new Set();

function rememberClaudeMsg(keyId) {
  if (!keyId) return;
  if (sentBotMsgIds.size >= 500) sentBotMsgIds.clear();
  sentBotMsgIds.add(keyId);
  trackBotAiMessage(keyId);
}

async function resolveAttachment(m, sock) {
  const q = m.quoted || m;
  const msgData = q.msg || q;
  const rawMime = msgData.mimetype || q.mimetype || msgData.mediaType || "";
  const isMedia = /image|video|audio|application|text|pdf|document/i.test(rawMime);
  if (!isMedia) return null;

  const { mime: fetchedMime, buffer } = await getMedia(m, sock);
  if (!buffer?.length) throw new Error("Gagal mengunduh lampiran dari WhatsApp.");

  const cleanMime = (fetchedMime || rawMime).split(";")[0].trim() || "application/octet-stream";
  const ext = mime.extension(cleanMime) || "bin";
  const fileName = msgData.fileName || `file_${Date.now()}.${ext}`;
  const mimeType = mime.lookup(fileName) || cleanMime;
  return { buffer, fileName: path.basename(fileName), mimeType };
}

async function runClaudeChat(m, sock, rawInput, command = "claude") {
  let waitMsg = null;
  try {
    const attachment = await resolveAttachment(m, sock);
    const quotedText = m.quoted && !sentBotMsgIds.has(m.quoted?.id) ? getQuotedText(m) : "";
    let promptInput = String(rawInput || "").trim();

    if (!promptInput && !attachment) {
      if (quotedText) {
        promptInput = quotedText;
      } else {
        const cfg = loadClaudeConfig();
        await ensureActiveMetaLoaded();
        const hasCookie = Boolean(cfg.cookie && /sessionKey=/i.test(cfg.cookie));
        return m.reply(
          `╭──〔 *CLAUDE AI* 〕\n` +
            `│ *Cookie:* ${hasCookie ? "Aktif ✅" : "Belum diatur ❌"}\n` +
            `│ *Obrolan:* ${formatStatusLine()}\n` +
            `│ *Default:* ${cleanModelDisplayId(cfg.defaultModel)} | *Effort:* ${cfg.defaultEffort} | *Thinking:* ${cfg.enableThinking ? "On" : "Off"}\n` +
            `╰────────────────────\n\n` +
            `💬 *Chat & Upload Media/File/ZIP*\n` +
            `• Chat: \`${m.prefix}${command} <prompt>\`\n` +
            `• Custom model/effort: \`${m.prefix}${command} sonnet high <prompt>\`\n` +
            `• Lampiran: kirim/reply 1 file + \`${m.prefix}${command} <prompt>\`\n\n` +
            `🗂️ *Manajemen & Setup*\n` +
            `• \`${m.prefix}listmodelclaude\` | \`${m.prefix}listobclaude\`\n` +
            `• \`${m.prefix}genobclaude\` | \`${m.prefix}renobclaude <nama>\`\n` +
            `• \`${m.prefix}pinobclaude\` | \`${m.prefix}unpinobclaude\` | \`${m.prefix}delobclaude <id>\`\n` +
            `• Setup (Owner): \`${m.prefix}${command} setcookie\`, \`setorg\`, \`setchat\`, \`setmodel\`, \`seteffort\`, \`setthinking\`, \`reset\``
        );
      }
    } else if (promptInput && quotedText && !attachment) {
      promptInput = `${promptInput}\n\n${quotedText}`;
    }

    await ensureConfigReady({ requireChatId: true });
    const parsed = await extractModelAndEffort(promptInput);
    if (!parsed.prompt && !attachment) {
      return m.reply(res.warn(`Masukkan prompt setelah nama model.\nContoh: \`${m.prefix}${command} ${promptInput} jelaskan ini\``));
    }

    await m.react("🔍");
    waitMsg = await m.reply("_Claude sedang berpikir..._");

    const cfg = loadClaudeConfig();
    const uploadedUuids = [];
    if (attachment) {
      await m.react("⬇️");
      uploadedUuids.push(await uploadFileToClaude(cfg.chatId, attachment.buffer, attachment.fileName, attachment.mimeType));
    }

    await m.react("🔄");
    const queryText = parsed.prompt || "Analisis lampiran ini secara detail.";
    const result = await sendClaudeCompletion(queryText, {
      convId: cfg.chatId,
      isNewChat: false,
      fileUuids: uploadedUuids,
      model: parsed.model,
      effort: parsed.effort,
    });

    if (result.outputFiles.length > 0) {
      const downloaded = [];
      for (const f of result.outputFiles) {
        try {
          downloaded.push(await downloadOutputFile(f, cfg.chatId));
        } catch {}
      }
      if (downloaded.length > 0) {
        for (let i = 0; i < downloaded.length; i++) {
          const doc = downloaded[i];
          const sentDoc = await sock.sendMessage(
            m.from,
            {
              document: doc.buffer,
              fileName: doc.fileName,
              mimetype: doc.mimetype,
              ...(i === 0 && result.text ? { caption: result.text } : {}),
            },
            { quoted: m }
          );
          if (i === 0) rememberClaudeMsg(sentDoc?.key?.id);
        }
        if (waitMsg?.key) {
          await sock.sendMessage(m.from, { text: `_✅ ${downloaded.length} file dikirim._`, edit: waitMsg.key }).catch(() => {});
        }
        return await m.react("✅");
      }
    }

    if (!result.text) throw new Error("Tidak ada respon yang diterima dari Claude. Silakan coba lagi.");

    await sock.sendMessage(m.from, { text: result.text, edit: waitMsg.key });
    rememberClaudeMsg(waitMsg?.key?.id);
    await m.react("✅");
  } catch (err) {
    console.error("[CLAUDE_ERR]", err?.response?.data || err?.message || err);
    await m.react("❌").catch(() => {});
    const errText = formatClaudeError(err);
    if (waitMsg?.key) {
      await sock.sendMessage(m.from, { text: errText, edit: waitMsg.key }).catch(() => {});
    } else {
      await m.reply(errText);
    }
  }
}

const claude = {
  cmd: ["claude", "cl"],
  category: "ai",
  desc: "Chat dengan Claude AI (multi-model, effort level, upload file/ZIP, quote-reply)",
  exec: async (m, { sock, args, query, text, command }) => {
    const raw = (query || text || args?.join(" ") || "").trim();
    const sub = (args[0] || "").toLowerCase();
    const restVal = args.slice(1).join(" ").trim();

    if (sub === "setcookie") {
      if (!m.isOwner) return m.reply(res.owner);
      if (!restVal) {
        return m.reply(res.format(m.prefix, `${command} setcookie <cookie>`, "sessionKey=sk-ant-sid01-...", "Tempel string cookie dari claude.ai."));
      }
      const saved = saveClaudeConfig({ cookie: restVal });
      let orgMsg = saved.orgId ? `\n> *ORG_ID:* \`${saved.orgId}\` _(otomatis)_` : "";
      if (!saved.orgId) {
        const org = await discoverOrgId().catch(() => "");
        if (org) orgMsg = `\n> *ORG_ID:* \`${org}\` _(otomatis)_`;
      }
      await m.react("✅");
      return m.reply(res.success(`Cookie Claude berhasil disimpan ke \`data/claude_config.json\`.${orgMsg}`));
    }

    if (sub === "setorg") {
      if (!m.isOwner) return m.reply(res.owner);
      const orgId = extractUuid(restVal);
      if (!orgId) return m.reply(res.format(m.prefix, `${command} setorg <org_uuid>`, "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"));
      saveClaudeConfig({ orgId });
      await m.react("✅");
      return m.reply(res.success(`ORG_ID Claude disimpan: \`${orgId}\``));
    }

    if (sub === "setchat" || sub === "use") {
      if (!m.isOwner) return m.reply(res.owner);
      const chatId = extractUuid(restVal);
      if (!chatId) return m.reply(res.format(m.prefix, `${command} setchat <chat_id/link>`, "https://claude.ai/chat/xxxxxxxx-..."));
      saveClaudeConfig({ chatId });
      await ensureActiveMetaLoaded();
      await m.react("✅");
      return m.reply(res.success(`Obrolan aktif Claude diganti ke:\n> ${formatStatusLine()}\n> \`${chatId}\``));
    }

    if (sub === "setmodel") {
      if (!m.isOwner) return m.reply(res.owner);
      if (!restVal) return m.reply(res.format(m.prefix, `${command} setmodel <model_id>`, "claude-haiku-5-5"));
      saveClaudeConfig({ defaultModel: restVal });
      await m.react("✅");
      return m.reply(res.success(`Model default Claude diatur ke *${cleanModelDisplayId(restVal)}*.`));
    }

    if (sub === "seteffort") {
      if (!m.isOwner) return m.reply(res.owner);
      const eff = restVal.toLowerCase();
      if (!VALID_EFFORTS.includes(eff)) {
        return m.reply(res.format(m.prefix, `${command} seteffort <level>`, VALID_EFFORTS.join(" | ")));
      }
      saveClaudeConfig({ defaultEffort: eff });
      await m.react("✅");
      return m.reply(res.success(`Effort default Claude diatur ke *${eff}*.`));
    }

    if (sub === "setthinking") {
      if (!m.isOwner) return m.reply(res.owner);
      const val = restVal.toLowerCase();
      if (!["on", "off", "true", "false", "1", "0"].includes(val)) {
        return m.reply(res.format(m.prefix, `${command} setthinking <on/off>`, ["on", "off"]));
      }
      const enable = ["on", "true", "1"].includes(val);
      saveClaudeConfig({ enableThinking: enable });
      await m.react("✅");
      return m.reply(res.success(`Thinking mode Claude sekarang *${enable ? "ON" : "OFF"}*.`));
    }

    if (sub === "reset" || sub === "new") {
      try {
        await ensureConfigReady({ requireChatId: false });
        await m.react("🔄");
        const newId = crypto.randomUUID();
        const created = await sendClaudeCompletion(restVal || DEFAULT_NEW_CHAT_PROMPT, { convId: newId, isNewChat: true });
        saveClaudeConfig({ chatId: newId });
        await ensureActiveMetaLoaded();
        await m.react("✅");
        return m.reply(
          res.success(
            `Obrolan baru Claude dibuat & diaktifkan!\n` +
              `> *Judul:* ${created.title || DEFAULT_NEW_CHAT_PROMPT}\n` +
              `> *ID:* \`${newId}\`` +
              (created.text ? `\n\n${created.text}` : "")
          )
        );
      } catch (err) {
        await m.react("❌").catch(() => {});
        return m.reply(formatClaudeError(err));
      }
    }

    return runClaudeChat(m, sock, raw, command);
  },

  after: async (m, { sock, handler }) => {
    if (!m.quoted?.id || !sentBotMsgIds.has(m.quoted.id)) return;
    if (isCommandMessage(handler, m.body)) return;

    const input = (m.text || m.body || "").trim();
    if (!input) return;

    return runClaudeChat(m, sock, input, "claude");
  },
};

const listModelClaude = {
  cmd: ["listmodelclaude", "listmdlclaude", "clmodels"],
  category: "ai",
  desc: "Menampilkan daftar model live dari akun Claude AI",
  exec: async (m) => {
    try {
      await m.react("🔄");
      const cfg = loadClaudeConfig();
      const models = await fetchModelsList(true);
      const rows = models
        .map((mdl, i) => {
          const isDef = mdl.model === cfg.defaultModel ? " ⭐ *(Default)*" : "";
          const status = mdl.inactive ? " _(Nonaktif)_" : "";
          return `*${i + 1}. ${mdl.name}*${isDef}${status}\n*Model:* \`${mdl.cleanId}\`\n*Panggil:* \`${mdl.displayAlias}\``;
        })
        .join("\n\n");

      await m.reply(
        `🤖 *DAFTAR MODEL CLAUDE AI*\n` +
          `*Default:* ${cleanModelDisplayId(cfg.defaultModel)} | *Effort:* ${cfg.defaultEffort} | *Thinking:* ${cfg.enableThinking ? "On" : "Off"}\n` +
          `*Pilihan Effort:* \`low\`, \`medium\`, \`high\`, \`extra\`, \`max\`\n\n` +
          `${rows}\n\n` +
          `💡 *Contoh:* \`${m.prefix}claude sonnet high jelaskan kode ini\``
      );
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

const listObClaude = {
  cmd: ["listobclaude", "cllist"],
  category: "ai",
  desc: "Menampilkan daftar riwayat obrolan di akun Claude AI",
  exec: async (m) => {
    try {
      await m.react("🔄");
      const cfg = loadClaudeConfig();
      const list = await fetchConversations(30);
      if (!list.length) {
        await m.reply("📭 Belum ada riwayat obrolan Claude.");
        return await m.react("✅");
      }

      const activeId = cfg.chatId;
      const putActiveFirst = (arr) => {
        const idx = arr.findIndex((c) => c.uuid === activeId);
        if (idx > 0) {
          const [item] = arr.splice(idx, 1);
          arr.unshift(item);
        }
        return arr;
      };

      const pinned = putActiveFirst(list.filter((c) => c.is_starred));
      const unpinned = putActiveFirst(list.filter((c) => !c.is_starred));

      const formatCard = (c, numLabel) => {
        const isMain = c.uuid === activeId;
        const icons = [c.is_starred ? "📌" : "", isMain ? "📍" : ""].filter(Boolean).join(" ");
        return (
          `${numLabel}. 💬 *${c.name || "Tanpa Judul"}*${icons ? ` ${icons}` : ""}${isMain ? " _(Aktif)_" : ""}\n` +
          `*ID:* \`${c.uuid}\`\n` +
          `*Model:* ${cleanModelDisplayId(c.model || cfg.defaultModel)}\n` +
          `*Update:* ${formatWib(c.updated_at)}\n` +
          `https://claude.ai/chat/${c.uuid}`
        );
      };

      const sections = [];
      if (pinned.length) {
        sections.push(`📌 *DISEMATKAN (${pinned.length})*\n\n${pinned.map((c, i) => formatCard(c, `${i + 1}s`)).join("\n\n")}`);
      }
      if (unpinned.length) {
        sections.push(`💬 *OBROLAN LAINNYA (${unpinned.length})*\n\n${unpinned.map((c, i) => formatCard(c, `${i + 1}`)).join("\n\n")}`);
      }

      await m.reply(
        `📋 *DAFTAR OBROLAN CLAUDE AI*\n*Aktif:* ${formatStatusLine()}\n\n${sections.join("\n\n────────────────\n\n")}\n\n*Total:* ${list.length}`
      );
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

const genObClaude = {
  cmd: ["genobclaude", "clnew"],
  category: "ai",
  desc: "Membuat obrolan baru di Claude AI",
  exec: async (m, { query, text, args }) => {
    try {
      await ensureConfigReady({ requireChatId: false });
      await m.react("🔄");
      let prompt = (query || text || args?.join(" ") || "").trim();
      const autoUse = /(?:^|\s)-use(?=\s|$)/i.test(prompt) || !loadClaudeConfig().chatId;
      prompt = prompt.replace(/(?:^|\s)-use(?=\s|$)/gi, " ").trim() || DEFAULT_NEW_CHAT_PROMPT;

      const newId = crypto.randomUUID();
      const created = await sendClaudeCompletion(prompt, { convId: newId, isNewChat: true });
      if (autoUse) saveClaudeConfig({ chatId: newId });

      await m.reply(
        `🆕 *Obrolan Baru Claude Dibuat!*\n\n` +
          `*Judul:* ${created.title || prompt}\n` +
          `*ID:* \`${newId}\`${autoUse ? " _(Aktif)_" : ""}\n` +
          `https://claude.ai/chat/${newId}` +
          (created.text ? `\n\n*Respon Awal:*\n${created.text}` : "")
      );
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

const renObClaude = {
  cmd: ["renobclaude", "clrename"],
  category: "ai",
  desc: "Mengganti nama obrolan Claude AI",
  exec: async (m, { query, text, args, command }) => {
    try {
      const prompt = (query || text || args?.join(" ") || "").trim();
      const cfg = loadClaudeConfig();
      if (!prompt) {
        await ensureActiveMetaLoaded();
        return m.reply(
          `*Status Obrolan:* ${formatStatusLine()}\n\n` +
            res.format(m.prefix, command, ["<nama baru>", "<id/link> <nama baru>"], "Ganti nama obrolan Claude.")
        );
      }

      await m.react("🔄");
      const first = prompt.split(/\s+/)[0];
      const parsedId = extractUuid(first);
      const targetId = parsedId || cfg.chatId;
      const newName = parsedId ? prompt.slice(first.length).trim() : prompt;
      if (!targetId) throw new Error("CHAT_ID belum diatur.");
      if (!newName) throw new Error("Nama obrolan baru tidak boleh kosong.");

      await renameConversation(targetId, newName);
      await m.reply(`✅ *Nama Obrolan Claude Diubah!*\n> *ID:* \`${targetId}\`\n> *Nama Baru:* ${newName}`);
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

const pinObClaude = {
  cmd: ["pinobclaude", "unpinobclaude", "clpin"],
  category: "ai",
  desc: "Menyematkan atau melepas sematan obrolan Claude AI",
  exec: async (m, { query, text, args, command }) => {
    try {
      const prompt = (query || text || args?.join(" ") || "").trim();
      const isUnpin = command === "unpinobclaude" || /^(unpin|off|false|batal)\b/i.test(prompt);
      const rawTarget = prompt.replace(/^(unpin|off|false|batal)\s*/i, "").trim();
      const targetId = rawTarget ? extractUuid(rawTarget) || rawTarget : loadClaudeConfig().chatId;
      if (!targetId) throw new Error("CHAT_ID belum diatur.");

      await m.react("🔄");
      await pinConversation(targetId, !isUnpin);
      await m.reply(isUnpin ? `✅ Sematan obrolan \`${targetId}\` dilepas.` : `📌 Obrolan \`${targetId}\` disematkan!`);
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

const delObClaude = {
  cmd: ["delobclaude", "cldel"],
  category: "ai",
  desc: "Menghapus obrolan di akun Claude AI",
  exec: async (m, { query, text, args, command }) => {
    try {
      const prompt = (query || text || args?.join(" ") || "").trim();
      if (!prompt) {
        return m.reply(res.format(m.prefix, `${command} <id / link obrolan>`, "https://claude.ai/chat/..."));
      }
      await m.react("🔄");
      const targetId = extractUuid(prompt) || prompt;
      await deleteConversation(targetId);
      await m.reply(`✅ Obrolan Claude \`${targetId}\` berhasil dihapus.`);
      await m.react("✅");
    } catch (err) {
      await m.react("❌").catch(() => {});
      await m.reply(formatClaudeError(err));
    }
  },
};

export default [claude, listModelClaude, listObClaude, genObClaude, renObClaude, pinObClaude, delObClaude];
