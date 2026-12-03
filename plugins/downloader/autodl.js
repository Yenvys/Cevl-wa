import {
  downloadAndSendFacebook,
  downloadAndSendInstagram,
  downloadAndSendThreads,
  downloadAndSendTikTok,
  downloadAndSendTwitter,
} from "./social.js";
import { downloadAndSendYoutubeMp4 } from "./yt.js";
import { getChatFeature, isMessageAllowedByMode, updateChatFeature } from "../../src/database.js";
import { res } from "../../src/response.js";
import { isCommandMessage } from "../../src/utils.js";

const recentAutoUrls = new Map();

const AUTO_DL_ROUTES = [
  {
    name: "TikTok",
    pattern: /^https?:\/\/(?:(?:vt|vm|www|m)\.)?(?:tiktok\.com|douyin\.com)\/\S+/i,
    run: (sock, m, url) => downloadAndSendTikTok(sock, m, url, { quiet: true }),
  },
  {
    name: "Instagram",
    pattern: /^https?:\/\/(?:www\.)?(?:instagram\.com\/(?:p|reel|reels|tv|share)\/\S+|instagr\.am\/\S+)/i,
    run: (sock, m, url) => downloadAndSendInstagram(sock, m, url, { quiet: true }),
  },
  {
    name: "Threads",
    pattern: /^https?:\/\/(?:www\.)?threads\.(?:net|com)\/\S+/i,
    run: (sock, m, url) => downloadAndSendThreads(sock, m, url, { quiet: true }),
  },
  {
    name: "Facebook",
    pattern: /^https?:\/\/(?:(?:www|m|web)\.)?(?:facebook\.com\/\S*(?:videos|reel|watch|share|posts)\S*|fb\.watch\/\S+)/i,
    run: (sock, m, url) => downloadAndSendFacebook(sock, m, url, { quiet: true }),
  },
  {
    name: "Twitter / X",
    pattern: /^https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/[^/\s]+\/status\/\d+\S*/i,
    run: (sock, m, url) => downloadAndSendTwitter(sock, m, url, { quiet: true }),
  },
  {
    name: "YouTube Shorts",
    pattern: /^https?:\/\/(?:www\.)?youtube\.com\/shorts\/[a-zA-Z0-9_-]{11}\S*/i,
    run: (sock, m, url) => downloadAndSendYoutubeMp4(sock, m, url),
  },
];

function findAutoDlMatch(url) {
  for (const route of AUTO_DL_ROUTES) {
    if (route.pattern.test(url)) return route;
  }
  return null;
}

function isDuplicateRecentUrl(chatJid, url) {
  const now = Date.now();
  for (const [key, ts] of recentAutoUrls) {
    if (now - ts > 15000) recentAutoUrls.delete(key);
  }
  const key = `${chatJid}:${url}`;
  if (recentAutoUrls.has(key)) return true;
  recentAutoUrls.set(key, now);
  return false;
}

export default {
  cmd: ["autodl", "autodownload"],
  category: "downloader",
  desc: "Otomatis download link TikTok, IG, Threads, FB, X, dan YT Shorts tanpa command",
  exec: async (m, { args, command }) => {
    if (m.isGroup && !m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const cfg = getChatFeature(m.from);
    const sub = (args[0] || "").toLowerCase();

    if (["on", "enable", "1", "aktif"].includes(sub)) {
      updateChatFeature(m.from, "autodl", 1);
      await m.react("✅");
      return m.reply(
        res.success(
          "Auto-Downloader sekarang *AKTIF* di chat ini.\n" +
            "Kirim link *TikTok, Instagram, Threads, FB, X, atau YT Shorts* langsung jadi media otomatis."
        )
      );
    }

    if (["off", "disable", "0", "mati"].includes(sub)) {
      updateChatFeature(m.from, "autodl", 0);
      await m.react("✅");
      return m.reply(res.success("Auto-Downloader *DIMATIKAN* di chat ini."));
    }

    return m.reply(
      res.format(
        m.prefix,
        `${command} <on/off>`,
        ["on", "off"],
        `Status di chat ini: *${cfg.autodl ? "AKTIF" : "NONAKTIF"}*\n` +
          "Platform didukung: TikTok, Instagram, Threads, Facebook, Twitter/X, YouTube Shorts.",
        "Auto-Downloader Media Sosmed"
      )
    );
  },

  before: async (m, { sock, handler }) => {
    if (!m.body || m.fromMe || m.from === "status@broadcast") return;
    if (!isMessageAllowedByMode(handler, m)) return;
    if (isCommandMessage(handler, m.body)) return;

    const cfg = getChatFeature(m.from);
    if (!cfg.autodl) return;

    const rawUrls = m.body.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi) || [];
    const uniqueUrls = [...new Set(rawUrls.map((u) => u.replace(/[),.;!?]+$/, "")))].slice(0, 2);
    if (!uniqueUrls.length) return;

    for (const url of uniqueUrls) {
      const route = findAutoDlMatch(url);
      if (!route) continue;
      if (isDuplicateRecentUrl(m.from, url)) continue;

      await route.run(sock, m, url);
    }
  },
};
