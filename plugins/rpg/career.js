import UserRPG from "../../src/rpg/schema.js";
import { jobs } from "../../src/rpg/jobs.js";
import { refreshUser, formatYen, checkLevelUp, getCooldown, getRandom } from "../../src/rpg/core.js";
import { sendButton } from "../../src/button.js";
import { res } from "../../src/response.js";

const parseState = (raw) => {
  try { return JSON.parse(raw); } catch { return null; }
};

const TECH_TEXTS = [
  "_Sedang menganalisis dan memperbaiki kegagalan sistem pada bot WhatsApp..._",
  "_Melakukan konfigurasi lingkungan kerja perangkat lunak di sistem operasi Linux..._",
  "_Mempelajari dokumentasi struktur skema database Mongoose secara mendalam..._",
  "_Mengintegrasikan API kecerdasan buatan Gemini guna mengoptimalkan kinerja bot..._",
  "_Melakukan pembersihan data digital secara berkala guna menjaga stabilitas sistem..._",
];

const loker = {
  cmd: ["bursakerja", "loker", "joblist"],
  category: "rpg",
  desc: "Lihat daftar lowongan pekerjaan yang tersedia",
  exec: async (m) => {
    let teks = `『 🏢 *BURSA KERJA/LOWONGAN PEKERJAAN* 』\n\nCari loker yang sesuai kapasitas level karakter kamu.\n\n`;
    for (const [key, job] of Object.entries(jobs)) {
      teks += `> 🔑 *ID Lamaran* : \`${key}\`\n> 💼 *Profesi* : ${job.nama}\n> 📈 *Syarat* : Minimal Level ${job.reqLevel}\n> 💵 *Gaji/Task* : ${formatYen(job.gaji)}\n───────────────────\n`;
    }
    teks += `\n⚙️ *Cara Melamar*:\nKetik: \`${m.prefix ?? "."}apply <ID Lamaran>\`\nContoh: \`${m.prefix ?? "."}apply kuli\``;
    return m.reply(teks);
  },
};

const buildOptionButtons = (soal) => [
  { name: "quick_reply", displayText: `A. ${soal.opsi[0]}`, id: "a" },
  { name: "quick_reply", displayText: `B. ${soal.opsi[1]}`, id: "b" },
  { name: "quick_reply", displayText: `C. ${soal.opsi[2]}`, id: "c" },
];

