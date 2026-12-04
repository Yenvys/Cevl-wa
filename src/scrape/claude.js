import axios from "axios";
import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mime from "mime-types";
import { formatToWhatsApp, WHATSAPP_CHAT_PERSONA } from "../utils.js";
import { res } from "../response.js";
import DATA_PATHS from "../paths.js";

const HOST = "https://claude.ai";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;
const CONFIG_PATH = DATA_PATHS.claudeConfig;

export const VALID_EFFORTS = ["low", "medium", "high", "extra", "max"];
export const DEFAULT_NEW_CHAT_PROMPT = "obrolan baru";

const DURABLE_COOKIE_KEYS = new Set([
  "sessionKey",
  "sessionKeyLC",
  "routingHint",
  "anthropic-device-id",
  "lastActiveOrg",
  "g_state",
  "activitySessionId",
  "ion-vk",
  "CH-prefers-color-scheme",
  "__Host-chat-host",
  "artifact-app-viewer",
]);

const DEFAULT_CONFIG = {
  cookie: "",
  orgId: "",
  chatId: "",
  defaultModel: "claude-haiku-5-5",
  defaultEffort: "low",
  enableThinking: false,
  personaConvs: [],
};

const httpsAgent = new https.Agent({ keepAlive: true });
const client = axios.create({ baseURL: HOST, httpsAgent, proxy: false, timeout: 180000 });

let stateConfig = null;
let cookieJar = {};
const runtimeCookies = {};
const anonId = `claudeai.v1.${crypto.randomUUID()}`;
let activeMeta = { uuid: "", name: "", is_starred: false };
let cachedModels = [];

function normalizeCookieInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^sk-ant-/i.test(s) && !s.includes("=") && !/\s/.test(s)) {
    return `sessionKey=${s}`;
  }
  if (s.includes("\t") || s.includes("\n")) {
    const pairs = [];
    for (const line of s.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.includes("\t")) {
        const parts = trimmed.split("\t").map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) pairs.push(`${parts[0]}=${parts[1]}`);
      } else if (trimmed.includes("=")) {
        pairs.push(trimmed);
      }
    }
    if (pairs.length) return pairs.join("; ");
  }
  const spacePair = s.match(/^(sessionKey|sessionKeyLC|lastActiveOrg|anthropic-device-id)\s+([^\s;]+)$/i);
  if (spacePair) {
    return `${spacePair[1]}=${spacePair[2]}`;
  }
  return s;
}

function filterCookies(raw, orgId = "") {
  const jar = {};
  normalizeCookieInput(raw)
    .split(";")
    .forEach((part) => {
      const i = part.indexOf("=");
      if (i < 1) return;
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      if (DURABLE_COOKIE_KEYS.has(k) && v) jar[k] = v;
    });
  if (!jar["anthropic-device-id"]) jar["anthropic-device-id"] = crypto.randomUUID();
  if (!jar.activitySessionId) jar.activitySessionId = crypto.randomUUID();
  if (!jar.lastActiveOrg && orgId) jar.lastActiveOrg = orgId;
  return jar;
}

export function loadClaudeConfig() {
  if (stateConfig) return stateConfig;

  let disk = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      disk = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8")) || {};
    }
  } catch {}

  const merged = {
    ...DEFAULT_CONFIG,
    cookie: process.env.CLAUDE_COOKIE || disk.cookie || "",
    orgId: process.env.CLAUDE_ORG_ID || disk.orgId || "",
    chatId: process.env.CLAUDE_CHAT_ID || disk.chatId || "",
    defaultModel: disk.defaultModel || DEFAULT_CONFIG.defaultModel,
    defaultEffort: VALID_EFFORTS.includes(disk.defaultEffort) ? disk.defaultEffort : DEFAULT_CONFIG.defaultEffort,
    enableThinking: typeof disk.enableThinking === "boolean" ? disk.enableThinking : DEFAULT_CONFIG.enableThinking,
    personaConvs: Array.isArray(disk.personaConvs) ? disk.personaConvs : [],
  };

  cookieJar = filterCookies(merged.cookie, merged.orgId);
  if (!merged.orgId && UUID_RE.test(cookieJar.lastActiveOrg || "")) {
    merged.orgId = cookieJar.lastActiveOrg.match(UUID_RE)[0];
  }

  stateConfig = merged;
  return stateConfig;
}

