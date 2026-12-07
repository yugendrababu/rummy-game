const crypto = require("crypto");
const db = require("../database/db");
const { createDeck } = require("../game-engine/deck");
const { shuffle } = require("../game-engine/shuffle");
const { dealCards } = require("../game-engine/deal");
const { selectWildJoker } = require("../game-engine/joker");
const { validateDeclaration, isPureSequence } = require("../game-engine/validator");
const { scoreHand, dropPenalty } = require("../game-engine/scoring");
const { nextActiveIndex, activePlayers } = require("../game-engine/turnManager");
const { isAdminToken, verifyPlayer } = require("../auth");

function requireAdmin(payload) {
  if (!isAdminToken(payload?.adminToken)) throw new Error("Admin login required");
}

// Short game codes players can type; no 0/O or 1/I/L to misread.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newGameCode() {
  for (;;) {
    const code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join("");
    if (!games.has(code) && !db.prepare("SELECT 1 FROM game_sessions WHERE id = ?").get(code)) return code;
  }
}

const games = new Map();

const defaultRules = {
  numberOfPlayers: 2,
  numberOfRounds: 1,
  pointsSystem: "points",
  numberOfDecks: 2,
  jokerRules: "printed-and-wild",
  wildJokerVisibility: "open", // "closed": a player sees (and can use) the wild joker only after making a pure sequence
  allowDrops: true,
  dropRules: { firstDrop: 20, middleDrop: 40 },
  maximumPoints: 80,
  seatingOrder: [],
  hurryAfterSeconds: 60 // turn time before the "please play" picture shows; nothing is forced
};

