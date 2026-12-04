import fs from "node:fs";
import path from "node:path";
import { res } from "../../src/response.js";
import { getDefenseConfig } from "../../src/defender.js";
import DATA_PATHS from "../../src/paths.js";

const defenseFile = DATA_PATHS.defenseFile;

function saveDefenseConfig(cfg) {
  fs.mkdirSync(path.dirname(defenseFile), { recursive: true });
  fs.writeFileSync(defenseFile, JSON.stringify(cfg, null, 2));
}

function createTogglePlugin({ feature, cmd, label, statusLabel, desc, formatDesc }) {
  return {
    cmd,
    category: "owner",
    desc,
    exec: async (m, { command, args, handler }) => {
      if (!m.isOwner) return m.reply(res.owner);
      const action = (args[0] || "").toLowerCase();

      if (["on", "enable", "1"].includes(action)) {
        await handler.changeFeature(feature, true);
        return m.reply(res.success(`Fitur ${label} berhasil diaktifkan.`));
      }

      if (["off", "disable", "0"].includes(action)) {
        await handler.changeFeature(feature, false);
        return m.reply(res.success(`Fitur ${label} berhasil dinonaktifkan.`));
      }

      return m.reply(
        res.format(
          m.prefix,
          `${command} <on/off>`,
          ["on", "off"],
          `Status ${statusLabel} saat ini: ${handler[feature] ? "Aktif" : "Nonaktif"}`,
          formatDesc
        )
      );
    },
  };
}

const autoreadPlugin = createTogglePlugin({
  feature: "autoread",
  cmd: ["autoread", "aread"],
  label: "baca otomatis (*Auto Read*)",
  statusLabel: "baca otomatis",
  desc: "Membaca pesan masuk secara otomatis (Auto Read)",
  formatDesc: "Menandai pesan masuk sebagai telah dibaca secara otomatis",
});

const autoreactPlugin = createTogglePlugin({
  feature: "autoreact",
  cmd: ["autoreact", "areact"],
  label: "reaksi otomatis (*Auto React*)",
  statusLabel: "reaksi otomatis",
  desc: "Memberikan reaksi emoji secara otomatis pada pesan masuk (Auto React)",
  formatDesc: "Memberikan reaksi emoji secara otomatis pada pesan yang masuk",
});

const autorejectPlugin = createTogglePlugin({
  feature: "autoreject",
  cmd: ["autoreject", "reject"],
  label: "tolak panggilan otomatis (*Auto Reject*)",
  statusLabel: "tolak panggilan",
  desc: "Menolak panggilan suara / video masuk secara otomatis (Auto Reject)",
  formatDesc: "Menolak panggilan suara / video masuk secara otomatis",
});

const MODE_DESCRIPTIONS = {
  group: "Bot hanya akan merespons di dalam obrolan Grup.",
  private: "Bot hanya akan merespons lewat Chat Pribadi (PC).",
  self: "Bot hanya merespons perintah dari Owner.",
  public: "Akses dibuka penuh (Grup & Chat Pribadi).",
  groupwl: "Bot hanya merespons di dalam Grup yang terdaftar di Whitelist.",
  userwl: "Bot hanya merespons perintah dari User yang terdaftar di Whitelist.",
};

const modePlugin = {
  cmd: ["mode", "m"],
  category: "owner",
  desc: "Mengubah cakupan mode operasional bot (group/private/self/public/groupwl/userwl)",
  exec: async (m, { handler, args }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const targetMode = args[0]?.toLowerCase();
    if (!targetMode || !MODE_DESCRIPTIONS[targetMode]) {
      return m.reply(
        res.format(
          m.prefix,
          "mode <opsi>",
          Object.keys(MODE_DESCRIPTIONS),
          `Mode aktif saat ini: ${handler.mode.toUpperCase()}`,
          "Mengubah cakupan mode operasional bot"
        )
      );
    }

    await handler.changeMode(targetMode);
    return m.reply(`_Sukses! Mode bot berhasil diubah ke: *${targetMode.toUpperCase()}*_\n> _${MODE_DESCRIPTIONS[targetMode]}_`);
  },
};