export function saveClaudeConfig(patch = {}) {
  const current = { ...loadClaudeConfig(), ...patch };
  if (patch.cookie !== undefined) {
    current.cookie = normalizeCookieInput(current.cookie);
    cookieJar = filterCookies(current.cookie, current.orgId);
    if (!current.orgId && UUID_RE.test(cookieJar.lastActiveOrg || "")) {
      current.orgId = cookieJar.lastActiveOrg.match(UUID_RE)[0];
    }
  } else if (patch.orgId !== undefined && current.orgId) {
    cookieJar.lastActiveOrg = current.orgId;
  }

  stateConfig = current;
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(current, null, 2));
  return stateConfig;
}

const getCookieString = () => {
  loadClaudeConfig();
  return Object.entries({ ...cookieJar, ...runtimeCookies })
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
};

client.interceptors.response.use((res) => {
  const sc = res.headers["set-cookie"];
  if (Array.isArray(sc)) {
    sc.forEach((c) => {
      const first = c.split(";")[0];
      const i = first.indexOf("=");
      if (i > 0) {
        const k = first.slice(0, i).trim();
        const v = first.slice(i + 1).trim();
        if (k && v) runtimeCookies[k] = v;
      }
    });
  }
  return res;
});

function getHeaders(extra = {}, refPath = "/") {
  loadClaudeConfig();
  return {
    accept: "*/*",
    "accept-language": "id-ID,id;q=0.6",
    "anthropic-anonymous-id": anonId,
    "anthropic-client-build": "1795671821",
    "anthropic-client-capabilities":
      "mfa_sms_v1, mfa_email_v1, plugin_reach_v2, saved_notice_line_v1, greeting_timed_line_v1, tawny_sandpiper_v1, reply_cards_v1, builtin_tool_card_v1",
    "anthropic-client-platform": "web_claude_ai",
    "anthropic-client-sha": "d83bc4b46d1ea59d7f4f67e70dc019ed7a9a6446",
    "anthropic-client-version": "1.0.0",
    "anthropic-device-id": cookieJar["anthropic-device-id"] || "",
    cookie: getCookieString(),
    origin: HOST,
    priority: "u=1, i",
    referer: `${HOST}${refPath}`,
    "sec-ch-ua": '"Chromium";v="158", "Not.A/Brand";v="24", "Brave";v="158"',
    "sec-ch-ua-arch": '"x86"',
    "sec-ch-ua-bitness": '"64"',
    "sec-ch-ua-full-version-list": '"Chromium";v="158.0.0.0", "Not.A/Brand";v="24.0.0.0", "Brave";v="158.0.0.0"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-model": '""',
    "sec-ch-ua-platform": '"Windows"',
    "sec-ch-ua-platform-version": '"19.0.0"',
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "same-origin",
    "sec-gpc": "1",
    "user-agent": UA,
    "x-activity-session-id": cookieJar.activitySessionId || "",
    ...extra,
  };
}

function getOrgBase() {
  const { orgId } = loadClaudeConfig();
  if (!orgId || !UUID_RE.test(orgId)) {
    throw new Error("ORG_ID Claude belum diatur atau tidak valid. Atur via `.claude setorg <uuid>` atau `.claude setcookie <cookie>`.");
  }
  return `/api/organizations/${orgId}`;
}

export function extractUuid(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/claude\.ai\/chat\/([0-9a-fA-F-]{36})/i) || s.match(UUID_RE);
  return m ? m[1] || m[0] : "";
}

export async function discoverOrgId() {
  const res = await client.get("/api/organizations", {
    headers: getHeaders({ "content-type": "application/json" }, "/new"),
  });
  const orgs = Array.isArray(res.data) ? res.data : [];
  const first = orgs.find((o) => o?.uuid);
  if (first?.uuid) {
    saveClaudeConfig({ orgId: first.uuid });
    return first.uuid;
  }
  return "";
}

