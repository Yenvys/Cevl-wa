import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import util from "node:util";
import { res } from "../../src/response.js";
import DATA_PATHS from "../../src/paths.js";
import deepseek from "../../src/scrape/deepseek.js";
import { deleteConversation, ensureConfigReady, sendClaudeCompletion } from "../../src/scrape/claude.js";
import { isCommandMessage, trackBotAiMessage } from "../../src/utils.js";

const execFileAsync = util.promisify(execFile);
const WORKSPACE_DIR = process.cwd();
const AGENT_CONFIG_PATH = DATA_PATHS.agentConfig;
const MAX_STEPS = 14;

const BLOCKED_TOP_NAMES = new Set(["data", ".git", "node_modules"]);
const WRITABLE_PLUGIN_RE = /^plugins\/(?!owner\/)[a-z0-9_-]+\/[a-z0-9_.-]+\.js$/i;
const SENSITIVE_HINT_MSG =
  "Akses ditolak: path ini diblokir atau bersifat read-only (hanya boleh membaca struktur bot, edit hanya diizinkan pada plugin non-owner di `plugins/<kategori>/<nama>.js`).";

let isRunning = false;
let currentTaskDesc = "";

function readDefaultEngine() {
  try {
    if (fs.existsSync(AGENT_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(AGENT_CONFIG_PATH, "utf-8"));
      if (parsed?.engine === "claude" || parsed?.engine === "ds") return parsed.engine;
    }
  } catch { }
  return "ds";
}

function saveDefaultEngine(engine) {
  fs.mkdirSync(path.dirname(AGENT_CONFIG_PATH), { recursive: true });
  fs.writeFileSync(AGENT_CONFIG_PATH, JSON.stringify({ engine }, null, 2));
}

function resolveNearestExistingRealpath(absTarget) {
  let cursor = absTarget;
  while (true) {
    if (fs.existsSync(cursor)) return fs.realpathSync(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) return cursor;
    cursor = parent;
  }
}

export function resolveScopedPath(rawRelPath, mode = "read") {
  const input = String(rawRelPath ?? "").trim().replace(/\\/g, "/");
  if (input.includes("\0")) return { ok: false, reason: "Path tidak valid." };

  const cleaned = input === "" || input === "." ? "." : input.replace(/^\.\//, "");
  if (cleaned.startsWith("/") || /^[a-zA-Z]:/.test(cleaned) || cleaned.startsWith("~")) {
    return { ok: false, reason: "Path absolut tidak diizinkan." };
  }

  const realRoot = fs.realpathSync(WORKSPACE_DIR);
  const absTarget = path.resolve(WORKSPACE_DIR, cleaned);
  const rel = path.relative(WORKSPACE_DIR, absTarget).replace(/\\/g, "/");

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return { ok: false, reason: "Path keluar dari direktori bot." };
  }

  const realAncestor = resolveNearestExistingRealpath(absTarget);
  if (realAncestor !== realRoot && !realAncestor.startsWith(realRoot + path.sep)) {
    return { ok: false, reason: "Symlink keluar dari workspace ditolak." };
  }

  if (rel === "" || rel === ".") {
    if (mode === "list" || mode === "search") return { ok: true, rel: ".", abs: WORKSPACE_DIR };
    return { ok: false, reason: "Tidak bisa membaca/menulis root direktori sebagai file." };
  }

  const parts = rel.split("/");
  const top = parts[0];
  if (BLOCKED_TOP_NAMES.has(top) || /^\.env(?:\.|$)/i.test(top) && top !== ".env.example") {
    return { ok: false, reason: `Akses ke "${rel}" diblokir demi keamanan.` };
  }

  if (mode === "write") {
    if (!WRITABLE_PLUGIN_RE.test(rel)) {
      return { ok: false, reason: SENSITIVE_HINT_MSG };
    }
  }

  return { ok: true, rel, abs: absTarget };
}