const setprefixPlugin = {
  cmd: ["setprefix", "prefix"],
  category: "owner",
  desc: "Mengubah prefix (awalan) perintah bot.",
  exec: async (m, { handler, args }) => {
    if (!m.isOwner) return m.reply(res.owner);

    if (!args[0]) {
      return m.reply(
        res.format(
          m.prefix,
          "setprefix <simbol>",
          ["!", "!,.,#", "none"],
          `Prefix aktif saat ini: ${handler.prefix?.filter(Boolean).join(", ") || "none"}`,
          "Mengubah awalan (prefix) perintah bot"
        )
      );
    }

    let newPrefixes;
    if (m.query.toLowerCase() === "none") {
      newPrefixes = [""];
    } else {
      newPrefixes = m.query
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (m.query.trim().startsWith(",")) newPrefixes.unshift(",");
    }

    await handler.changePrefix(newPrefixes);
    return m.reply(`_Sukses! Prefix bot berhasil diubah ke: *${newPrefixes.join(", ") || "Tanpa Prefix (none)"}*_`);
  },
};

const defensePlugin = {
  cmd: ["defense", "skip", "smp"],
  category: "owner",
  desc: "Mengatur status sistem pertahanan (Defense) bot",
  exec: async (m, { command, args, sock }) => {
    if (!m.isOwner) return m.reply(res.owner);
    const config = getDefenseConfig();

    if (command === "smp") {
      try {
        const data = Buffer.from(JSON.stringify(m, null, 2));
        const fileName = `${m.from}_${m.sender.split("@")[0]}_${Date.now()}.json`;
        return await sock.sendMessage(
          m.from,
          { document: data, fileName, mimetype: "application/json", caption: `*From* : ${m.pushName || "User"} (${m.sender})\n*Chat* : ${m.from}` },
          { quoted: m }
        );
      } catch {
        return m.reply(res.error("Gagal membuat sample message."));
      }
    }

    if (command === "defense") {
      const action = (args[0] || "").toLowerCase();
      if (["on", "enable", "1"].includes(action)) {
        config.active = true;
        saveDefenseConfig(config);
        return m.reply(res.success("Sistem pertahanan bot berhasil diaktifkan."));
      }
      if (["off", "disable", "0"].includes(action)) {
        config.active = false;
        saveDefenseConfig(config);
        return m.reply(res.success("Sistem pertahanan bot berhasil dinonaktifkan."));
      }

      return m.reply(
        res.format(
          m.prefix,
          `${command} <on/off>`,
          ["on", "off"],
          `Status pertahanan saat ini: ${config.active ? "Aktif" : "Nonaktif ⚠️"}`,
          "Mengatur status sistem pertahanan (Defense) bot"
        )
      );
    }

    if (command === "skip") {
      const action = (args[0] || "").toLowerCase();
      const typeArg = args[1];

      if (["add", "+"].includes(action)) {
        if (!typeArg) {
          return m.reply(
            res.format(
              m.prefix,
              "skip add <tipe>",
              "audioMessage",
              `Tipe aktif: ${config.allow_status.join(", ")}`,
              "Menambahkan tipe pesan status WhatsApp yang diizinkan"
            )
          );
        }
        if (!config.allow_status.includes(typeArg)) {
          config.allow_status.push(typeArg);
          saveDefenseConfig(config);
        }
        return m.reply(res.success(`Tipe pesan *${typeArg}* berhasil ditambahkan ke daftar izin status.`));
      }

      if (["del", "delete", "remove", "-"].includes(action)) {
        if (!typeArg) {
          return m.reply(
            res.format(
              m.prefix,
              "skip del <tipe>",
              "audioMessage",
              `Tipe aktif: ${config.allow_status.join(", ")}`,
              "Menghapus tipe pesan status WhatsApp yang diizinkan"
            )
          );
        }
        config.allow_status = config.allow_status.filter((t) => t !== typeArg);
        saveDefenseConfig(config);
        return m.reply(res.success(`Tipe pesan *${typeArg}* berhasil dihapus dari daftar izin status.`));
      }

      const listFormatted = config.allow_status.map((t) => `> • \`${t}\``).join("\n");
      return m.reply(
        `*🛡️ DAFTAR TIPE PESAN STATUS DIIZINKAN*\n_Pesan status dengan tipe di bawah ini tidak akan diblokir oleh defender_\n\n` +
          listFormatted +
          `\n\n*Cara Mengatur:*\n> • \`${m.prefix}skip add <tipe>\` (Tambah izin)\n> • \`${m.prefix}skip del <tipe>\` (Hapus izin)`
      );
    }
  },
};

export default [autoreadPlugin, autoreactPlugin, autorejectPlugin, modePlugin, setprefixPlugin, defensePlugin];
