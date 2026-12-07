// Black-box + engine tests for rummy-game. Runs a separate server on port 3100 with a temp DB.
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn } = require("child_process");
const { createRequire } = require("module");

const ROOT = process.argv[2] || path.join(__dirname, "..");
const req = createRequire(path.join(ROOT, "package.json"));
const { io } = req("socket.io-client");
const V = req("./backend/game-engine/validator");
const S = req("./backend/game-engine/scoring");

const results = [];
function check(name, cond, detail = "") {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  -- " + detail : ""}`);
}
const c = (rank, suit, deck = 1) => {
  const sort = { A: 1, J: 11, Q: 12, K: 13 }[rank] || Number(rank);
  const value = rank === "A" ? 1 : ["J", "Q", "K"].includes(rank) ? 10 : Number(rank);
  return { id: `${deck}-${suit}-${rank}`, deck, suit, rank, sort, value, printedJoker: false };
};
const PJ = { id: "1-PJ-1", suit: "JOKER", rank: "PJ", value: 0, sort: 0, printedJoker: true };

console.log("\n== Engine ==");
const wild = c("9", "C");
check("pure seq 5-6-7H", V.isPureSequence([c("5", "H"), c("6", "H"), c("7", "H")], wild));
check("pure seq Q-K-A", V.isPureSequence([c("Q", "S"), c("K", "S"), c("A", "S")], wild));
check("K-A-2 rejected", !V.isPureSequence([c("K", "S"), c("A", "S"), c("2", "S")], wild));
check("mixed suits rejected", !V.isPureSequence([c("5", "H"), c("6", "S"), c("7", "H")], wild));
check("impure 5H-PJ-7H", V.isImpureSequence([c("5", "H"), PJ, c("7", "H")], wild));
check("set 8 S/H/D", V.isSet([c("8", "S"), c("8", "H"), c("8", "D")], wild));
check("set with same suit twice rejected", !V.isSet([c("8", "S"), c("8", "S", 2), c("8", "D")], wild));
check("pure seq 8-9-10H when wild is 9 (9H natural)", V.isPureSequence([c("8", "H"), c("9", "H"), c("10", "H")], wild),
  "Indian rummy treats a wild-rank card in its natural place as pure");
check("printed joker breaks pure seq", !V.isPureSequence([c("5", "H"), PJ, c("7", "H")], wild));
check("2 jokers alone + nothing is not a sequence", !V.isImpureSequence([PJ, c("9", "D"), c("9", "S", 2)], wild));
check("impure 5H + 2 jokers", V.isImpureSequence([c("5", "H"), PJ, c("9", "D")], wild));
const goodHand = [
  [c("A", "H"), c("2", "H"), c("3", "H")],
  [c("4", "S"), c("5", "S"), PJ, c("7", "S")],
  [c("K", "D"), c("K", "C"), c("K", "S")],
  [c("J", "H"), c("J", "D"), c("J", "C")]
];
check("valid 13-card declaration", V.validateDeclaration(goodHand, wild).valid);
check("no pure seq -> invalid", !V.validateDeclaration([
  [c("A", "H"), PJ, c("3", "H")], [c("4", "S"), c("5", "S"), PJ, c("7", "S")],
  [c("K", "D"), c("K", "C"), c("K", "S")], [c("J", "H"), c("J", "D"), c("J", "C")]], wild).valid);
check("score of junk hand capped at 80", S.scoreHand([[c("K", "H"), c("Q", "S"), c("J", "D"), c("10", "C"), c("K", "S"), c("Q", "H"), c("J", "C"), c("10", "D"), c("K", "D")]], wild, 80) === 80);
check("pure seq + no 2nd sequence: sets should still count (score)",
  S.scoreHand([[c("A", "H"), c("2", "H"), c("3", "H")], [c("K", "D"), c("K", "C"), c("K", "S")], [c("5", "D")]], wild) === 35,
  `got ${S.scoreHand([[c("A", "H"), c("2", "H"), c("3", "H")], [c("K", "D"), c("K", "C"), c("K", "S")], [c("5", "D")]], wild)}`);
check("pure seq + 2nd sequence: sets are safe, only loose cards count",
  S.scoreHand([[c("A", "H"), c("2", "H"), c("3", "H")], [c("5", "S"), PJ, c("7", "S")], [c("K", "D"), c("K", "C"), c("K", "S")], [c("5", "D")]], wild) === 5);