export async function ensureConfigReady({ requireChatId = true } = {}) {
  const cfg = loadClaudeConfig();
  if (!cfg.cookie || !/sessionKey=/i.test(cfg.cookie)) {
    throw new Error(
      "Cookie sesi Claude (sessionKey) belum diatur.\nAtur dulu lewat `.claude setcookie <cookie>`."
    );
  }
  if (!cfg.orgId || !UUID_RE.test(cfg.orgId)) {
    const discovered = await discoverOrgId().catch(() => "");
    if (!discovered) {
      throw new Error("ORG_ID Claude belum terdeteksi. Atur manual lewat `.claude setorg <org_uuid>`.");
    }
  }
  if (requireChatId && (!loadClaudeConfig().chatId || !UUID_RE.test(loadClaudeConfig().chatId))) {
    const list = await fetchConversations(10).catch(() => []);
    if (list.length && list[0]?.uuid) {
      saveClaudeConfig({ chatId: list[0].uuid });
    } else {
      throw new Error(
        "CHAT_ID Claude belum diatur.\nBuat baru dengan `.genobclaude` atau set manual via `.claude setchat <chat_id/link>`."
      );
    }
  }
  return loadClaudeConfig();
}

export function cleanModelDisplayId(modelId) {
  return String(modelId || "")
    .replace(/-\d{8}(?:-claude-ai)?$/i, "")
    .replace(/-claude-ai$/i, "");
}

export function formatWib(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const w = new Date(d.getTime() + 7 * 3600 * 1000);
  const raw = `${String(w.getUTCDate()).padStart(2, "0")}/${String(w.getUTCMonth() + 1).padStart(2, "0")}/${w.getUTCFullYear()} ${String(w.getUTCHours()).padStart(2, "0")}:${String(w.getUTCMinutes()).padStart(2, "0")} WIB`;
  return raw;
}

export function cleanWaText(raw) {
  let text = String(raw || "")
    .replace(/\\n/g, "\n")
    .replace(/\r\n/g, "\n")
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s+[^<>]*)?>/g, "");
  return formatToWhatsApp(text);
}

function buildModelAliases(models) {
  const parsed = models.map((m) => {
    const cleanId = cleanModelDisplayId(m.model);
    const idLow = cleanId.toLowerCase();
    const nmLow = String(m.name || "").toLowerCase();
    const famMatch = idLow.match(/\b(haiku|sonnet|opus|fable)\b/) || nmLow.match(/\b(haiku|sonnet|opus|fable)\b/);
    const family = famMatch ? famMatch[1] : "";
    const verMatch = nmLow.match(/(\d+(?:\.\d+)?)/) || idLow.match(/(\d+(?:-\d+)?)/);
    const verDot = verMatch ? verMatch[1].replace(/-/g, ".") : "";
    const verCompact = verDot.replace(/\./g, "");
    return { ...m, cleanId, family, verDot, verCompact };
  });

  const famCount = {};
  parsed.forEach((m) => {
    if (m.family) famCount[m.family] = (famCount[m.family] || 0) + 1;
  });

  return parsed.map((m) => {
    const aliases = new Set([m.model.toLowerCase(), m.cleanId.toLowerCase()]);
    if (m.family && m.verDot) {
      aliases.add(`${m.family} ${m.verDot}`);
      aliases.add(`${m.family}${m.verDot}`);
      aliases.add(`${m.family}${m.verCompact}`);
      aliases.add(`${m.family}-${m.verDot.replace(/\./g, "-")}`);
    }
    if (m.family && famCount[m.family] === 1) aliases.add(m.family);
    const displayAlias =
      m.family && famCount[m.family] === 1
        ? m.family
        : m.family && m.verDot
          ? `${m.family} ${m.verDot} / ${m.family}${m.verCompact}`
          : m.cleanId;
    return { ...m, aliases: [...aliases].sort((a, b) => b.length - a.length), displayAlias };
  });
}

