import { exec } from "node:child_process";
import { promisify } from "node:util";
import { res } from "../../src/response.js";

const execPromise = promisify(exec);

export default {
  cmd: ["update", "gitpull", "pull"],
  category: "owner",
  desc: "Memperbarui bot dari repositori Git GitHub",
  exec: async (m, { sock }) => {
    if (!m.isOwner) return m.reply(res.owner);

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("🚀 Sedang memeriksa dan mengunduh update terbaru dari GitHub...");

    try {
      const { stdout, stderr } = await execPromise("git pull origin main");
      const result = stdout.trim() || stderr.trim() || "Sudah dalam versi terbaru.";

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      await m.reply(
        `📦 *HASIL UPDATE BOT:*\n\n` +
        `\`\`\`\n${result}\n\`\`\`\n\n` +
        `Memulai ulang bot untuk menerapkan perubahan...`
      );

      setTimeout(() => {
        process.exit(0);
      }, 1500);
    } catch (err) {
      console.error("[UPDATE ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal memperbarui bot: ${err.message || String(err)}`));
    }
  },
};
