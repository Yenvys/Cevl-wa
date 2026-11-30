import { exec } from "node:child_process";
import { promisify } from "node:util";
import { res } from "../../src/response.js";

const execPromise = promisify(exec);

export default {
  cmd: ["restart", "reboot", "update", "gitpull", "pull"],
  category: "owner",
  desc: "Memperbarui bot dari repositori GitHub dan memulai ulang sistem",
  exec: async (m, { sock, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    const waitMsg = await m.reply("_Memeriksa pembaruan dan menyiapkan restart bot..._");

    let updateLog = "";
    let isUpdated = false;

    try {
      const { stdout, stderr } = await execPromise("git pull origin main");
      const output = (stdout || stderr || "").trim();
      if (output.includes("Already up to date") || output.includes("Sudah dalam versi terbaru")) {
        updateLog = "Sudah dalam versi terbaru.";
      } else {
        updateLog = output.slice(0, 300);
        isUpdated = true;
      }
    } catch (err) {
      console.warn("[RESTART UPDATE WARN]", err.message);
      updateLog = "Update Git dilewati (proses tetap dimulai ulang).";
    }

    let caption = `*RESTART & AUTO UPDATE*\n\n`;
    caption += `> *Status Git:* ${isUpdated ? "Pembaruan diterapkan" : "Versi terbaru"}\n`;
    if (updateLog) caption += `> *Detail:* ${updateLog}\n\n`;
    caption += `_Memulai ulang proses bot sekarang..._`;

    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
    await sock.sendMessage(m.from, {
      text: caption.trim(),
      edit: waitMsg.key,
    });

    setTimeout(() => {
      process.exit(0);
    }, 1200);
  },
};