function logMove(sessionId, roundId, userId, moveType, payload = {}) {
  db.prepare(`
    INSERT INTO moves_history (session_id, round_id, user_id, move_type, payload_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, roundId || null, userId || null, moveType, JSON.stringify(payload));
}

function addLedger(sessionId, roundId, entryType, message, data = {}) {
  db.prepare(`
    INSERT INTO ledger_entries (session_id, round_id, entry_type, message, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, roundId || null, entryType, message, JSON.stringify(data));
}

// Closed joker: hidden from a player (and not a joker for them) until they make a pure sequence.
// Once the round is over everyone sees it.
function jokerHiddenFor(game, player) {
  return Boolean(game.settings.wildJokerVisibility === "closed" && player && !player.sawJoker
    && ["playing", "paused"].includes(game.status));
}

function wildFor(game, player) {
  return jokerHiddenFor(game, player) ? null : game.wildJoker;
}

// Wild joker to use when checking `groups`: a pure sequence in them counts as seeing the joker.
function wildForGroups(game, player, groups) {
  if (wildFor(game, player)) return game.wildJoker;
  return groups.some((group) => isPureSequence(group, game.wildJoker)) ? game.wildJoker : null;
}

function updateSawJoker(game, player) {
  if (game.settings.wildJokerVisibility === "closed" && !player.sawJoker && game.wildJoker) {
    player.sawJoker = arrangedHand(player).some((group) => isPureSequence(group, game.wildJoker));
    // Discards from this index on were made while the player could see the joker.
    if (player.sawJoker) player.sawJokerAt = (player.discards || []).length;
  }
}

function sanitizeGame(game, userId) {
  if (!game) return null;
  const player = game.players.find((p) => p.userId === Number(userId));
  const hidden = jokerHiddenFor(game, player);
  return {
    id: game.id,
    status: game.status,
    roundNumber: game.roundNumber,
    settings: game.settings,
    players: game.players.map((p) => ({
      userId: p.userId,
      nickname: p.nickname,
      seatOrder: p.seatOrder,
      connected: p.connected,
      dropped: p.dropped,
      cardCount: p.hand.length,
      cumulativeScore: p.cumulativeScore,
      discards: p.discards || [],
      sawJoker: Boolean(p.sawJoker),
      sawJokerAt: p.sawJoker ? p.sawJokerAt ?? 0 : null
    })),
    currentTurnUserId: game.players[game.currentTurnIndex]?.userId || null,
    hand: player ? player.hand : [],
    groups: player ? player.groups : [],
    openTop: game.openPile.at(-1) || null,
    closedCount: game.closedDeck.length,
    wildJoker: hidden ? null : game.wildJoker,
    wildJokerHidden: hidden && Boolean(game.wildJoker),
    scoreboard: game.scoreboard,
    history: game.history || [],
    // Elapsed rather than a timestamp, so client clocks don't matter.
    turnElapsedMs: game.turnStartedAt ? (game.status === "paused" ? game.pausedAt : Date.now()) - game.turnStartedAt : 0,    message: game.message
  };
}

function createGame(settings) {
  const merged = { ...defaultRules, ...settings, dropRules: { ...defaultRules.dropRules, ...(settings.dropRules || {}) } };
  merged.numberOfRounds = Number(merged.numberOfRounds);
  if (!Number.isInteger(merged.numberOfRounds) || merged.numberOfRounds < 1 || merged.numberOfRounds > 50) throw new Error("Rounds must be a whole number from 1 to 50");
  merged.hurryAfterSeconds = Number(merged.hurryAfterSeconds);
  if (!Number.isInteger(merged.hurryAfterSeconds) || merged.hurryAfterSeconds < 10 || merged.hurryAfterSeconds > 120) throw new Error("Hurry-up time must be 10 to 120 seconds");
  const id = newGameCode();
  db.prepare("INSERT INTO game_sessions (id, status, settings_json) VALUES (?, ?, ?)")
    .run(id, "created", JSON.stringify(merged));
  const game = {
    id,
    status: "created",
    settings: merged,
    players: [],
    roundNumber: 0,
    roundDbId: null,
    closedDeck: [],
    openPile: [],
    wildJoker: null,
    currentTurnIndex: 0,
    scoreboard: [],
    history: [],
    message: "Game created"
  };
  games.set(id, game);
  return game;
}

// Lowest total after all rounds wins; equal lowest totals share the win.
function gameWinners(game) {
  if (game.status !== "ended" || !game.history?.length) return [];
  const low = Math.min(...game.players.map((p) => p.cumulativeScore));
  return game.players.filter((p) => p.cumulativeScore === low).map((p) => ({ userId: p.userId, nickname: p.nickname, total: p.cumulativeScore }));
}

// After the last round, or when the host stops early: lowest total of the finished rounds wins.
function endGame(game) {
  game.status = "ended";
  const winners = gameWinners(game);
  db.prepare("UPDATE game_sessions SET status = ?, ended_at = CURRENT_TIMESTAMP, final_winner_user_id = ? WHERE id = ?")
    .run("ended", winners.length === 1 ? winners[0].userId : null, game.id);
  if (!winners.length) return; // no round finished: nothing to score
  const names = winners.map((w) => w.nickname).join(" & ");
  addLedger(game.id, null, "game:end", winners.length === 1 ? `${names} wins with ${winners[0].total} points` : `Tie: ${names} with ${winners[0].total} points`, { winners });
}

function discardCard(game, player, cardId) {
  const card = findCard(player.hand, cardId);
  game.openPile.push(card);
  player.discards.push(card);
  // Keep the player's arrangement; only the discarded card leaves it.
  player.groups = player.groups.map((g) => g.filter((id) => id !== cardId)).filter((g) => g.length);
  player.drewThisTurn = false;
  game.currentTurnIndex = nextActiveIndex(game.players, game.currentTurnIndex);
}

// Turn clock (display only, no hard stop): a new turn starts whenever the round or the player to move changes.
function trackTurnStart(game) {
  const key = `${game.roundNumber}|${game.currentTurnIndex}`;
  if (game.status === "playing" && game.turnKey !== key) {
    game.turnKey = key;
    game.turnStartedAt = Date.now();
  }
}

function broadcastGame(io, game) {
  trackTurnStart(game);
  for (const player of game.players) {
    updateSawJoker(game, player);
    io.to(`user:${player.userId}`).emit("game:state", sanitizeGame(game, player.userId));
  }
  // Skip host sockets that also play, so the hand-less admin view never overwrites their own hand.
  io.to(`admin:${game.id}`)
    .except(game.players.map((p) => `user:${p.userId}`))
    .emit("game:state", sanitizeGame(game, null));
}

function getCurrentPlayer(game, socket) {
  if (!game) throw new Error("Game not found");
  if (game.status !== "playing") throw new Error(game.status === "paused" ? "Game is paused" : "Round is not in play");
  const userId = Number(socket.data.userId);
  const player = game.players[game.currentTurnIndex];
  if (!player || player.userId !== userId) throw new Error("It is not your turn");
  if (player.dropped) throw new Error("Dropped players cannot move");
  return player;
}

function findCard(hand, cardId) {
  const index = hand.findIndex((card) => card.id === cardId);
  if (index < 0) throw new Error("Card is not in your hand");
  return hand.splice(index, 1)[0];
}

// `exclude` leaves out the finish card when checking a declaration; `save` keeps the arrangement on the server.
function normalizeGroups(player, groups, { exclude = null, save = true } = {}) {
  const hand = player.hand.filter((card) => card.id !== exclude);
  const byId = new Map(hand.map((card) => [card.id, card]));
  const used = new Set();
  const normalized = groups
    .map((group) => group.filter((id) => id !== exclude))
    .filter((group) => group.length)
    .map((group) => group.map((id) => {
      if (used.has(id) || !byId.has(id)) throw new Error("Groups contain missing or duplicate card");
      used.add(id);
      return byId.get(id);
    }));
  for (const card of hand) {
    if (!used.has(card.id)) normalized.push([card]);
  }
  if (save) player.groups = normalized.map((group) => group.map((card) => card.id));
  return normalized;
}

// The player's saved arrangement, ignoring cards that left the hand; loose cards count as single groups.
function arrangedHand(player) {
  const byId = new Map(player.hand.map((card) => [card.id, card]));
  const used = new Set();
  const groups = (player.groups || [])
    .map((group) => group.filter((id) => byId.has(id) && !used.has(id) && used.add(id)).map((id) => byId.get(id)))
    .filter((group) => group.length);
  return [...groups, ...player.hand.filter((card) => !used.has(card.id)).map((card) => [card])];
}

function finishRound(io, game, winnerUserId, reason, wrongDeclaringUserId = null) {
  const round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(game.roundDbId);
  const scoreRows = [];
  // All of a round's score writes land together or not at all; totals in memory change only after they land.
  db.transaction(() => {
  for (const player of game.players) {
    let points = 0;
    let rowReason = "Winner";
    let wrong = 0;
    if (player.userId !== winnerUserId) {
      if (player.dropped) {
        points = player.dropPoints;
        rowReason = player.dropKind === "first" ? "First drop" : "Middle drop";
      } else if (player.userId === wrongDeclaringUserId) {
        points = Number(game.settings.maximumPoints || 80);
        rowReason = "Wrong declaration";
        wrong = 1;
      } else if (wrongDeclaringUserId) {
        // Someone else's wrong declaration ends the round without costing the others anything.
        rowReason = "No penalty";
      } else {
        const hand = arrangedHand(player);
        points = scoreHand(hand, wildForGroups(game, player, hand), Number(game.settings.maximumPoints || 80));
        rowReason = "Hand score";
      }
    }
    const total = player.cumulativeScore + points;
    scoreRows.push({ player, points, rowReason, wrong, total });
    db.prepare(`
      INSERT INTO round_scores (round_id, user_id, points, reason, dropped, wrong_declaration)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(game.roundDbId, player.userId, points, rowReason, player.dropped ? 1 : 0, wrong);
    db.prepare(`
      UPDATE players_in_session SET cumulative_score = ?, dropped = ? WHERE session_id = ? AND user_id = ?
    `).run(total, player.dropped ? 1 : 0, game.id, player.userId);
  }
  db.prepare("UPDATE rounds SET status = ?, winner_user_id = ?, ended_at = CURRENT_TIMESTAMP WHERE id = ?")
    .run("ended", winnerUserId, game.roundDbId);
  addLedger(game.id, round.id, "round:end", reason, { winnerUserId, scores: scoreRows.map((r) => ({ userId: r.player.userId, points: r.points })) });
  })();
  scoreRows.forEach((r) => { r.player.cumulativeScore = r.total; });
  game.scoreboard = scoreRows.map((r) => ({ userId: r.player.userId, nickname: r.player.nickname, points: r.points, total: r.player.cumulativeScore, reason: r.rowReason }));
  (game.history ||= []).push({ round: game.roundNumber, at: new Date().toISOString(), points: Object.fromEntries(scoreRows.map((r) => [r.player.userId, r.points])) });
  if (game.roundNumber >= Number(game.settings.numberOfRounds)) endGame(game);
  else game.status = "round-ended";
  game.message = reason;
  io.to(game.id).emit("round:end", game.scoreboard);
  io.to(game.id).emit("ledger:update", { sessionId: game.id });
  broadcastGame(io, game);
}

function startRound(io, game) {
  const fullDeck = createDeck(Number(game.settings.numberOfDecks || 2));
  // "Wild joker only" means the printed jokers are left out of the deck.
  const deck = shuffle(game.settings.jokerRules === "wild-only" ? fullDeck.filter((card) => !card.printedJoker) : fullDeck);
  const wildJoker = selectWildJoker(deck);
  // Deal first: if there are too few cards, the game stays as it was instead of "playing" with empty hands.
  const dealt = dealCards(deck.filter((card) => card.id !== wildJoker.id), game.players.map((p) => p.userId), 13);
  game.roundNumber += 1;
  game.status = "playing";
  game.wildJoker = wildJoker;
  game.closedDeck = dealt.closedDeck;
  game.openPile = dealt.openPile;
  game.players = game.players.map((player) => ({
    ...player,
    hand: dealt.hands[player.userId],
    groups: [dealt.hands[player.userId].map((card) => card.id)],
    drewThisTurn: false,
    hasDrawn: false,
    sawJoker: false,
    discards: [],
    dropped: false,
    dropKind: null,
    dropPoints: 0
  }));
  game.currentTurnIndex = 0;
  const info = db.prepare(`
    INSERT INTO rounds (session_id, round_number, status, joker_card_json)
    VALUES (?, ?, ?, ?)
  `).run(game.id, game.roundNumber, "playing", JSON.stringify(game.wildJoker));
  game.roundDbId = info.lastInsertRowid;
  db.prepare("UPDATE game_sessions SET status = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = ?").run("playing", game.id);
  addLedger(game.id, game.roundDbId, "round:start", `Round ${game.roundNumber} started`, { wildJoker: game.wildJoker });
  broadcastGame(io, game);
}

function setupGameSocket(io) {
  io.on("connection", (socket) => {
    // A malformed message (no payload, null, a non-function ack) must not throw out of a handler: Node would exit and every game is lost.
    const on = socket.on.bind(socket);
    socket.on = (event, handler) => on(event, (...args) => {
      try { handler(...args); } catch (error) { console.error(`Bad ${event} message:`, error.message); }
    });

    socket.on("player:register", (payload, ack = () => {}) => {
      try {
        const user = verifyPlayer(payload?.userId, payload?.token);
        socket.data.userId = user.id;
        socket.join(`user:${user.id}`);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("game:create", (payload, ack = () => {}) => {
      try {
        requireAdmin(payload);
        const { adminToken, ...settings } = payload;
        const game = createGame(settings);
        socket.join(`admin:${game.id}`);
        ack({ ok: true, gameId: game.id, state: sanitizeGame(game, null) });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    // Host starts a fresh game with the same players and rules (rounds can change); everyone's screen moves to it.
    socket.on("game:rematch", (payload, ack = () => {}) => {
      try {
        requireAdmin(payload);
        const old = games.get(payload.sessionId);
        if (!old) throw new Error("Game not found");
        const game = createGame({ ...old.settings, numberOfRounds: payload.numberOfRounds ?? old.settings.numberOfRounds });
        for (const p of old.players) {
          game.players.push({ userId: p.userId, nickname: p.nickname, seatOrder: p.seatOrder, connected: p.connected, hand: [], groups: [], cumulativeScore: 0, dropped: false });
          db.prepare("INSERT OR IGNORE INTO players_in_session (session_id, user_id, seat_order, connected) VALUES (?, ?, ?, ?)")
            .run(game.id, p.userId, p.seatOrder, p.connected ? 1 : 0);
        }
        io.in(`admin:${old.id}`).socketsJoin(`admin:${game.id}`);
        io.to(old.id).to(`admin:${old.id}`).emit("game:moved", { sessionId: game.id });
        addLedger(old.id, null, "game:rematch", `New game ${game.id} started by host`, { newSessionId: game.id });
        ack({ ok: true, gameId: game.id });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("player:join", ({ sessionId, userId, token } = {}, ack = () => {}) => {
      try {
        const user = verifyPlayer(userId, token);
        sessionId = String(sessionId || "").trim().toUpperCase();
        const game = games.get(sessionId);
        if (!game) throw new Error(`No game with code ${sessionId || "(empty)"}. Check the code with the host.`);
        const alreadyIn = game.players.some((p) => p.userId === user.id);
        // A newcomer mid-round would have no hand and stall the turn order.
        if (!alreadyIn && !["created", "round-ended"].includes(game.status)) throw new Error(game.status === "ended" ? "This game is over" : "Round in progress. Join when it ends.");
        if (!alreadyIn && game.players.length >= Number(game.settings.numberOfPlayers)) throw new Error("Game is full");
        if (!alreadyIn && game.players.some((p) => p.nickname.toLowerCase() === user.nickname.toLowerCase())) {
          throw new Error(`Nickname "${user.nickname}" is already taken in this game`);
        }
        let player = game.players.find((p) => p.userId === Number(userId));
        if (!player) {
          player = { userId: user.id, nickname: user.nickname, seatOrder: game.players.length + 1, connected: true, hand: [], groups: [], cumulativeScore: 0, dropped: false };
          game.players.push(player);
          db.prepare(`
            INSERT OR IGNORE INTO players_in_session (session_id, user_id, seat_order, connected, socket_id)
            VALUES (?, ?, ?, 1, ?)
          `).run(sessionId, user.id, player.seatOrder, socket.id);
        }
        player.connected = true;
        socket.data.userId = user.id;
        socket.data.sessionId = sessionId;
        socket.join(sessionId);
        socket.join(`user:${user.id}`);
        db.prepare("UPDATE players_in_session SET connected = 1, socket_id = ? WHERE session_id = ? AND user_id = ?")
          .run(socket.id, sessionId, user.id);
        logMove(sessionId, game.roundDbId, user.id, "player:join");
        ack({ ok: true, state: sanitizeGame(game, user.id) });
        broadcastGame(io, game);
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("player:reconnect", ({ sessionId, userId, token } = {}, ack = () => {}) => {
      try {
        verifyPlayer(userId, token);
      } catch (error) {
        return ack({ ok: false, error: error.message });
      }
      const game = games.get(sessionId);
      const player = game?.players.find((p) => p.userId === Number(userId));
      if (!game || !player) return ack({ ok: false, error: "No active player found for reconnect" });
      player.connected = true;
      socket.data.userId = Number(userId);
      socket.data.sessionId = sessionId;
      socket.join(sessionId);
      socket.join(`user:${userId}`);
      db.prepare("UPDATE players_in_session SET connected = 1, socket_id = ? WHERE session_id = ? AND user_id = ?")
        .run(socket.id, sessionId, userId);
      broadcastGame(io, game);
      ack({ ok: true, state: sanitizeGame(game, userId) });
    });

    socket.on("game:start", (payload, ack = () => {}) => {
      try {
        requireAdmin(payload);
        const game = games.get(payload.sessionId);
        if (!game) throw new Error("Game not found");
        if (!["created", "round-ended"].includes(game.status)) throw new Error(game.status === "ended" ? "Game is over" : "Round already in play");
        if (game.players.length < 2) throw new Error("At least 2 players are required");
        startRound(io, game);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("game:pause", (payload, ack = () => {}) => {
      if (!isAdminToken(payload?.adminToken)) return ack({ ok: false, error: "Admin login required" });
      const { sessionId } = payload;
      const game = games.get(sessionId);
      if (game && ["playing", "paused"].includes(game.status)) {
        game.status = game.status === "paused" ? "playing" : "paused";
        // The turn clock stops while paused.
        if (game.status === "paused") game.pausedAt = Date.now();
        else if (game.pausedAt) game.turnStartedAt += Date.now() - game.pausedAt;
        db.prepare("UPDATE game_sessions SET status = ? WHERE id = ?").run(game.status, sessionId);
        broadcastGame(io, game);
      }
      ack({ ok: true });
    });

    socket.on("game:reset", (payload, ack = () => {}) => {
      if (!isAdminToken(payload?.adminToken)) return ack({ ok: false, error: "Admin login required" });
      const { sessionId } = payload;
      const game = games.get(sessionId);
      if (!game) return ack({ ok: false, error: "Game not found" });
      game.roundNumber = 0;
      game.scoreboard = [];
      game.history = [];
      game.players.forEach((p) => { p.cumulativeScore = 0; p.hand = []; p.groups = []; p.dropped = false; });
      game.status = "created";
      db.prepare("UPDATE game_sessions SET status = ?, ended_at = NULL, final_winner_user_id = NULL WHERE id = ?").run("created", sessionId);
      // Old rounds stay in the database for history but no longer count in the ledger.
      db.prepare("UPDATE rounds SET status = 'void' WHERE session_id = ?").run(sessionId);
      addLedger(sessionId, null, "game:reset", "Game reset by host");
      broadcastGame(io, game);
      ack({ ok: true });
    });

    socket.on("card:drawClosed", ({ sessionId }, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = getCurrentPlayer(game, socket);
        if (player.drewThisTurn) throw new Error("Discard before drawing again");
        if (!game.closedDeck.length && game.openPile.length > 1) {
          // Out of cards: keep the top open card, shuffle the rest into a new closed deck.
          const top = game.openPile.pop();
          game.closedDeck = shuffle(game.openPile);
          game.openPile = [top];
          addLedger(sessionId, game.roundDbId, "deck:reshuffle", "Open pile reshuffled into closed deck");
        }
        const card = game.closedDeck.shift();
        if (!card) throw new Error("Closed deck is empty");
        player.hand.push(card);
        player.drewThisTurn = true;
        player.hasDrawn = true;
        logMove(sessionId, game.roundDbId, player.userId, "card:drawClosed");
        broadcastGame(io, game);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("card:drawOpen", ({ sessionId }, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = getCurrentPlayer(game, socket);
        if (player.drewThisTurn) throw new Error("Discard before drawing again");
        const card = game.openPile.pop();
        if (!card) throw new Error("Open pile is empty");
        player.hand.push(card);
        player.drewThisTurn = true;
        player.hasDrawn = true;
        logMove(sessionId, game.roundDbId, player.userId, "card:drawOpen", { cardId: card.id });
        broadcastGame(io, game);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("card:discard", ({ sessionId, cardId }, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = getCurrentPlayer(game, socket);
        if (!player.drewThisTurn) throw new Error("Draw a card before discarding");
        discardCard(game, player, cardId);
        logMove(sessionId, game.roundDbId, player.userId, "card:discard", { cardId });
        broadcastGame(io, game);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("card:group", ({ sessionId, groups }, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = game.players.find((p) => p.userId === Number(socket.data.userId));
        if (!player) throw new Error("Player not in game");
        normalizeGroups(player, groups);
        logMove(sessionId, game.roundDbId, player.userId, "card:group", { groups });
        broadcastGame(io, game);
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("player:drop", ({ sessionId }, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = getCurrentPlayer(game, socket);
        if (game.settings.allowDrops === false) throw new Error("Drops are not allowed in this game");
        // First drop only before the player's first draw of the round.
        const dropKind = player.hasDrawn ? "middle" : "first";
        player.dropped = true;
        player.dropKind = dropKind;
        player.dropPoints = dropPenalty(dropKind, game.settings.dropRules);
        logMove(sessionId, game.roundDbId, player.userId, "player:drop", { dropKind, points: player.dropPoints });
        if (activePlayers(game.players).length === 1) {
          finishRound(io, game, activePlayers(game.players)[0].userId, "All other players dropped");
        } else {
          game.currentTurnIndex = nextActiveIndex(game.players, game.currentTurnIndex);
          broadcastGame(io, game);
        }
        ack({ ok: true });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("declaration:validate", ({ sessionId, groups, finishCardId } = {}, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = game?.players.find((p) => p.userId === Number(socket.data.userId));
        if (!player) throw new Error("Player not in game");
        const normalized = normalizeGroups(player, groups, { exclude: finishCardId || null, save: !finishCardId });
        ack({ ok: true, result: validateDeclaration(normalized, wildForGroups(game, player, normalized)) });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    // As at a real table: draw your 14th card, put one down as the finish card, show the other 13.
    socket.on("player:declare", ({ sessionId, groups, finishCardId } = {}, ack = () => {}) => {
      try {
        const game = games.get(sessionId);
        const player = getCurrentPlayer(game, socket);
        if (!player.drewThisTurn) throw new Error("Draw a card first, then declare");
        if (!player.hand.some((card) => card.id === finishCardId)) throw new Error("Pick the card to finish with");
        const normalized = normalizeGroups(player, groups, { exclude: finishCardId });
        const result = validateDeclaration(normalized, wildForGroups(game, player, normalized));
        game.openPile.push(findCard(player.hand, finishCardId));
        player.drewThisTurn = false;
        logMove(sessionId, game.roundDbId, player.userId, "player:declare", { result, finishCardId });
        if (result.valid) {
          finishRound(io, game, player.userId, `${player.nickname} made a valid declaration`);
        } else {
          finishRound(io, game, null, `${player.nickname} made a wrong declaration`, player.userId);
        }
        ack({ ok: true, result });
      } catch (error) {
        ack({ ok: false, error: error.message });
      }
    });

    socket.on("game:end", (payload, ack = () => {}) => {
      if (!isAdminToken(payload?.adminToken)) return ack({ ok: false, error: "Admin login required" });
      const { sessionId } = payload;
      const game = games.get(sessionId);
      if (game && game.status !== "ended") {
        addLedger(sessionId, null, "game:end", "Game stopped by host");
        endGame(game); // totals and winner from the rounds finished so far
        io.to(game.id).emit("ledger:update", { sessionId: game.id });
        broadcastGame(io, game);
      }
      ack({ ok: true });
    });

    socket.on("disconnect", () => {
      const { sessionId, userId } = socket.data;
      const game = games.get(sessionId);
      if (game && userId) {
        const player = game.players.find((p) => p.userId === Number(userId));
        if (player) player.connected = false;
        db.prepare("UPDATE players_in_session SET connected = 0 WHERE session_id = ? AND user_id = ?").run(sessionId, userId);
        logMove(sessionId, game.roundDbId, userId, "player:disconnect");
        broadcastGame(io, game);
      }
    });
  });
}

module.exports = { setupGameSocket, games, sanitizeGame };
