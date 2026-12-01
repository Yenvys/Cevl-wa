import UserRPG from "../../src/rpg/schema.js";
import { refreshUser, formatYen, getCooldown } from "../../src/rpg/core.js";
import { setAfk } from "../../src/database.js";
import { res } from "../../src/response.js";
import { MARKET_ITEMS } from "./economy.js";

const daftar = {
  cmd: ["daftar", "register", "reg"],
  category: "rpg",
  desc: "Mendaftar akun RPG baru",
  exec: async (m) => {
    try {
      const isRegistered = await UserRPG.findOne({ noWa: m.sender });
      if (isRegistered) return m.reply(`_Kamu sudah daftar. Cek di *${m.prefix ?? "."}me*_`);

      const newUser = new UserRPG({ noWa: m.sender });
      await newUser.save();

      const teks =
        `『 REGISTRASI 』\n\n` +
        `> 🎫 *Status:* Aktif / Terdaftar\n` +
        `> 📱 *Nomor:* @${m.sender.split("@")[0]}\n` +
        `> 💼 *Pekerjaan:* Pengangguran Sukses\n` +
        `> 💵 *Modal Awal:* ${formatYen(10000)}\n\n` +
        `*Catatan :* _Ketik *${m.prefix ?? "."}bursakerja* untuk mencari pekerjaan!_`;

      return m.reply(teks, { mentions: [m.sender] });
    } catch (error) {
      console.error(error);
      return m.reply(res.error);
    }
  },
};

const profile = {
  cmd: ["me", "stat", "profile"],
  category: "rpg",
  desc: "Cek profil dan status statistik RPG kamu",
  exec: async (m) => {
    try {
      let user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Kamu belum terdaftar! Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);

      user = await refreshUser(user);
      const currentExp = Number(user.exp || 0);
      const xpNeeded = user.level * 100;
      const progress = Math.min((currentExp / xpNeeded) * 100, 100);

      let displayStatus = "BEBAS";
      try {
        const parsed = JSON.parse(user.statusBermain);
        if (parsed?.mode) displayStatus = parsed.mode.toUpperCase();
      } catch {
        if (user.statusBermain) displayStatus = user.statusBermain.split("|")[0].toUpperCase();
      }

      const teks =
        `『 👤 *USER STATUS* 』\n\n` +
        `> 👤 *Nama* : ${m.pushName || "Anonim"}\n` +
        `> 🏷️ *Profesi* : ${user.pekerjaan}\n` +
        `> 🆙 *Level* : ${user.level}\n` +
        `> ✨ *XP* : ${currentExp} / ${xpNeeded} (${progress.toFixed(1)}%)\n` +
        `> ⚡ *Stamina* : ${user.stamina} / 100\n` +
        `> 💵 *Dompet* : ${formatYen(user.yen)}\n` +
        `> 🏦 *Bank* : ${formatYen(user.bank)}\n` +
        `───────────────────\n` +
        `> 🎮 *Status* : ${displayStatus}\n`;

      return m.reply(teks);
    } catch (e) {
      console.error(e);
      m.reply(res.error);
    }
  },
};

const inventory = {
  cmd: ["inv", "inventory", "use"],
  category: "rpg",
  desc: "Cek inventory dan gunakan item untuk memulihkan stamina.",
  exec: async (m, { args, command }) => {
    const cmd = command?.toLowerCase();
    let user = await UserRPG.findOne({ noWa: m.sender });
    if (!user) {
      user = new UserRPG({ noWa: m.sender });
      await user.save();
    }
    if (!user.inventory) {
      user.inventory = { onigiri: 0, ramen: 0, matcha: 0, ocha: 0 };
      await user.save();
    }

    if (cmd === "inv" || cmd === "inventory") {
      let invText = `*🎒 INVENTORY MILIKMU 🎒*\n\n> 💰 Uangmu : ${formatYen(user.yen)}\n> ⚡ Stamina : ${user.stamina}/100\n*♯ Item Makanan & Minuman*\n`;
      let hasItems = false;
      for (const [key, item] of Object.entries(MARKET_ITEMS)) {
        const qty = user.inventory[key] || 0;
        if (qty > 0) {
          hasItems = true;
          invText += `> ${item.emoji} ${item.name} : ${qty}x\n`;
        }
      }
      invText += hasItems ? `\n_Gunakan item: *${m.prefix}use <nama_item>*_` : `_Kosong. Beli item di *${m.prefix}market*_`;
      return m.reply(invText.trim());
    }

    if (cmd === "use") {
      if (!args[0]) return m.reply(res.format(m.prefix, "use", "onigiri", "Gunakan nama item dari inventory"));
      const itemKey = args[0].toLowerCase();
      const item = MARKET_ITEMS[itemKey];
      if (!item) return m.reply(res.warn(`Barang "${args[0]}" tidak bisa digunakan atau tidak ada.`));
      if (!user.inventory[itemKey] || user.inventory[itemKey] <= 0) {
        return m.reply(res.warn(`Kamu tidak memiliki ${item.name} di inventory! Beli di ${m.prefix}market.`));
      }
      if (user.stamina >= 100) return m.reply(res.warn(`Staminamu sudah penuh (100/100)! Simpan ${item.name} milikmu.`));

      user.inventory[itemKey] -= 1;
      const oldStamina = user.stamina;
      user.stamina = Math.min(100, user.stamina + item.stamina);
      await user.save();

      return m.reply(
        `🍱 *ITEM DIGUNAKAN* 🍱\n\nKamu mengonsumsi 1x *${item.emoji} ${item.name}*.\n⚡ Stamina dipulihkan: +${user.stamina - oldStamina}\n\nStamina saat ini: *${user.stamina}/100*`
      );
    }
  },
};

const tidur = {
  cmd: ["tidur", "rest"],
  category: "rpg",
  desc: "Istirahat tidur untuk memulihkan seluruh stamina",
  exec: async (m) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Anda belum terdaftar. Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);
      if (user.stamina >= 100) return m.reply("_Stamina Anda masih penuh, tidak perlu beristirahat._");

      const cd = getCooldown(user.lastTidur, 60 * 60 * 1000);
      if (!cd.isReady) return m.reply(`Anda baru saja tidur. Silakan tunggu selama ${Math.ceil(cd.sisaWaktu / 60)} menit lagi.`);

      user.stamina = 100;
      user.lastTidur = Date.now();
      await user.save();

      return m.reply("_Sesi istirahat selesai. Stamina Anda telah sepenuhnya pulih._");
    } catch (e) {
      console.error(e);
      return m.reply(res.error);
    }
  },
};

const afk = {
  cmd: ["afk"],
  category: "rpg",
  desc: "Set status kamu menjadi AFK (Away From Keyboard)",
  exec: async (m, { args }) => {
    const reason = args.join(" ") || "Tanpa alasan";
    setAfk(m.sender, m.from, reason, Date.now());
    return m.reply(`*♯ AFK*\n> @${m.sender.split("@")[0]} sekarang sedang AFK.\n> *Alasan:* ${reason}\n_Jangan ganggu dulu._`);
  },
};

export default [daftar, profile, inventory, tidur, afk];
