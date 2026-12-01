import { getGroupSettings, updateGroupSettings, getAutoCloseGroups } from "../../src/database.js";
import { res } from "../../src/response.js";
import { normJid } from "../../src/utils.js";

function createGreetingPlugin({ key, cmd, desc, title, defaultExample, variablesHint }) {
  return {
    cmd,
    category: "group",
    desc,
    exec: async (m, { args, command }) => {
      if (!m.isGroup) return m.reply(res.group);
      if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

      const sub = (args[0] || "").toLowerCase();
      const current = getGroupSettings(m.from) || {};

      if (sub === "on" || sub === "off") {
        updateGroupSettings(m.from, key, sub === "on" ? 1 : 0);
        await m.react("✅");
        return m.reply(res.success(`Notifikasi pesan *${key.toUpperCase()}* grup telah diubah menjadi: *${sub.toUpperCase()}*`));
      }

      if (sub === "set") {
        const textTemplate = args.slice(1).join(" ");
        if (!textTemplate) {
          return m.reply(res.format(m.prefix, `${command} set <template>`, defaultExample, `Variabel tersedia: ${variablesHint}`, title));
        }
        updateGroupSettings(m.from, `${key}Text`, textTemplate);
        await m.react("✅");
        return m.reply(res.success(`Template pesan *${key.toUpperCase()}* berhasil diperbarui:\n\n> ${textTemplate}`));
      }

      return m.reply(
        res.format(
          m.prefix,
          command,
          ["on", "off", `set ${defaultExample}`],
          `Status saat ini: *${current[key] ? "ON" : "OFF"}*\nTemplate aktif: ${current[`${key}Text`] || "Default"}\n\nVariabel yang didukung: ${variablesHint}`,
          title
        )
      );
    },
  };
}

const welcomePlugin = createGreetingPlugin({
  key: "welcome",
  cmd: ["welcome"],
  desc: "Mengatur notifikasi pesan sambutan member baru di grup",
  title: "Pengaturan Notifikasi Welcome Grup",
  defaultExample: "Selamat Datang @pushname di grup @gcname!",
  variablesHint: "@pushname, @gcname, @desc",
});

const goodbyePlugin = createGreetingPlugin({
  key: "goodbye",
  cmd: ["goodbye", "leave"],
  desc: "Mengatur notifikasi pesan perpisahan member keluar di grup",
  title: "Pengaturan Notifikasi Goodbye Grup",
  defaultExample: "Sampai jumpa @pushname dari @gcname!",
  variablesHint: "@pushname, @gcname",
});

