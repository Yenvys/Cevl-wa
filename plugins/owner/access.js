import { getWhitelistedGroups, updateGroupSettings, getWhitelistedUsers, updateUserWhitelist } from "../../src/database.js";
import { res } from "../../src/response.js";
import {
  addAudioBlacklist,
  removeAudioBlacklist,
  listAudioBlacklist,
  checkMessageAudioBlacklist,
  isBufferBlacklisted,
  isHashBlacklisted,
  extractAllMediaHashes,
} from "../../src/lib/audioBlacklist.js";

const whitelistPlugin = {
  cmd: ["whitelist", "wl"],
  category: "owner",
  desc: "Atur whitelist grup (Support Index)",
  exec: async (m, { sock, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const action = m.args[0]?.toLowerCase();
    const input = m.args[1];
    global.whitelistCache = global.whitelistCache || [];

    switch (action) {
      case "add": {
        const jidAdd = input || m.from;
        if (!jidAdd.endsWith("@g.us")) return m.reply(res.warn("Target harus berupa JID grup (@g.us)."));

        const meta = await sock.groupMetadata(jidAdd).catch(() => ({ subject: "Grup Tidak Dikenal" }));
        await updateGroupSettings(jidAdd, "whitelist", 1, meta.subject);
        return m.reply(`*BERHASIL MENAMBAHKAN WHITELIST*\n\n> *Grup:* ${meta.subject}\n> *JID:* ${jidAdd}`);
      }

      case "remove":
      case "del": {
        if (!input) {
          return m.reply(res.format(m.prefix, `${command} ${action}`, "<indeks | JID_grup>", "Masukkan nomor urut list atau JID grup (@g.us)", "Menghapus grup dari daftar izin whitelist"));
        }
        const targetJid = !isNaN(input) && global.whitelistCache[parseInt(input) - 1] ? global.whitelistCache[parseInt(input) - 1].jid : input;
        await updateGroupSettings(targetJid, "whitelist", 0);
        return m.reply(`_Sukses menghapus grup dengan JID: \`${targetJid}\` dari Whitelist._`);
      }

      case "list": {
        const list = await getWhitelistedGroups();
        if (!list.length) return m.reply(res.empty("Tidak ada grup yang terdaftar dalam izin Whitelist saat ini."));

        global.whitelistCache = list;
        const txt = list.map((v, i) => `${i + 1}. *${v.name || "Grup Tidak Diketahui"}*\n     └ ${v.jid}`).join("\n\n");
        return m.reply(`⌗ *DAFTAR GRUP WHITELIST*\n\n${txt}`);
      }

      default:
        return m.reply(res.format(m.prefix, "wl <aksi>", ["add <jid_grup>", "del <indeks/jid_grup>", "list"], "Kelola daftar grup yang diizinkan saat mode groupwl", "Manajemen whitelist grup bot"));
    }
  },
};

const userWhitelistPlugin = {
  cmd: ["userwhitelist", "uwl"],
  category: "owner",
  desc: "Atur whitelist pengguna (User Whitelist)",
  exec: async (m, { command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const action = m.args[0]?.toLowerCase();
    const input = m.args[1];
    global.userWhitelistCache = global.userWhitelistCache || [];

    switch (action) {
      case "add": {
        const targetUser = m.quoted?.sender || m.mentions?.[0] || (input ? `${input.replace(/\D/g, "")}@s.whatsapp.net` : "");
        if (!targetUser) return m.reply(res.format(m.prefix, `${command} add`, "@tag/628xxx", "Tag user atau masukkan nomor telepon target", "Menambahkan user ke daftar izin whitelist"));

        await updateUserWhitelist(targetUser, 1);
        return m.reply(`✅ *BERHASIL MENAMBAHKAN USER KE WHITELIST*\n\n> *JID:* ${targetUser}`);
      }

      case "remove":
      case "del": {
        if (!input) return m.reply(res.format(m.prefix, `${command} del`, "<nomor_urut/jid>", "Masukkan nomor urut dari list atau JID user", "Menghapus user dari daftar izin whitelist"));
        const targetJid =
          !isNaN(input) && global.userWhitelistCache[parseInt(input) - 1]
            ? global.userWhitelistCache[parseInt(input) - 1].jid
            : `${input.replace(/\D/g, "")}@s.whatsapp.net`;

        await updateUserWhitelist(targetJid, 0);
        return m.reply(`_Sukses menghapus user dengan JID: \`${targetJid}\` dari Whitelist._`);
      }

      case "list": {
        const list = await getWhitelistedUsers();
        if (!list.length) return m.reply("_Tidak ada user yang terdaftar dalam izin Whitelist saat ini._");

        global.userWhitelistCache = list;
        const txt = list.map((v, i) => `${i + 1}. *${v.pushname || "User Tidak Diketahui"}*\n     └ ${v.jid}`).join("\n\n");
        return m.reply(`⌗ *DAFTAR USER WHITELIST*\n\n${txt}`);
      }

      default:
        return m.reply(res.format(m.prefix, "uwl <aksi>", ["add @tag/nomor", "del <indeks/nomor>", "list"], "Kelola daftar pengguna yang diizinkan saat mode userwl", "Manajemen whitelist pengguna bot"));
    }
  },
};

const saBlacklistPlugin = {
  cmd: ["sablacklist", "sabl", "sablack"],
  category: "owner",
  desc: "Kelola daftar blacklist audio meresahkan untuk Audio Sticker & Auto-Delete (Khusus Owner)",
  exec: async (m, { sock, command, args, isOwner, isAdmin }) => {
    const isOwn = Boolean(m.isOwner || isOwner);
    const isAdm = Boolean(m.isAdmin || isAdmin);

    if (m.isGroup && !isAdm && !isOwn) return m.reply(res.admin);
    if (!m.isGroup && !isOwn) return m.reply(res.owner);

    const sub = (args[0] || "").toLowerCase();
    const query = args.slice(1).join(" ").trim();

    if (sub === "add" || sub === "tambah") {
      const q = m.quoted;
      if (!q) {
        return m.reply(
          res.format(m.prefix, `${command} add [alasan]`, ["add suara desah", "add jumpscare"], "Balas (reply) Audio, Voice Note, Video, atau Stiker Audio yang ingin diblacklist.", "Menambahkan audio meresahkan ke daftar blacklist")
        );
      }

      await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
      try {
        const collectedHashes = await extractAllMediaHashes(q, m, sock);
        if (!collectedHashes.length) {
          await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
          return m.reply(res.warn("Gagal mengekstrak berkas media dari pesan yang di-reply. Pastikan membalas stiker, audio, atau video yang valid."));
        }

        const note = query || "Audio meresahkan / dilarang";
        const result = addAudioBlacklist(collectedHashes, note, m.sender);
        await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });

        const teks =
          `✅ *BERKAS BERHASIL DIBLACKLIST*\n\n` +
          `> • ID Entry     : #${result.entryId}\n` +
          `> • Alasan       : ${note}\n` +
          `> • Varian Hash  : ${result.hashCount} hash tersimpan\n` +
          `> • Ditambahkan  : @${String(m.sender || "").split("@")[0].split(":")[0]}\n\n` +
          `*Catatan :*\n` +
          `> • Stiker audio dengan suara ini otomatis ditolak saat pembuatan\n` +
          `> • Jika dikirim di dalam grup, bot akan otomatis menghapus pesan tersebut`;
        return m.reply(teks, { mentions: [m.sender] });
      } catch (err) {
        console.error("[SABLACKLIST_ADD_ERR]", err);
        await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
        return m.reply(res.error(`Gagal menambahkan audio ke blacklist: ${err.message}`));
      }
    }

    if (["del", "hapus", "delete", "remove"].includes(sub)) {
      const id = parseInt(query || args[1], 10);
      if (!id || isNaN(id)) {
        return m.reply(res.format(m.prefix, `${command} del <ID>`, ["del 1", "del 2"], "Masukkan ID audio blacklist yang ingin dihapus (cek ID dengan '.sablacklist list').", "Menghapus audio dari daftar blacklist"));
      }
      if (!removeAudioBlacklist(id)) return m.reply(res.empty(`Audio blacklist dengan ID #${id} tidak ditemukan.`));

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Berhasil menghapus audio blacklist ID #${id}.`));
    }

    if (sub === "list" || sub === "daftar" || !sub) {
      const list = listAudioBlacklist();
      if (!list.length) {
        return m.reply(
          `📁 *DAFTAR AUDIO BLACKLIST*\n\n_Belum ada audio yang masuk ke dalam daftar blacklist._\n\n*Catatan :* _Reply audio/stiker audio yang meresahkan lalu ketik \`${m.prefix}${command} add [alasan]\` untuk memblokirnya._`
        );
      }

      let teks = `📁 *DAFTAR AUDIO BLACKLIST (${list.length})*\n\n`;
      list.forEach((item, idx) => {
        const who = item.added_by ? `@${String(item.added_by).split("@")[0].split(":")[0]}` : "Owner";
        teks += `*${idx + 1}. [ID: #${item.id}]*\n> • Alasan: ${item.note}\n> • Varian: ${item.hash_count} hash\n> • Oleh  : ${who}\n\n`;
      });
      teks += `*Catatan :* _Gunakan \`${m.prefix}${command} del <ID>\` untuk menghapus dari blacklist._`;
      return m.reply(teks, { mentions: list.map((l) => l.added_by).filter(Boolean) });
    }

    return m.reply(res.format(m.prefix, `${command} [add/del/list]`, ["add suara desah", "del 1", "list"], "Reply audio/stiker lalu ketik 'add' untuk memblokir audio tersebut secara otomatis.", "Kelola blacklist audio stiker & auto-delete di grup"));
  },

  before: async (m, { sock, isBotAdmin }) => {
    if (!m || !m.isGroup || m.fromMe) return false;

    let check = checkMessageAudioBlacklist(m);
    const stickerObj = m.msg || m.message?.stickerMessage;
    if (!check && stickerObj?.fileSha256) {
      check = isHashBlacklisted(Buffer.from(stickerObj.fileSha256).toString("hex").toLowerCase());
    }
    if (!check && (m.mtype === "stickerMessage" || m.message?.stickerMessage)) {
      try {
        const buf = typeof m.download === "function" ? await m.download().catch(() => null) : null;
        if (buf && Buffer.isBuffer(buf)) check = isBufferBlacklisted(buf);
      } catch {}
    }

    if (check && check.isBlacklisted) {
      if (isBotAdmin) {
        try {
          await sock.sendMessage(m.from, { delete: { remoteJid: m.from, fromMe: false, id: m.id || m.key.id, participant: m.sender || m.key.participant } });
          const senderNum = String(m.sender || "").split("@")[0].split(":")[0];
          await sock.sendMessage(m.from, {
            text: `⚠️ *STIKER AUDIO DIHAPUS!*\n> @${senderNum} Pesan stiker yang kamu kirim otomatis dihapus karena masuk dalam daftar hitam (blacklist).\n\n*Catatan :* _Kategori: ${check.note}_`,
            mentions: [m.sender],
          });
        } catch (err) {
          console.error("[AUTO_DELETE_SAUDIO_ERR]", err.message);
        }
      }
      return true;
    }
    return false;
  },
};

export default [whitelistPlugin, userWhitelistPlugin, saBlacklistPlugin];
