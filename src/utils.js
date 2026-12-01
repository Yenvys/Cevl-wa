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