const antilinkPlugin = {
  cmd: ["antilink", "antilinkwa", "antilinkall"],
  category: "group",
  desc: "Sistem proteksi pencegahan tautan di grup (mendukung flag khusus WhatsApp atau semua link web)",
  exec: async (m, { args, query, text, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const fullArgs = (query || text || args?.join(" ") || "").toLowerCase();
    const isAllFlag = fullArgs.includes("--all") || fullArgs.includes("-all") || fullArgs.includes("all") || command === "antilinkall";
    const group = getGroupSettings(m.from);
    const waCurrent = Boolean(group.antilink);
    const allCurrent = Boolean(group.antilinkall);

    let action = "";
    if (fullArgs.includes("on") || fullArgs.includes("enable") || fullArgs.includes("1")) action = "on";
    else if (fullArgs.includes("off") || fullArgs.includes("disable") || fullArgs.includes("0")) action = "off";

    if (action) {
      const settingKey = isAllFlag ? "antilinkall" : "antilink";
      const label = isAllFlag ? "Anti-Link All (Semua Link Web)" : "Anti-Link WhatsApp";
      const currentlyOn = isAllFlag ? allCurrent : waCurrent;

      if (action === "on") {
        if (currentlyOn) return m.reply(res.warn(`Proteksi *${label}* sudah aktif di grup ini.`));
        updateGroupSettings(m.from, settingKey, 1);
        return m.reply(
          res.success(
            `Proteksi *${label}* berhasil diaktifkan.\n> ${isAllFlag ? "Seluruh tautan internet (http, https, t.me, dll)" : "Tautan grup WhatsApp selain grup ini"} akan otomatis dihapus jika dikirim member.`
          )
        );
      }

      if (!currentlyOn) return m.reply(res.warn(`Proteksi *${label}* sudah nonaktif di grup ini.`));
      updateGroupSettings(m.from, settingKey, 0);
      return m.reply(res.success(`Proteksi *${label}* berhasil dinonaktifkan.`));
    }

    const statusText = [
      `• *Anti-Link WhatsApp:* ${waCurrent ? "✅ AKTIF" : "❌ NONAKTIF"}`,
      `• *Anti-Link All (Semua Web):* ${allCurrent ? "✅ AKTIF" : "❌ NONAKTIF"}`,
      "",
      "*Perintah Penggunaan:*",
      `• \`${m.prefix}antilink on / off\` (Atur proteksi tautan grup WhatsApp)`,
      `• \`${m.prefix}antilink all on / off\` (Atur proteksi seluruh tautan web/internet)`,
      `• Atau gunakan flag: \`${m.prefix}antilink on --all\``,
    ].join("\n");

    return m.reply(res.format(m.prefix, command, ["on", "off", "all on", "all off"], statusText, "Sistem Proteksi Anti-Link Grup"));
  },

  before: async (m, { sock, isAdmin, isBotAdmin, isOwner }) => {
    if (!m.isGroup || m.fromMe || !m.text) return;
    const settings = getGroupSettings(m.from);
    if (!settings.antilink && !settings.antilinkall) return;
    if (isAdmin || isOwner) return;

    const rawText = m.text.trim();
    const senderNum = normJid(m.sender).replace(/[^0-9]/g, "");

    if (settings.antilinkall && /(https?:\/\/[^\s]+)|(t\.me\/[A-Za-z0-9_]+)/i.test(rawText)) {
      if (isBotAdmin) await sock.sendMessage(m.from, { delete: m.key }).catch(() => {});
      await m.reply(
        [
          "⚠️ *PERINGATAN ANTI-LINK ALL*",
          `> Terdeteksi tautan web/internet dari @${senderNum}.`,
          "",
          isBotAdmin ? "Tautan telah dihapus otomatis oleh sistem proteksi grup." : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
        ].join("\n"),
        { mentions: [m.sender] }
      );
      return true;
    }

    if (settings.antilink) {
      const match = rawText.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i);
      if (match) {
        const inviteCode = await sock.groupInviteCode(m.from).catch(() => null);
        if (match[1] === inviteCode) return;

        if (isBotAdmin) await sock.sendMessage(m.from, { delete: m.key }).catch(() => {});
        await m.reply(
          [
            "⚠️ *PERINGATAN ANTI-LINK WHATSAPP*",
            `> Terdeteksi tautan grup WhatsApp lain dari @${senderNum}.`,
            "",
            isBotAdmin ? "Tautan telah dihapus otomatis oleh sistem proteksi grup." : "Jadikan bot sebagai admin grup agar tautan dapat dihapus otomatis.",
          ].join("\n"),
          { mentions: [m.sender] }
        );
        return true;
      }
    }
  },
};