function walkReadableFiles(dirRel = ".", depth = 0, out = []) {
  if (depth > 4 || out.length >= 200) return out;
  const check = resolveScopedPath(dirRel, "list");
  if (!check.ok || !fs.existsSync(check.abs)) return out;

  const stat = fs.statSync(check.abs);
  if (stat.isFile()) {
    const readCheck = resolveScopedPath(dirRel, "read");
    if (readCheck.ok) out.push(readCheck.rel);
    return out;
  }
  if (!stat.isDirectory()) return out;

  const entries = fs.readdirSync(check.abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= 200) break;
    const childRel = dirRel === "." ? entry.name : `${dirRel}/${entry.name}`;
    const childCheck = resolveScopedPath(childRel, "read");
    if (!childCheck.ok) continue;

    if (entry.isDirectory()) {
      walkReadableFiles(childRel, depth + 1, out);
    } else if (entry.isFile()) {
      out.push(childRel);
    }
  }
  return out;
}

function buildCodebaseSnapshot() {
  const all = walkReadableFiles(".");
  const core = all.filter((f) => f === "main.js" || f === "package.json" || f.startsWith("src/"));
  const plugins = all.filter((f) => f.startsWith("plugins/"));
  return (
    `Core (${core.length}): ${core.join(", ")}\n` +
    `Plugins (${plugins.length}): ${plugins.join(", ")}`
  );
}

function buildSystemInstruction() {
  return (
    "Kamu adalah AI Developer Agent untuk bot WhatsApp ESM (Node.js / Baileys).\n" +
    "ATURAN HAK AKSES:\n" +
    "- File sensitif (`.env`, `data/`, `.git/`, `node_modules/`) DIBLOKIR total.\n" +
    "- `main.js`, `src/`, `package.json`, `scripts/`, dan `plugins/owner/` bersifat READ-ONLY (boleh `read_file`, `list_files`, `search_code`, DILARANG `write_file`/`edit_file`/`delete_file`).\n" +
    "- Kamu HANYA boleh membuat/mengedit/menghapus file di `plugins/<kategori>/<nama>.js` (kecuali `plugins/owner/`).\n\n" +
    "KONVENSI PLUGIN BOT INI:\n" +
    "- ESM (`import ... from \"../../src/...\"`), export default `{ cmd: [\"...\"], category: \"...\", desc: \"...\", exec: async (m, { sock, args, query, text, command, isOwner, isAdmin, isBotAdmin }) => { ... } }` (atau array of plugin objects).\n" +
    "- Gunakan helper yang sudah ada seperti `res` (`../../src/response.js`), `db` (`../../src/database.js`), `getMedia` (`../../src/helper.js`), `getQuotedText`/`getInputText` (`../../src/utils.js`).\n" +
    "- Method Baileys grup yang umum: `sock.groupInviteCode(m.from)`, `sock.groupRevokeInvite(m.from)`, `sock.groupSettingUpdate(m.from, ...)`, `sock.groupParticipantsUpdate(m.from, [...], action)`, `sock.groupMetadata(m.from)`. Jangan mengarang nama method `sock.*` tanpa mengecek di `plugins/` atau `src/` via `search_code`/`read_file`.\n" +
    "- Pastikan nama `cmd` dan semua aliasnya BELUM dipakai plugin lain (cek dulu via `search_code`).\n" +
    "- Jangan pakai placeholder/TODO; tulis kode lengkap yang langsung jalan, cek syntax/alias duplikat dengan `run_check` sebelum `done`.\n\n" +
    "PROTOKOL OUTPUT (WAJIB):\n" +
    "Balas HANYA 1 objek JSON valid tanpa teks lain di luar JSON (`dir` untuk `list_files` harus folder, `path` untuk `read_file` harus file). Pilih salah satu tool:\n" +
    `1. {"tool":"list_files","dir":"plugins"}\n` +
    `2. {"tool":"search_code","pattern":"res\\\\.format","dir":"plugins"}\n` +
    `3. {"tool":"read_file","path":"plugins/tools/assistant.js","start":1,"end":120}\n` +
    `4. {"tool":"write_file","path":"plugins/tools/namafitur.js","content":"...full code..."}\n` +
    `5. {"tool":"edit_file","path":"plugins/tools/namafitur.js","target":"exact old text","replacement":"new text"}\n` +
    `6. {"tool":"delete_file","path":"plugins/tools/namafitur.js"}\n` +
    `7. {"tool":"run_check"}\n` +
    `8. {"tool":"done","summary":"ringkasan singkat apa yang dibuat/diubah","commands":[".cmd1"]}\n\n` +
    `PETA REPO SAAT INI:\n${buildCodebaseSnapshot()}`
  );
}

