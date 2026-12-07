// Player delete: no history -> deleted; with history -> kept for ledger, logged out, hidden. Errors are JSON without stacks.
const path = require("path");
const os = require("os");
const fs = require("fs");
const { createRequire } = require("module");

const ROOT = process.argv[2] || path.join(__dirname, "..");
process.env.PORT = "3103";
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rummy-del-")), "t.sqlite");
const req = createRequire(path.join(ROOT, "package.json"));
req("./backend/server.js");
const db = req("./backend/database/db.js");
const { io } = req("socket.io-client");

let fails = 0;
const check = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  -- " + detail : ""}`); };
const base = "http://localhost:3103";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));
const http = async (method, url, body, token) => {
  const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...(token ? { "x-admin-token": token } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, text: await r.text() };
};
const client = () => new Promise((r) => { const s = io(base, { transports: ["websocket"], forceNew: true }); s.on("connect", () => r(s)); });

(async () => {
  await sleep(300);
  const T = JSON.parse((await http("POST", "/api/auth/admin/login", { password: "admin123" })).text).token;
  const fresh = JSON.parse((await http("POST", "/api/users", { nickname: "fresh", adult: true })).text);
  const played = JSON.parse((await http("POST", "/api/users", { nickname: "played", adult: true })).text);

  const s = await client();
  const g = await emit(s, "game:create", { numberOfPlayers: 2, adminToken: T });
  check("played joins a game", (await emit(s, "player:join", { sessionId: g.gameId, userId: played.id, token: played.token })).ok);

  check("delete without admin refused", (await http("DELETE", `/api/users/${fresh.id}`)).status === 401);
  const d1 = await http("DELETE", `/api/users/${fresh.id}`, null, T);
  check("player with no history deleted", d1.status === 200 && !db.prepare("SELECT 1 FROM users WHERE id = ?").get(fresh.id), d1.text);

  const d2 = await http("DELETE", `/api/users/${played.id}`, null, T);
  check("player with history: 200, not a server error", d2.status === 200 && /history/.test(d2.text), `${d2.status} ${d2.text.slice(0, 80)}`);
  const row = db.prepare("SELECT nickname, token, removed_at FROM users WHERE id = ?").get(played.id);
  check("kept for ledger, logged out, marked removed", row && row.nickname === "played" && row.token === null && row.removed_at);
  const list = JSON.parse((await http("GET", "/api/users", null, T)).text);
  check("removed player hidden from list", !list.some((u) => u.id === played.id));
  const s2 = await client();
  const rj = await emit(s2, "player:join", { sessionId: g.gameId, userId: played.id, token: played.token });
  check("removed player cannot log in", !rj.ok && /expired/.test(rj.error), rj.error);
  const rjNull = await emit(s2, "player:join", { sessionId: g.gameId, userId: played.id, token: null });
  check("null token cannot log in either", !rjNull.ok);
  check("second delete -> 404", (await http("DELETE", `/api/users/${played.id}`, null, T)).status === 404);

  const badRaw = await fetch(base + "/api/users", { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
  const badText = await badRaw.text();
  check("broken request: 400, no stack trace sent", badRaw.status === 400 && !/node_modules|at Layer|SqliteError|SyntaxError/.test(badText), `${badRaw.status} ${badText.slice(0, 120)}`);

  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
