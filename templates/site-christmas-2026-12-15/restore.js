// Restore the saved Christmas / green site template into public/.
// Usage (from repo root): node templates/site-christmas-2026-12-15/restore.js
const fs = require("node:fs");
const path = require("node:path");

const here = __dirname;
const pub = path.resolve(here, "..", "..", "public");

for (const name of ["index.html", "christmas.css", "christmas.js"]) {
  fs.copyFileSync(path.join(here, name), path.join(pub, name));
  console.log("restored public/" + name);
}
console.log("Done. The old template is live again.");
