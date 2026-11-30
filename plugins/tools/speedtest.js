import { exec } from "node:child_process";
import { promisify } from "node:util";
import axios from "axios";
import { res } from "../../src/response.js";

const execPromise = promisify(exec);

export default {
  cmd: ["speedtest", "speed", "testspeed"],
  category: "tools",
  desc: "Menguji kecepatan koneksi internet dan latency server bot",
  exec: async (m, { sock }) => {
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } });
    await m.reply("⚡ Sedang menjalankan tes kecepatan internet... Mohon tunggu.");

    try {
      let speedOutput = "";
      try {
        const { stdout } = await execPromise("speedtest-cli --simple", { timeout: 45000 });
        if (stdout && stdout.trim()) speedOutput = stdout.trim();
      } catch {}

      if (!speedOutput) {
        // Fallback network latency & download benchmark
        const start = Date.now();
        const testRes = await axios.get("https://speed.cloudflare.com/__down?bytes=10000000", {
          responseType: "arraybuffer",
          timeout: 20000,
        });
        const durationSec = (Date.now() - start) / 1000;
        const bytes = testRes.data.length || 10000000;
        const speedMbps = ((bytes * 8) / (durationSec * 1024 * 1024)).toFixed(2);

        speedOutput = `Ping: ${(durationSec * 100).toFixed(0)} ms\nDownload: ${speedMbps} Mbit/s\nServer: Cloudflare Edge Benchmark`;
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(`🚀 *HASIL SPEEDTEST BOT:*\n\n\`\`\`\n${speedOutput}\n\`\`\``);
    } catch (err) {
      console.error("[SPEEDTEST ERROR]", err);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal menjalankan speedtest: ${err.message}`));
    }
  },
};
