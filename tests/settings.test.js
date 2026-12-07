// Tests for "no drops" and "closed wild joker" game settings. Runs the server in-process to set up hands.
const path = require("path");
const os = require("os");
const fs = require("fs");
const { createRequire } = require("module");

const ROOT = process.argv[2] || path.join(__dirname, "..");
process.env.PORT = "3102";
process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rummy-set-")), "t.sqlite");
const req = createRequire(path.join(ROOT, "package.json"));
req("./backend/server.js");
const { games } = req("./backend/sockets/gameSocket.js");
const { io } = req("socket.io-client");

let fails = 0;
const check = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  -- " + detail : ""}`); };
const base = "http://localhost:3102";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const emit = (s, ev, p) => new Promise((r) => s.emit(ev, p, r));
const post = async (url, body) => (await fetch(base + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const client = () => new Promise((r) => { const s = io(base, { transports: ["websocket"], forceNew: true }); s.on("game:state", (st) => { s.state = st; }); s.on("connect", () => r(s)); });
const c = (rank, suit, deck = 1) => {
  const sort = { A: 1, J: 11, Q: 12, K: 13 }[rank] || Number(rank);
  return { id: `${deck}-${suit}-${rank}`, deck, suit, rank, sort, value: rank === "A" ? 1 : sort > 10 ? 10 : sort, printedJoker: false };
};
const ids = (groups) => groups.map((g) => g.map((x) => x.id));

async function newGame(T, admin, settings, u1, u2) {
  const p1 = await client(); const p2 = await client();
  const gid = (await emit(admin, "game:create", { numberOfPlayers: 2, numberOfRounds: 3, adminToken: T, ...settings })).gameId;
  await emit(p1, "player:join", { sessionId: gid, userId: u1.id, token: u1.token });
  await emit(p2, "player:join", { sessionId: gid, userId: u2.id, token: u2.token });
  await emit(admin, "game:start", { sessionId: gid, adminToken: T });
  await sleep(150);
  return { gid, p1, p2, game: games.get(gid) };
}

(async () => {
  await sleep(300);
  const T = (await post("/api/auth/admin/login", { password: "admin123" })).token;
  const u1 = await post("/api/users", { nickname: "one", adult: true });
  const u2 = await post("/api/users", { nickname: "two", adult: true });
  const admin = await client();

  // No drops
  const nd = await newGame(T, admin, { allowDrops: false }, u1, u2);
  const first = nd.game.players[nd.game.currentTurnIndex].userId === u1.id ? nd.p1 : nd.p2;
  const d = await emit(first, "player:drop", { sessionId: nd.gid });
  check("drop refused when drops are off", !d.ok && /not allowed/.test(d.error), d.error);
  check("table gets allowDrops=false", first.state.settings.allowDrops === false);
  const yd = await newGame(T, admin, {}, u1, u2);
  const f2 = yd.game.players[yd.game.currentTurnIndex].userId === u1.id ? yd.p1 : yd.p2;
  check("drop still works by default", (await emit(f2, "player:drop", { sessionId: yd.gid })).ok);

  // Closed joker
  const cj = await newGame(T, admin, { wildJokerVisibility: "closed" }, u1, u2);
  check("closed: player does not see the wild joker", cj.p1.state.wildJoker === null && cj.p1.state.wildJokerHidden === true);
  const op = await newGame(T, admin, {}, u1, u2);
  check("open (default): player sees the wild joker", op.p1.state.wildJoker && !op.p1.state.wildJokerHidden);

  const g1 = cj.game.players.find((p) => p.userId === u1.id);
  cj.game.wildJoker = c("9", "C", 2);
  const impure = [c("5", "H"), c("9", "D"), c("7", "H")]; // only a sequence if 9 is a joker
  const rest = [c("2", "S"), c("4", "S"), c("6", "S"), c("8", "S"), c("10", "D"), c("Q", "D"), c("K", "C"), c("J", "C"), c("3", "D"), c("A", "H")];
  g1.hand = [...impure, ...rest];
  const before = await emit(cj.p1, "declaration:validate", { sessionId: cj.gid, groups: ids([impure, rest]) });
  check("closed: wild card is not a joker before a pure sequence", before.ok && !before.result.groupResults[0].valid, JSON.stringify(before.result?.groupResults?.[0]));

  const pure = [c("A", "H"), c("2", "H"), c("3", "H")];
  g1.hand = [...impure, ...pure, ...rest.slice(0, 7)];
  check("group save ok", (await emit(cj.p1, "card:group", { sessionId: cj.gid, groups: ids([impure, pure, rest.slice(0, 7)]) })).ok);
  await sleep(150);
  check("closed: pure sequence reveals the joker to that player", cj.p1.state.wildJoker?.rank === "9" && !cj.p1.state.wildJokerHidden);
  check("closed: other player still cannot see it", cj.p2.state.wildJoker === null && cj.p2.state.wildJokerHidden);
  const after = await emit(cj.p1, "declaration:validate", { sessionId: cj.gid, groups: ids([impure, pure, rest.slice(0, 7)]) });
  check("closed: wild card works as joker after reveal", after.ok && after.result.groupResults[0].impureSequence, JSON.stringify(after.result?.groupResults?.[0]));

  check("others see who has the joker", cj.p2.state.players.find((p) => p.userId === u1.id).sawJoker === true && cj.p2.state.players.find((p) => p.userId === u2.id).sawJoker === false);

  check("joker-seen marker index sent", cj.p2.state.players.find((p) => p.userId === u1.id).sawJokerAt === 0 && cj.p2.state.players.find((p) => p.userId === u2.id).sawJokerAt === null);

  // Discard history visible to all
  const opCur = op.game.players[op.game.currentTurnIndex];
  const [me, other] = opCur.userId === u1.id ? [op.p1, op.p2] : [op.p2, op.p1];
  await emit(me, "card:drawClosed", { sessionId: op.gid });
  const dc = opCur.hand[0];
  check("discard ok", (await emit(me, "card:discard", { sessionId: op.gid, cardId: dc.id })).ok);
  await sleep(150);
  const seen = other.state.players.find((p) => p.userId === opCur.userId).discards;
  check("other player sees the discard history", seen.length === 1 && seen[0].id === dc.id, JSON.stringify(seen));

  // End the round: everyone sees the joker.
  const cur = cj.game.players[cj.game.currentTurnIndex];
  const cs = cur.userId === u1.id ? cj.p1 : cj.p2;
  await emit(cs, "card:drawClosed", { sessionId: cj.gid });
  await emit(cs, "player:declare", { sessionId: cj.gid, groups: [], finishCardId: cur.hand[0].id });
  await sleep(150);
  check("closed: joker shown to all after the round", cj.p2.state.wildJoker?.rank === "9" && !cj.p2.state.wildJokerHidden);

  // Rounds, history, rematch
  const bad = await emit(admin, "game:create", { numberOfPlayers: 2, numberOfRounds: 0, adminToken: T });
  check("0 rounds refused", !bad.ok && /Rounds/.test(bad.error), bad.error);
  const rg = await newGame(T, admin, { numberOfRounds: 2 }, u1, u2);
  const wrongDeclare = async () => {
    const cur = rg.game.players[rg.game.currentTurnIndex];
    const s = cur.userId === u1.id ? rg.p1 : rg.p2;
    await emit(s, "card:drawClosed", { sessionId: rg.gid });
    await emit(s, "player:declare", { sessionId: rg.gid, groups: [cur.hand.map((x) => x.id)], finishCardId: cur.hand[0].id });
    await sleep(150);
    return cur.userId;
  };
  const loser1 = await wrongDeclare();
  check("after round 1: round-ended, history 1", rg.p1.state.status === "round-ended" && rg.p1.state.history.length === 1);
  await emit(admin, "game:start", { sessionId: rg.gid, adminToken: T });
  await sleep(150);
  await wrongDeclare();
  const st = rg.p1.state;
  check("after round 2: ended, history 2", st.status === "ended" && st.history.length === 2, st.status);
  check("history has each player's points", st.history[0].points[loser1] === 80, JSON.stringify(st.history));
  const ledger = await (await fetch(`${base}/api/ledger/${rg.gid}`)).json();
  check("ledger has session status and rounds", ledger.session?.status === "ended" && ledger.session.numberOfRounds === 2 && ledger.scores.length === 4);
  check("ledger game:end entry names winner", ledger.entries.some((e) => e.entry_type === "game:end" && /wins|Tie/.test(e.message)), JSON.stringify(ledger.entries.at(-1)));

  const moved = new Promise((r) => rg.p2.once("game:moved", r));
  const rm = await emit(admin, "game:rematch", { sessionId: rg.gid, numberOfRounds: 3, adminToken: T });
  check("rematch ok", rm.ok && rm.gameId !== rg.gid, rm.error);
  check("players told to move", (await moved).sessionId === rm.gameId);
  const ng = games.get(rm.gameId);
  check("new game: same players, 0 pts, 3 rounds, created", ng.players.length === 2 && ng.players.every((p) => p.cumulativeScore === 0) && ng.settings.numberOfRounds === 3 && ng.status === "created");
  check("rematch needs admin", !(await emit(rg.p1, "game:rematch", { sessionId: rg.gid })).ok);
  const rj = await emit(rg.p1, "player:join", { sessionId: rm.gameId, userId: u1.id, token: u1.token });
  check("player rejoins new game", rj.ok, rj.error);

  // Host stops a 3-round game after round 1: totals and winner still settled
  const sg = await newGame(T, admin, { numberOfRounds: 3 }, u1, u2);
  {
    const cur = sg.game.players[sg.game.currentTurnIndex];
    const s = cur.userId === u1.id ? sg.p1 : sg.p2;
    await emit(s, "card:drawClosed", { sessionId: sg.gid });
    await emit(s, "player:declare", { sessionId: sg.gid, groups: [cur.hand.map((x) => x.id)], finishCardId: cur.hand[0].id }); // wrong declare: 80 for cur
    await sleep(150);
    check("round has a time", typeof sg.p1.state.history[0]?.at === "string");
    await emit(admin, "game:end", { sessionId: sg.gid, adminToken: T });
    await sleep(150);
    check("stopped game is ended", sg.p1.state.status === "ended");
    const lg = await (await fetch(`${base}/api/ledger/${sg.gid}`)).json();
    const other = sg.game.players.find((p) => p.userId !== cur.userId);
    check("stopped game: winner recorded from finished rounds", lg.entries.some((e) => e.entry_type === "game:end" && e.message.startsWith(`${other.nickname} wins`)), JSON.stringify(lg.entries.map((e) => e.message)));
    check("ledger has game date/time", Boolean(lg.session.createdAt && lg.session.endedAt));
    const ag = await newGame(T, admin, {}, u1, u2);
    await emit(admin, "game:end", { sessionId: ag.gid, adminToken: T });
    const lg2 = await (await fetch(`${base}/api/ledger/${ag.gid}`)).json();
    check("stopped before any round: no winner claimed", !lg2.entries.some((e) => /wins|Tie/.test(e.message)) && lg2.session.status === "ended");
  }

  // Hurry-up time (display only)
  const tooLong = await emit(admin, "game:create", { numberOfPlayers: 2, hurryAfterSeconds: 121, adminToken: T });
  check("hurry time over 120 s refused", !tooLong.ok && /120/.test(tooLong.error), tooLong.error);
  const tg = await newGame(T, admin, {}, u1, u2);
  check("hurryAfterSeconds defaults to 60", tg.p1.state.settings.hurryAfterSeconds === 60);
  const firstId = tg.game.players[tg.game.currentTurnIndex].userId;
  await sleep(1100);
  await emit(admin, "game:pause", { sessionId: tg.gid, adminToken: T });
  const e1 = tg.p1.state.turnElapsedMs;
  check("turn clock counts up from 0", e1 >= 1000 && e1 < 3000, String(e1));
  await sleep(600);
  await emit(admin, "game:pause", { sessionId: tg.gid, adminToken: T });
  check("clock stops while paused", tg.p1.state.turnElapsedMs - e1 < 300, `${e1} -> ${tg.p1.state.turnElapsedMs}`);
  check("no hard stop: same player still to move", tg.game.players[tg.game.currentTurnIndex].userId === firstId);
  await emit(admin, "game:end", { sessionId: tg.gid, adminToken: T });

  // Audit fixes 1-4
  {
    const bg = await newGame(T, admin, { numberOfPlayers: 3, numberOfRounds: 2 }, u1, u2);
    const raw = await client();
    raw.emit("card:drawClosed"); raw.emit("card:discard", null); raw.emit("card:group", { sessionId: bg.gid }, 5);
    await sleep(200);
    check("malformed messages do not kill the server", (await (await fetch(`${base}/api/health`)).json()).ok === true);
    const again = await emit(admin, "game:start", { sessionId: bg.gid, adminToken: T });
    check("start refused while a round is in play", !again.ok && /in play/.test(again.error), again.error);
    const u3 = await post("/api/users", { nickname: "three", adult: true });
    const p3 = await client();
    const late = await emit(p3, "player:join", { sessionId: bg.gid, userId: u3.id, token: u3.token });
    check("newcomer refused mid-round", !late.ok && /Round in progress/.test(late.error), late.error);
    const cur = bg.game.players[bg.game.currentTurnIndex];
    const s = cur.userId === u1.id ? bg.p1 : bg.p2;
    await emit(s, "card:drawClosed", { sessionId: bg.gid });
    await emit(s, "player:declare", { sessionId: bg.gid, groups: [cur.hand.map((x) => x.id)], finishCardId: cur.hand[0].id });
    await sleep(150);
    check("newcomer can join between rounds", (await emit(p3, "player:join", { sessionId: bg.gid, userId: u3.id, token: u3.token })).ok);
    await emit(admin, "game:reset", { sessionId: bg.gid, adminToken: T });
    const lr = await (await fetch(`${base}/api/ledger/${bg.gid}`)).json();
    check("reset: old rounds leave the ledger", lr.scores.length === 0 && !lr.session.endedAt, JSON.stringify(lr.scores));
    await emit(admin, "game:start", { sessionId: bg.gid, adminToken: T });
    await emit(admin, "game:end", { sessionId: bg.gid, adminToken: T });
    const over = await emit(admin, "game:start", { sessionId: bg.gid, adminToken: T });
    check("start refused after the game is over", !over.ok && /over/.test(over.error), over.error);
  }

  // Too many players for the cards: deal refused, game not left "playing"
  {
    const gid = (await emit(admin, "game:create", { numberOfPlayers: 4, numberOfDecks: 1, jokerRules: "wild-only", adminToken: T })).gameId;
    for (const n of ["fa", "fb", "fc", "fd"]) {
      const u = await post("/api/users", { nickname: n, adult: true });
      await emit(await client(), "player:join", { sessionId: gid, userId: u.id, token: u.token });
    }
    const st = await emit(admin, "game:start", { sessionId: gid, adminToken: T });
    const g = games.get(gid);
    check("too few cards: deal refused, game unchanged", !st.ok && /Not enough cards/.test(st.error) && g.status === "created" && g.roundNumber === 0, `${st.error} ${g.status} ${g.roundNumber}`);
  }

  console.log(fails ? `${fails} FAILED` : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