export async function fetchModelsList(throwOnError = true) {
  const cfg = await ensureConfigReady({ requireChatId: false });
  const orgId = cfg.orgId;
  const url =
    `/edge-api/bootstrap/${orgId}/app_start?statsig_hashing_algorithm=djb2&growthbook_format=sdk&include_system_prompts=false` +
    `&model_selector_texts=safeguard_fallback_notices:cowork&model_selector_texts=safeguard_fallback_notices:ccd` +
    `&model_selector_texts=safeguard_fallback_notices:ccr&model_selector_texts=safeguard_fallback_notices:code` +
    `&model_selector_texts=safeguard_fallback_notices:code_projects_coordinator&model_selector_texts=safeguard_fallback_notices:code_projects_threads`;

  try {
    const res = await client.get(url, {
      headers: getHeaders({ "content-type": "application/json", "accept-language": "en-US, id-ID;q=0.9", "x-app-locale": "en-US" }, "/new"),
    });
    const orgs = res.data?.account?.memberships || [];
    const targetOrg = orgs.find((m) => m?.organization?.uuid === orgId) || orgs[0];
    const live = targetOrg?.organization?.claude_ai_bootstrap_models_config;
    if (Array.isArray(live) && live.length > 0) {
      cachedModels = live;
      return buildModelAliases(live);
    }
    if (throwOnError) throw new Error("Daftar model kosong dari endpoint bootstrap Claude.");
  } catch (err) {
    if (throwOnError) throw err;
  }
  return buildModelAliases(cachedModels);
}

export async function extractModelAndEffort(rawPrompt) {
  const cfg = loadClaudeConfig();
  const text = String(rawPrompt || "").trim();
  if (!text) {
    return { model: cfg.defaultModel, effort: cfg.defaultEffort, prompt: "", isCustom: false };
  }

  if (!cachedModels.length) {
    await fetchModelsList(false).catch(() => {});
  }

  const entries = buildModelAliases(cachedModels);
  const lower = text.toLowerCase();
  let matchedModel = null;
  let rest = text;

  outer: for (const entry of entries) {
    for (const alias of entry.aliases) {
      if (lower === alias || lower.startsWith(`${alias} `) || lower.startsWith(`${alias}\n`)) {
        matchedModel = entry.model;
        rest = text.slice(alias.length).trim();
        break outer;
      }
    }
  }

  if (!matchedModel) {
    return { model: cfg.defaultModel, effort: cfg.defaultEffort, prompt: text, isCustom: false };
  }

  let effort = cfg.defaultEffort || "medium";
  const firstWord = rest.split(/\s+/)[0]?.toLowerCase() || "";
  if (VALID_EFFORTS.includes(firstWord)) {
    effort = firstWord;
    rest = rest.slice(firstWord.length).trim();
  }

  return { model: matchedModel, effort, prompt: rest, isCustom: true };
}

function syncActiveMeta(conv) {
  const activeChatId = loadClaudeConfig().chatId;
  if (!conv || !activeChatId) return;
  const id = conv.uuid || activeChatId;
  if (id !== activeChatId) return;
  activeMeta = {
    uuid: id,
    name: conv.name || activeMeta.name || "Tanpa Judul",
    is_starred: typeof conv.is_starred === "boolean" ? conv.is_starred : activeMeta.is_starred,
  };
}

export function formatStatusLine() {
  const activeChatId = loadClaudeConfig().chatId;
  if (!activeChatId || !UUID_RE.test(activeChatId)) {
    return "Belum dipilih";
  }
  const shortId = activeChatId.slice(-4);
  const title = activeMeta.name || "Obrolan Claude";
  const pinMark = activeMeta.is_starred ? " (Pinned)" : "";
  return `${title} (${shortId})${pinMark}`;
}

export async function ensureActiveMetaLoaded() {
  const activeChatId = loadClaudeConfig().chatId;
  if (!activeChatId || !UUID_RE.test(activeChatId)) return;
  if (activeMeta.uuid === activeChatId && activeMeta.name) return;
  try {
    const detail = await fetchConversationDetail(activeChatId);
    syncActiveMeta(detail);
  } catch {}
}

