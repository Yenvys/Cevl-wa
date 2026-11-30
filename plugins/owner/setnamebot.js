import fs from "node:fs";
import path from "node:path";
import { res } from "../../src/response.js";
import { config } from "../../config.js";

export default {
  cmd: ["setnamebot", "setbotname", "setnamabot"],
  category: "owner",
  desc: "Mengubah nama tampilan bot di profil dan konfigurasi",
  exec: async (m, { sock, text, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const input = (text || "").trim();
    if (!input) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          "Cevl Multi-Device",
          "Masukkan nama baru untuk bot.",
          "Ubah Nama Tampilan Bot"
        )
      );
    }

    try {
      try {
        await sock.updateProfileName(input);
      } catch (errProfile) {
        console.warn("[SETNAMEBOT WARN] WhatsApp profile name update skipped:", errProfile.message);
      }

      config.botName = input;

      const configPath = path.join(process.cwd(), "config.js");
      if (fs.existsSync(configPath)) {
        let content = fs.readFileSync(configPath, "utf-8");
        content = content.replace(/botName:\s*["'][^"']*["']/, `botName: "${input.replace(/"/g, '\\"')}"`);
        fs.writeFileSync(configPath, content, "utf-8");
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Nama bot berhasil diperbarui menjadi:\n*${input}*`));
    } catch (e) {
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengubah nama bot: ${e.message || e}`));
    }
  },
};
