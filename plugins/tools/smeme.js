import { downloadMediaMessage } from "baileys";
import sharp from "sharp";
import { res } from "../../src/response.js";

const emojiCache = new Map();
const MAX_EMOJI_CACHE = 200;

async function getEmojiDataUri(emojiChar) {
  if (emojiCache.has(emojiChar)) return emojiCache.get(emojiChar);
  try {
    const url = `https://emojicdn.elk.sh/${encodeURIComponent(emojiChar)}?style=apple`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buf = Buffer.from(await response.arrayBuffer());
    const dataUri = `data:image/png;base64,${buf.toString("base64")}`;
    emojiCache.set(emojiChar, dataUri);
    if (emojiCache.size > MAX_EMOJI_CACHE) {
      const oldest = emojiCache.keys().next().value;
      emojiCache.delete(oldest);
    }
    return dataUri;
  } catch {
    try {
      const code = Array.from(emojiChar)
        .map((c) => c.codePointAt(0).toString(16))
        .filter((c) => c !== "fe0f")
        .join("-");
      const fallbackUrl = `https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/${code}.png`;
      const fallbackRes = await fetch(fallbackUrl);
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
  for (const c of text) {
    w += charWidth(c, fontSize);
  }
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

  // Jika tidak ada emoji, gunakan SVG text native centering untuk presisi maksimal
  if (!hasEmoji) {
    const escaped = lineText
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    const baseline = isTop ? "hanging" : "alphabetic";
    const textW = measureTextWidth(lineText, targetFontSize);
    let fontSize = targetFontSize;
    const maxWidth = totalWidth * 0.92;
    if (textW > maxWidth) {
      fontSize = Math.max(16, targetFontSize * (maxWidth / textW));
    }
    const strokeWidth = Math.max(2, Math.floor(fontSize / 7));
    return `<text x="50%" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="middle">${escaped}</text>`;
  }

  // Jika terdapat emoji, prefetch base64 data URI Apple/WhatsApp emoji
  await Promise.all(
    tokens.map(async (t) => {
      if (t.type === "emoji") {
        t.dataUri = await getEmojiDataUri(t.value);
      }
    }),
  );

  let totalW = 0;
  for (const t of tokens) {
    if (t.type === "text") {
      t.width = measureTextWidth(t.value, targetFontSize);
    } else {
      t.width = targetFontSize * 1.05;
    }
    totalW += t.width;
  }

  // Auto-scale jika melebihi lebar gambar
  let fontSize = targetFontSize;
  const maxWidth = totalWidth * 0.92;
  if (totalW > maxWidth) {
    const scale = maxWidth / totalW;
    fontSize = Math.max(16, targetFontSize * scale);
    totalW = 0;
    for (const t of tokens) {
      if (t.type === "text") {
        t.width = measureTextWidth(t.value, fontSize);
      } else {
        t.width = fontSize * 1.05;
      }
      totalW += t.width;
    }
  }

  const emojiSize = fontSize * 1.05;
  const strokeWidth = Math.max(2, Math.floor(fontSize / 7));
  let curX = (totalWidth - totalW) / 2;
  const elements = [];

  for (const t of tokens) {
    if (t.type === "text") {
      const escaped = t.value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const baseline = isTop ? "hanging" : "alphabetic";
      elements.push(
        `<text x="${curX}" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="start">${escaped}</text>`,
      );
      curX += t.width;
    } else if (t.type === "emoji" && t.dataUri) {
      const emojiY = isTop ? y : y - emojiSize * 0.85;
      elements.push(
        `<image href="${t.dataUri}" x="${curX}" y="${emojiY}" width="${emojiSize}" height="${emojiSize}" />`,
      );
      curX += t.width;
    } else {
      const baseline = isTop ? "hanging" : "alphabetic";
      elements.push(
        `<text x="${curX}" y="${y}" class="text" style="font-size: ${fontSize}px; stroke-width: ${strokeWidth}px;" dominant-baseline="${baseline}" text-anchor="start">${t.value}</text>`,
      );
      curX += t.width;
    }
  }

  return elements.join("\n");
}

export default {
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
            "Membuat gambar meme dengan teks atas dan bawah",
          ),
        );
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });

      const buffer = await downloadMediaMessage(
        quoted,
        "buffer",
        {},
        { logger: console, reconnectMode: "always" },
      );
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

      const memeBuffer = await image
        .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
        .jpeg({ quality: 90 })
        .toBuffer();

      await sock.sendSticker(m.from, memeBuffer, m, { isAnimated: false });
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    } catch (err) {
      console.error("[MEME_ERR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      m.reply(res.error("Terjadi kesalahan saat membuat meme. Pastikan ukuran gambar tidak terlalu besar."));
    }
  },
};
