import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { suppressNoisyLogs } from "../src/utils.js";

suppressNoisyLogs();

function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// 1. Syntax check across main, src, plugins, and scripts
const syntaxTargets = [
  ...(fs.existsSync("main.js") ? ["main.js"] : []),
  ...walkJs("src"),
  ...walkJs("plugins"),
  ...walkJs("scripts"),
];

for (const file of syntaxTargets) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}
console.log(`[CI] Syntax OK (${syntaxTargets.length} files)`);

// 2. Import and export integrity check for all plugins (detect broken imports & duplicate aliases)
const pluginFiles = walkJs("plugins");
const aliases = new Map();
const duplicates = [];

for (const file of pluginFiles) {
  const mod = await import(pathToFileURL(path.resolve(file)).href);
  const entries = Array.isArray(mod.default) ? mod.default : mod.default ? [mod.default] : [];
  assert.ok(entries.length > 0, `Plugin ${file} has no default export`);

  for (const plugin of entries) {
    assert.equal(typeof plugin, "object", `Invalid plugin object in ${file}`);
    const hasHook = Boolean(plugin.exec || plugin.before || plugin.after || plugin.attach);
    assert.ok(hasHook, `Plugin in ${file} must define exec, before, after, or attach`);

    const cmds = Array.isArray(plugin.cmd) ? plugin.cmd : plugin.cmd ? [plugin.cmd] : [];
    for (const cmd of cmds) {
      const key = String(cmd).toLowerCase();
      if (aliases.has(key)) {
        duplicates.push(`${key} (${aliases.get(key)} vs ${file})`);
      } else {
        aliases.set(key, file);
      }
    }
  }
}

assert.equal(duplicates.length, 0, `Duplicate command aliases found:\n- ${duplicates.join("\n- ")}`);
console.log(`[CI] Plugins OK (${pluginFiles.length} files, ${aliases.size} unique commands)`);

// 3. Core utilities & SQLite schema smoke check
const { formatToWhatsApp, isCommandMessage } = await import(pathToFileURL(path.resolve("src/utils.js")).href);
assert.equal(
  formatToWhatsApp("**Bold** __italic__ ~~strike~~\n# Heading"),
  "*Bold* _italic_ ~strike~\n*Heading*"
);
assert.equal(isCommandMessage({ prefix: ["."], aliases: new Set(["ping"]) }, ".ping"), true);
assert.equal(isCommandMessage({ prefix: ["."], aliases: new Set(["ping"]) }, "halo bro"), false);

await import(pathToFileURL(path.resolve("src/database.js")).href);
console.log("[CI] Core utilities & database schema OK");

process.exit(0);
