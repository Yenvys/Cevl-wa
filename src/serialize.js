import { getContentType, jidNormalizedUser, downloadMediaMessage } from "baileys";
import db, { getLidMapping, saveContact, saveMetadata, syncParticipants } from "./database.js";
import fs from "node:fs";
import path from "node:path";
import { getMessageFromStoreById, getRawMessageFromStoreById, groupCache, getAlbumMessages } from "./helper.js";

const GROUP_CACHE_TTL = 300000;
const VIEW_ONCE_TYPES = new Set([
  "deviceSentMessage",
  "viewOnceMessageV2",
  "viewOnceMessage",
  "viewOnceMessageV2Extension",
  "ephemeralMessage",
  "documentWithCaptionMessage",
]);

function unwrapMessage(msg) {
  let content = msg;
  while (content && typeof content === "object") {
    if (content.deviceSentMessage?.message) {
      content = content.deviceSentMessage.message;
      continue;
    }
    const type = getContentType(content);
    if (VIEW_ONCE_TYPES.has(type)) {
      content = content[type]?.message || content[type];
    } else break;
  }
  return content;
}

export async function serialize(sock, m) {
  if (!m) return m;

  if (m.key) {
    m.id = m.key.id;
    m.from = jidNormalizedUser(m.key.remoteJid);
    m.isGroup = m.from.endsWith("@g.us");
    m.isNewsletter = m.from.endsWith("@newsletter");

    let participant = m.isGroup ? m.key.participant : m.from;
    if (participant?.endsWith("@lid")) {
      participant = (await getLidMapping(participant)) || participant;
    }
    m.sender = jidNormalizedUser(participant);
    m.fromMe = m.key.fromMe;
  }

  if (m.message) {
    const rawType = getContentType(m.message);
    const hasViewOnce =
      ["viewOnceMessageV2", "viewOnceMessage", "viewOnceMessageV2Extension"].includes(rawType) ||
      Boolean(m.message?.[rawType]?.message?.imageMessage?.viewOnce) ||
      Boolean(m.message?.[rawType]?.message?.videoMessage?.viewOnce) ||
      Boolean(m.message?.[rawType]?.message?.audioMessage?.viewOnce) ||
      Boolean(m.message?.[rawType]?.viewOnce);

    m.message = unwrapMessage(m.message) || m.message;
    m.type = getContentType(m.message);
    m.isViewOnce = hasViewOnce || Boolean(m.message?.[m.type]?.viewOnce);

    const msgContent = m.message[m.type] || {};
    m.msg = msgContent;
    m.mimetype = msgContent?.mimetype || "";
    const contextInfo = msgContent?.contextInfo || m.message?.extendedTextMessage?.contextInfo || {};

    m.newsletterName = contextInfo?.forwardedNewsletterMessageInfo?.newsletterName || null;
    m.pushName = m.pushName || msgContent?.senderName || contextInfo?.externalAdReply?.title || "Unknown";

    let body = "";
    if (m.type === "conversation") body = m.message.conversation;
    else if (m.type === "extendedTextMessage") body = msgContent?.text;
    else if (m.type === "imageMessage" || m.type === "videoMessage") body = msgContent?.caption;
    else if (m.type === "templateButtonReplyMessage") body = msgContent?.selectedId;
    else if (m.type === "buttonsResponseMessage") body = msgContent?.selectedButtonId;
    else if (m.type === "listResponseMessage") body = msgContent?.singleSelectReply?.selectedRowId;
    else if (m.type === "interactiveResponseMessage") {
      try {
        const nf = msgContent?.nativeFlowResponseMessage;
        const p = JSON.parse(nf?.paramsJson || nf?.responseJson || "{}");
        body = p?.id || nf?.name || "";
      } catch {
        body = "";
      }
    }
    m.body = body || "";

    if (m.isNewsletter && m.newsletterName) m.groupName = m.newsletterName;

    m.args = m.body.trim().split(/ +/).slice(1);
    m.query = m.args.join(" ");
    m.expiration = contextInfo?.expiration || 0;
    m.mentionedJid = contextInfo?.mentionedJid || [];
    m.download = () => downloadMediaMessage(m, "buffer").catch(() => null);

    const quotedHeader = contextInfo?.quotedMessage;
    if (quotedHeader) {
      const stanzaId = contextInfo.stanzaId;
      const rawQuoted = getRawMessageFromStoreById(stanzaId);
      const rawQuotedMsg = rawQuoted?.message || getMessageFromStoreById(stanzaId) || quotedHeader;
      let checkVo = rawQuotedMsg;
      while (checkVo && typeof checkVo === "object") {
        if (checkVo.deviceSentMessage?.message) checkVo = checkVo.deviceSentMessage.message;
        else if (checkVo.ephemeralMessage?.message) checkVo = checkVo.ephemeralMessage.message;
        else break;
      }
      const rawQuotedType = getContentType(checkVo);
      const isQuotedVo =
        ["viewOnceMessageV2", "viewOnceMessage", "viewOnceMessageV2Extension"].includes(rawQuotedType) ||
        Boolean(checkVo?.[rawQuotedType]?.message?.imageMessage?.viewOnce) ||
        Boolean(checkVo?.[rawQuotedType]?.message?.videoMessage?.viewOnce) ||
        Boolean(checkVo?.[rawQuotedType]?.message?.audioMessage?.viewOnce) ||
        Boolean(checkVo?.[rawQuotedType]?.viewOnce);

      const qMessage = unwrapMessage(rawQuotedMsg);
      const qType = getContentType(qMessage);
      const qMsg = qMessage?.[qType] || qMessage;

      const botJid = jidNormalizedUser(sock.user?.id);
      let qJid = contextInfo.participant || rawQuoted?.key?.participant;
      if (qJid?.endsWith("@lid")) qJid = (await getLidMapping(qJid)) || qJid;

      let isQuotedFromMe = false;
      if (rawQuoted?.key?.fromMe !== undefined) {
        isQuotedFromMe = Boolean(rawQuoted.key.fromMe);
      } else if (qJid) {
        isQuotedFromMe = jidNormalizedUser(qJid) === botJid;
      } else if (!m.isGroup) {
        isQuotedFromMe = stanzaId?.startsWith("3EB0") || stanzaId?.startsWith("BAE5") || !m.fromMe;
      }

      const quotedKey = {
        remoteJid: m.from,
        fromMe: isQuotedFromMe,
        id: stanzaId,
        ...(m.isGroup && !isQuotedFromMe && (qJid || contextInfo.participant)
          ? { participant: qJid || contextInfo.participant }
          : {}),
      };

      m.quoted = {
        id: stanzaId,
        fromMe: isQuotedFromMe,
        key: quotedKey,
        remoteJid: m.from,
        participant: contextInfo.participant || (isQuotedFromMe ? botJid : undefined),
        sender: isQuotedFromMe ? botJid : (qJid ? jidNormalizedUser(qJid) : (!m.isGroup ? m.sender : undefined)),
        type: qType,
        mtype: qType,
        isViewOnce: isQuotedVo || Boolean(qMsg?.viewOnce),
        message: qMessage,
        msg: qMsg,
        mimetype: qMsg?.mimetype || "",
        album: getAlbumMessages(m.from, stanzaId, {
          id: stanzaId,
          type: qType,
          sender: qJid,
          message: qMessage,
          msg: qMsg,
        }),
        text:
          qType === "conversation"
            ? qMessage.conversation
            : qType === "extendedTextMessage"
              ? qMsg?.text
              : ["imageMessage", "videoMessage"].includes(qType)
                ? qMsg?.caption
                : "",
        download: () =>
          downloadMediaMessage(
            {
              key: quotedKey,
              message: qMessage,
            },
            "buffer",
            {},
            {
              reuploadRequest: sock?.updateMediaMessage,
              logger: { info: () => {}, error: () => {}, warn: () => {}, debug: () => {} },
            }
          ).catch(() => null),
      };
    }
  }

  m.isAdmin = false;
  m.isBotAdmin = false;

  if (m.isGroup) {
    const cached = groupCache.get(m.from);
    let metadata = cached && Date.now() - cached._cachedAt < GROUP_CACHE_TTL ? cached : null;

    if (!metadata) {
      metadata = await Promise.race([
        sock.groupMetadata(m.from).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
      if (metadata) {
        metadata._cachedAt = Date.now();
        groupCache.set(m.from, metadata);
        setImmediate(() => {
          saveMetadata(m.from, metadata.subject, metadata.desc?.toString(), metadata.participants);
        });
      }
    }

    if (metadata) {
      m.groupName = metadata.subject;
      const botJid = jidNormalizedUser(sock.user.id);
      const senderJid = jidNormalizedUser(m.sender);

      for (const p of metadata.participants || []) {
        const pJid = jidNormalizedUser(p.id?.endsWith("@lid") ? (await getLidMapping(p.id)) || p.id : p.id);
        const isAdmin = p.admin === "admin" || p.admin === "superadmin";
        if (pJid === senderJid && isAdmin) m.isAdmin = true;
        if (pJid === botJid && isAdmin) m.isBotAdmin = true;
      }
    }
  }

  setImmediate(() => {
    if (m.sender && !m.fromMe) {
      saveContact(m.sender, m.key?.participant?.endsWith("@lid") ? m.key.participant : null, m.pushName);
    }
  });

  m.getResolvedText = (text) => {
    if (!text) return "";
    const matches = [...text.matchAll(/@(\d+)/g)];
    if (!matches.length) return text;

    const jids = [...new Set(matches.map((v) => `${v[1]}@s.whatsapp.net`))];
    const rows = db.prepare(`SELECT jid, pushname FROM contacts WHERE jid IN (${jids.map(() => "?").join(",")})`).all(...jids);
    const map = new Map(rows.filter((r) => r.pushname && r.pushname !== "null").map((r) => [r.jid, r.pushname]));

    return text.replace(/@(\d+)/g, (match, p1) => {
      const name = map.get(`${p1}@s.whatsapp.net`);
      return name ? `@${name}` : match;
    });
  };

  m.reply = (text, options = {}) =>
    sock.sendMessage(
      m.from,
      {
        text: String(text),
        mentions: options.mentions || [...String(text).matchAll(/@(\d+)/g)].map((v) => `${v[1]}@s.whatsapp.net`),
        ...options,
      },
      { quoted: m }
    );

  m.react = (emoji) =>
    sock.sendMessage(m.from, { react: { text: emoji, key: m.key } });

  m.tree = (dir = ".") => {
    try {
      const root = path.resolve(dir);
      const build = (currentDir, prefix = "") => {
        let res = "";
        const items = fs
          .readdirSync(currentDir, { withFileTypes: true })
          .filter((i) => !/node_modules|\.git|data.*|tmp/i.test(i.name))
          .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));

        for (let idx = 0; idx < items.length; idx++) {
          const item = items[idx];
          const isLast = idx === items.length - 1;
          res += `${prefix}${isLast ? "└── " : "├── "}${item.name}${item.isDirectory() ? "/" : ""}\n`;
          if (item.isDirectory()) {
            res += build(path.join(currentDir, item.name), prefix + (isLast ? "    " : "│   "));
          }
        }
        return res;
      };
      return `${path.basename(root) || "."}/\n` + (build(root) || "(empty)");
    } catch {
      return "Gagal membaca direktori";
    }
  };

  return m;
}