export async function fetchConversations(limit = 30) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const res = await client.get(
    `${orgBase}/chat_conversations_v2?limit=${limit}&offset=0&archived=false&light_settings=true&consistency=eventual`,
    { headers: getHeaders({ "content-type": "application/json", "cache-control": "no-cache" }, "/new") }
  );
  const list = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [];
  const activeChatId = loadClaudeConfig().chatId;
  const activeFound = list.find((c) => c.uuid === activeChatId);
  if (activeFound) syncActiveMeta(activeFound);
  return list;
}

export async function fetchConversationDetail(convId) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const res = await client.get(
    `${orgBase}/chat_conversations/${encodeURIComponent(convId)}?tree=True&rendering_mode=messages&render_all_tools=true&include_inline_comparison=true&renders_source_card=true&consistency=eventual`,
    { headers: getHeaders({ "content-type": "application/json" }, `/chat/${convId}`) }
  );
  if (convId === loadClaudeConfig().chatId) syncActiveMeta(res.data);
  return res.data || {};
}

async function syncConversationMode(convId, detail, { model, effort, thinkingMode, enableThinking }) {
  const orgBase = getOrgBase();
  const currentModel = detail?.model || "";
  const currentSettings = detail?.settings || {};
  const currentEffort = currentSettings.effort_level || "";
  const currentThinking = currentSettings.thinking_mode || "";

  if (currentModel === model && currentEffort === effort && currentThinking === thinkingMode) return;

  const mergedSettings = {
    ...currentSettings,
    effort_level: effort,
    thinking_mode: thinkingMode,
    paprika_mode: enableThinking ? "auto" : null,
  };

  try {
    await client.put(
      `${orgBase}/chat_conversations/${encodeURIComponent(convId)}?rendering_mode=raw`,
      { model, settings: mergedSettings },
      { headers: getHeaders({ "content-type": "application/json" }, `/chat/${convId}`) }
    );
  } catch {
    await client
      .put(
        `${orgBase}/chat_conversations/${encodeURIComponent(convId)}`,
        { model, settings: { ...currentSettings, effort_level: effort } },
        { headers: getHeaders({ "content-type": "application/json" }, `/chat/${convId}`) }
      )
      .catch(() => {});
  }
}

