import { downloadContentFromMessage } from "baileys";
import { getGroupMessages } from "../../src/database.js";
import { res } from "../../src/response.js";

const hidetagPlugin = {
  cmd: ["hidetag", "ht", "pengumuman"],
  category: "group",
  desc: "Tag semua member secara tersembunyi (Admin/Owner)",
  exec: async (m, { sock, args }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isAdmin && !m.isOwner) return m.reply(res.admin);

    let target = m;
    let text = args.join(" ");
    if (!text && m.quoted) {
      text = m.quoted.text || m.quoted.body || "";
      target = m.quoted;
    }
    if (!text) text = "📢 Pengumuman!";

    try {
      const groupMetadata = await sock.groupMetadata(m.from);
      const mentions = groupMetadata.participants.map((v) => v.id);
      const mime = target.mimetype || "";

      if (/image|video/.test(mime) && target.download) {
        const media = await target.download();
        if (media) {
          return await sock.sendMessage(m.from, { [/video/.test(mime) ? "video" : "image"]: media, caption: text, mentions });
        }
      }

      await sock.sendMessage(m.from, { text, mentions });
    } catch (e) {
      console.error("[HIDETAG_ERR]", e);
      m.reply("_Gagal melakukan hidetag._");
    }
  },
};

const tagallPlugin = {
  cmd: ["tagall", "everyone"],
  category: "group",
  desc: "Tag semua member di grup (Hanya Admin/Owner)",
  exec: async (m, { sock, args }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isAdmin && !m.isOwner) return m.reply(res.admin);

    let text = args.join(" ");
    if (!text && m.quoted) text = m.quoted.text || m.quoted.body || "";
    if (!text) text = "📢 Panggilan Grup!";

    try {
      const metadata = await sock.groupMetadata(m.from);
      const participants = metadata.participants || [];
      let tagText = `*📢 MENTION ALL*\n\n*Pesan:* ${text}\n\n*Daftar Member:*\n`;
      const mentions = participants.map((p) => {
        tagText += ` ◦ @${p.id.split("@")[0]}\n`;
        return p.id;
      });

      await sock.sendMessage(m.from, { text: tagText, mentions }, { quoted: m });
    } catch (e) {
      console.error("[TAGALL_ERR]", e);
      m.reply(res.error("Gagal melakukan tagall."));
    }
  },
};

const totalchatPlugin = {
  cmd: ["totalchat", "tc", "topchat"],
  category: "group",
  desc: "Melihat klasemen total pesan (chat) member di grup",
  exec: async (m, { sock }) => {
    if (!m.isGroup) return m.reply(res.group);

    try {
      const messages = getGroupMessages(m.from);
      if (!messages?.length) return m.reply("_Belum ada data chat yang terekam di grup ini._");

      const metadata = await sock.groupMetadata(m.from).catch(() => ({ subject: "Grup Ini" }));
      const medals = [" 🥇", " 🥈", " 🥉"];

      let tagText = `*📊 TOTAL CHAT LEADERBOARD*\n*Grup:* ${metadata.subject}\n\n`;
      const mentions = messages.map((row, i) => {
        tagText += `*${i + 1}.* @${row.user_jid.split("@")[0]}${medals[i] || ""} : ${row.count} pesan\n`;
        return row.user_jid;
      });

      tagText += `\n*Catatan :* _Data ini mulai dihitung sejak bot aktif merekam chat._`;
      await sock.sendMessage(m.from, { text: tagText, mentions }, { quoted: m });
    } catch (e) {
      console.error("[TOTALCHAT_ERR]", e);
      m.reply("_Gagal memuat data total chat._");
    }
  },
};

const swgcPlugin = {
  cmd: ["swgc"],
  category: "group",
  desc: "Mengirim ulang pesan atau media ke dalam grup (status whatsapp)",
  exec: async (m, { sock, query }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";
    const isMedia = /image|video|audio/.test(mime);
    const text = query || (q.msg || q).caption || "";

    await m.react("⏳");

    try {
      const content = { contextInfo: { isGroupStatus: true, remoteJid: m.from } };

      if (isMedia) {
        const downloadType = mime.split("/")[0];
        const stream = await downloadContentFromMessage(q.msg || q, downloadType);
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        const buffer = Buffer.concat(chunks);

        if (downloadType === "audio") {
          content.audio = buffer;
          content.ptt = true;
          content.mimetype = "audio/ogg; codecs=opus";
        } else {
          content[downloadType] = buffer;
          content.caption = text || undefined;
        }
      } else {
        if (!query) {
          await m.react("❌");
          return m.reply(res.format(m.prefix, "swgc", "Halo semua!", "Masukkan teks pesan atau reply media"));
        }
        content.text = query;
      }

      await sock.sendMessage(m.from, content);
      await m.react("");
    } catch (e) {
      console.error("[SWGC_ERR]", e);
      await m.react("❌");
      await m.reply(res.error);
    }
  },
};

export default [hidetagPlugin, tagallPlugin, totalchatPlugin, swgcPlugin];
