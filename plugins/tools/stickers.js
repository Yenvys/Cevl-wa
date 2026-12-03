import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { tmpdir } from "node:os";
import axios from "axios";
import sharp from "sharp";
import { downloadMediaMessage } from "baileys";
import db from "../../src/database.js";
import { convertToStickerWebp, cleanup } from "../../src/helper.js";
import { res } from "../../src/response.js";

const DEFAULT_AVATAR = "https://i.ibb.co/30Z3b14/profile.jpg";

const escapeXml = (str = "") =>
  String(str).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));

function wrapText(text, maxChars = 30) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    if ((current + " " + word).trim().length <= maxChars) {
      current = (current + " " + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
      while (current.length > maxChars) {
        lines.push(current.slice(0, maxChars));
        current = current.slice(maxChars);
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

const brat = {
  cmd: ["brat", "bratv"],
  category: "tools",
  desc: "Membuat stiker teks Brat Album (.brat untuk statis, .bratv untuk video)",
  exec: async (m, { sock, query, command }) => {
    if (!query) {
      return m.reply(
        res.format(m.prefix, command, "teks stiker brat", `Gunakan ${m.prefix}bratv untuk versi animasi/video`)
      );
    }

    const isVideo = command.toLowerCase() === "bratv";
    const id = crypto.randomBytes(4).toString("hex");
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      if (isVideo) {
        const { bratVid } = await import("brat-canvas/video");
        const tempMp4 = path.join(tmpdir(), `brat_raw_${id}.mp4`);
        const buffer = await bratVid(query, {
          outputFormat: "mp4",
          fast_progress: true,
          lyric: { maxWordPerLayer: 5, frameDuration: 0.6, lastFrameDuration: 1.2 },
          brat: { BLUR: 0 },
        });

        fs.writeFileSync(tempMp4, buffer);
        const stickerPath = await convertToStickerWebp(tempMp4, true);
        await sock.sendMessage(m.from, { sticker: fs.readFileSync(stickerPath) }, { quoted: m });
        cleanup(tempMp4, stickerPath);
      } else {
        const { bratGen } = await import("brat-canvas");
        const tempPng = path.join(tmpdir(), `brat_raw_${id}.png`);
        const buffer = await bratGen(query, { BLUR: 0 });

        fs.writeFileSync(tempPng, buffer);
        const stickerPath = await convertToStickerWebp(tempPng, false);
        await sock.sendMessage(m.from, { sticker: fs.readFileSync(stickerPath) }, { quoted: m });
        cleanup(tempPng, stickerPath);
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[BRAT_GEN_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      await m.reply(res.error);
    }
  },
};

const qc = {
  cmd: ["qc", "quote"],
  category: "tools",
  desc: "Membuat stiker Quote Chat WhatsApp dengan rendering cepat (Sharp Engine)",
  exec: async (m, { sock, args }) => {
    const target = m.quoted || m;
    let text = args.join(" ");
    if (!text && m.quoted) text = m.quoted.text || m.quoted.body || m.quoted.query || "";

    const isImage = target.type === "imageMessage" || (target.mimetype && target.mimetype.startsWith("image/"));
    if (!text && !isImage) {
      return m.reply(res.format(m.prefix, "qc", "Halo dunia", "Kirim atau reply pesan (teks/gambar) untuk dibuat stiker quote"));
    }

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

    try {
      const jid = target.sender;
      let name = target.pushName;
      if (!name) {
        const contact = db.prepare("SELECT pushname FROM contacts WHERE jid = ?").get(jid);
        name = contact?.pushname && contact.pushname !== "null" ? contact.pushname : jid.split("@")[0];
      }

      const time = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

      let avatarUrl;
      try {
        avatarUrl = await sock.profilePictureUrl(jid, "image");
      } catch {
        avatarUrl = DEFAULT_AVATAR;
      }

      let avatarBuffer;
      try {
        const { data } = await axios.get(avatarUrl, { responseType: "arraybuffer", timeout: 10000 });
        avatarBuffer = Buffer.from(data);
      } catch {
        const { data } = await axios.get(DEFAULT_AVATAR, { responseType: "arraybuffer", timeout: 10000 });
        avatarBuffer = Buffer.from(data);
      }

      const avatarCircleMask = Buffer.from('<svg width="48" height="48"><circle cx="24" cy="24" r="24" fill="#fff"/></svg>');
      const circleAvatar = await sharp(avatarBuffer)
        .resize(48, 48, { fit: "cover" })
        .composite([{ input: avatarCircleMask, blend: "dest-in" }])
        .png()
        .toBuffer();

      let attachedBuffer = null;
      let attachedHeight = 0;
      if (isImage && target.download) {
        try {
          const raw = await target.download();
          if (raw) {
            const meta = await sharp(raw).metadata();
            const w = Math.min(280, meta.width || 280);
            const h = Math.round((w / (meta.width || 1)) * (meta.height || 1));
            attachedHeight = Math.min(200, h);
            attachedBuffer = await sharp(raw).resize(w, attachedHeight, { fit: "cover" }).png().toBuffer();
          }
        } catch (err) {
          console.error("[QC_ATTACH_IMG_ERR]", err.message);
        }
      }

      const textLines = text ? wrapText(text, 32) : [];
      const lineHeight = 22;
      const textHeight = textLines.length * lineHeight;
      const longestLine = Math.max(...textLines.map((l) => l.length), name.length, 12);
      const bubbleWidth = Math.max(180, Math.min(360, longestLine * 10 + 40));
      const bubbleHeight = 30 + (attachedBuffer ? attachedHeight + 10 : 0) + textHeight + 20;

      const canvasWidth = bubbleWidth + 80;
      const canvasHeight = Math.max(64, bubbleHeight + 16);
      const bubbleX = 64;
      const bubbleY = 8;

      let tspans = "";
      let currentY = bubbleY + 44 + (attachedBuffer ? attachedHeight + 8 : 0);
      for (const line of textLines) {
        tspans += `<text x="${bubbleX + 14}" y="${currentY}" fill="#e9edef" font-size="15" font-family="Roboto, Arial, sans-serif">${escapeXml(line)}</text>`;
        currentY += lineHeight;
      }

      const svgBubble = `
        <svg width="${canvasWidth}" height="${canvasHeight}">
          <polygon points="${bubbleX},${bubbleY} ${bubbleX - 8},${bubbleY} ${bubbleX},${bubbleY + 12}" fill="#202c33" />
          <rect x="${bubbleX}" y="${bubbleY}" width="${bubbleWidth}" height="${bubbleHeight}" rx="10" ry="10" fill="#202c33" />
          <text x="${bubbleX + 14}" y="${bubbleY + 22}" fill="#53bdeb" font-size="13.5" font-weight="bold" font-family="Roboto, Arial, sans-serif">${escapeXml(name)}</text>
          ${tspans}
          <text x="${bubbleX + bubbleWidth - 12}" y="${bubbleY + bubbleHeight - 8}" text-anchor="end" fill="#8696a0" font-size="11" font-family="Roboto, Arial, sans-serif">${time}</text>
        </svg>
      `;

      const composites = [
        { input: Buffer.from(svgBubble), top: 0, left: 0 },
        { input: circleAvatar, top: bubbleY, left: 8 },
      ];
      if (attachedBuffer) composites.push({ input: attachedBuffer, top: bubbleY + 28, left: bubbleX + 14 });

      const finalImage = await sharp({
        create: {
          width: canvasWidth,
          height: canvasHeight,
          channels: 4,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        },
      })
        .composite(composites)
        .webp({ quality: 90 })
        .toBuffer();

      await sock.sendSticker(m.from, finalImage, m);
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[QC_SHARP_ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(err.message));
    }
  },
};

const emojiCache = new Map();
const MAX_EMOJI_CACHE = 200;

async function getEmojiDataUri(emojiChar) {
  if (emojiCache.has(emojiChar)) return emojiCache.get(emojiChar);
  try {
    const response = await fetch(`https://emojicdn.elk.sh/${encodeURIComponent(emojiChar)}?style=apple`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buf = Buffer.from(await response.arrayBuffer());
    const dataUri = `data:image/png;base64,${buf.toString("base64")}`;
    emojiCache.set(emojiChar, dataUri);
    if (emojiCache.size > MAX_EMOJI_CACHE) emojiCache.delete(emojiCache.keys().next().value);
    return dataUri;
  } catch {
    try {
      const code = Array.from(emojiChar)
        .map((c) => c.codePointAt(0).toString(16))
        .filter((c) => c !== "fe0f")
        .join("-");
      const fallbackRes = await fetch(`https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/${code}.png`);
      if (!fallbackRes.ok) return null;
      const buf = Buffer.from(await fallbackRes.arrayBuffer());
      const dataUri = `data:image/png;base64,${buf.toString("base64")}`;
      emojiCache.set(emojiChar, dataUri);
      return dataUri;
    } catch {
      return null;
    }
  }
}

function charWidth(char, fontSize) {
  if (char === " ") return fontSize * 0.28;
  if ("Il!|:;',.`".includes(char)) return fontSize * 0.22;
  if ("WMQO%@&#".includes(char.toUpperCase())) return fontSize * 0.68;
  return fontSize * 0.50;
}

function measureTextWidth(text, fontSize) {
  let w = 0;
  for (const c of text) w += charWidth(c, fontSize);
  return w;
}

function tokenize(text) {
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const tokens = [];
  let currentText = "";
  for (const { segment } of segmenter.segment(text)) {
    if (emojiRegex.test(segment)) {
      if (currentText) {
        tokens.push({ type: "text", value: currentText });
        currentText = "";
      }
      tokens.push({ type: "emoji", value: segment });
    } else {
      currentText += segment;
    }
  }
  if (currentText) tokens.push({ type: "text", value: currentText });
  return tokens;
}

async function renderMemeLine(lineText, totalWidth, y, targetFontSize, isTop = false) {
  if (!lineText) return "";
  const tokens = tokenize(lineText);
  const hasEmoji = tokens.some((t) => t.type === "emoji");

  if (!hasEmoji) {
    const escaped = lineText.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const baseline = isTop ? "hanging" : "alphabetic";
    const textW = measureTextWidth(lineText, targetFontSize);
    let fontSize = targetFontSize;
    const maxWidth = totalWidth * 0.92;
    if (textW > maxWidth) fontSize = Math.max(16, targetFontSize * (maxWidth / textW));
    const strokeWidth = Math.max(2, Math.floor(fontSize / 7));
    return `<text x="50%" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="middle">${escaped}</text>`;
  }

  await Promise.all(
    tokens.map(async (t) => {
      if (t.type === "emoji") t.dataUri = await getEmojiDataUri(t.value);
    })
  );

  let totalW = 0;
  for (const t of tokens) {
    t.width = t.type === "text" ? measureTextWidth(t.value, targetFontSize) : targetFontSize * 1.05;
    totalW += t.width;
  }

  let fontSize = targetFontSize;
  const maxWidth = totalWidth * 0.92;
  if (totalW > maxWidth) {
    const scale = maxWidth / totalW;
    fontSize = Math.max(16, targetFontSize * scale);
    totalW = 0;
    for (const t of tokens) {
      t.width = t.type === "text" ? measureTextWidth(t.value, fontSize) : fontSize * 1.05;
      totalW += t.width;
    }
  }

  const emojiSize = fontSize * 1.05;
  const strokeWidth = Math.max(2, Math.floor(fontSize / 7));
  let curX = (totalWidth - totalW) / 2;
  const elements = [];

  for (const t of tokens) {
    if (t.type === "text") {
      const escaped = t.value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const baseline = isTop ? "hanging" : "alphabetic";
      elements.push(
        `<text x="${curX}" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="start">${escaped}</text>`
      );
      curX += t.width;
    } else if (t.type === "emoji" && t.dataUri) {
      const emojiY = isTop ? y : y - emojiSize * 0.85;
      elements.push(`<image href="${t.dataUri}" x="${curX}" y="${emojiY}" width="${emojiSize}" height="${emojiSize}" />`);
      curX += t.width;
    } else {
      const baseline = isTop ? "hanging" : "alphabetic";
      elements.push(
        `<text x="${curX}" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="start">${t.value}</text>`
      );
      curX += t.width;
    }
  }

  return elements.join("\n");
}

const smeme = {
  cmd: ["smeme", "memegen"],
  category: "tools",
  desc: "Membuat meme dari gambar dengan teks atas dan bawah",
  exec: async (m, { sock, args, command }) => {
    try {
      const quoted = m.quoted || m;
      const mime = (quoted.msg || quoted).mimetype || "";
      const text = args.join(" ");

      if (!mime.includes("image") || !text) {
        return m.reply(
          res.format(
            m.prefix,
            command,
            "ketika error | malah tambah error",
            "Kirim atau reply gambar. Gunakan pemisah | untuk teks atas & bawah",
            "Membuat gambar meme dengan teks atas dan bawah"
          )
        );
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      const buffer = await downloadMediaMessage(quoted, "buffer", {}, { logger: console, reconnectMode: "always" });
      if (!buffer) throw new Error("Gagal mengunduh gambar.");

      let topText = "";
      let bottomText = "";
      if (text.includes("|")) {
        const parts = text.split("|").map((t) => t.trim());
        topText = parts[0] || "";
        bottomText = parts.slice(1).join(" ") || "";
      } else {
        bottomText = text.trim();
      }

      const image = sharp(buffer);
      const { width, height } = await image.metadata();
      const fontSize = Math.floor(width / 10);

      const topSvg = await renderMemeLine(topText, width, height * 0.08, fontSize, true);
      const bottomSvg = await renderMemeLine(bottomText, width, height * 0.92, fontSize, false);

      const svg = `
        <svg width="${width}" height="${height}">
          <style>
            .text {
              fill: white;
              font-family: Impact, "Arial Black", sans-serif;
              font-weight: bold;
              stroke: black;
              paint-order: stroke fill;
            }
          </style>
          ${topSvg}
          ${bottomSvg}
        </svg>`;

      const memeBuffer = await image.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 90 }).toBuffer();

      await sock.sendSticker(m.from, memeBuffer, m, { isAnimated: false });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[MEME_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      m.reply(res.error("Terjadi kesalahan saat membuat meme. Pastikan ukuran gambar tidak terlalu besar."));
    }
  },
};

export default [brat, qc, smeme];
