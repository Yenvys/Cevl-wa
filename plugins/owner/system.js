import { exec } from "node:child_process";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "../../src/config.js";
import { getLidMapping } from "../../src/database.js";
import { getMedia, sendMultiContact } from "../../src/helper.js";
import { res } from "../../src/response.js";
import UserRPG from "../../src/rpg/schema.js";
import { getInputText } from "../../src/utils.js";

const execPromise = promisify(exec);
const HISTORY_DIR = "./data/history";

function saveOwnerConfig(filePath, newOwnerList) {
  const backupPath = path.join(process.cwd(), "data", "config.js.bak");
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    const regexOwner = /(['"]?)ownerNumbers\1\s*:\s*\[[\s\S]*?\]/;
    if (!regexOwner.test(content)) return console.error("[CONFIG_SAVE_ERR] ownerNumbers tidak ditemukan di config.js");

    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, content, "utf-8");
    const updated = content.replace(regexOwner, `"ownerNumbers": ${JSON.stringify(newOwnerList, null, 4)}`);
    fs.writeFileSync(filePath, updated, "utf-8");
  } catch (e) {
    console.error("[CONFIG_WRITE_FATAL]", e.message);
    if (fs.existsSync(backupPath)) {
      try {
        fs.copyFileSync(backupPath, filePath);
      } catch {}
    }
  }
}

const restartPlugin = {
  cmd: ["restart", "reboot", "update", "gitpull", "pull"],
  category: "owner",
  desc: "Memperbarui bot dari repositori GitHub dan memulai ulang sistem",
  exec: async (m, { sock }) => {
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
        if (output.includes("package.json")) {
          await execPromise("npm install --no-audit --no-fund", {
            env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: "true" },
          }).catch(() => {});
        }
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
    await sock.sendMessage(m.from, { text: caption.trim(), edit: waitMsg.key });

    setTimeout(() => process.exit(0), 1200);
  },
};

const cleanPlugin = {
  cmd: ["clear", "cleanup", "c", "resetdb", "wipedata", "clean"],
  category: "owner",
  desc: "Pemeliharaan sistem: sampah sesi, riwayat AI, atau database.",
  exec: async (m, { sock, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);
    const cmd = command?.toLowerCase();

    if (cmd === "resetdb" || cmd === "wipedata") {
      if (args[0] !== "confirm") {
        return m.reply(`*PERINGATAN KERAS!*\n> _Menghapus *SELURUH* data user secara permanen._\n_Ketik: *${m.prefix}${cmd} confirm*_`);
      }
      try {
        await UserRPG.deleteMany({});
        if (sock.interview) sock.interview = {};
        return m.reply("_Proses wipe data selesai. Database berhasil dikosongkan._");
      } catch (err) {
        console.error("[RESET_DB_ERR]", err);
        return m.reply(res.error);
      }
    }

    const opt = args[0]?.toLowerCase();
    if (opt === "--session" || opt === "-s") {
      const sessId = sock.user?.id ? sock.user.id.split(":")[0] : "default";
      const sessionDir = path.join(process.cwd(), "data", `session_${sessId}`);
      if (!fs.existsSync(sessionDir)) return m.reply(res.error);

      const files = await fsPromises.readdir(sessionDir);
      let deleted = 0;
      await Promise.all(
        files
          .filter((f) => /^(app-state-sync-|pre-key-(?!.*lock))/.test(f))
          .map(async (f) => {
            await fsPromises.unlink(path.join(sessionDir, f)).catch(() => {});
            deleted++;
          })
      );
      return m.reply(`_Pembersihan sesi selesai. Berhasil menghapus ${deleted} berkas sampah._`);
    }

    if (opt === "--history" || opt === "-h") {
      const id = m.isGroup ? m.from : m.sender;
      await fsPromises.unlink(path.join(HISTORY_DIR, `${id}.json`)).catch(() => {});
      return m.reply("_Riwayat percakapan AI pada ruang obrolan ini berhasil dibersihkan._");
    }

    return m.reply(
      res.format(
        m.prefix,
        "c <opsi>",
        ["--session", "--history", "resetdb"],
        "Opsi: --session (-s), --history (-h), resetdb (Wipe database)",
        "Manajemen pemeliharaan dan pembersihan berkas bot"
      )
    );
  },
};

