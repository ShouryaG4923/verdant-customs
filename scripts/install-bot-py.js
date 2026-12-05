"use strict";

/*
 * Installs the Python bot's dependencies during `npm install`.
 *
 * Render's native runtimes include python3 + pip, but the install must never
 * fail the build: a broken pip run should not take the website offline. If it
 * fails we log it and exit 0 — the bot simply will not start.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const requirements = path.join(__dirname, "..", "bot-py", "requirements.txt");

if (!fs.existsSync(requirements)) {
  console.log("[bot-py] no requirements.txt — skipping Python install");
  process.exit(0);
}

const attempts = [
  ["python3", ["-m", "pip", "install", "--break-system-packages", "--quiet", "-r", requirements]],
  ["python3", ["-m", "pip", "install", "--user", "--quiet", "-r", requirements]],
  ["pip3", ["install", "--quiet", "-r", requirements]],
  ["python", ["-m", "pip", "install", "--quiet", "-r", requirements]],
];

for (const [command, args] of attempts) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) {
    console.log(`[bot-py] ${command} not available: ${result.error.code}`);
    continue;
  }
  if (result.status === 0) {
    console.log("[bot-py] Python dependencies installed");
    process.exit(0);
  }
  console.log(`[bot-py] ${command} exited ${result.status}`);
}

console.log("[bot-py] WARNING: Python dependencies were not installed; the Discord bot will not start.");
process.exit(0);