function extractBalancedJsonObjects(text) {
  const results = [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        results.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return results;
}

function parseAgentAction(rawText) {
  const txt = String(rawText || "").trim();
  if (!txt) return null;

  const candidates = [];
  for (const match of txt.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    if (match[1]?.trim()) candidates.push(match[1].trim());
  }
  candidates.push(txt);
  for (const block of extractBalancedJsonObjects(txt)) {
    candidates.push(block);
  }

  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand);
      if (obj && typeof obj === "object" && typeof obj.tool === "string") return obj;
    } catch { }
  }
  return null;
}

function looksLikeTruncatedJson(rawText) {
  const txt = String(rawText || "").trim();
  const opens = (txt.match(/\{/g) || []).length;
  const closes = (txt.match(/\}/g) || []).length;
  return opens > closes && /"tool"\s*:/.test(txt);
}

async function runCiCheck() {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [path.join("scripts", "ci-check.mjs")], {
      cwd: WORKSPACE_DIR,
      timeout: 90000,
      maxBuffer: 1024 * 1024,
    });
    return { ok: true, output: `${stdout || ""}\n${stderr || ""}`.trim() };
  } catch (err) {
    return {
      ok: false,
      output: `${err.stdout || ""}\n${err.stderr || ""}\n${err.message || ""}`.trim(),
    };
  }
}

function recordBackup(backups, absPath, relPath) {
  if (backups.has(relPath)) return;
  if (fs.existsSync(absPath)) {
    backups.set(relPath, { existed: true, abs: absPath, content: fs.readFileSync(absPath, "utf-8") });
  } else {
    backups.set(relPath, { existed: false, abs: absPath, content: null });
  }
}

function rollbackBackups(backups) {
  for (const [, info] of backups.entries()) {
    try {
      if (info.existed) fs.writeFileSync(info.abs, info.content, "utf-8");
      else if (fs.existsSync(info.abs)) fs.unlinkSync(info.abs);
    } catch { }
  }
}

async function syncLoadedPlugins(handler, backups) {
  if (!handler || !backups?.size) return;
  for (const [rel, info] of backups.entries()) {
    if (!rel.startsWith("plugins/") || !rel.endsWith(".js")) continue;
    const absPath = info.abs || path.join(WORKSPACE_DIR, rel);
    if (fs.existsSync(absPath)) {
      await handler._loadPlugin?.(absPath).catch(() => { });
    } else {
      handler._unloadPlugin?.(absPath);
    }
  }
}

