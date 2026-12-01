import UserRPG from "../../src/rpg/schema.js";
import { sendButton } from "../../src/button.js";
import { formatYen } from "../../src/rpg/core.js";
import { res } from "../../src/response.js";

export const MARKET_ITEMS = {
  onigiri: { name: "Onigiri", emoji: "🍙", stamina: 20, price: 100 },
  ramen: { name: "Ramen", emoji: "🍜", stamina: 50, price: 250 },
  matcha: { name: "Matcha", emoji: "🍵", stamina: 15, price: 75 },
  ocha: { name: "Ocha", emoji: "🍵", stamina: 30, price: 150 },
};

const wallet = {
  cmd: ["wallet", "dompet", "bal", "bank"],
  category: "rpg",
  desc: "Lihat informasi saldo dompet dan bank",
  exec: async (m) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Anda belum terdaftar. Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);

      const teks =
        `『 *INFORMASI KEUANGAN* 』\n\n` +
        `> 💵 *Dompet* : ${formatYen(user.yen)}\n` +
        `> 🏦 *Bank* : ${formatYen(user.bank)}\n\n` +
        `_Gunakan perintah :_\n` +
        `> _*${m.prefix ?? "."}deposit* untuk menyimpan dana ke bank._\n` +
        `> _*${m.prefix ?? "."}withdraw* untuk mengambil dana dari bank_`;

      return m.reply(teks);
    } catch (err) {
      console.error(err);
      return m.reply(res.error);
    }
  },
};

const bank = {
  cmd: ["deposit", "dp", "withdraw", "wd", "tarik", "nabung"],
  category: "rpg",
  desc: "Kelola tabungan dan transaksi bank",
  exec: async (m, { command, args }) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Anda belum terdaftar. Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);

      const action = command.toLowerCase();
      const amount = args[0];
      if (!amount) return m.reply(`Contoh penggunaan:\n${m.prefix ?? "."}${action} 1000 atau ${m.prefix ?? "."}${action} all`);

      if (action === "deposit" || action === "nabung" || action === "dp") {
        const totalDepo = amount === "all" ? user.yen : parseInt(amount, 10);
        if (isNaN(totalDepo) || totalDepo <= 0) return m.reply("_Nominal yang Anda masukkan tidak valid._");
        if (user.yen < totalDepo) return m.reply("_Saldo dompet Anda tidak mencukupi untuk melakukan deposit._");

        user.yen -= totalDepo;
        user.bank += totalDepo;
        await user.save();
        return m.reply(`*DEPOSIT BERHASIL*\n\nJumlah simpanan: ${formatYen(totalDepo)}\nSisa di dompet: ${formatYen(user.yen)}`);
      }

      if (action === "wd" || action === "tarik" || action === "withdraw") {
        const totalWD = amount === "all" ? user.bank : parseInt(amount, 10);
        if (isNaN(totalWD) || totalWD <= 0) return m.reply("_Nominal yang Anda masukkan tidak valid._");
        if (user.bank < totalWD) return m.reply("_Saldo tabungan di bank Anda tidak mencukupi untuk melakukan penarikan._");

        user.bank -= totalWD;
        user.yen += totalWD;
        await user.save();
        return m.reply(`*PENARIKAN BERHASIL*\n\nJumlah penarikan: ${formatYen(totalWD)}\nTotal di dompet: ${formatYen(user.yen)}`);
      }
    } catch (err) {
      console.error(err);
      return m.reply("Terjadi kesalahan pada server transaksi.");
    }
  },
};

const market = {
  cmd: ["market", "shop", "buy"],
  category: "rpg",
  desc: "Beli makanan dan minuman untuk memulihkan stamina.",
  exec: async (m, { sock, args, command }) => {
    const cmd = command?.toLowerCase();
    let user = await UserRPG.findOne({ noWa: m.sender });
    if (!user) {
      user = new UserRPG({ noWa: m.sender });
      await user.save();
    }

    if (cmd === "market" || cmd === "shop") {
      const toRow = (key, item) => ({
        title: `${item.emoji} ${item.name}`,
        description: `Pulihkan ${item.stamina} Stamina | Harga: ${formatYen(item.price)}`,
        id: `${m.prefix}buy ${key}`,
      });

      const listButtons = [
        {
          name: "single_select",
          displayText: "Lihat Daftar Barang",
          sections: [
            { title: "🍚 Makanan", rows: [toRow("onigiri", MARKET_ITEMS.onigiri), toRow("ramen", MARKET_ITEMS.ramen)] },
            { title: "🥤 Minuman", rows: [toRow("matcha", MARKET_ITEMS.matcha), toRow("ocha", MARKET_ITEMS.ocha)] },
          ],
        },
        { name: "quick_reply", displayText: "Cek Inventory", id: `${m.prefix}inv` },
      ];

      return await sendButton(
        sock,
        m.from,
        "*🏮 7NIGHT MARKET 🏮*",
        `> _Selamat datang di pasar malam! Kami menjual makanan dan minuman untuk mengembalikan staminamu._\n\nSaldo Anda: *${formatYen(user.yen)}*`,
        "Silakan pilih barang yang ingin dibeli melalui menu di bawah.",
        listButtons
      );
    }

    if (cmd === "buy") {
      if (!args[0]) return m.reply(res.format(m.prefix, "buy", "onigiri", `Buka ${m.prefix}market untuk melihat daftar barang`));
      const itemKey = args[0].toLowerCase();
      const item = MARKET_ITEMS[itemKey];
      if (!item) return m.reply(res.warn(`Barang "${args[0]}" tidak ditemukan di pasar! Buka ${m.prefix}market untuk melihat barang.`));

      if (user.yen < item.price) {
        return m.reply(res.warn(`Uang Yen Anda tidak cukup untuk membeli ${item.name}!\nHarga: ${item.price} Yen\nSaldo Anda: ${user.yen} Yen`));
      }

      user.yen -= item.price;
      if (!user.inventory) user.inventory = { onigiri: 0, ramen: 0, matcha: 0, ocha: 0 };
      user.inventory[itemKey] = (user.inventory[itemKey] || 0) + 1;
      await user.save();

      return m.reply(
        `🏮 *PEMBELIAN BERHASIL* 🏮\n\nAnda telah membeli 1x *${item.emoji} ${item.name}* seharga ${item.price} Yen.\n\nSisa Yen Anda: *${user.yen} Yen*\n\nKetik *${m.prefix}inv* untuk mengecek inventory, dan *${m.prefix}use ${itemKey}* untuk mengonsumsinya.`
      );
    }
  },
};

export default [wallet, bank, market];
