import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import util from "node:util";
import { res } from "../../src/response.js";
import DATA_PATHS from "../../src/paths.js";

const execFileAsync = util.promisify(execFile);
const WORKSPACE_DIR = process.cwd();
const GITHUB_TOKEN_PATH = DATA_PATHS.githubToken;

function readGithubToken() {
  try {
    if (fs.existsSync(GITHUB_TOKEN_PATH)) {
      const val = fs.readFileSync(GITHUB_TOKEN_PATH, "utf-8").trim();
      if (val) return val;
    }
  } catch {}
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  return "";
}

function saveGithubToken(raw) {
  const clean = String(raw || "").trim().replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "");
  if (!clean) throw new Error("Token tidak boleh kosong.");
  fs.mkdirSync(path.dirname(GITHUB_TOKEN_PATH), { recursive: true });
  fs.writeFileSync(GITHUB_TOKEN_PATH, clean, "utf-8");
  return clean;
}

function sanitizeSecrets(text = "") {
  let out = String(text || "");
  const token = readGithubToken();
  if (token) {
    out = out.split(token).join("[TOKEN]");
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    out = out.split(basic).join("[AUTH]");
  }
  return out.replace(/https:\/\/[^@\s]+@github\.com/gi, "https://[AUTH]@github.com").trim();
}

async function runGit(args = [], { extraConfigs = [], timeout = 45000 } = {}) {
  const fullArgs = [];
  for (const cfg of extraConfigs) {
    fullArgs.push("-c", cfg);
  }
  fullArgs.push(...args);

  const { stdout, stderr } = await execFileAsync("git", fullArgs, {
    cwd: WORKSPACE_DIR,
    timeout,
    maxBuffer: 1024 * 1024,
  });
  return {
    stdout: sanitizeSecrets(stdout || ""),
    stderr: sanitizeSecrets(stderr || ""),
  };
}

async function runCiVerification() {
  const { stdout, stderr } = await execFileAsync(process.execPath, [path.join("scripts", "ci-check.mjs")], {
    cwd: WORKSPACE_DIR,
    timeout: 90000,
    maxBuffer: 1024 * 1024,
  });
  return `${stdout || ""}\n${stderr || ""}`.trim();
}

async function getCurrentBranch() {
  const { stdout } = await runGit(["branch", "--show-current"]);
  return stdout.trim() || "main";
}

async function ensureGitIdentity() {
  const name = await runGit(["config", "user.name"]).then((r) => r.stdout.trim()).catch(() => "");
  const email = await runGit(["config", "user.email"]).then((r) => r.stdout.trim()).catch(() => "");
  if (!name) {
    await runGit(["config", "user.name", process.env.GIT_USER_NAME || "Cevl Bot"]);
  }
  if (!email) {
    await runGit(["config", "user.email", process.env.GIT_USER_EMAIL || "cevl-bot@users.noreply.github.com"]);
  }
}

const SENSITIVE_GIT_PATH_RE = /^(?:\.env(?:\.|$)|data\/|node_modules\/|.*\.(?:pem|key)$)/i;

async function stageSafeAndCommit(message) {
  await runGit(["add", "-A"]);

  const { stdout: stagedBefore } = await runGit(["diff", "--cached", "--name-only"]);
  const blocked = stagedBefore
    .split(/\r?\n/)
    .map((f) => f.trim())
    .filter((f) => f && SENSITIVE_GIT_PATH_RE.test(f));

  if (blocked.length) {
    await runGit(["reset", "-q", "HEAD", "--", ...blocked]).catch(() => {});
  }

  const { stdout: staged } = await runGit(["diff", "--cached", "--name-only"]);
  const files = staged.split(/\r?\n/).map((f) => f.trim()).filter(Boolean);
  if (!files.length) return { committed: false, files: [] };

  await ensureGitIdentity();
  await runGit(["commit", "-m", message]);
  return {
    committed: true,
    files,
  };
}

