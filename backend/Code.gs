// Household Money backend (Google Apps Script, attached to the family's Google Sheet).
// Script Properties (Project Settings → Script Properties):
//   FAMILY_PASSPHRASE   required, 12+ characters. Never put it in this file or on GitHub.
//   ANTHROPIC_API_KEY   optional, turns on the Ask tab.
//   ASK_MODEL           optional, ASK_DAILY_LIMIT optional (default 100 requests a day).

const MAX_FAILURES = 10, LOCKOUT_SECONDS = 15 * 60;
const HEAD = {
  Transactions: ["ID", "Date", "Account", "Payee", "Type", "Amount", "Category", "Status", "Note"],
  Learned: ["Payee", "Category"],
  Settings: ["Key", "Value"]
};
const ASK_MODEL_DEFAULT = "claude-sonnet-5-6";

const props = () => PropertiesService.getScriptProperties();
const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

// ---------- Signing in ----------
function sign(text) {
  let secret = props().getProperty("TOKEN_SECRET");
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props().setProperty("TOKEN_SECRET", secret);
  }
  // The passphrase is part of the key, so changing it signs every device out.
  const key = secret + "|" + props().getProperty("FAMILY_PASSPHRASE");
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, key));
}

function checkPassphrase(given) {
  const expected = props().getProperty("FAMILY_PASSPHRASE") || "";
  if (expected.length < 12) return "passphrase_not_configured";
  const cache = CacheService.getScriptCache();
  const failures = Number(cache.get("failures") || 0);
  // Apps Script can't tell callers apart, so this pause applies to everyone.
  if (failures >= MAX_FAILURES) return "locked";
  if (sign("p" + String(given || "").trim()) === sign("p" + expected.trim())) return "";
  cache.put("failures", String(failures + 1), LOCKOUT_SECONDS);
  return "wrong_passphrase";
}

const makeToken = days => {
  const until = String(Date.now() + days * 864e5);
  return until + "." + sign("t" + until);
};
function validToken(token) {
  const p = String(token || "").split(".");
  return p.length === 2 && Number(p[0]) > Date.now() && (props().getProperty("FAMILY_PASSPHRASE") || "").length >= 12 && sign("t" + p[0]) === p[1];
}
// Run this from the editor to sign out every device.
function signOutEveryone() { props().deleteProperty("TOKEN_SECRET"); }

// ---------- Sheet ----------
function tab(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]);
    s.setFrozenRows(1);
  } else {
    // Sheets made before a column was added get its heading here.
    const last = s.getRange(1, HEAD[name].length);
    if (!last.getValue()) last.setValue(HEAD[name][HEAD[name].length - 1]);
  }
  return s;
}
// Run once from the editor. Creates the tabs.
function setup() { Object.keys(HEAD).forEach(tab); }

// Keep text as text: no dates changed, and nothing from a bank file can run as a formula.
const asText = v => { const t = String(v === null || v === undefined ? "" : v); return /^[=+\-@']/.test(t) ? "'" + t : t; };
const dateText = v => v instanceof Date ? Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), "yyyy-MM-dd") : String(v);

function readRows(name) {
  const s = tab(name), n = s.getLastRow() - 1;
  return n > 0 ? s.getRange(2, 1, n, HEAD[name].length).getValues() : [];
}
function writeRows(s, first, rows, textCols) {
  if (!rows.length) return;
  const need = first + rows.length - 1 - s.getMaxRows();
  if (need > 0) s.insertRowsAfter(s.getMaxRows(), need);
  textCols.forEach(c => s.getRange(first, c, rows.length, 1).setNumberFormat("@"));
  s.getRange(first, 1, rows.length, rows[0].length).setValues(rows);
}
function replaceRows(name, rows, textCols) {
  const s = tab(name), old = s.getLastRow() - 1;
  writeRows(s, 2, rows, textCols);
  if (old > rows.length) s.getRange(2 + rows.length, 1, old - rows.length, HEAD[name].length).clearContent();
}
const TX_TEXT = [1, 2, 3, 4, 5, 7, 8, 9];

function payload() {
  const settings = {};
  readRows("Settings").forEach(r => { try { settings[r[0]] = JSON.parse(r[1]); } catch (e) {} });
  const rules = {};
  readRows("Learned").forEach(r => { if (r[0] && r[1]) rules[String(r[0])] = String(r[1]); });
  return {
    ok: true, v: 2,
    rev: Number(props().getProperty("REV") || 0),
    tx: readRows("Transactions").filter(r => r[0]).map(r => ({ id: String(r[0]), d: dateText(r[1]), ac: String(r[2]), n: String(r[3]), k: String(r[4]), a: Number(r[5]), c: String(r[6]), s: String(r[7]), m: String(r[8]) })),
    rules: rules, cats: settings.cats || null, open: settings.open || {}, plan: settings.plan || null,
    ask: !!props().getProperty("ANTHROPIC_API_KEY")
  };
}

