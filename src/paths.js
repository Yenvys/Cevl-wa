import fs from "node:fs";
import path from "node:path";

export const DATA_ROOT = path.join(process.cwd(), "data");
export const CONFIG_DIR = path.join(DATA_ROOT, "config");
export const CORE_DIR = path.join(DATA_ROOT, "core");
export const STORAGE_DIR = path.join(DATA_ROOT, "storage");
export const CACHE_DIR = path.join(DATA_ROOT, "cache");

export const DATA_PATHS = {
  // Core (database, store, sesi WA)
  dbDir: path.join(CORE_DIR, "db"),
  dbFile: path.join(CORE_DIR, "db", "database.db"),
  dbBackupsDir: path.join(CORE_DIR, "db", "backups"),
  storeFile: path.join(CORE_DIR, "store.json"),
  sessionDir: (sessionId = "default") => path.join(CORE_DIR, `session_${sessionId}`),

  // Config & tokens
  settingsFile: path.join(CONFIG_DIR, "settings.json"),
  defenseFile: path.join(CONFIG_DIR, "defense.json"),
  claudeConfig: path.join(CONFIG_DIR, "claude_config.json"),
  deepseekToken: path.join(CONFIG_DIR, "deepseek_token.txt"),
  githubToken: path.join(CONFIG_DIR, "github_token.txt"),
  agentConfig: path.join(CONFIG_DIR, "agent_config.json"),
  broadcastSettings: path.join(CONFIG_DIR, "broadcast_gc.json"),
  rcStickerJson: path.join(CONFIG_DIR, "rc-sticker.json"),
  rcStickerWebp: path.join(CONFIG_DIR, "rc-sticker.webp"),
  ytCookies: path.join(CONFIG_DIR, "yt_cookies.txt"),
  ytMusicCookies: path.join(CONFIG_DIR, "ytmusic.txt"),
  configBak: path.join(CONFIG_DIR, "config.js.bak"),

  // Storage (data fitur & file user)
  historyDir: path.join(STORAGE_DIR, "history"),
  notesMediaDir: path.join(STORAGE_DIR, "notes_media"),
  tugasDir: path.join(STORAGE_DIR, "tugas"),
  prFile: path.join(STORAGE_DIR, "tugas", "pr_list.json"),
  groupAlertFile: path.join(STORAGE_DIR, "tugas", "group_alerts.json"),
  docDir: path.join(STORAGE_DIR, "doc"),

  // Cache (temp & runtime binary)
  tmpDir: path.join(CACHE_DIR, "tmp"),
  binDir: path.join(CACHE_DIR, "bin"),
};

const LEGACY_MOVES = [
  ["settings.json", DATA_PATHS.settingsFile],
  ["defense.json", DATA_PATHS.defenseFile],
  ["claude_config.json", DATA_PATHS.claudeConfig],
  ["deepseek_token.txt", DATA_PATHS.deepseekToken],
  ["github_token.txt", DATA_PATHS.githubToken],
  ["agent_config.json", DATA_PATHS.agentConfig],
  ["broadcast_gc.json", DATA_PATHS.broadcastSettings],
  ["rc-sticker.json", DATA_PATHS.rcStickerJson],
  ["rc-sticker.webp", DATA_PATHS.rcStickerWebp],
  ["yt_cookies.txt", DATA_PATHS.ytCookies],
  ["ytmusic.txt", DATA_PATHS.ytMusicCookies],
  ["config.js.bak", DATA_PATHS.configBak],
  ["store.json", DATA_PATHS.storeFile],
  ["db", DATA_PATHS.dbDir],
  ["history", DATA_PATHS.historyDir],
  ["notes_media", DATA_PATHS.notesMediaDir],
  ["tugas", DATA_PATHS.tugasDir],
  ["doc", DATA_PATHS.docDir],
  ["tmp", DATA_PATHS.tmpDir],
  ["bin", DATA_PATHS.binDir],
];

const DEAD_LEGACY_FILES = ["simi_session.json", "rpg_db.json.bak"];

let migrated = false;

function moveSafe(oldAbs, newAbs) {
  if (!fs.existsSync(oldAbs) || fs.existsSync(newAbs)) return;
  fs.mkdirSync(path.dirname(newAbs), { recursive: true });
  try {
    fs.renameSync(oldAbs, newAbs);
  } catch {
    try {
      fs.cpSync(oldAbs, newAbs, { recursive: true });
      fs.rmSync(oldAbs, { recursive: true, force: true });
    } catch {}
  }
}

export function migrateLegacyDataLayout() {
  if (migrated) return;
  migrated = true;

  for (const dir of [DATA_ROOT, CONFIG_DIR, CORE_DIR, STORAGE_DIR, CACHE_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  for (const name of DEAD_LEGACY_FILES) {
    const target = path.join(DATA_ROOT, name);
    try {
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    } catch {}
  }

  for (const [legacyName, destAbs] of LEGACY_MOVES) {
    moveSafe(path.join(DATA_ROOT, legacyName), destAbs);
  }

  try {
    for (const entry of fs.readdirSync(DATA_ROOT, { withFileTypes: true })) {
      if (entry.isDirectory() && /^session_/i.test(entry.name)) {
        moveSafe(path.join(DATA_ROOT, entry.name), path.join(CORE_DIR, entry.name));
      }
    }
  } catch {}
}

migrateLegacyDataLayout();
export default DATA_PATHS;