async function executeAgentTool(action, backups) {
  try {
    const tool = action.tool;

    if (tool === "list_files") {
      const dir = action.dir || ".";
      const check = resolveScopedPath(dir, "list");
      if (!check.ok) return { error: check.reason };
      if (!fs.existsSync(check.abs)) return { error: `Direktori tidak ditemukan: ${check.rel}` };
      if (!fs.statSync(check.abs).isDirectory()) {
        return { error: `"${check.rel}" adalah file, bukan direktori. Gunakan read_file untuk membacanya.` };
      }
      const files = walkReadableFiles(check.rel);
      return { files: files.slice(0, 120), total: files.length };
    }

    if (tool === "search_code") {
      const patternStr = String(action.pattern || "").trim();
      if (!patternStr || patternStr.length > 120) return { error: "Pattern kosong atau terlalu panjang." };
      const dir = action.dir || ".";
      const check = resolveScopedPath(dir, "search");
      if (!check.ok) return { error: check.reason };
      if (!fs.existsSync(check.abs)) return { error: `Target tidak ditemukan: ${check.rel}` };

      let regex;
      try {
        regex = new RegExp(patternStr, "i");
      } catch (e) {
        return { error: `Regex invalid: ${e.message}` };
      }

      const hits = [];
      for (const rel of walkReadableFiles(check.rel)) {
        if (!/\.(?:js|mjs|json|yml)$/i.test(rel)) continue;
        const full = path.join(WORKSPACE_DIR, rel);
        try {
          const lines = fs.readFileSync(full, "utf-8").split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
              if (hits.length >= 25) return { hits, truncated: true };
            }
          }
        } catch { }
      }
      return { hits };
    }

    if (tool === "read_file") {
      const check = resolveScopedPath(action.path, "read");
      if (!check.ok) return { error: check.reason };
      if (!fs.existsSync(check.abs)) return { error: `File tidak ditemukan: ${check.rel}` };
      if (!fs.statSync(check.abs).isFile()) {
        return { error: `"${check.rel}" bukan file (direktori). Gunakan list_files.` };
      }
      const lines = fs.readFileSync(check.abs, "utf-8").split(/\r?\n/);
      const start = Math.max(1, Number(action.start) || 1);
      const end = Math.min(lines.length, Math.max(start, Number(action.end) || start + 159));
      const clampedEnd = Math.min(end, start + 199);
      const numbered = lines
        .slice(start - 1, clampedEnd)
        .map((l, idx) => `${start + idx}: ${l}`)
        .join("\n");
      return { path: check.rel, totalLines: lines.length, start, end: clampedEnd, content: numbered };
    }

    if (tool === "write_file") {
      const check = resolveScopedPath(action.path, "write");
      if (!check.ok) return { error: check.reason };
      if (typeof action.content !== "string" || !action.content.trim()) {
        return { error: "content tidak boleh kosong." };
      }
      if (fs.existsSync(check.abs) && fs.statSync(check.abs).isDirectory()) {
        return { error: `"${check.rel}" adalah direktori.` };
      }
      recordBackup(backups, check.abs, check.rel);
      fs.mkdirSync(path.dirname(check.abs), { recursive: true });
      fs.writeFileSync(check.abs, action.content, "utf-8");
      return { ok: true, wrote: check.rel, dirty: true };
    }

    if (tool === "edit_file") {
      const check = resolveScopedPath(action.path, "write");
      if (!check.ok) return { error: check.reason };
      if (!fs.existsSync(check.abs) || !fs.statSync(check.abs).isFile()) {
        return { error: `File tidak ditemukan: ${check.rel}` };
      }
      const target = String(action.target || "");
      const replacement = String(action.replacement ?? "");
      if (!target) return { error: "target tidak boleh kosong." };

      const raw = fs.readFileSync(check.abs, "utf-8");
      const firstIdx = raw.indexOf(target);
      if (firstIdx === -1) return { error: "target tidak ditemukan persis di dalam file." };
      if (raw.indexOf(target, firstIdx + 1) !== -1) {
        return { error: "target muncul lebih dari satu kali; perjelas teks target agar unik." };
      }

      recordBackup(backups, check.abs, check.rel);
      const updated = raw.slice(0, firstIdx) + replacement + raw.slice(firstIdx + target.length);
      fs.writeFileSync(check.abs, updated, "utf-8");
      return { ok: true, edited: check.rel, dirty: true };
    }

    if (tool === "delete_file") {
      const check = resolveScopedPath(action.path, "write");
      if (!check.ok) return { error: check.reason };
      if (!fs.existsSync(check.abs) || !fs.statSync(check.abs).isFile()) {
        return { error: `File tidak ditemukan: ${check.rel}` };
      }
      recordBackup(backups, check.abs, check.rel);
      fs.unlinkSync(check.abs);
      return { ok: true, deleted: check.rel, dirty: true };
    }

    if (tool === "run_check") {
      const checkRes = await runCiCheck();
      return { ok: checkRes.ok, output: checkRes.output.slice(-1500), checked: true };
    }

    return { error: `Tool "${tool}" tidak dikenal.` };
  } catch (err) {
    return { error: err?.message || String(err) };
  }
}

const THREAD_TTL_MS = 3 * 60 * 60 * 1000;
const MAX_THREADS = 40;
const agentThreads = new Map();

function pruneThreads() {
  const now = Date.now();
  const seenSessions = new Set();
  for (const [msgId, entry] of agentThreads.entries()) {
    if (now - entry.updatedAt > THREAD_TTL_MS) {
      agentThreads.delete(msgId);
    }
  }
  while (agentThreads.size > MAX_THREADS) {
    const oldestKey = agentThreads.keys().next().value;
    if (!oldestKey) break;
    const evicted = agentThreads.get(oldestKey);
    agentThreads.delete(oldestKey);
    if (evicted?.session && !Array.from(agentThreads.values()).some((t) => t.session === evicted.session)) {
      if (!seenSessions.has(evicted.session)) {
        seenSessions.add(evicted.session);
        evicted.session.cleanup?.().catch(() => {});
      }
    }
  }
}