const setnamebotPlugin = {
  cmd: ["setnamebot", "setbotname", "setnamabot"],
  category: "owner",
  desc: "Mengubah nama tampilan bot di profil WhatsApp dan konfigurasi",
  exec: async (m, { sock, text, query, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const input = getInputText(m, { query, text, args });
    if (!input) {
      return m.reply(res.format(m.prefix, command, "Cevl Multi-Device", "Masukkan nama baru untuk bot.", "Ubah Nama Tampilan Bot"));
    }

    try {
      try {
        await sock.updateProfileName(input);
      } catch (errProfile) {
        console.warn("[SETNAMEBOT WARN] WhatsApp profile name update skipped:", errProfile.message);
      }

      config.botName = input;
      const configPath = path.join(process.cwd(), "src", "config.js");
      if (fs.existsSync(configPath)) {
        let fileContent = fs.readFileSync(configPath, "utf-8");
        fileContent = fileContent.replace(/botName:\s*["'][^"']*["']/, `botName: "${input.replace(/"/g, '\\"')}"`);
        fs.writeFileSync(configPath, fileContent, "utf-8");
      }

      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Nama bot berhasil diperbarui menjadi:\n> *${input}*`));
    } catch (e) {
      console.error("[SETNAMEBOT ERROR]", e);
      await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } });
      return m.reply(res.error(`Gagal mengubah nama bot: ${e.message || e}`));
    }
  },
};

const setppPlugin = {
  cmd: ["setpp", "setppbot", "setppfull", "setpppanjang"],
  category: "owner",
  desc: "Ganti foto profil bot lewat gambar/reply gambar (mendukung full / persegi)",
  exec: async (m, { sock, args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);
    const q = m.quoted || m;
    const mime = (q.msg || q).mimetype || "";
    if (!/image/.test(mime)) {
      return m.reply(
        res.format(
          m.prefix,
          "setpp",
          ["", "full"],
          "Kirim atau reply gambar. Gunakan 'full' agar foto tidak terpotong (persegi penuh).",
          "Mengganti foto profil akun WhatsApp bot"
        )
      );
    }

    try {
      const { buffer } = await getMedia(m, sock);
      const isFull = args[0] === "full" || command === "setppfull" || command === "setpppanjang";

      if (isFull) {
        const sharp = (await import("sharp")).default;
        const meta = await sharp(buffer).metadata();
        const max = Math.max(meta.width || 720, meta.height || 720);

        const finalBuffer = await sharp(buffer)
          .resize(max, max, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .jpeg({ quality: 90 })
          .toBuffer();

        await sock.query({
          tag: "iq",
          attrs: { to: sock.user.id, type: "set", xmlns: "w:profile:picture" },
          content: [{ tag: "picture", attrs: { type: "image" }, content: finalBuffer }],
        });
      } else {
        await sock.updateProfilePicture(sock.user.id, buffer);
      }
      await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } });
      return m.reply(res.success(`Foto profil bot berhasil diperbarui (${isFull ? "Full Size" : "Standard"}).`));
    } catch (e) {
      console.error(e);
      return m.reply(res.error(e.message));
    }
  },
};

const ownPlugin = {
  cmd: ["owner", "own"],
  category: "owner",
  desc: "Kelola nomor telepon akses Owner bot.",
  exec: async (m, { sock, args = [], command }) => {
    const action = args[0]?.toLowerCase();
    if (action !== "list" && !m.isOwner) return m.reply(res.owner);

    if (action === "list") {
      const list = config.ownerNumbers || [];
      if (!list.length) return m.reply("_Tidak ada list nomor Owner yang tercatat._");
      const mappedOwners = list.map((num, i) => ({ name: i === 0 ? "Yenvy" : `Owner ${i + 1}`, number: num }));
      return await sendMultiContact(sock, m.from, mappedOwners, m);
    }

    if (action === "add" || action === "remove" || action === "del") {
      const rawJid = m.quoted ? m.quoted.sender : m.mentionedJid?.[0] || (args[1] ? `${args[1].replace(/\D/g, "")}@s.whatsapp.net` : null);
      if (!rawJid) {
        return m.reply(res.format(m.prefix, `${command} ${action}`, "@user", "Tag target, reply pesan, atau ketik nomor telepon", "Kelola nomor telepon akses Owner bot"));
      }

      const finalJid = rawJid.endsWith("@lid") ? (await getLidMapping(rawJid)) || rawJid : rawJid;
      const targetNum = finalJid.split("@")[0];
      const configPath = path.resolve("./src/config.js");

      if (!/^\d{10,15}$/.test(targetNum)) return m.reply(res.warn("Format nomor tidak valid (harus 10-15 digit angka)."));

      if (action === "add") {
        if (config.ownerNumbers.includes(targetNum)) return m.reply("_Nomor telepon tersebut sudah terdaftar sebagai Owner._");
        config.ownerNumbers.push(targetNum);
        saveOwnerConfig(configPath, config.ownerNumbers);
        return m.reply(`_Sukses! @${targetNum} resmi ditambahkan sebagai Owner bot._`, { mentions: [`${targetNum}@s.whatsapp.net`] });
      }

      if (targetNum === config.ownerNumbers[0]) return m.reply("_Tidak bisa menghapus super-owner dari daftar._");
      if (!config.ownerNumbers.includes(targetNum)) return m.reply("_Nomor tersebut tidak tercantum dalam list Owner._");

      config.ownerNumbers = config.ownerNumbers.filter((n) => n !== targetNum);
      saveOwnerConfig(configPath, config.ownerNumbers);
      return m.reply(`_Sukses! Hak Owner untuk @${targetNum} telah dicabut._`, { mentions: [`${targetNum}@s.whatsapp.net`] });
    }

    return m.reply(
      res.format(m.prefix, `${command} <aksi>`, ["add @tag/nomor", "del @tag/nomor", "list"], "Hanya Owner yang dapat menambah atau menghapus akses Owner", "Kelola nomor telepon akses Owner bot")
    );
  },
};

export default [restartPlugin, cleanPlugin, setnamebotPlugin, setppPlugin, ownPlugin];
