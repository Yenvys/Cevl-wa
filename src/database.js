import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dataDir = path.join(process.cwd(), "data", "db");
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "database.db"));
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE IF NOT EXISTS contacts (
    jid TEXT PRIMARY KEY,
    lid TEXT,
    pushname TEXT,
    is_whitelist INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS lid_mapping (
    lid TEXT PRIMARY KEY,
    jid TEXT
  );
  CREATE TABLE IF NOT EXISTS group_settings (
    jid TEXT PRIMARY KEY,
    name TEXT,
    welcome INTEGER DEFAULT 1,
    goodbye INTEGER DEFAULT 1,
    is_whitelist INTEGER DEFAULT 0,
    antilink INTEGER DEFAULT 0,
    auto_close INTEGER DEFAULT 0,
    welcome_text TEXT DEFAULT 'Hai *@pushname*, Selamat datang di *@gcname!*',
    goodbye_text TEXT DEFAULT 'Selamat tinggal *@pushname*, semoga tenang disana.'
  );
  CREATE TABLE IF NOT EXISTS group_messages (
    group_jid TEXT,
    user_jid TEXT,
    count INTEGER DEFAULT 0,
    PRIMARY KEY (group_jid, user_jid)
  );
  CREATE TABLE IF NOT EXISTS afk (
    jid TEXT PRIMARY KEY,
    reason TEXT,
    time INTEGER
  );
  CREATE TABLE IF NOT EXISTS group_muted_members (
    group_jid TEXT NOT NULL,
    user_id TEXT NOT NULL,
    muted_by TEXT,
    muted_at INTEGER,
    PRIMARY KEY (group_jid, user_id)
  );
  CREATE TABLE IF NOT EXISTS chat_features (
    chat_jid TEXT PRIMARY KEY,
    autosimi INTEGER DEFAULT 0,
    autosimi_chance INTEGER DEFAULT 0,
    autosimi_mode TEXT DEFAULT 'mix',
    simi_level INTEGER DEFAULT 4,
    simi_lang TEXT DEFAULT 'id',
    autodl INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS simi_teach (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    trigger_norm TEXT NOT NULL,
    trigger_raw TEXT NOT NULL,
    reply TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_jid TEXT NOT NULL,
    user_jid TEXT NOT NULL,
    message TEXT NOT NULL,
    due_at INTEGER NOT NULL,
    repeat_ms INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS notes (
    scope_jid TEXT NOT NULL,
    name TEXT NOT NULL,
    content TEXT DEFAULT '',
    media_path TEXT DEFAULT '',
    media_mime TEXT DEFAULT '',
    created_by TEXT,
    updated_at INTEGER,
    PRIMARY KEY (scope_jid, name)
  );
  CREATE INDEX IF NOT EXISTS idx_whitelist ON group_settings(is_whitelist);
  CREATE INDEX IF NOT EXISTS idx_autoclose ON group_settings(auto_close);
  CREATE INDEX IF NOT EXISTS idx_contact_whitelist ON contacts(is_whitelist);
  CREATE INDEX IF NOT EXISTS idx_muted_group ON group_muted_members(group_jid);
  CREATE INDEX IF NOT EXISTS idx_simi_teach_lookup ON simi_teach(chat_jid, trigger_norm);
  CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(due_at);
`);

try {
  db.exec(`ALTER TABLE group_settings ADD COLUMN antidelete INTEGER DEFAULT 0`);
} catch {}
try {
  db.exec(`ALTER TABLE group_settings ADD COLUMN antilinkall INTEGER DEFAULT 0`);
} catch {}

// Pre-compiled statements for high-throughput performance
const stmts = {
  getContact: db.prepare("SELECT pushname, lid, is_whitelist FROM contacts WHERE jid = ?"),
  saveContact: db.prepare("INSERT OR REPLACE INTO contacts (jid, lid, pushname, is_whitelist) VALUES (?, ?, ?, ?)"),
  saveLid: db.prepare("INSERT OR REPLACE INTO lid_mapping (lid, jid) VALUES (?, ?)"),
  getLid: db.prepare("SELECT jid FROM lid_mapping WHERE lid = ?"),
  isBanned: db.prepare("SELECT 1 FROM contacts WHERE jid = ? AND is_whitelist = -1"),
  incrMsg: db.prepare(
    "INSERT INTO group_messages (group_jid, user_jid, count) VALUES (?, ?, 1) ON CONFLICT(group_jid, user_jid) DO UPDATE SET count = count + 1"
  ),
  getMsgs: db.prepare("SELECT user_jid, count FROM group_messages WHERE group_jid = ? ORDER BY count DESC"),
  setAfk: db.prepare("INSERT OR REPLACE INTO afk (jid, reason, time) VALUES (?, ?, ?)"),
  getAfk: db.prepare("SELECT reason, time FROM afk WHERE jid = ?"),
  delAfk: db.prepare("DELETE FROM afk WHERE jid = ?"),
  initGroup: db.prepare("INSERT OR IGNORE INTO group_settings (jid) VALUES (?)"),
  getGroup: db.prepare("SELECT * FROM group_settings WHERE jid = ?"),
  updateGroupName: db.prepare("UPDATE group_settings SET name = ? WHERE jid = ?"),
  getWlGroups: db.prepare("SELECT jid, name FROM group_settings WHERE is_whitelist = 1"),
  getAcGroups: db.prepare("SELECT jid, name FROM group_settings WHERE auto_close = 1"),
  getUserWl: db.prepare("SELECT is_whitelist FROM contacts WHERE jid = ?"),
  updateUserWlOnly: db.prepare("UPDATE contacts SET is_whitelist = ? WHERE jid = ?"),
  insertUserWl: db.prepare("INSERT INTO contacts (jid, pushname, is_whitelist) VALUES (?, ?, ?)"),
  getWlUsers: db.prepare("SELECT jid, pushname FROM contacts WHERE is_whitelist = 1"),
  muteMember: db.prepare(
    "INSERT OR REPLACE INTO group_muted_members (group_jid, user_id, muted_by, muted_at) VALUES (?, ?, ?, ?)"
  ),
  unmuteMember: db.prepare("DELETE FROM group_muted_members WHERE group_jid = ? AND user_id = ?"),
  clearMutedMembers: db.prepare("DELETE FROM group_muted_members WHERE group_jid = ?"),
  isMutedMember: db.prepare("SELECT 1 FROM group_muted_members WHERE group_jid = ? AND user_id = ?"),
  getMutedMembers: db.prepare(
    "SELECT user_id, muted_by, muted_at FROM group_muted_members WHERE group_jid = ? ORDER BY muted_at DESC"
  ),
  initChatFeature: db.prepare("INSERT OR IGNORE INTO chat_features (chat_jid) VALUES (?)"),
  getChatFeature: db.prepare("SELECT * FROM chat_features WHERE chat_jid = ?"),
  insertSimiTeach: db.prepare(
    "INSERT INTO simi_teach (chat_jid, trigger_norm, trigger_raw, reply, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ),
  getSimiTeachExact: db.prepare(
    "SELECT id, trigger_raw, reply, chat_jid FROM simi_teach WHERE chat_jid IN (?, 'GLOBAL') AND trigger_norm = ?"
  ),
  getSimiTeachScope: db.prepare(
    "SELECT id, trigger_norm, trigger_raw, reply, chat_jid, created_by FROM simi_teach WHERE chat_jid IN (?, 'GLOBAL') ORDER BY LENGTH(trigger_norm) DESC, id DESC"
  ),
  listSimiTeachChat: db.prepare(
    "SELECT id, trigger_raw, reply, chat_jid, created_by FROM simi_teach WHERE chat_jid = ? ORDER BY id DESC"
  ),
  deleteSimiTeachById: db.prepare("DELETE FROM simi_teach WHERE id = ? AND chat_jid = ?"),
  deleteSimiTeachByTrigger: db.prepare("DELETE FROM simi_teach WHERE trigger_norm = ? AND chat_jid = ?"),
  insertReminder: db.prepare(
    "INSERT INTO reminders (chat_jid, user_jid, message, due_at, repeat_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ),
  getDueReminders: db.prepare("SELECT * FROM reminders WHERE due_at <= ? ORDER BY due_at ASC"),
  listRemindersChat: db.prepare("SELECT * FROM reminders WHERE chat_jid = ? ORDER BY due_at ASC"),
  deleteReminder: db.prepare("DELETE FROM reminders WHERE id = ? AND chat_jid = ?"),
  deleteReminderById: db.prepare("DELETE FROM reminders WHERE id = ?"),
  clearRemindersChat: db.prepare("DELETE FROM reminders WHERE chat_jid = ?"),
  rescheduleReminder: db.prepare("UPDATE reminders SET due_at = ? WHERE id = ?"),
  saveNote: db.prepare(
    "INSERT OR REPLACE INTO notes (scope_jid, name, content, media_path, media_mime, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ),
  getNote: db.prepare("SELECT * FROM notes WHERE scope_jid = ? AND name = ?"),
  listNotes: db.prepare("SELECT name, content, media_path, media_mime, updated_at FROM notes WHERE scope_jid = ? ORDER BY updated_at DESC"),
  deleteNote: db.prepare("DELETE FROM notes WHERE scope_jid = ? AND name = ?"),
};

const updateChatFeatureStmts = {};
const CHAT_FEATURE_FIELDS = {
  autosimi: "autosimi",
  autosimiChance: "autosimi_chance",
  autosimiMode: "autosimi_mode",
  simiLevel: "simi_level",
  simiLang: "simi_lang",
  autodl: "autodl",
};
for (const [key, col] of Object.entries(CHAT_FEATURE_FIELDS)) {
  updateChatFeatureStmts[key] = db.prepare(`UPDATE chat_features SET ${col} = ? WHERE chat_jid = ?`);
}

const updateGroupFieldStmts = {};
const GROUP_FIELDS = {
  welcome: "welcome",
  goodbye: "goodbye",
  welcomeText: "welcome_text",
  goodbyeText: "goodbye_text",
  whitelist: "is_whitelist",
  antilink: "antilink",
  antilinkall: "antilinkall",
  antidelete: "antidelete",
  autoclose: "auto_close",
};
for (const [key, col] of Object.entries(GROUP_FIELDS)) {
  updateGroupFieldStmts[key] = db.prepare(`UPDATE group_settings SET ${col} = ? WHERE jid = ?`);
}

export function saveContact(jid, lid, pushName) {
  if (!jid?.endsWith("@s.whatsapp.net")) return;
  const existing = stmts.getContact.get(jid);
  const finalName =
    pushName && pushName !== "Unknown" && pushName !== "null"
      ? pushName
      : existing?.pushname && existing.pushname !== "null"
        ? existing.pushname
        : "Unknown";

  stmts.saveContact.run(jid, lid || existing?.lid || null, finalName, existing?.is_whitelist || 0);
  if (lid?.endsWith("@lid")) stmts.saveLid.run(lid, jid);
}

export function getLidMapping(lid) {
  return lid ? stmts.getLid.get(lid)?.jid || null : null;
}

export function isBanned(jid) {
  return !!stmts.isBanned.get(jid);
}

export function incrementGroupMessage(groupJid, userJid) {
  if (groupJid && userJid) stmts.incrMsg.run(groupJid, userJid);
}

export function getGroupMessages(groupJid) {
  return stmts.getMsgs.all(groupJid);
}

export function setAfk(jid, groupJid, reason, time) {
  if (jid && groupJid) stmts.setAfk.run(`${jid}_${groupJid}`, reason, time);
}

export function getAfk(jid, groupJid) {
  return jid && groupJid ? stmts.getAfk.get(`${jid}_${groupJid}`) || null : null;
}

export function deleteAfk(jid, groupJid) {
  if (jid && groupJid) stmts.delAfk.run(`${jid}_${groupJid}`);
}

export function getGroupSettings(jid) {
  let row = stmts.getGroup.get(jid);
  if (!row) {
    stmts.initGroup.run(jid);
    row = stmts.getGroup.get(jid) || {};
  }
  return {
    welcome: row.welcome === 1,
    goodbye: row.goodbye === 1,
    isWhitelist: row.is_whitelist === 1,
    antilink: row.antilink === 1,
    antilinkall: row.antilinkall === 1,
    antidelete: row.antidelete === 1,
    autoClose: row.auto_close === 1,
    welcomeText: row.welcome_text,
    goodbyeText: row.goodbye_text,
    name: row.name,
  };
}

export function updateGroupSettings(jid, field, value) {
  updateGroupFieldStmts[field]?.run(value, jid);
}

export function saveMetadata(jid, name, desc, participants = []) {
  if (!jid) return;
  stmts.updateGroupName.run(name, jid);
  syncParticipants(jid, participants);
}

const syncTx = db.transaction((pts) => {
  for (const p of pts) {
    const userJid = p.id?.endsWith("@s.whatsapp.net")
      ? p.id
      : p.phoneNumber
        ? `${p.phoneNumber.split("@")[0]}@s.whatsapp.net`
        : null;
    const userLid = p.id?.endsWith("@lid") ? p.id : null;
    if (userJid) saveContact(userJid, userLid, null);
  }
});

export function syncParticipants(jid, participants = []) {
  if (jid && participants.length) {
    try {
      syncTx(participants);
    } catch (e) {
      console.error("SYNC_ERROR:", e.message);
    }
  }
}

export function getWhitelistedGroups() {
  return stmts.getWlGroups.all();
}

export function getAutoCloseGroups() {
  return stmts.getAcGroups.all();
}

export function isUserWhitelisted(jid) {
  return jid ? stmts.getUserWl.get(jid)?.is_whitelist === 1 : false;
}

export function updateUserWhitelist(jid, value, pushname = "Unknown") {
  if (!jid) return;
  const existing = stmts.getContact.get(jid);
  if (!existing) stmts.insertUserWl.run(jid, pushname, value);
  else stmts.updateUserWlOnly.run(value, jid);
}

export function getWhitelistedUsers() {
  return stmts.getWlUsers.all();
}

export function muteGroupMember(groupJid, userId, mutedBy = null) {
  if (!groupJid || !userId) return;
  stmts.muteMember.run(groupJid, userId, mutedBy, Date.now());
}

export function unmuteGroupMember(groupJid, userId) {
  if (!groupJid || !userId) return false;
  return stmts.unmuteMember.run(groupJid, userId).changes > 0;
}

export function clearGroupMutedMembers(groupJid) {
  if (!groupJid) return 0;
  return stmts.clearMutedMembers.run(groupJid).changes;
}

export function isMemberMuted(groupJid, userIds) {
  if (!groupJid || !userIds) return false;
  const list = Array.isArray(userIds) ? userIds : [userIds];
  for (const id of list) {
    if (id && stmts.isMutedMember.get(groupJid, id)) return true;
  }
  return false;
}

export function getMutedMembers(groupJid) {
  return groupJid ? stmts.getMutedMembers.all(groupJid) : [];
}

export function isMessageAllowedByMode(handler, m) {
  if (!handler || !m) return false;
  if (m.isOwner) return true;
  if (handler.mode === "self") return false;
  if (handler.mode === "group" && !m.isGroup) return false;
  if (handler.mode === "private" && m.isGroup) return false;
  if (handler.mode === "groupwl" && (!m.isGroup || !getGroupSettings(m.from)?.isWhitelist)) return false;
  if (handler.mode === "userwl" && !isUserWhitelisted(m.sender)) return false;
  return true;
}

export function getChatFeature(chatJid) {
  if (!chatJid) return { autosimi: false, autosimiChance: 0, autosimiMode: "mix", simiLevel: 4, simiLang: "id", autodl: false };
  let row = stmts.getChatFeature.get(chatJid);
  if (!row) {
    stmts.initChatFeature.run(chatJid);
    row = stmts.getChatFeature.get(chatJid) || {};
  }
  return {
    chatJid,
    autosimi: row.autosimi === 1,
    autosimiChance: Number(row.autosimi_chance) || 0,
    autosimiMode: row.autosimi_mode || "mix",
    simiLevel: Number(row.simi_level) || 4,
    simiLang: row.simi_lang || "id",
    autodl: row.autodl === 1,
  };
}

export function updateChatFeature(chatJid, field, value) {
  if (!chatJid || !updateChatFeatureStmts[field]) return;
  stmts.initChatFeature.run(chatJid);
  updateChatFeatureStmts[field].run(value, chatJid);
}

const normalizeTrigger = (text = "") =>
  String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function addSimiTeach(chatJid, triggerRaw, reply, createdBy = null) {
  const norm = normalizeTrigger(triggerRaw);
  if (!norm || !reply?.trim()) return null;
  const info = stmts.insertSimiTeach.run(chatJid, norm, triggerRaw.trim(), reply.trim(), createdBy, Date.now());
  return info.lastInsertRowid;
}

export function findSimiTeachReply(chatJid, inputText) {
  const norm = normalizeTrigger(inputText);
  if (!norm) return null;

  const exactRows = stmts.getSimiTeachExact.all(chatJid || "", norm);
  if (exactRows.length) {
    const localRows = exactRows.filter((r) => r.chat_jid === chatJid);
    const pool = localRows.length ? localRows : exactRows;
    return pool[Math.floor(Math.random() * pool.length)]?.reply || null;
  }

  const allRows = stmts.getSimiTeachScope.all(chatJid || "");
  const paddedInput = ` ${norm} `;
  const matched = allRows.find((r) => r.trigger_norm.length >= 2 && paddedInput.includes(` ${r.trigger_norm} `));
  if (!matched) return null;

  const sameTriggerPool = allRows.filter((r) => r.trigger_norm === matched.trigger_norm && r.chat_jid === matched.chat_jid);
  const pool = sameTriggerPool.length ? sameTriggerPool : [matched];
  return pool[Math.floor(Math.random() * pool.length)]?.reply || null;
}

export function listSimiTeach(chatJid) {
  return chatJid ? stmts.listSimiTeachChat.all(chatJid) : [];
}

export function deleteSimiTeach(chatJid, idOrTrigger) {
  if (!chatJid || !idOrTrigger) return 0;
  const num = Number(idOrTrigger);
  if (Number.isInteger(num) && num > 0) {
    return stmts.deleteSimiTeachById.run(num, chatJid).changes;
  }
  return stmts.deleteSimiTeachByTrigger.run(normalizeTrigger(idOrTrigger), chatJid).changes;
}

export function addReminder({ chatJid, userJid, message, dueAt, repeatMs = 0 }) {
  const info = stmts.insertReminder.run(chatJid, userJid, message, dueAt, repeatMs, Date.now());
  return info.lastInsertRowid;
}

export function getDueReminders(now = Date.now()) {
  return stmts.getDueReminders.all(now);
}

export function listReminders(chatJid) {
  return chatJid ? stmts.listRemindersChat.all(chatJid) : [];
}

export function deleteReminder(id, chatJid = null) {
  if (chatJid) return stmts.deleteReminder.run(id, chatJid).changes;
  return stmts.deleteReminderById.run(id).changes;
}

export function clearReminders(chatJid) {
  return chatJid ? stmts.clearRemindersChat.run(chatJid).changes : 0;
}

export function rescheduleReminder(id, nextDueAt) {
  return stmts.rescheduleReminder.run(nextDueAt, id).changes;
}

export function saveNote({ scopeJid, name, content = "", mediaPath = "", mediaMime = "", createdBy = null }) {
  const cleanName = String(name || "").toLowerCase().trim();
  if (!scopeJid || !cleanName) return false;
  stmts.saveNote.run(scopeJid, cleanName, content, mediaPath, mediaMime, createdBy, Date.now());
  return true;
}

export function getNote(scopeJid, name) {
  const cleanName = String(name || "").toLowerCase().trim();
  return scopeJid && cleanName ? stmts.getNote.get(scopeJid, cleanName) || null : null;
}

export function listNotes(scopeJid) {
  return scopeJid ? stmts.listNotes.all(scopeJid) : [];
}

export function deleteNote(scopeJid, name) {
  const cleanName = String(name || "").toLowerCase().trim();
  return scopeJid && cleanName ? stmts.deleteNote.run(scopeJid, cleanName).changes : 0;
}

export function backupDatabase() {
  const backupDir = path.join(dataDir, "backups");
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const backupPath = path.join(backupDir, `database_${timestamp}.db`);

  try {
    db.exec(`VACUUM INTO '${backupPath.replace(/\\/g, "/")}'`);
    const backups = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith("database_") && f.endsWith(".db"))
      .sort()
      .reverse();

    for (let i = 7; i < backups.length; i++) {
      try {
        fs.unlinkSync(path.join(backupDir, backups[i]));
      } catch {}
    }
    return backupPath;
  } catch (e) {
    console.error("[DB_BACKUP_ERR]", e.message);
    return null;
  }
}

export default db;