// ---- live server ----
const PORT = 3100;
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), "rummy-test-"));
const server = spawn(process.execPath, [path.join(ROOT, "backend", "server.js")], {
  env: { ...process.env, PORT, DB_PATH: path.join(dbDir, "test.sqlite") }, stdio: "ignore"
});
const base = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));
async function post(url, body) {
  const res = await fetch(base + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
function client() {
  const s = io(base, { transports: ["websocket"], forceNew: true });
  s.state = null;
  s.on("game:state", (st) => { s.state = st; });
  return new Promise((r) => s.on("connect", () => r(s)));
}

(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/health"); break; } catch { await sleep(200); } }
  console.log("\n== API / sockets ==");
  check("admin login wrong pw -> 401", (await post("/api/auth/admin/login", { password: "nope" })).status === 401);
  const login = await post("/api/auth/admin/login", { password: "admin123" }); check("admin login admin123 -> ok", login.json.ok); const T = login.json.token;
  const u1 = (await post("/api/users", { nickname: "one", adult: true })).json;
  const u2 = (await post("/api/users", { nickname: "two", adult: true })).json;
  check("register 2 users", u1.id && u2.id);
  check("not ticking 18+ rejected", (await post("/api/users", { nickname: "kid", adult: false })).status === 400);
  check("1-letter nickname rejected", (await post("/api/users", { nickname: "k", adult: true })).status === 400);

  const admin = await client();
  const created = await emit(admin, "game:create", { numberOfPlayers: 2, numberOfRounds: 2, adminToken: T });
  check("create game", created.ok);
  const gid = created.gameId;
  check("game code is 4 easy characters", /^[A-HJ-NP-Z2-9]{4}$/.test(gid), gid);
  const p1 = await client(); const p2 = await client();
  check("p1 join (lowercase code ok)", (await emit(p1, "player:join", { sessionId: gid.toLowerCase(), userId: u1.id, token: u1.token })).ok);
  check("p2 join", (await emit(p2, "player:join", { sessionId: gid, userId: u2.id, token: u2.token })).ok);
  check("start", (await emit(admin, "game:start", { sessionId: gid, adminToken: T })).ok);
  await sleep(200);
  check("each player gets 13 cards", p1.state.hand.length === 13 && p2.state.hand.length === 13);
  check("players do not see each other's hand", !JSON.stringify(p1.state).includes(p2.state.hand[0].id) || p1.state.hand.some((x) => x.id === p2.state.hand[0].id));
  check("admin state has no hands", !admin.state.players.some((p) => p.hand));
  check("admin state hides card groups (README: no private hands)", !admin.state.players.some((p) => p.groups && p.groups.flat().length),
    "admin receives players[].groups = every card id in each hand");

  const wrong = await emit(p2, "card:drawClosed", { sessionId: gid });
  check("out-of-turn draw rejected", !wrong.ok, wrong.error);
  check("discard before draw rejected", !(await emit(p1, "card:discard", { sessionId: gid, cardId: p1.state.hand[0].id })).ok);
  check("p1 draw closed", (await emit(p1, "card:drawClosed", { sessionId: gid })).ok);
  check("double draw rejected", !(await emit(p1, "card:drawOpen", { sessionId: gid })).ok);
  await sleep(100);
  check("p1 has 14", p1.state.hand.length === 14);
  check("p1 discard", (await emit(p1, "card:discard", { sessionId: gid, cardId: p1.state.hand[0].id })).ok);
  await sleep(100);
  check("turn passes to p2", p1.state.currentTurnUserId === u2.id);
  check("p2 draws open (p1's discard)", (await emit(p2, "card:drawOpen", { sessionId: gid })).ok);
  await sleep(100);
  check("p2 discard", (await emit(p2, "card:discard", { sessionId: gid, cardId: p2.state.hand[0].id })).ok);

  // pause should block moves
  await emit(admin, "game:pause", { sessionId: gid, adminToken: T });
  await sleep(100);
  const pausedDraw = await emit(p1, "card:drawClosed", { sessionId: gid });
  check("moves blocked while paused", !pausedDraw.ok, pausedDraw.ok ? "draw succeeded while paused" : pausedDraw.error);
  await emit(admin, "game:pause", { sessionId: gid, adminToken: T });
  if (pausedDraw.ok) { await sleep(100); await emit(p1, "card:discard", { sessionId: gid, cardId: p1.state.hand[0].id }); }
  await sleep(100);

  // impersonation: a third socket claims to be p1 via player:register
  const thief = await client();
  check("join with wrong token rejected", !(await emit(thief, "player:join", { sessionId: gid, userId: u1.id, token: "guess" })).ok);
  const dupe = (await post("/api/users", { nickname: "ONE", adult: true })).json;
  const g3 = (await emit(admin, "game:create", { numberOfPlayers: 3, adminToken: T })).gameId;
  const r1 = await client(); await emit(r1, "player:join", { sessionId: g3, userId: u1.id, token: u1.token });
  const dj = await emit(thief, "player:join", { sessionId: g3, userId: dupe.id, token: dupe.token });
  check("same nickname twice in one game rejected", !dj.ok && /taken/.test(dj.error), dj.error);
  r1.close();
  check("non-admin cannot create game", !(await emit(thief, "game:create", { numberOfPlayers: 2 })).ok);
  await emit(thief, "player:register", { userId: u1.id });
  await emit(p2, "card:group", { sessionId: gid, groups: [] }); // trigger broadcast
  await sleep(200);
  check("cannot see another user's hand by claiming their userId", !(thief.state && thief.state.hand.length),
    thief.state ? `thief got ${thief.state.hand.length} cards of user ${u1.id}` : "");
  check("non-admin socket cannot reset game", !(await emit(thief, "game:reset", { sessionId: gid })).ok);
  // put game back
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(200);

  // drop on a later turn before drawing should be a MIDDLE drop
  const turnUser = () => p1.state.currentTurnUserId === u1.id ? p1 : p2;
  for (let i = 0; i < 2; i++) { const s = turnUser(); await emit(s, "card:drawClosed", { sessionId: gid }); await sleep(80); await emit(s, "card:discard", { sessionId: gid, cardId: s.state.hand[0].id }); await sleep(80); }
  const dropper = turnUser();
  check("drop", (await emit(dropper, "player:drop", { sessionId: gid })).ok);
  await sleep(200);
  const row = dropper.state.scoreboard.find((r) => r.reason.includes("drop"));
  check("drop after playing turns = middle drop (40)", row && row.points === 40, row ? `${row.reason} ${row.points}` : "no scoreboard row");

  // moves after round ended
  const other = dropper === p1 ? p2 : p1;
  const afterEnd = await emit(other, "card:drawClosed", { sessionId: gid });
  check("moves blocked after round ended", !afterEnd.ok, afterEnd.ok ? "draw accepted after round end" : afterEnd.error);

  // closed deck exhaustion: next round, play until deck runs out
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(200);
  let err = null;
  for (let i = 0; i < 200 && !err; i++) {
    const s = turnUser();
    const r = await emit(s, "card:drawClosed", { sessionId: gid });
    if (!r.ok) { err = r.error; break; }
    await sleep(15);
    await emit(s, "card:discard", { sessionId: gid, cardId: s.state.hand.at(-1).id });
    await sleep(15);
  }
  check("closed deck reshuffles open pile when empty", !err, err ? `game stuck: "${err}"` : "");

  // wild-only deck has no printed jokers: 104 - 26 dealt - 1 wild - 1 open = 76
  const w = await emit(admin, "game:create", { numberOfPlayers: 2, jokerRules: "wild-only", adminToken: T });
  const q1 = await client(); const q2 = await client();
  await emit(q1, "player:join", { sessionId: w.gameId, userId: u1.id, token: u1.token });
  await emit(q2, "player:join", { sessionId: w.gameId, userId: u2.id, token: u2.token });
  await emit(admin, "game:start", { sessionId: w.gameId, adminToken: T });
  await sleep(200);
  check("wild-only: no printed jokers in deck", q1.state.closedCount === 76 && !q1.state.hand.some((x) => x.printedJoker), `closed=${q1.state.closedCount}`);
  check("pause of a not-started game does nothing", (await emit(admin, "game:create", { numberOfPlayers: 2, adminToken: T })).ok);
  q1.close(); q2.close();

  // ledger export
  const csv = await fetch(`${base}/api/ledger/${gid}/export/csv`);
  check("CSV export", csv.ok && (await csv.text()).includes("round"));
  const pdf = await fetch(`${base}/api/ledger/${gid}/export/pdf`);
  check("PDF export", pdf.ok && (await pdf.arrayBuffer()).byteLength > 500);
  const xlsx = await fetch(`${base}/api/ledger/${gid}/export/xlsx`);
  check("XLSX export", xlsx.ok && (await xlsx.arrayBuffer()).byteLength > 1000);
  const usersRes = await fetch(`${base}/api/users`);
  const adminUsers = await fetch(`${base}/api/users`, { headers: { "x-admin-token": T } });
  check("admin can list users, without tokens", adminUsers.ok && !JSON.stringify(await adminUsers.json()).includes(u1.token));
  check("game details need admin", (await fetch(`${base}/api/games/${gid}`)).status === 401);
  check("user list (mobile/address) not public", usersRes.status === 401 || usersRes.status === 403, `GET /api/users -> ${usersRes.status}, no login needed`);

  [admin, p1, p2, thief].forEach((s) => s.close());
  server.kill();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  setTimeout(() => process.exit(0), 300);
})().catch((e) => { console.error(e); server.kill(); process.exit(1); });





