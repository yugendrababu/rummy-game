// Declare-flow test: runs the real server in this process so hands can be set up exactly.
const path = require("path");
const os = require("os");
const fs = require("fs");
const { createRequire } = require("module");

const ROOT = process.argv[2] || path.join(__dirname, "..");
process.env.PORT = "3101";
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rummy-decl-")), "t.sqlite");
const req = createRequire(path.join(ROOT, "package.json"));
req("./backend/server.js");
const { games } = req("./backend/sockets/gameSocket.js");
const { io } = req("socket.io-client");

let fails = 0;
const check = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  -- " + detail : ""}`); };
const base = "http://localhost:3101";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));
const post = async (url, body) => (await fetch(base + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const client = () => new Promise((r) => { const s = io(base, { transports: ["websocket"], forceNew: true }); s.on("game:state", (st) => { s.state = st; }); s.on("connect", () => r(s)); });
const c = (rank, suit, deck = 1) => {
  const sort = { A: 1, J: 11, Q: 12, K: 13 }[rank] || Number(rank);
  return { id: `${deck}-${suit}-${rank}`, deck, suit, rank, sort, value: rank === "A" ? 1 : sort > 10 ? 10 : sort, printedJoker: false };
};
const PJ = { id: "1-PJ-1", deck: 1, suit: "JOKER", rank: "PJ", value: 0, sort: 0, printedJoker: true };
const ids = (groups) => groups.map((g) => g.map((x) => x.id));

(async () => {
  await sleep(300);
  const T = (await post("/api/auth/admin/login", { password: "admin123" })).token;
  const u1 = await post("/api/users", { nickname: "winner", adult: true });
  const u2 = await post("/api/users", { nickname: "other", adult: true });
  const admin = await client(); const p1 = await client(); const p2 = await client();
  const gid = (await emit(admin, "game:create", { numberOfPlayers: 2, numberOfRounds: 3, adminToken: T })).gameId;
  await emit(p1, "player:join", { sessionId: gid, userId: u1.id, token: u1.token });
  await emit(p2, "player:join", { sessionId: gid, userId: u2.id, token: u2.token });
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(150);
  const game = games.get(gid);
  const [g1, g2] = game.players;

  const early = await emit(p1, "player:declare", { sessionId: gid, groups: [], finishCardId: g1.hand[0].id });
  check("declare before drawing is refused", !early.ok && /Draw a card first/.test(early.error), early.error);

  // Rig hands: p1 holds a winning 13 plus a spare; p2 holds one pure sequence and 10 loose cards (73 points).
  game.wildJoker = c("9", "C", 2);
  const win = [[c("A", "H"), c("2", "H"), c("3", "H")], [c("4", "S"), c("5", "S"), PJ, c("7", "S")], [c("K", "D"), c("K", "C"), c("K", "S")], [c("J", "H"), c("J", "D"), c("J", "C")]];
  const spare = c("5", "D");
  await emit(p1, "card:drawClosed", { sessionId: gid });
  g1.hand = [...win.flat(), spare];
  const pure = [c("2", "C", 2), c("3", "C", 2), c("4", "C", 2)];
  const loose = [c("K", "H", 2), c("Q", "D", 2), c("J", "S", 2), c("10", "C", 2), c("8", "D", 2), c("7", "H", 2), c("6", "S", 2), c("5", "H", 2), c("4", "D", 2), c("3", "S", 2)];
  g2.hand = [...pure, ...loose];
  check("p2 can save groups", (await emit(p2, "card:group", { sessionId: gid, groups: ids([pure, loose]) })).ok);

  const noFinish = await emit(p1, "player:declare", { sessionId: gid, groups: ids(win) });
  check("declare without a finish card is refused", !noFinish.ok, noFinish.error);
  const preview = await emit(p1, "declaration:validate", { sessionId: gid, groups: ids([...win, [spare]]), finishCardId: spare.id });
  check("check with finish card says valid", preview.ok && preview.result.valid, JSON.stringify(preview.result?.reason));
  const roundEnd = new Promise((r) => p2.once("round:end", r));
  const res = await emit(p1, "player:declare", { sessionId: gid, groups: ids([...win, [spare]]), finishCardId: spare.id });
  check("valid declaration accepted", res.ok && res.result.valid, res.error || res.result?.reason);
  const board = await roundEnd;
  const row = (uid) => board.find((r) => r.userId === uid);
  check("winner scores 0", row(u1.id)?.points === 0 && row(u1.id)?.reason === "Winner");
  check("other player scored from their saved groups (73)", row(u2.id)?.points === 73, JSON.stringify(row(u2.id)));
  check("finish card ends on open pile", game.openPile.at(-1).id === spare.id);

  // Round 2: an unarranged hand is (almost surely) a wrong declaration.
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(150);
  const first = game.players[game.currentTurnIndex];
  const s = first.userId === u1.id ? p1 : p2;
  await emit(s, "card:drawClosed", { sessionId: gid });
  const end2 = new Promise((r) => p1.once("round:end", r));
  const bad = await emit(s, "player:declare", { sessionId: gid, groups: [first.hand.map((x) => x.id)], finishCardId: first.hand[0].id });
  const board2 = await end2;
  const me = board2.find((r) => r.userId === first.userId);
  const them = board2.find((r) => r.userId !== first.userId);
  check("wrong declaration costs 80", !bad.result.valid && me.points === 80 && me.reason === "Wrong declaration", JSON.stringify(me));
  check("others get 0 after a wrong declaration", them.points === 0 && them.reason === "No penalty", JSON.stringify(them));

  // Discarding keeps the rest of a player's arrangement.
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(150);
  const cur = game.players[game.currentTurnIndex];
  const cs = cur.userId === u1.id ? p1 : p2;
  const half = [cur.hand.slice(0, 6).map((x) => x.id), cur.hand.slice(6).map((x) => x.id)];
  await emit(cs, "card:group", { sessionId: gid, groups: half });
  await emit(cs, "card:drawClosed", { sessionId: gid });
  await emit(cs, "card:discard", { sessionId: gid, cardId: half[0][0] });
  check("discard keeps the other groups", cur.groups.length === 2 && cur.groups[1].join() === half[1].join() && !cur.groups[0].includes(half[0][0]));

  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
