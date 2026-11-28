import { readFileSync } from "node:fs";

function idsOf(file) {
  const html = readFileSync(file, "utf8");
  return [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
}

for (const file of ["src/options/options.html", "src/popup/popup.html"]) {
  const ids = idsOf(file);
  const dup = ids.filter((id, index) => ids.indexOf(id) !== index);
  console.log(`${file}: ${ids.length} ids, ${dup.length ? `DUPLICATES ${dup}` : "no duplicates"}`);
}

const js = readFileSync("src/options/options.js", "utf8");
const htmlIds = new Set(idsOf("src/options/options.html"));
const used = [...js.matchAll(/\$\("([A-Za-z0-9_]+)"\)/g)].map((m) => m[1]);
const missing = [...new Set(used)].filter((id) => !htmlIds.has(id));
console.log(`options.js references missing in html: ${missing.length ? missing.join(", ") : "none"}`);

const popupJs = readFileSync("src/popup/popup.js", "utf8");
const popupIds = new Set(idsOf("src/popup/popup.html"));
const popupUsed = [...popupJs.matchAll(/\$\("([A-Za-z0-9_]+)"\)/g)].map((m) => m[1]);
const popupMissing = [...new Set(popupUsed)].filter((id) => !popupIds.has(id));
console.log(`popup.js references missing in html: ${popupMissing.length ? popupMissing.join(", ") : "none"}`);