function rememberAgentThread(msgId, thread) {
  if (!msgId || !thread) return;
  thread.updatedAt = Date.now();
  agentThreads.set(msgId, thread);
  trackBotAiMessage(msgId);
  pruneThreads();
}

function getAgentThread(msgId) {
  if (!msgId) return null;
  const thread = agentThreads.get(msgId);
  if (!thread) return null;
  if (Date.now() - thread.updatedAt > THREAD_TTL_MS) {
    agentThreads.delete(msgId);
    return null;
  }
  return thread;
}

function clearAllThreads() {
  const sessions = new Set();
  for (const t of agentThreads.values()) {
    if (t?.session && !sessions.has(t.session)) {
      sessions.add(t.session);
      t.session.cleanup?.().catch(() => {});
    }
  }
  agentThreads.clear();
}

function createModelSession(engine, { thinking = false } = {}) {
  if (engine === "claude") {
    const convId = crypto.randomUUID();
    let isFirst = true;
    return {
      engine: "claude",
      name: "Claude",
      async send(prompt) {
        await ensureConfigReady({ requireChatId: false });
        const resChat = await sendClaudeCompletion(prompt, {
          convId,
          isNewChat: isFirst,
          skipPersona: true,
          rawOutput: true,
        });
        isFirst = false;
        return resChat.text;
      },
      async cleanup() {
        await deleteConversation(convId).catch(() => { });
      },
    };
  }

  let sessionId = null;
  let parentMessageId = null;

  return {
    engine: "ds",
    name: thinking ? "DeepSeek Think" : "DeepSeek",
    async send(prompt) {
      const token = deepseek.readToken();
      if (!token) {
        throw new Error("Token DeepSeek belum diatur (isi via `.ds settoken <userToken>`, `.ai engine claude`, atau `.ai -claude`).");
      }
      if (!sessionId) sessionId = await deepseek.createSession(token);
      try {
        const resDs = await deepseek.chat(token, prompt, sessionId, parentMessageId, { thinking, search: false });
        if (resDs.message_id) parentMessageId = resDs.message_id;
        return resDs.reply || "";
      } catch (err) {
        // Jika session DeepSeek kedaluwarsa pada thread reply lama, buat sesi baru sekali secara transparan
        if (parentMessageId && /session.*not found|chat_session/i.test(err?.message || "")) {
          sessionId = await deepseek.createSession(token);
          parentMessageId = null;
          const resRetry = await deepseek.chat(token, prompt, sessionId, null, { thinking, search: false });
          if (resRetry.message_id) parentMessageId = resRetry.message_id;
          return resRetry.reply || "";
        }
        throw err;
      }
    },
    async cleanup() { },
  };
}

