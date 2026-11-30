import { getGroupSettings } from "../../src/database.js";
import { res } from "../../src/response.js";

export default {
  cmd: ["gc", "groupinfo", "infogrup"],
  category: "group",
  desc: "Menampilkan informasi lengkap dan status pengaturan grup",
  exec: async (m, { sock, args }) => {
    if (!m.isGroup) return m.reply(res.group);

    const sub = (args[0] || "").toLowerCase();

    // Fallback kompatibilitas: jika user mengetik .gc open atau .gc close
    if (sub === "open" || sub === "buka") {
      if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
      if (!m.isBotAdmin) return m.reply(res.botAdmin);
      await sock.groupSettingUpdate(m.from, "not_announcement");
      await m.react("🔓");
      return m.reply(res.success("Obrolan grup dibuka. Semua peserta dapat mengirim pesan."));
    }

    if (sub === "close" || sub === "tutup") {
      if (!m.isOwner && !m.isAdmin) return m.reply(res.admin);
      if (!m.isBotAdmin) return m.reply(res.botAdmin);
      await sock.groupSettingUpdate(m.from, "announcement");
      await m.react("🔒");
      return m.reply(res.success("Obrolan grup ditutup. Hanya admin yang dapat mengirim pesan."));
    }

    await m.react("📋");

    try {
      const metadata = await sock.groupMetadata(m.from);
      const settings = getGroupSettings(m.from) || {};

      const participants = metadata.participants || [];
      const admins = participants.filter((p) => p.admin === "admin" || p.admin === "superadmin");
      const ownerJid = metadata.owner || metadata.subjectOwner || (admins.find((a) => a.admin === "superadmin")?.id) || "Tidak diketahui";

      const isAnnounce = Boolean(metadata.announce);
      const isLocked = Boolean(metadata.restrict);

      const creationDate = metadata.creation ? new Date(metadata.creation * 1000).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "-";

      const infoText =
        `*INFORMASI GRUP*\n\n` +
        `> *Nama:* ${metadata.subject || "Grup"}\n` +
        `> *ID Grup:* \`${metadata.id}\`\n` +
        `> *Owner:* @${ownerJid.split("@")[0]}\n` +
        `> *Dibuat:* ${creationDate}\n` +
        `> *Total Anggota:* ${participants.length} orang\n` +
        `> *Total Admin:* ${admins.length} orang\n\n` +
        `*STATUS PENGATURAN*\n` +
        `> • *Izin Chat:* ${isAnnounce ? "🔒 Khusus Admin (Closed)" : "🔓 Semua Member (Open)"}\n` +
        `> • *Izin Edit Info:* ${isLocked ? "🔒 Hanya Admin" : "🔓 Bebas Semua Peserta"}\n` +
        `> • *Antilink:* ${settings.antilink ? "✅ ON" : "❌ OFF"}\n` +
        `> • *Welcome:* ${settings.welcome ? "✅ ON" : "❌ OFF"}\n` +
        `> • *Goodbye:* ${settings.goodbye ? "✅ ON" : "❌ OFF"}\n\n` +
        (metadata.desc ? `*DESKRIPSI GRUP*\n${metadata.desc.slice(0, 300)}${metadata.desc.length > 300 ? "..." : ""}` : "_Tidak ada deskripsi grup._");

      return m.reply(infoText, { mentions: [ownerJid] });
    } catch (e) {
      console.error("[GC_INFO_ERR]", e);
      return m.reply(res.error(`Gagal mengambil data grup: ${e.message || e}`));
    }
  },
};
