export const Tools = {
  delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

  formatSize: (bytes) => {
    if (!bytes) return "0 B";
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / 1024 ** i).toFixed(2)} ${["B", "KB", "MB", "GB"][i]}`;
  },

  runtime: (seconds = 0) => {
    const s = Math.floor(Number(seconds) || 0);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${d ? d + "d " : ""}${h ? h + "h " : ""}${m ? m + "m " : ""}${sec}s`;
  },
};

export const Midware = {
  isOwner: (m) => !!m.isOwner,
  isGroup: (m) => !!m.isGroup,
  isAdmin: (m) => !!m.isAdmin,
  isBotAdmin: (m) => !!m.isBotAdmin,
};

export const normJid = (jid) => String(jid || "").split("@")[0].split(":")[0];

export function getQuotedText(m) {
  const q = m?.quoted;
  if (!q) return "";
  return q.text || q.caption || q.description || q.body || q.msg?.caption || q.msg?.text || "";
}

export function getInputText(m, { query, text, args } = {}) {
  return (query || text || args?.join(" ") || m?.query || getQuotedText(m) || "").trim();
}

export function resolveTargets(m, query) {
  const targets = m?.quoted ? [m.quoted.sender] : [...(m?.mentionedJid || [])];
  if (query && !targets.length) {
    const cleanNum = String(query).replace(/[^0-9]/g, "");
    if (cleanNum.length >= 6) targets.push(`${cleanNum}@s.whatsapp.net`);
  }
  return targets.filter(Boolean);
}

export const WHATSAPP_CHAT_PERSONA =
  "Kamu adalah teman ngobrol yang asik, santai, cerdas, dan nyambung di WhatsApp. " +
  "Ngobrol lah dengan bahasa Indonesia sehari-hari yang natural seperti manusia beneran chatting sama teman di WA " +
  "(pakai aku/kamu yang akrab dan luwes, jangan kaku seperti robot atau customer service). " +
  "Kalau pertanyaannya santai, jawab singkat-ngalir seperti chat WA biasa; kalau pertanyaannya teknis/serius, tetap jawab akurat, rapi, dan jelas tapi tetap terasa manusiawi.\n\n" +
  "ATURAN GAYA & FORMAT WHATSAPP (WAJIB DIPATUHI):\n" +
  "- JANGAN terlalu sering pakai emoji. Biasakan balas TANPA emoji (boleh pakai 1 emoji sesekali kalau konteksnya memang pas, jangan taruh emoji di tiap kalimat atau setiap akhir chat).\n" +
  "- HINDARI pola tulisan khas AI: jangan pakai pembuka/penutup klise ('Tentu!', 'Berikut adalah...', 'Semoga membantu!'), jangan selalu bikin daftar berpoin dengan pola '*Judul Poin:* penjelasan', dan jangan bertele-tele.\n" +
  "- JANGAN pakai format Markdown seperti heading (#, ##, ###), bold dua bintang (**teks**), garis pemisah (---), link [teks](url), atau tabel Markdown (| col |).\n" +
  "- Pakai format asli WhatsApp saja: *tebal* (satu bintang), _miring_ (underscore), ~coret~ (tilde), `kode` / ```blok kode```, dan list sederhana pakai `-` atau angka `1.`.\n" +
  "- Jika butuh menampilkan tautan, tulis langsung URL-nya.";

export function formatToWhatsApp(text = "") {
  const codeBlocks = [];
  let out = String(text).replace(/```(?:[a-zA-Z0-9_+-]+)?[ \t]*\r?\n?([\s\S]*?)```/g, (_, body) => {
    const cleanBody = String(body || "").replace(/\s+$/, "");
    const block = cleanBody ? `\`\`\`\n${cleanBody}\n\`\`\`` : "";
    const idx = codeBlocks.push(block) - 1;
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)");
  out = out.replace(/^[ \t]*#{1,6}[ \t]+(.+)$/gm, (_, title) => `*${title.replace(/\*\*/g, "").trim()}*`);
  out = out.replace(/\*\*([^\n*]+?)\*\*/g, "*$1*");
  out = out.replace(/__([^\n_]+?)__/g, "_$1_");
  out = out.replace(/~~([^\n~]+?)~~/g, "~$1~");
  out = out.replace(/^[ \t]*([-*_])\1{2,}[ \t]*$/gm, "");
  out = out.replace(/\n{3,}/g, "\n\n").trim();

  out = out.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || "");
  return out;
}

const botAiMsgIds = new Set();

export function trackBotAiMessage(id) {
  if (!id) return;
  if (botAiMsgIds.size >= 1000) botAiMsgIds.clear();
  botAiMsgIds.add(id);
}

export function isBotAiMessage(id) {
  return Boolean(id && botAiMsgIds.has(id));
}

export function isCommandMessage(handler, body = "") {
  if (!body || !handler?.prefix) return false;
  const sorted = [...handler.prefix].sort((a, b) => b.length - a.length);
  const used = sorted.find((p) => body.startsWith(p));
  if (used === undefined) return false;
  if (used !== "") return true;
  const cmdName = body.trim().split(/ +/)[0]?.toLowerCase() || "";
  return Boolean(handler.aliases?.has(cmdName));
}

let dependencyLogsFiltered = false;

export function suppressNoisyLogs() {
  if (dependencyLogsFiltered) return;
  dependencyLogsFiltered = true;
  const origLog = console.log;
  console.log = (...args) => {
    if (
      typeof args[0] === "string" &&
      (args[0].startsWith("[LOG] Emoji versions:") || args[0].startsWith("[LOG] EmojiDB loaded"))
    ) {
      return;
    }
    return origLog.apply(console, args);
  };
}