async function runAgentTurn(m, { sock, handler, promptText, engine, thinking = false, existingThread = null, commandName = "ai" }) {
  if (isRunning) {
    return m.reply(res.warn(`Agent masih mengerjakan tugas lain: *${currentTaskDesc}*. Tunggu sebentar ya.`));
  }

  isRunning = true;
  currentTaskDesc = promptText.slice(0, 60);
  const backups = new Map();
  const thread = existingThread || {
    engine,
    thinking,
    initialized: false,
    session: createModelSession(engine, { thinking }),
    updatedAt: Date.now(),
  };
  const modelSession = thread.session;

  let waitMsg = null;
  const timeline = [];
  let lastEditAt = 0;

  const formatStreamText = (activeLine) => {
    const recent = timeline.slice(-6);
    const lines = [`🤖 *Agent (${modelSession.name})*${existingThread ? " · _Lanjutan_" : ""}`];
    if (recent.length) lines.push("", ...recent);
    if (activeLine) lines.push(activeLine);
    return lines.join("\n");
  };

  const updateStream = async (activeLine, { force = false } = {}) => {
    if (!waitMsg?.key) return;
    const now = Date.now();
    if (!force && now - lastEditAt < 900) return;
    lastEditAt = now;
    await sock.sendMessage(m.from, { text: formatStreamText(activeLine), edit: waitMsg.key }).catch(() => { });
  };

  const sendFinalAndTrack = async (text) => {
    if (waitMsg?.key) {
      const edited = await sock.sendMessage(m.from, { text, edit: waitMsg.key }).catch(() => null);
      if (edited) {
        rememberAgentThread(waitMsg.key.id, thread);
        if (edited.key?.id) rememberAgentThread(edited.key.id, thread);
        return;
      }
    }
    const sent = await m.reply(text);
    if (sent?.key?.id) rememberAgentThread(sent.key.id, thread);
  };

  try {
    if (handler) handler._suspendPluginWatcher = true;
    await sock.sendMessage(m.from, { react: { text: "⏳", key: m.key } }).catch(() => { });
    waitMsg = await m.reply(
      thread.initialized
        ? `🤖 *Agent (${modelSession.name})* · _Melanjutkan obrolan..._`
        : `🤖 *Agent (${modelSession.name})* · _Menganalisis struktur bot..._`
    );
    if (waitMsg?.key?.id) rememberAgentThread(waitMsg.key.id, thread);

    let promptForTurn = thread.initialized
      ? `LANJUTAN USER (masih di sesi & codebase yang sama):\n${promptText}\n\n` +
        `Balas HANYA 1 JSON tool valid. Jika melakukan ubahan file, jalankan run_check dulu lalu akhiri dengan done. Jika user hanya bertanya/diskusi, langsung jawab via {"tool":"done","summary":"...","commands":[]}.`
      : `${buildSystemInstruction()}\n\n` +
        `TUGAS USER:\n${promptText}\n\n` +
        `Mulai dengan membaca file contoh plugin/helper yang relevan terlebih dahulu, lalu buat/edit plugin, jalankan run_check, dan akhiri dengan done.`;

    let dirtySinceLastCheck = false;
    let passedCheck = false;
    let hadFileChange = false;
    let doneResult = null;
    let consecutiveParseErrors = 0;

    for (let step = 1; step <= MAX_STEPS; step++) {
      await updateStream(`⏳ *Step ${step}/${MAX_STEPS}:* _memikirkan langkah berikutnya..._`, { force: step === 1 });
      const rawReply = await modelSession.send(promptForTurn);
      thread.initialized = true;

      const action = parseAgentAction(rawReply);

      if (!action) {
        consecutiveParseErrors++;
        timeline.push(`⚠️ Step ${step}: format JSON tidak valid (coba ulang)`);
        if (consecutiveParseErrors >= 3) {
          throw new Error("Agent berulang kali gagal menghasilkan format JSON tool yang valid.");
        }
        promptForTurn = looksLikeTruncatedJson(rawReply)
          ? "JSON kamu terpotong sebelum selesai. Jika menulis file panjang, tulis kerangka ringkas dulu via write_file lalu lengkapi dengan edit_file. Balas HANYA 1 JSON valid."
          : "Format salah. Balas HANYA 1 objek JSON valid sesuai daftar tool tanpa teks tambahan.";
        continue;
      }
      consecutiveParseErrors = 0;

      if (action.tool === "done") {
        if (dirtySinceLastCheck) {
          await updateStream(`⏳ *Step ${step}/${MAX_STEPS}:* menjalankan \`npm run check\`...`, { force: true });
          const ciRes = await runCiCheck();
          passedCheck = ciRes.ok;
          timeline.push(ciRes.ok ? `✓ cek \`npm run check\`` : `✖ \`npm run check\` gagal`);
          if (!ciRes.ok) {
            promptForTurn =
              `TOOL_RESULT run_check GAGAL. Perbaiki error berikut sebelum memanggil done:\n${ciRes.output.slice(-1500)}`;
            continue;
          }
          dirtySinceLastCheck = false;
        }
        doneResult = action;
        break;
      }

      const labelMap = {
        list_files: `melihat \`${action.dir || "."}\``,
        search_code: `mencari \`${action.pattern || ""}\``,
        read_file: `baca \`${action.path || "file"}\``,
        write_file: `tulis \`${action.path || "file"}\``,
        edit_file: `edit \`${action.path || "file"}\``,
        delete_file: `hapus \`${action.path || "file"}\``,
        run_check: "cek `npm run check`",
      };
      const stepLabel = labelMap[action.tool] || action.tool;
      await updateStream(`⏳ *Step ${step}/${MAX_STEPS}:* ${stepLabel}...`, { force: true });

      const toolOut = await executeAgentTool(action, backups);
      if (toolOut.dirty) {
        hadFileChange = true;
        dirtySinceLastCheck = true;
        passedCheck = false;
      } else if (toolOut.checked) {
        passedCheck = Boolean(toolOut.ok);
        if (toolOut.ok) dirtySinceLastCheck = false;
      }

      timeline.push(toolOut.error || toolOut.ok === false ? `✖ ${stepLabel}` : `✓ ${stepLabel}`);
      await updateStream(`⏳ *Step ${step}/${MAX_STEPS}:* _menunggu respon AI..._`);

      promptForTurn = `TOOL_RESULT (${action.tool}):\n${JSON.stringify(toolOut).slice(0, 8000)}\n\nLanjutkan dengan 1 JSON tool berikutnya.`;
    }

    if (!doneResult) {
      if (dirtySinceLastCheck || (hadFileChange && !passedCheck)) {
        rollbackBackups(backups);
        throw new Error("Agent melebihi batas langkah dan perubahan dibatalkan otomatis agar bot tetap aman.");
      }
      doneResult = { summary: "Selesai diproses sesuai batas langkah.", commands: [] };
    }

    if (handler) handler._suspendPluginWatcherUntil = Date.now() + 1500;
    await syncLoadedPlugins(handler, backups);

    const touched = Array.from(backups.keys());
    const cmdHint = Array.isArray(doneResult.commands) && doneResult.commands.length
      ? `\n> *Coba tes:* ${doneResult.commands.join(", ")}`
      : "";
    const fileLines = touched.length
      ? `\n> *File diubah (${touched.length}):* ${touched.map((f) => `\`${f}\``).join(", ")}`
      : "";
    const statusLine = touched.length
      ? `\n> *Verifikasi:* ${passedCheck ? "npm run check lolos" : "selesai"}`
      : "";
    const gitHint = touched.length
      ? `\n\n_Kalau udah cocok setelah dites, push ke GitHub pakai:_ \`${m.prefix}git push feat: ...\`\n_Kalau mau batalin perubahan:_ \`${m.prefix}git discard\``
      : "";
    const replyTip = `\n_Balas pesan ini untuk lanjut chat / revisi (Khusus Owner)._`;

    await sendFinalAndTrack(
      res.success(`${doneResult.summary || "Tugas selesai."}` + fileLines + cmdHint + statusLine) + gitHint + replyTip
    );
    await sock.sendMessage(m.from, { react: { text: "✅", key: m.key } }).catch(() => { });
  } catch (err) {
    console.error("[AGENT_ERR]", err);
    if (backups.size) {
      if (handler) handler._suspendPluginWatcherUntil = Date.now() + 1500;
      rollbackBackups(backups);
    }
    await sock.sendMessage(m.from, { react: { text: "❌", key: m.key } }).catch(() => { });
    const rawErr = err?.message || String(err);
    const errMsg =
      thread.engine === "ds" && /invalid[_\s-]*token|expired|401|403|unauthorized/i.test(rawErr)
        ? `Token DeepSeek tidak valid / kedaluwarsa (${rawErr}).\n\nSolusi:\n• Perbarui token: *${m.prefix}ds settoken <userToken>*\n• Atau pakai Claude: *${m.prefix}${commandName} -claude <tugas>* (ubah permanen: *${m.prefix}${commandName} engine claude*)`
        : rawErr;
    await sendFinalAndTrack(res.error(errMsg) + "\n_Balas pesan ini setelah perbaikan jika ingin lanjut._").catch(() => { });
  } finally {
    if (handler) {
      handler._suspendPluginWatcher = false;
      handler._suspendPluginWatcherUntil = Date.now() + 1000;
    }
    isRunning = false;
    currentTaskDesc = "";
  }
}