const apply = {
  cmd: ["apply", "lamar"],
  category: "rpg",
  desc: "Lamar pekerjaan yang tersedia",
  exec: async (m, { args, sock }) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Kamu belum daftar, ketik *${m.prefix ?? "."}daftar*_`);

      const jobId = args[0]?.toLowerCase();
      if (user.pekerjaan && user.pekerjaan.toLowerCase() !== "pengangguran") {
        return m.reply(`_Kamu sudah memiliki pekerjaan sebagai *${user.pekerjaan}*!_\n\n_Ketik *${m.prefix ?? "."}resign* jika ingin keluar sebelum melamar baru._`);
      }

      if (jobId === "cancel") {
        const state = parseState(user.statusBermain);
        if (!state || state.mode !== "interview") return m.reply(res.error);
        user.statusBermain = "bebas";
        await user.save();
        return m.reply("*Interview digagalkan!* 🚪\n\nStatus kamu balik bebas. Stamina kamu yang kepotong hangus!");
      }

      const jobData = jobs[jobId];
      if (!jobData) return m.reply(`_Loker fiktif itu! Cek *${m.prefix ?? "."}bursakerja* untuk loker yang benar!_`);
      if (user.statusBermain !== "bebas") return m.reply("_Selesaikan dulu urusan/job/interview kamu yang sebelumnya!_");
      if (user.level < jobData.reqLevel) return m.reply(`Skill/Level mu kurang memadai (Lv.${user.level})! Minimal butuh Lv.${jobData.reqLevel}`);
      if (user.stamina < 30) return m.reply(`_Kamu terlalu lelah. Pergi *${m.prefix ?? "."}tidur* dulu untuk mengisi stamina!_`);

      const pool = [...jobData.interview];
      const soalTerpilih = [];
      for (let i = 0; i < 2; i++) {
        soalTerpilih.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }

      user.statusBermain = JSON.stringify({
        mode: "interview",
        jobId,
        index: 0,
        nyawa: 2,
        soalIndex0: jobData.interview.indexOf(soalTerpilih[0]),
        soalIndex1: jobData.interview.indexOf(soalTerpilih[1]),
      });
      user.stamina -= 10;
      await user.save();

      const soal1 = soalTerpilih[0];
      await sendButton(
        sock,
        m.from,
        `📋 *DIVISI INTERVIEW: ${jobData.nama.toUpperCase()}*`,
        `*Pertanyaan 1:* ${soal1.soal}\n\n❤️ Sisa kesempatan: 2\n_(Ketik *cancel* jika ingin membatalkan)_`,
        "_Pilih satu opsi jawaban yang benar dari tombol di bawah ini!_",
        buildOptionButtons(soal1)
      );
    } catch (err) {
      console.error(err);
      m.reply(res.error);
    }
  },

  async after(m, { sock }) {
    try {
      const choice = (m.text || m.body || "").toLowerCase().trim();
      if (!["a", "b", "c", "cancel"].includes(choice)) return;

      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user || !user.statusBermain) return;

      const state = parseState(user.statusBermain);
      if (!state || state.mode !== "interview") return;

      if (choice === "cancel") {
        user.statusBermain = "bebas";
        await user.save();
        return m.reply("*Interview digagalkan!* 🚪\n\nStatus kamu balik bebas. Stamina kamu yang kepotong hangus!");
      }

      const { jobId, index, nyawa, soalIndex0, soalIndex1 } = state;
      const jobData = jobs[jobId];
      if (!jobData) {
        user.statusBermain = "bebas";
        await user.save();
        return m.reply("Data hangus. Sesi interview ditutup.");
      }

      const currentSoal = jobData.interview[index === 0 ? soalIndex0 : soalIndex1];
      if (!currentSoal) {
        user.statusBermain = "bebas";
        await user.save();
        return m.reply(res.error);
      }

      if (choice === currentSoal.jawaban) {
        if (index === 0) {
          user.statusBermain = JSON.stringify({ ...state, index: 1 });
          await user.save();

          const soal2 = jobData.interview[soalIndex1];
          await sendButton(
            sock,
            m.from,
            "✅ *JAWABAN BENAR!*",
            `*Pertanyaan 2 (Terakhir):* ${soal2.soal}\n\nSisa Kesempatan: ❤️ ${nyawa}\n_(Ketik *cancel* jika ingin membatalkan)_`,
            "Pilih jawaban yang benar!",
            buildOptionButtons(soal2)
          );
        } else {
          user.pekerjaan = jobData.nama;
          user.statusBermain = "bebas";
          await user.save();
          return m.reply(
            `🎉 *CONGRATS! KAMU DITERIMA!*\n` +
            `> Mulai sekarang kamu sah kerja sebagai *${user.pekerjaan}*.\n` +
            `> Kontrak upah per task: *¥${jobData.gaji}*.\n` +
            `_💡 Ketik *${m.prefix ?? "."}kerja* untuk langsung menyelesaikan tugas mu!_`
          );
        }
      } else {
        const nyawaSisa = nyawa - 1;
        if (nyawaSisa <= 0) {
          user.statusBermain = "bebas";
          await user.save();
          return m.reply(`💀 *GAGAL TOTAL / REJECTED!*\n> _IQ/Skill kamu tidak memadai untuk menjadi ${jobData.nama}!_`);
        }
        user.statusBermain = JSON.stringify({ ...state, nyawa: nyawaSisa });
        await user.save();
        return m.reply(`❌ *SALAH!* \nKesempatan interview lu sisa: ❤️ ${nyawaSisa}\n> _Pilih ulang tombol jawaban yang benar di atas!_`);
      }
    } catch (err) {
      console.error(err);
      m.reply(res.error);
    }
  },
};

const kerja = {
  cmd: ["kerja", "work"],
  category: "rpg",
  desc: "Selesaikan pekerjaan untuk mendapatkan gaji dan XP",
  exec: async (m, { sock }) => {
    try {
      let user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Anda belum terdaftar. Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);
      if (user.pekerjaan === "Pengangguran") return m.reply(`_Anda belum memiliki pekerjaan. Silakan gunakan perintah ${m.prefix ?? "."}apply untuk melamar kerja._`);

      user = await refreshUser(user);
      const timeout = 120000;
      const diff = Date.now() - (user.terakhirKerja ? new Date(user.terakhirKerja).getTime() : 0);
      if (diff < timeout) {
        const sisa = Math.ceil((timeout - diff) / 1000);
        return m.reply(`Mohon tunggu selama *${sisa} detik* lagi untuk menghindari kelelahan.`);
      }

      if (user.stamina < 20) return m.reply(`_Stamina Anda tidak mencukupi. Silakan gunakan perintah ${m.prefix ?? "."}tidur terlebih dahulu._`);

      const jobKey = Object.keys(jobs).find((key) => jobs[key].nama === user.pekerjaan);
      const jobData = jobs[jobKey];
      const task = jobData.tasks[Math.floor(Math.random() * jobData.tasks.length)];

      if (!sock.workSession) sock.workSession = {};
      sock.workSession[m.sender] = {
        jawaban: task.jawab,
        expired: Date.now() + 10000,
        jobKey,
        isDone: false,
      };

      await m.reply(`*💼 ${user.pekerjaan.toUpperCase()}*\n\n*Ketik Cepat:*\n> ${task.soal}\n\n_Waktu pengerjaan: 10 detik!_`);

      setTimeout(async () => {
        const session = sock.workSession?.[m.sender];
        if (session && !session.isDone) {
          delete sock.workSession[m.sender];
          await sock.sendMessage(m.from, {
            text: `🐌 *WAKTU HABIS!*\nAnda terlalu lama merespons. Manajemen menganggap Anda lalai dalam menjalankan tugas.`,
          }, { quoted: m });
        }
      }, 10500);
    } catch (err) {
      console.error(err);
      m.reply("Terjadi kesalahan pada server.");
    }
  },

  async after(m, { sock }) {
    const session = sock.workSession?.[m.sender];
    if (!session || session.isDone) return;

    const input = (m.text || m.body || "").toLowerCase().trim();
    if (!input || Date.now() > session.expired) {
      if (Date.now() > session.expired) delete sock.workSession[m.sender];
      return;
    }

    if (input === session.jawaban) {
      session.isDone = true;
      delete sock.workSession[m.sender];

      try {
        const user = await UserRPG.findOne({ noWa: m.sender });
        const jobData = jobs[session.jobKey];
        const level = user.level || 1;
        const totalGaji = Number(jobData.gaji || 0) + Number(level) * 20;
        const dapetExp = Math.floor(Math.random() * 25) + 15;

        user.yen = Number(user.yen || 0) + totalGaji;
        user.exp = Number(user.exp || 0) + dapetExp;
        user.stamina -= 15;
        user.terakhirKerja = new Date();

        const up = checkLevelUp(user.exp, user.level);
        let levelUpMsg = "";
        if (up.isNaik) {
          user.level = up.levelBaru;
          user.exp = up.sisaXp;
          user.yen += up.hadiah;
          levelUpMsg = `\n\n🎊 *LEVEL UP!* 🎊\n📈 Level: *${up.levelBaru - 1}* ➔ *${up.levelBaru}*\n🎁 Bonus Kenaikan: *${formatYen(up.hadiah)}*`;
        }

        await user.save();
        return m.reply(
          `*TUGAS SELESAI!*\n\n💰 *Pendapatan:* +${formatYen(totalGaji)}\n✨ *Exp:* +${dapetExp}\n💪 *Stamina:* -15${levelUpMsg}\n\n_Total Saldo : ${formatYen(user.yen)}¥_`
        );
      } catch (err) {
        console.error(err);
      }
    }
  },
};

const resign = {
  cmd: ["resign", "berhenti"],
  category: "rpg",
  desc: "Berhenti dari pekerjaanmu saat ini",
  exec: async (m) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Kamu belum terdaftar! Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);

      const currentJob = user.pekerjaan;
      if (!currentJob || currentJob.toLowerCase() === "pengangguran") {
        return m.reply(`_Kamu saat ini tidak memiliki pekerjaan! Gunakan *${m.prefix ?? "."}bursakerja* untuk mencari lowongan._`);
      }

      user.pekerjaan = "Pengangguran";
      await user.save();

      return m.reply(
        `📝 *RESIGN BERHASIL*\n\nKamu telah resmi berhenti dari pekerjaanmu sebagai *${currentJob}*.\nSekarang kamu adalah seorang *Pengangguran*.\n\n_Gunakan *${m.prefix ?? "."}bursakerja* jika ingin mencari pekerjaan baru._`
      );
    } catch (err) {
      console.error("[RESIGN ERROR]", err);
      m.reply(res.error);
    }
  },
};

const ngulik = {
  cmd: ["ngulik", "belajar"],
  category: "rpg",
  desc: "Belajar dan meningkatkan pengalaman teknis",
  exec: async (m) => {
    try {
      const user = await UserRPG.findOne({ noWa: m.sender });
      if (!user) return m.reply(`_Anda belum terdaftar. Silakan ketik ${m.prefix ?? "."}daftar terlebih dahulu._`);
      if (user.stamina < 20) return m.reply(`_Stamina Anda habis. Silakan istirahat menggunakan perintah ${m.prefix ?? "."}tidur._`);

      const cd = getCooldown(user.lastNgulik, 5 * 60 * 1000);
      if (!cd.isReady) return m.reply(`Kondisi mental Anda belum stabil. Silakan tunggu selama ${cd.sisaWaktu} detik lagi.`);

      const xpDapet = getRandom(50, 150);
      const teks = TECH_TEXTS[Math.floor(Math.random() * TECH_TEXTS.length)];

      user.exp = (user.exp || 0) + xpDapet;
      user.stamina -= 20;
      user.lastNgulik = Date.now();

      const levelUp = checkLevelUp(user.exp, user.level);
      let pesan = `『 *SESI PEMBELAJARAN TECH* 』\n\n${teks}\n\nXP didapat: +${xpDapet}\nStamina berkurang: -20 (Sisa: ${user.stamina})`;
      if (levelUp.isNaik) {
        user.level = levelUp.levelBaru;
        user.exp = levelUp.sisaXp;
        pesan += `\n\n🎉 *LEVEL UP!* Anda sekarang berada di Level ${user.level}!`;
      }

      await user.save();
      return m.reply(pesan);
    } catch (e) {
      console.error(e);
      return m.reply("Terjadi kesalahan pada sistem database.");
    }
  },
};

export default [loker, apply, kerja, resign, ngulik];