export async function uploadFileToClaude(convId, buffer, fileName, mimeType) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const boundary = `----WebKitFormBoundary${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName.replace(/"/g, "_")}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    "utf8"
  );
  const body = Buffer.concat([head, buffer, Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")]);

  const res = await client.post(`${orgBase}/conversations/${encodeURIComponent(convId)}/wiggle/upload-file`, body, {
    headers: getHeaders(
      {
        "content-type": `multipart/form-data; boundary=${boundary}`,
        "content-length": String(body.length),
      },
      `/chat/${convId}`
    ),
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
  });

  const fileUuid = res.data?.file_uuid || res.data?.uuid;
  if (!fileUuid) throw new Error(`Gagal upload file (${fileName}) ke Claude.`);
  return fileUuid;
}

function extractOutputFiles(rawSources, convId, orgBase) {
  const found = new Map();
  const combined = rawSources.filter(Boolean).join("\n");

  for (const m of combined.matchAll(/(?:https?:\/\/claude\.ai)?(\/api\/organizations\/[^"'\s<>)]+\/wiggle\/download-file\?path=[^"'\s<>)]+)/gi)) {
    const rel = m[1];
    const decodedPath = decodeURIComponent((rel.split("path=")[1] || "").split("&")[0]);
    const fileName = decodedPath.includes("/outputs/") ? decodedPath.split("/outputs/").pop() : path.basename(decodedPath);
    if (fileName && !found.has(fileName)) found.set(fileName, { fileName, downloadUrl: `${HOST}${rel}` });
  }

  for (const m of combined.matchAll(/(\/mnt\/user-data\/outputs\/[a-zA-Z0-9._\-/]+)/g)) {
    const rawPath = m[1].replace(/[.,;:'")\]}]+$/, "");
    const fileName = rawPath.split("/outputs/").pop();
    if (fileName && !found.has(fileName)) {
      found.set(fileName, {
        fileName,
        downloadUrl: `${HOST}${orgBase}/conversations/${encodeURIComponent(convId)}/wiggle/download-file?path=${encodeURIComponent(rawPath)}`,
      });
    }
  }
  return Array.from(found.values());
}

export async function downloadOutputFile(fileInfo, convId) {
  const res = await client.get(fileInfo.downloadUrl, {
    headers: getHeaders({ accept: "*/*" }, `/chat/${convId}`),
    responseType: "arraybuffer",
  });
  const buffer = Buffer.from(res.data);
  if (!buffer.length) throw new Error(`File ${fileInfo.fileName} kosong.`);
  const extMime = mime.lookup(fileInfo.fileName);
  return {
    buffer,
    fileName: path.basename(fileInfo.fileName),
    mimetype: extMime || res.headers["content-type"]?.split(";")[0] || "application/octet-stream",
  };
}

export async function sendClaudeCompletion(promptText, opts = {}) {
  const isNewChat = Boolean(opts.isNewChat);
  const cfg = await ensureConfigReady({ requireChatId: !isNewChat && !opts.convId });
  const orgBase = getOrgBase();
  const convId = opts.convId || cfg.chatId;
  const model = opts.model || cfg.defaultModel;
  const effort = opts.effort || cfg.defaultEffort;
  const enableThinking = cfg.enableThinking;
  const thinkingMode = enableThinking ? "auto" : "off";
  const fileUuids = opts.fileUuids || [];

  let parentUuid = "00000000-0000-4000-8000-000000000000";
  if (!isNewChat) {
    const detail = await fetchConversationDetail(convId);
    parentUuid = detail?.current_leaf_message_uuid || parentUuid;
    await syncConversationMode(convId, detail, { model, effort, thinkingMode, enableThinking });
  }

  const personaList = Array.isArray(cfg.personaConvs) ? cfg.personaConvs : [];
  const personaKey = `${convId}:v2`;
  const needsPersona = !opts.skipPersona && (isNewChat || !personaList.includes(personaKey));
  const finalPrompt = needsPersona
    ? `[Instruksi Gaya Bicara:\n${WHATSAPP_CHAT_PERSONA}]\n\nPesan user: ${promptText}`
    : promptText;

  const humanUuid = crypto.randomUUID();
  const assistantUuid = crypto.randomUUID();

  const payload = {
    prompt: finalPrompt,
    ...(isNewChat ? {} : { parent_message_uuid: parentUuid }),
    timezone: "Asia/Jakarta",
    locale: "id-ID",
    model,
    effort,
    thinking_mode: thinkingMode,
    turn_message_uuids: { human_message_uuid: humanUuid, assistant_message_uuid: assistantUuid },
    attachments: [],
    files: fileUuids,
    sync_sources: [],
    completion_request_id: crypto.randomUUID(),
    rendering_mode: "messages",
    ...(isNewChat
      ? {
          create_conversation_params: {
            name: "",
            model,
            include_conversation_preferences: true,
            paprika_mode: enableThinking ? "auto" : null,
            compass_mode: null,
            tool_search_mode: "auto",
            is_temporary: false,
            enabled_imagine: true,
          },
        }
      : {}),
    tools: [
      { type: "web_search_v0", name: "web_search" },
      { type: "artifacts_v0", name: "artifacts" },
      { type: "repl_v0", name: "repl" },
    ],
  };

  const res = await client.post(`${orgBase}/chat_conversations/${encodeURIComponent(convId)}/completion`, payload, {
    headers: getHeaders({ accept: "text/event-stream", "content-type": "application/json" }, isNewChat ? "/new" : `/chat/${convId}`),
    responseType: "text",
  });

  const rawStream = String(res.data || "");
  let textAcc = "";
  for (const line of rawStream.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr.startsWith("{")) continue;
    try {
      const ev = JSON.parse(jsonStr);
      if (ev.type === "error") throw { response: { data: ev } };
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && typeof ev.delta.text === "string") {
        textAcc += ev.delta.text;
      }
    } catch (e) {
      if (e?.response?.data?.type === "error") throw e;
    }
  }

  let generatedTitle = "";
  if (isNewChat) {
    const titleRes = await client
      .post(
        `${orgBase}/chat_conversations/${encodeURIComponent(convId)}/title`,
        { message_content: promptText, recent_titles: [] },
        { headers: getHeaders({ "content-type": "application/json" }, `/chat/${convId}`) }
      )
      .catch(() => null);
    generatedTitle = titleRes?.data?.title || promptText;
  }

  let detailStr = "";
  const detailAfter = await fetchConversationDetail(convId).catch(() => null);
  if (detailAfter?.chat_messages?.length) {
    if (isNewChat) {
      await syncConversationMode(convId, detailAfter, { model, effort, thinkingMode, enableThinking });
    }
    const targetMsg = detailAfter.chat_messages.find(
      (m) => m.sender === "assistant" && (m.uuid === assistantUuid || m.parent_message_uuid === humanUuid)
    );
    if (targetMsg) {
      detailStr = JSON.stringify(targetMsg);
      if (!textAcc.trim() && Array.isArray(targetMsg.content)) {
        textAcc = targetMsg.content
          .filter((b) => b.type === "text" && b.text)
          .map((b) => b.text)
          .join("\n");
      }
    }
  }

  if (needsPersona) {
    const nextList = [...new Set([...personaList, personaKey])].slice(-50);
    saveClaudeConfig({ personaConvs: nextList });
  }

  return {
    convId,
    title: generatedTitle || detailAfter?.name || "",
    text: opts.rawOutput ? textAcc : cleanWaText(textAcc),
    outputFiles: extractOutputFiles([rawStream, detailStr], convId, orgBase),
  };
}

export async function renameConversation(targetId, newName) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const res = await client.put(
    `${orgBase}/chat_conversations/${encodeURIComponent(targetId)}`,
    { name: newName },
    { headers: getHeaders({ "content-type": "application/json" }, "/chats") }
  );
  if (targetId === loadClaudeConfig().chatId) syncActiveMeta({ ...res.data, uuid: targetId, name: newName });
  return res.data;
}

export async function pinConversation(targetId, pinned = true) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const res = await client.put(
    `${orgBase}/chat_conversations/${encodeURIComponent(targetId)}?rendering_mode=raw`,
    { is_starred: pinned },
    { headers: getHeaders({ "content-type": "application/json" }, "/chats") }
  );
  if (targetId === loadClaudeConfig().chatId) syncActiveMeta({ ...res.data, uuid: targetId, is_starred: pinned });
  return res.data;
}

export async function deleteConversation(targetId) {
  await ensureConfigReady({ requireChatId: false });
  const orgBase = getOrgBase();
  const detail = await fetchConversationDetail(targetId).catch(() => ({ uuid: targetId }));
  await client.delete(`${orgBase}/chat_conversations/${encodeURIComponent(targetId)}`, {
    headers: getHeaders({ "content-type": "application/json" }, "/chats"),
    data: detail,
  });
  if (targetId === loadClaudeConfig().chatId) {
    saveClaudeConfig({ chatId: "" });
    activeMeta = { uuid: "", name: "", is_starred: false };
  }
}

export function formatClaudeError(err) {
  let data = err?.response?.data;
  if (Buffer.isBuffer(data)) data = data.toString("utf8");
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {}
  }
  const status = err?.response?.status;
  const msg = data?.error?.message || data?.message || err?.message || String(err);
  if (status === 429 || /rate_limit|too many requests/i.test(msg)) {
    return res.cooldown("Akun Claude lagi kena batas penggunaan sementara, coba lagi sebentar ya.");
  }
  if (status === 401 || status === 403 || /unauthorized|forbidden|cloudflare/i.test(msg)) {
    return res.warn(`Akses Claude ditolak (${status || "Auth"}). Perbarui cookie sesi lewat *.claude setcookie <cookie>*.\nDetail: ${msg}`);
  }
  return res.error(typeof msg === "object" ? JSON.stringify(msg) : msg);
}