function txRow(t) {
  const a = Number(t.a);
  if (!/^[\w-]{6,40}$/.test(t.id) || !/^\d{4}-\d\d-\d\d$/.test(t.d) || !isFinite(a)) throw new Error("bad_transaction");
  // A full account number never reaches the Sheet, even if a file is laid out oddly.
  const ac = String(t.ac || "").replace(/\d{5,}/g, m => m.slice(-4));
  return [t.id, t.d, asText(ac.slice(0, 80)), asText(String(t.n || "").slice(0, 200)), asText(String(t.k || "").slice(0, 200)), Math.round(a * 100) / 100, asText(String(t.c || "").slice(0, 40)), asText(t.s || ""), asText(String(t.m || "").slice(0, 200))];
}

function save(p) {
  const rev = Number(props().getProperty("REV") || 0);
  // Someone else saved first: send back the latest, and the app combines both.
  if (Number(p.rev) !== rev) return Object.assign(payload(), { ok: false, error: "stale" });
  const add = p.add || [], set = p.set || [], del = p.del || [];
  if (add.length > 10000) throw new Error("too_many_rows");
  const s = tab("Transactions"), fresh = add.map(txRow);
  if (set.length || del.length) {
    const gone = {}, ch = {};
    del.forEach(id => { gone[id] = 1; });
    set.forEach(x => { ch[x.id] = x; });
    const rows = readRows("Transactions").filter(r => r[0] && !gone[r[0]]).map(r => {
      const x = ch[r[0]];
      return [r[0], dateText(r[1]), asText(r[2]), asText(r[3]), asText(r[4]), r[5], asText(x ? String(x.c || "").slice(0, 40) : r[6]), x ? String(x.s || "") : r[7], asText(x && x.m !== undefined ? String(x.m).slice(0, 200) : r[8])];
    });
    replaceRows("Transactions", rows, TX_TEXT);
  }
  if (fresh.length) {
    const have = {};
    readRows("Transactions").forEach(r => { have[r[0]] = 1; });
    writeRows(s, s.getLastRow() + 1, fresh.filter(r => !have[r[0]]), TX_TEXT);
  }
  if (p.rules) replaceRows("Learned", Object.keys(p.rules).map(k => [asText(k), asText(p.rules[k])]), [1, 2]);
  if (p.settings) replaceRows("Settings", ["cats", "open", "plan"].map(k => [k, JSON.stringify(p.settings[k])]), [1, 2]);
  props().setProperty("REV", String(rev + 1));
  return { ok: true, rev: rev + 1 };
}

// ---------- Ask ----------
// Passes one step of a question to Claude. The app looks up the figures itself and sends only those.
function ask(p) {
  const key = props().getProperty("ANTHROPIC_API_KEY");
  if (!key) return { error: "ask_not_configured" };
  const body = { model: props().getProperty("ASK_MODEL") || ASK_MODEL_DEFAULT, max_tokens: 4000, system: String(p.system || ""), messages: p.messages, tools: p.tools };
  const text = JSON.stringify(body);
  if (!Array.isArray(p.messages) || text.length > 300000) return { error: "ask_too_long" };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const day = new Date().toISOString().slice(0, 10), used = (props().getProperty("ASK_USED") || "").split("|");
    const n = used[0] === day ? Number(used[1]) : 0;
    if (n >= Number(props().getProperty("ASK_DAILY_LIMIT") || 100)) return { error: "ask_limit" };
    props().setProperty("ASK_USED", day + "|" + (n + 1));
  } finally { lock.releaseLock(); }
  const res = UrlFetchApp.fetch("https://api.anthropic.com/v1/messages", {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, payload: text
  });
  const code = res.getResponseCode();
  let j = {};
  try { j = JSON.parse(res.getContentText()); } catch (e) {}
  if (code !== 200) { console.error("Ask failed", code, j.error && j.error.message); return { error: code === 429 ? "ask_limit" : "ask_failed" }; }
  return { ok: true, content: j.content, stop: j.stop_reason };
}

// ---------- Requests ----------
function doGet() { return out({ error: "use_post" }); }

function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents); } catch (err) { return out({ error: "bad_request" }); }
  try {
    if (p.action === "login") {
      const problem = checkPassphrase(p.passphrase);
      return out(problem ? { error: problem } : Object.assign(payload(), { token: makeToken(p.stay ? 30 : 0.5) }));
    }
    if (!validToken(p.token)) return out({ error: "signed_out" });
    if (p.action === "ask") return out(ask(p));
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (p.action === "fetch") return out(payload());
      if (p.action === "save") return out(save(p));
      return out({ error: "bad_request" });
    } finally {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return out({ error: "server_error" });
  }
}