export default {
  cmd: ["ai", "devai", "botdev", "agent"],
  category: "owner",
  desc: "AI Coding Agent streaming dengan lanjut chat via reply (Owner Only)",
  exec: async (m, { sock, handler, args, query, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const sub = (args[0] || "").toLowerCase();
    if (sub === "engine") {
      const target = (args[1] || "").toLowerCase();
      if (!["ds", "deepseek", "claude", "cl"].includes(target)) {
        return m.reply(res.format(m.prefix, `${command} engine <ds|claude>`, ["ds", "claude"], `Engine default saat ini: *${readDefaultEngine()}*`));
      }
      const norm = target === "claude" || target === "cl" ? "claude" : "ds";
      saveDefaultEngine(norm);
      await m.react("✅");
      return m.reply(res.success(`Engine default agent diubah ke *${norm}*.`));
    }

    if (sub === "status") {
      return m.reply(
        `*STATUS AGENT*\n` +
        `> Engine default: *${readDefaultEngine()}*\n` +
        `> Sedang bekerja: *${isRunning ? `Ya (${currentTaskDesc})` : "Tidak"}*\n` +
        `> Thread aktif: *${agentThreads.size}*\n` +
        `> Zona edit: \`plugins/<kategori>/<nama>.js\` (selain \`plugins/owner/\`)`
      );
    }

    if (sub === "unlock" || sub === "reset" || sub === "clear") {
      isRunning = false;
      currentTaskDesc = "";
      if (sub === "reset" || sub === "clear") clearAllThreads();
      await m.react("🔓");
      return m.reply(
        res.success(sub === "unlock" ? "Lock status agent di-reset." : "Lock status & semua thread obrolan agent dibersihkan.")
      );
    }

    let rawPrompt = (query || args.join(" ") || "").trim();
    const quotedThread = m.quoted?.id ? getAgentThread(m.quoted.id) : null;
    let forceNew = false;
    if (/(?:^|\s)--?new(?=\s|$)/i.test(rawPrompt)) {
      forceNew = true;
      rawPrompt = rawPrompt.replace(/(?:^|\s)--?new(?=\s|$)/gi, " ").trim();
    }

    let engine = quotedThread && !forceNew ? quotedThread.engine : readDefaultEngine();
    let thinking = quotedThread && !forceNew ? quotedThread.thinking : false;
    let engineOverridden = false;

    if (/(?:^|\s)(?:--?claude|--?cl)(?=\s|$)/i.test(rawPrompt)) {
      engine = "claude";
      engineOverridden = true;
      rawPrompt = rawPrompt.replace(/(?:^|\s)(?:--?claude|--?cl)(?=\s|$)/gi, " ").trim();
    } else if (/(?:^|\s)(?:--?deepseek|--?ds)(?=\s|$)/i.test(rawPrompt)) {
      engine = "ds";
      engineOverridden = true;
      rawPrompt = rawPrompt.replace(/(?:^|\s)(?:--?deepseek|--?ds)(?=\s|$)/gi, " ").trim();
    }

    if (/(?:^|\s)(?:--?think|-t)(?=\s|$)/i.test(rawPrompt)) {
      thinking = true;
      rawPrompt = rawPrompt.replace(/(?:^|\s)(?:--?think|-t)(?=\s|$)/gi, " ").trim();
    }

    if (!rawPrompt) {
      return m.reply(
        res.format(
          m.prefix,
          command,
          [
            "buat plugin .pilih di plugins/tools/ buat milih 1 opsi random dipisah |",
            "-claude tambahin command .spin di plugins/tools/",
            "engine ds",
            "status",
            "reset",
          ],
          `• Engine default: *${readDefaultEngine()}* (override pakai \`-ds\` / \`-claude\`, tambah \`-think\` untuk DeepThink)\n` +
          "• *Reply* balasan Agent untuk lanjut ngobrol/revisi di sesi yang sama (khusus Owner), atau pakai `-new` untuk sesi baru.\n" +
          "• Hak akses AI: bebas baca `src/` & `main.js`, tapi **hanya boleh menulis/edit di `plugins/` non-owner**.\n" +
          "• Selesai editing → otomatis tes `npm run check` → kalau cocok, push via `.git push`.",
          "AI Coding Agent Bot (Owner Only)"
        )
      );
    }

    const activeThread = !forceNew && (!engineOverridden || engine === quotedThread?.engine) ? quotedThread : null;
    return runAgentTurn(m, {
      sock,
      handler,
      promptText: rawPrompt,
      engine,
      thinking,
      existingThread: activeThread,
      commandName: command,
    });
  },

  after: async (m, { sock, handler }) => {
    if (!m.isOwner) return;
    if (!m.quoted?.id) return;

    const thread = getAgentThread(m.quoted.id);
    if (!thread) return;
    if (isCommandMessage(handler, m.body)) return;

    const followUp = (m.text || m.body || "").trim();
    if (!followUp) return;

    void runAgentTurn(m, {
      sock,
      handler,
      promptText: followUp,
      engine: thread.engine,
      thinking: thread.thinking,
      existingThread: thread,
      commandName: "ai",
    });
  },
};
