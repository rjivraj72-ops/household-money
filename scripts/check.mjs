// Run with: node scripts/check.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import vm from "node:vm";
const problems = [], html = readFileSync("index.html", "utf8"), gs = readFileSync("backend/Code.gs", "utf8");
const parse = (name, code) => { try { new vm.Script(code); } catch (e) { problems.push(`${name}: ${e.message}`); } };
[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => parse(`index.html script ${i + 1}`, m[1]));
parse("backend/Code.gs", gs);
const api = html.match(/const API="(.*?)";/);
if (!api) problems.push("index.html: the API line is missing");
else if (api[1] && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(api[1])) problems.push("index.html: API should be the Apps Script address ending in /exec");
for (const f of JSON.parse(readFileSync("manifest.json", "utf8")).icons) if (!existsSync(f.src)) problems.push(`missing ${f.src}`);
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => [".git", "node_modules"].includes(e.name) ? [] : e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]);
for (const f of walk(".")) {
  if (/\.(csv|qfx|qbo|ofx|qif|xlsx?)$/i.test(f)) problems.push(`${f}: bank files must not be in this repo`);
  if (/\.(html|gs|m?js|json|md|yml)$/.test(f) && /sk-ant-[\w-]{10,}/.test(readFileSync(f, "utf8"))) problems.push(`${f}: contains an API key`);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log("All checks passed");