export default {
  cmd: ["git", "gh"],
  category: "owner",
  desc: "Kelola Git & push update ke GitHub langsung dari WhatsApp (Owner)",
  exec: async (m, { args, command }) => {
    if (!m.isOwner) return m.reply(res.owner);

    const sub = (args[0] || "").toLowerCase();
    const rest = args.slice(1).join(" ").trim();

    if (!sub || sub === "help") {
      const hasToken = Boolean(readGithubToken());
      return m.reply(
        res.format(
          m.prefix,
          command,
          [
            "status",
            "diff",
            "log 5",
            "commit feat: tambah fitur baru",
            "push feat: update fitur",
            "pull",
            "discard",
            "settoken github_pat_...",
          ],
          `• Token GitHub: *${hasToken ? "Tersimpan" : "Belum diset"}*\n` +
            "• `commit` & `push` otomatis menjalankan `npm run check` terlebih dahulu sebelum mengirim ke GitHub.",
          "Git & GitHub Manager (Owner Only)"
        )
      );
    }

    try {
      if (sub === "settoken") {
        if (!rest) {
          return m.reply(
            res.format(
              m.prefix,
              `${command} settoken <token>`,
              "github_pat_11ABC...",
              "Gunakan GitHub Fine-grained PAT dengan izin `Contents: Read and write` untuk repo ini."
            )
          );
        }
        saveGithubToken(rest);
        await m.react("✅");
        return m.reply(res.success("Token GitHub disimpan ke `data/config/github_token.txt`."));
      }

      if (sub === "status" || sub === "st") {
        const { stdout } = await runGit(["status", "-sb"]);
        const clean = stdout.trim() || "Working tree bersih.";
        return m.reply(`*GIT STATUS*\n\`\`\`\n${clean.slice(0, 3000)}\n\`\`\``);
      }

      if (sub === "log") {
        const limit = Math.min(15, Math.max(1, Number(args[1]) || 5));
        const { stdout } = await runGit(["log", `-n`, String(limit), "--oneline"]);
        return m.reply(`*GIT LOG (${limit} TERAKHIR)*\n\`\`\`\n${stdout.trim() || "-"}\n\`\`\``);
      }

      if (sub === "diff") {
        const targetFile = args[1] && !args[1].startsWith("-") ? args[1] : null;
        const statRes = await runGit(targetFile ? ["diff", "--stat", "--", targetFile] : ["diff", "--stat"]);
        const fullRes = await runGit(targetFile ? ["diff", "--", targetFile] : ["diff"]);
        const out = [statRes.stdout.trim(), fullRes.stdout.trim()].filter(Boolean).join("\n\n");
        if (!out) return m.reply(res.empty("Tidak ada perubahan unstaged."));
        const truncated = out.length > 3200 ? `${out.slice(0, 3200)}\n... (dipotong)` : out;
        return m.reply(`*GIT DIFF*\n\`\`\`\n${truncated}\n\`\`\``);
      }

      if (sub === "discard" || sub === "reset") {
        const target = args[1] && !args[1].startsWith("-") ? args[1] : null;
        if (target) {
          await runGit(["checkout", "--", target]);
          await m.react("🗑️");
          return m.reply(res.success(`Perubahan pada \`${target}\` dikembalikan ke HEAD.`));
        }
        await runGit(["checkout", "--", "."]);
        await runGit(["clean", "-fd", "--", "plugins", "src", "scripts", ".github"]).catch(() => {});
        await m.react("🗑️");
        return m.reply(res.success("Semua perubahan kode yang belum di-commit dibersihkan (`data/` & `.env` tetap aman)."));
      }

      if (sub === "pull") {
        await m.react("⏳");
        const branch = await getCurrentBranch();
        const { stdout, stderr } = await runGit(["pull", "origin", branch]);
        const output = (stdout || stderr || "").trim();
        if (output.includes("package.json")) {
          await execFileAsync("npm", ["install", "--no-audit", "--no-fund"], { cwd: WORKSPACE_DIR, timeout: 120000 }).catch(() => {});
        }
        await m.react("✅");
        return m.reply(res.success(`Pull \`origin/${branch}\` selesai.\n\`\`\`\n${output.slice(0, 2000)}\n\`\`\``));
      }

      if (sub === "commit") {
        if (!rest) {
          return m.reply(res.format(m.prefix, `${command} commit <pesan>`, "feat: tambah fitur pilih"));
        }
        await m.react("⏳");
        await runCiVerification();
        const commitRes = await stageSafeAndCommit(rest);
        if (!commitRes.committed) {
          await m.react("✅");
          return m.reply(res.empty("Tidak ada perubahan file untuk di-commit."));
        }
        const { stdout: hash } = await runGit(["rev-parse", "--short", "HEAD"]);
        await m.react("✅");
        return m.reply(
          res.success(
            `Commit *${hash.trim()}* berhasil (${commitRes.files.length} file):\n` +
              commitRes.files.map((f) => `• \`${f}\``).join("\n")
          )
        );
      }

      if (sub === "push") {
        await m.react("⏳");
        const branch = await getCurrentBranch();
        const { stdout: st } = await runGit(["status", "--porcelain"]);
        let commitMsgLine = "";

        if (st.trim()) {
          await runCiVerification();
          const msg = rest || `chore(bot): update via WhatsApp (${new Date().toISOString().slice(0, 16)})`;
          const commitRes = await stageSafeAndCommit(msg);
          if (commitRes.committed) {
            const { stdout: hash } = await runGit(["rev-parse", "--short", "HEAD"]);
            commitMsgLine = `> *Commit:* \`${hash.trim()}\` (${commitRes.files.length} file)\n`;
          }
        }

        const remoteUrl = await runGit(["remote", "get-url", "origin"]).then((r) => r.stdout.trim()).catch(() => "");
        const token = readGithubToken();
        const extraConfigs = [];
        if (token && /^https:\/\/github\.com\//i.test(remoteUrl)) {
          const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
          extraConfigs.push(`http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`);
        }

        const pushRes = await runGit(["push", "origin", branch], { extraConfigs, timeout: 60000 });
        const summary = (pushRes.stdout || pushRes.stderr || `Pushed to origin/${branch}`).slice(0, 1500);
        await m.react("✅");
        return m.reply(
          res.success(
            `Push ke \`origin/${branch}\` berhasil!\n` +
              commitMsgLine +
              `\`\`\`\n${summary}\n\`\`\``
          )
        );
      }

      return m.reply(res.warn(`Subcommand \`${sub}\` tidak dikenal. Ketik \`${m.prefix}${command}\` untuk panduan.`));
    } catch (err) {
      await m.react("❌").catch(() => {});
      const rawErr = sanitizeSecrets(err?.stderr || err?.stdout || err?.message || String(err));
      if (/could not read Username|Authentication failed|403|401/i.test(rawErr)) {
        return m.reply(
          res.warn(
            `Autentikasi GitHub gagal. Set PAT (` +
              `Contents: Read & Write` +
              `) lewat:\n• *${m.prefix}${command} settoken <github_pat>*\natau isi \`GITHUB_TOKEN\` di \`.env\`.`
          )
        );
      }
      return m.reply(res.error(rawErr.slice(0, 2000)));
    }
  },
};