const antideletePlugin = {
  cmd: ["antidelete", "antitarik"],
  category: "group",
  desc: "Mengaktifkan atau menonaktifkan fitur pelacak pesan terhapus/ditarik",
  exec: async (m, { args, command }) => {
    if (!m.isGroup) return m.reply(res.group);
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);

    const isEnable = (args[0] || "").toLowerCase();
    const current = Boolean(getGroupSettings(m.from).antidelete);

    if (["on", "enable", "1"].includes(isEnable)) {
      if (current) return m.reply(res.warn("Fitur *Anti-Delete* sudah aktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antidelete", 1);
      return m.reply(res.success("Fitur *Anti-Delete* berhasil diaktifkan.\n> Pesan yang ditarik oleh member akan otomatis dikirim ulang oleh bot."));
    }

    if (["off", "disable", "0"].includes(isEnable)) {
      if (!current) return m.reply(res.warn("Fitur *Anti-Delete* sudah nonaktif di grup ini sebelumnya."));
      updateGroupSettings(m.from, "antidelete", 0);
      return m.reply(res.success("Fitur *Anti-Delete* berhasil dinonaktifkan."));
    }

    return m.reply(
      res.format(
        m.prefix,
        command,
        ["on", "off"],
        `Status saat ini: *${current ? "AKTIF" : "NONAKTIF"}*`,
        "Sistem proteksi dan pemulihan pesan yang ditarik/dihapus member grup"
      )
    );
  },
};

const autoclosePlugin = {
  cmd: ["autoclose", "ac"],
  category: "group",
  desc: "Pengaturan grup untuk fitur Auto Close / Open",
  exec: async (m, { args, command, handler }) => {
    if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
    const opt = args[0]?.toLowerCase();

    if (opt === "add" && m.isGroup) {
      updateGroupSettings(m.from, "autoclose", 1);
      return m.reply("_Sukses memasukkan grup ini ke dalam daftar jadwal Autoclose._");
    }

    if ((opt === "del" || opt === "off") && m.isGroup) {
      updateGroupSettings(m.from, "autoclose", 0);
      return m.reply("_Sukses menghapus grup ini dari daftar jadwal Autoclose._");
    }

    if (opt === "list") {
      const list = getAutoCloseGroups();
      if (!list.length) return m.reply("_Tidak ada grup yang terdaftar dalam jam malam saat ini._");
      return m.reply(`⌗ *DAFTAR GRUP AUTO CLOSE*\n\n${list.map((v, i) => `${i + 1}. ${v.name || v.jid}`).join("\n")}`);
    }

    if (opt === "start" || opt === "stop") {
      await handler.changeFeature("autoclose", opt === "start");
      return m.reply(`_Sistem jam malam berhasil ${opt === "start" ? "diaktifkan" : "dinonaktifkan"} secara global._`);
    }

    if (opt === "setclose" || opt === "setopen") {
      const time = args[1];
      const days = args[2] || "*";
      if (!/^\d{2}:\d{2}$/.test(time || "")) {
        return m.reply(res.format(m.prefix, `${command} ${opt}`, "22:30 1-5", "Format waktu HH:MM [hari 1-5 / 1-7]"));
      }
      const [hh, mm] = time.split(":");
      const cronStr = `${parseInt(mm, 10)} ${parseInt(hh, 10)} * * ${days}`;

      if (opt === "setclose") {
        await handler.changeAcTime("close", cronStr);
        return m.reply(`_Jadwal TUTUP grup berhasil diubah menjadi: ${time} WIB (Hari: ${days})._`);
      }
      await handler.changeAcTime("open", cronStr);
      let msg = `_Jadwal BUKA grup berhasil diubah menjadi: ${time} WIB (Hari: ${days})._`;
      if (days === "1-5") {
        msg += `\n\n*Catatan :* _Jika mengatur buka 1-5 (Senin-Jumat), grup tidak akan dibuka Sabtu pagi setelah tutup Jumat malam. Gunakan 1-6 jika ingin buka Sabtu pagi._`;
      }
      return m.reply(msg);
    }

    return m.reply(
      res.format(
        m.prefix,
        `${command} <opsi>`,
        ["add", "del", "list", "start", "stop", "setclose 22:30 1-5", "setopen 05:00 1-5"],
        `Status: ${handler.autoclose ? "Aktif" : "Nonaktif"} | Tutup: ${handler.ac_closeCron} | Buka: ${handler.ac_openCron}`,
        "Manajemen jadwal buka dan tutup grup otomatis"
      )
    );
  },
};

export default [welcomePlugin, goodbyePlugin, antilinkPlugin, antideletePlugin, autoclosePlugin];
