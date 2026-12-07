import { useEffect, useMemo, useRef, useState } from "react";
import Card, { CardBack } from "../components/Card";
import Decks from "../components/Decks";
import RoundsTable from "../components/RoundsTable";
import NewGameForm from "../components/NewGameForm";
import DeclarationModal from "../components/DeclarationModal";
import pleasePlayImg from "../assets/images/pleasePlay.png";
import gotLifeImg from "../assets/images/gotLife.png";
import noLifeImg from "../assets/images/noLife.png";

// Closable picture banner at the top of the screen.
function FunPopup({ src, text, onClose }) {
  return (
    <div className="fixed left-1/2 top-3 z-50 w-[min(22rem,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border-2 border-gold bg-ink shadow-2xl" role="alert">
      <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-lg text-white hover:bg-black">✕</button>
      <img src={src} alt="" className="max-h-56 w-full object-cover" />
      <p className="px-3 py-2 text-center font-semibold text-gold">{text}</p>
    </div>
  );
}

const suitGlyph = { H: "♥", D: "♦", S: "♠", C: "♣" };

const SUIT_ORDER = ["S", "H", "C", "D"]; // alternate colours, like sorting a real hand

export default function GameTablePage({ socket, user, state, sessionId, isHost, onLeave }) {
  const [selected, setSelected] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(false);
  const [declaration, setDeclaration] = useState(null);
  const [groups, setGroups] = useState([]);
  const [check, setCheck] = useState(null);
  const [finishCheck, setFinishCheck] = useState(null);
  const [newId, setNewId] = useState(null);
  const prevHand = useRef([]);
  const [jokerRevealed, setJokerRevealed] = useState(false);
  const wasHidden = useRef(false);

  // Closed joker: celebrate the moment a pure sequence reveals it.
  useEffect(() => {
    if (wasHidden.current && !state?.wildJokerHidden && state?.status === "playing") setJokerRevealed(true);
    if (state?.wildJokerHidden) setJokerRevealed(false);
    wasHidden.current = Boolean(state?.wildJokerHidden);
  }, [state?.wildJokerHidden, state?.status]);

  const hand = state?.hand || [];
  const status = state?.status;
  const myTurn = status === "playing" && user?.id === state?.currentTurnUserId;
  const canDraw = myTurn && hand.length <= 13;
  const canDiscard = myTurn && hand.length > 13;
  const wildRank = state?.wildJoker?.rank;

  // ---- Turn clock and fun pop-ups ----
  // Each player chooses for their own screen; on by default.
  const [funOn, setFunOn] = useState(localStorage.getItem("funImages") !== "off");
  useEffect(() => { localStorage.setItem("funImages", funOn ? "on" : "off"); }, [funOn]);
  const nudgeAt = Number(state?.settings?.hurryAfterSeconds || 60); // seconds into a turn before "please play"
  const turnKey = `${state?.roundNumber}|${state?.currentTurnUserId}`;
  const received = useMemo(() => ({ current: { at: Date.now(), elapsed: state?.turnElapsedMs || 0 } }), [state]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (status !== "playing") return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [status]);
  const elapsedSec = status === "playing" ? Math.floor((received.current.elapsed + now - received.current.at) / 1000) : 0;
  const [dismissedNudge, setDismissedNudge] = useState("");
  const showNudge = funOn && status === "playing" && elapsedSec >= nudgeAt && dismissedNudge !== turnKey;

  const [popup, setPopup] = useState(null); // "gotLife" | "noLife"
  const [handHidden, setHandHidden] = useState(false);
  const hasLife = Boolean(check && check.pureCount > 0);
  const lifeRef = useRef({ round: null, had: false });
  useEffect(() => {
    if (lifeRef.current.round !== state?.roundNumber) lifeRef.current = { round: state?.roundNumber, had: false };
    if (hasLife && !lifeRef.current.had && funOn && status === "playing") setPopup("gotLife");
    lifeRef.current.had = lifeRef.current.had || hasLife;
  }, [hasLife, state?.roundNumber]);
  const wasMyTurn = useRef(false);
  useEffect(() => {
    // My turn just ended and I still have no pure sequence.
    if (wasMyTurn.current && !myTurn && status === "playing" && !hasLife && funOn) setPopup("noLife");
    wasMyTurn.current = myTurn;
  }, [myTurn]);
  useEffect(() => {
    if (!popup) return undefined;
    const t = setTimeout(() => setPopup(null), 4000);
    return () => clearTimeout(t);
  }, [popup]);
  const isWild = (card) => card && !card.printedJoker && card.rank === wildRank;

  // Keep the player's grouping, but drop cards no longer in hand and add newly drawn ones.
  const groupIds = useMemo(() => {
    const base = groups.length ? groups : (state?.groups || []);
    const inHand = new Set(hand.map((c) => c.id));
    const seen = new Set();
    const kept = base
      .map((g) => g.filter((id) => inHand.has(id) && !seen.has(id) && seen.add(id)))
      .filter((g) => g.length);
    const missing = hand.filter((c) => !seen.has(c.id)).map((c) => c.id);
    return missing.length ? [...kept, missing] : kept;
  }, [groups, state?.groups, hand]);
  const byId = new Map(hand.map((card) => [card.id, card]));
  const groupKey = JSON.stringify(groupIds);

  // Highlight the card that just arrived from a draw.
  useEffect(() => {
    const before = new Set(prevHand.current.map((c) => c.id));
    const added = hand.filter((c) => !before.has(c.id));
    setNewId(prevHand.current.length && added.length === 1 ? added[0].id : null);
    prevHand.current = hand;
  }, [hand.map((c) => c.id).join()]);

  // Ask the server to check every group so each one can show its label live.
  useEffect(() => {
    if (!hand.length) return setCheck(null);
    socket.emit("declaration:validate", { sessionId, groups: groupIds }, (res) => {
      if (res?.ok) setCheck({ key: groupKey, ...res.result });
    });
  }, [groupKey]);

  // With 14 cards and one picked: would the other 13 make a winning hand?
  const finishKey = canDiscard && selected ? `${selected}|${groupKey}` : "";
  useEffect(() => {
    setFinishCheck(null);
    if (!finishKey) return;
    socket.emit("declaration:validate", { sessionId, groups: groupIds, finishCardId: selected }, (res) => {
      if (res?.ok) setFinishCheck({ key: finishKey, ...res.result });
    });
  }, [finishKey]);

  function emit(event, payload = {}) {
    setError("");
    socket.emit(event, { sessionId, ...payload }, (res) => {
      if (!res?.ok) setError(res?.error || "Move failed");
    });
  }

  function saveGroups(next) {
    setGroups(next);
    emit("card:group", { groups: next });
  }

  // Move a card to group `target` ("new" = its own group), before `beforeId` or at the end.
  function moveCard(id, target, beforeId) {
    if (!id || id === beforeId) return;
    const next = groupIds.map((g) => g.filter((x) => x !== id));
    if (target === "new") next.push([id]);
    else {
      // Dragged onto a card: go before it. Tapped "Move here": slot in by rank.
      const rank = (x) => byId.get(x)?.sort ?? 0;
      const at = beforeId ? next[target].indexOf(beforeId) : next[target].findIndex((x) => rank(x) > rank(id));
      next[target].splice(at < 0 ? next[target].length : at, 0, id);
    }
    saveGroups(next.filter((g) => g.length));
    setSelected(null);
  }

  function sortBySuit() {
    const jokers = hand.filter((c) => c.printedJoker || isWild(c));
    const bySuit = SUIT_ORDER.map((suit) => hand.filter((c) => c.suit === suit && !jokers.includes(c)).sort((a, b) => a.sort - b.sort));
    saveGroups([...bySuit, jokers].filter((g) => g.length).map((g) => g.map((c) => c.id)));
  }

  function discard(id) {
    const cardId = id || selected;
    if (!cardId) return setError("Tap a card first, then tap the open pile.");
    emit("card:discard", { cardId });
    setSelected(null);
  }

  function drop() {
    if (window.confirm("Drop out of this round? You will get drop penalty points.")) emit("player:drop");
  }

  function openDeclare() {
    if (!selected) return setError("Tap the card you want to finish with, then press Declare.");
    setDeclaration(null);
    setModal(true);
    socket.emit("declaration:validate", { sessionId, groups: groupIds, finishCardId: selected }, (res) => {
      if (!res?.ok) return setError(res?.error || "Validation failed");
      setDeclaration(res.result);
    });
  }

  function declare() {
    setModal(false);
    emit("player:declare", { groups: groupIds, finishCardId: selected });
    setSelected(null);
  }

  if (!state) return <section className="p-4 text-slate-300">Join or create a game to see the table.</section>;

  const current = state.players.find((p) => p.userId === state.currentTurnUserId);
  const live = check?.key === groupKey ? check : null;
  const hint = (() => {
    if (status === "created") return "Waiting for the host to deal the cards…";
    if (status === "paused") return "Game paused by the host.";
    if (status === "round-ended") return "Round over. Waiting for the host to start the next round.";
    if (status === "ended") return "Game over. Thanks for playing!";
    if (!myTurn) return `${current?.nickname || "Someone"} is playing. Arrange your cards meanwhile.`;
    if (canDraw) return "Your turn: take a card from the deck or the open pile.";
    if (!selected) return "Now pick a card to throw away: tap it (or drag it to the open pile).";
    return "Tap the open pile to discard it, “Move here” to move it, or Declare to finish with it.";
  })();

  // Points this hand would cost if someone else declared now (same rule as the server).
  const handPoints = (() => {
    if (!live) return null;
    const results = live.groupResults || [];
    const counted = live.pureCount ? results.filter((r) => !r.valid) : results;
    return Math.min(Number(state.settings?.maximumPoints || 80), counted.reduce((sum, r) => sum + r.points, 0));
  })();

  const label = (r, size) => {
    if (!r) return { text: "", tone: "text-slate-300" };
    if (r.pureSequence) return { text: "Pure sequence ✓", tone: "bg-emerald-500 text-white" };
    if (r.impureSequence) return { text: "Sequence ✓", tone: "bg-sky-500 text-white" };
    if (r.set) return { text: "Set ✓", tone: "bg-sky-500 text-white" };
    return { text: size < 3 ? "Needs 3+ cards" : "Not a meld", tone: "bg-black/30 text-slate-200" };
  };

  const moving = selected || dragId;
  const closedJoker = state.settings?.wildJokerVisibility === "closed";
  const statusText = { created: "Waiting", playing: `Round ${state.roundNumber}`, paused: "Paused", "round-ended": "Round over", ended: "Game over" }[status] || status;

  return (
    <section className="mx-auto grid max-w-6xl gap-3 p-3">
      {showNudge ? (
        <FunPopup
          src={pleasePlayImg}
          text={myTurn ? "Please play! Everyone is waiting." : `${state.players.find((p) => p.userId === state.currentTurnUserId)?.nickname}, please play!`}
          onClose={() => setDismissedNudge(turnKey)}
        />
      ) : popup && (
        <FunPopup
          src={popup === "gotLife" ? gotLifeImg : noLifeImg}
          text={popup === "gotLife" ? "Got life! Pure sequence made." : "Still no life: no pure sequence yet."}
          onClose={() => setPopup(null)}
        />
      )}
      {/* Players */}
      <div className="flex flex-wrap gap-2">
        {state.players.map((p) => (
          <div key={p.userId} className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${p.userId === state.currentTurnUserId && status === "playing" ? "bg-gold text-ink" : "bg-black/30"} ${p.dropped ? "opacity-50" : ""}`}>
            <span className="font-semibold">{p.nickname}{p.userId === user?.id ? " (you)" : ""}</span>
            <span className="opacity-80">🂠 {p.cardCount}</span>
            <span className="opacity-80">· {p.cumulativeScore ?? 0} pts</span>
            {closedJoker && p.sawJoker && <span className="rounded-full bg-purple-700 px-2 text-xs font-bold text-white" title="Has a pure sequence and can see the wild joker">Sees joker</span>}
            {p.dropped && <span>· dropped</span>}
            {!p.connected && <span>· offline</span>}
          </div>
        ))}
        <button
          type="button"
          onClick={() => { setFunOn(!funOn); setPopup(null); }}
          className="ml-auto rounded-full bg-black/30 px-3 py-1.5 text-sm hover:bg-black/50"
          title="Please-play, got-life and no-life pictures on this screen"
        >
          Fun images: {funOn ? "On" : "Off"}
        </button>
        <div className="rounded-full bg-black/30 px-3 py-1.5 text-sm">{statusText}</div>
        {status === "ended" && (
          <button type="button" onClick={onLeave} className="rounded-full bg-white/15 px-3 py-1.5 text-sm hover:bg-white/25">Leave table</button>
        )}
      </div>

      {isHost && (
        // Host who also plays: run the game from the table instead of switching to Host.
        <div className="flex flex-wrap items-center gap-2 rounded bg-black/25 px-3 py-2 text-sm">
          <span className="text-slate-300">Host:</span>
          {["created", "round-ended"].includes(status) && (
            <button disabled={state.players.length < 2} onClick={() => emit("game:start", { adminToken: localStorage.getItem("adminToken") })} className="rounded bg-gold px-3 py-1 font-semibold text-ink disabled:opacity-50">
              {status === "created" ? `Deal cards (${state.players.length}/${state.settings?.numberOfPlayers} joined)` : "Next round"}
            </button>
          )}
          {["playing", "paused"].includes(status) && (
            <button onClick={() => emit("game:pause", { adminToken: localStorage.getItem("adminToken") })} className="rounded bg-white/10 px-3 py-1">
              {status === "paused" ? "Resume" : "Pause"}
            </button>
          )}
          {status === "ended" && (
            <NewGameForm socket={socket} sessionId={sessionId} defaultRounds={state.settings?.numberOfRounds} onError={setError} />
          )}
          <span className="ml-auto font-mono text-slate-300">Code {state.id}</span>
        </div>
      )}

      {/* Table felt */}
      <div className="rounded-2xl border-4 border-[#5b3a1e] bg-[radial-gradient(ellipse_at_center,#14904f_0%,#0b5e34_75%)] p-4 shadow-2xl">
        <div className="grid min-h-[11rem] place-items-center py-2">
          <Decks
            state={state}
            canDraw={canDraw}
            canDiscard={canDiscard}
            onDrawClosed={() => emit("card:drawClosed")}
            onDrawOpen={() => emit("card:drawOpen")}
            onDiscard={discard}
          />
        </div>

        <p className={`mt-3 rounded-lg px-3 py-2 text-center text-sm font-medium ${myTurn ? "bg-gold text-ink" : "bg-black/30"}`}>
          {hint}
          {status === "playing" && (
            <span className={`ml-2 font-mono ${elapsedSec >= nudgeAt ? "font-bold text-rose-600" : ""}`}>⏱ {Math.floor(Math.max(0, elapsedSec) / 60)}:{String(Math.max(0, elapsedSec) % 60).padStart(2, "0")}</span>
          )}
        </p>
        {jokerRevealed && state.wildJoker && (
          <p className="mt-2 rounded bg-purple-600/80 px-3 py-2 text-center text-sm font-semibold">
            Pure sequence made! The wild joker is now open to you: every {state.wildJoker.rank} is a joker.
          </p>
        )}
        {state.players.some((p) => p.discards?.length) && (
          // Each player's discards this round, oldest first: helps guess the wild joker and read opponents.
          <div className="mt-3 grid gap-1 rounded-lg bg-black/25 px-3 py-2 text-sm">
            {state.players.map((p) => (
              <div key={p.userId} className="flex flex-wrap items-center gap-1">
                <span className="w-28 shrink-0 truncate text-slate-200">
                  {p.nickname}{p.userId === user?.id ? " (you)" : ""}
                  {closedJoker && p.sawJoker && <span className="ml-1 text-purple-300" title="Sees the wild joker">★</span>}
                </span>
                {[...(p.discards || []), null].map((c, i) => [
                  closedJoker && p.sawJokerAt === i && (
                    <span key={`m${i}`} className="rounded-full bg-purple-700 px-2 text-xs font-bold text-white" title="Discards after this were made while seeing the wild joker">
                      ★ sees joker from here
                    </span>
                  ),
                  c && <span key={i} className={`rounded bg-white px-1 font-semibold ${c.printedJoker ? "text-purple-700" : ["H", "D"].includes(c.suit) ? "text-red-600" : "text-slate-900"}`}>
                    {c.printedJoker ? "★" : `${c.rank}${suitGlyph[c.suit]}`}
                  </span>
                ])}
                {!p.discards?.length && <span className="text-slate-400">none yet</span>}
              </div>
            ))}
          </div>
        )}
        {error && <p className="mt-2 rounded bg-rose-500/30 px-3 py-2 text-center text-sm text-rose-50">{error}</p>}
        {state.history?.length > 0 && ["round-ended", "ended"].includes(status) && (
          <div className="mx-auto mt-3 max-w-xl">
            <RoundsTable
              players={state.players.map((p) => ({ key: p.userId, name: p.nickname }))}
              rounds={state.history}
              totalRounds={state.settings?.numberOfRounds}
              ended={status === "ended"}
            />
          </div>
        )}
      </div>

      {/* Hand */}
      {hand.length > 0 && (
        <div className="relative rounded-2xl bg-black/25 p-3 pt-14">
          {/* Eye: cover the hand so people nearby can't see it. */}
          <button
            type="button"
            onClick={() => { setHandHidden(!handHidden); setSelected(null); }}
            aria-label={handHidden ? "Show my cards" : "Hide my cards"}
            title={handHidden ? "Show my cards" : "Hide my cards"}
            className="absolute right-2 top-2 z-10 grid h-10 w-10 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
              <circle cx="12" cy="12" r="3" />
              {handHidden && <path d="M3 3l18 18" />}
            </svg>
          </button>
          {handHidden ? (
            <button type="button" onClick={() => setHandHidden(false)} className="flex w-full flex-col items-center gap-3 py-2">
              <div className="fan flex items-end pl-1">
                {hand.map((c) => <div key={c.id} draggable={false}><CardBack /></div>)}
              </div>
              <span className="text-sm text-slate-300">Cards hidden ({hand.length}). Tap to show.</span>
            </button>
          ) : (<>
          <div className="flex flex-wrap items-start gap-x-5 gap-y-7">
            {groupIds.map((group, gi) => {
              const l = label(live?.groupResults?.[gi], group.length);
              return (
                <div
                  key={gi}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); moveCard(dragId, gi); setDragId(null); }}
                  className="flex flex-col items-center gap-2"
                >
                  <div className="fan flex items-end pl-1">
                    {group.map((id) => (
                      <div
                        key={id}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData("text/card", id); setDragId(id); }}
                        onDragEnd={() => setDragId(null)}
                        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); moveCard(dragId, gi, id); setDragId(null); }}
                      >
                        <Card
                          card={byId.get(id)}
                          selected={selected === id}
                          isNew={newId === id}
                          wild={isWild(byId.get(id))}
                          onClick={() => setSelected(selected === id ? null : id)}
                        />
                      </div>
                    ))}
                    {moving && !group.includes(moving) && (
                      <button type="button" onClick={() => moveCard(selected, gi)} className="card-face ml-2 grid place-items-center rounded-lg border-2 border-dashed border-gold text-xs text-gold">
                        Move here
                      </button>
                    )}
                  </div>
                  {l.text && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${l.tone}`}>{l.text}</span>}
                </div>
              );
            })}
            {moving && (
              <button
                type="button"
                onClick={() => moveCard(selected, "new")}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); moveCard(dragId, "new"); setDragId(null); }}
                className="card-face grid place-items-center rounded-lg border-2 border-dashed border-white/50 text-center text-xs text-white/80"
              >
                New group
              </button>
            )}
          </div>

          {finishCheck?.key === finishKey && finishKey ? (
            <p className="mt-4 text-center text-sm">
              {finishCheck.valid
                ? <span className="font-semibold text-emerald-300">Finish with this card and your hand is complete. Press Declare to win!</span>
                : <span className="text-slate-200">Finishing with this card: your other 13 cards are not complete yet.</span>}
            </p>
          ) : live && hand.length <= 13 && (
            <p className="mt-4 text-center text-sm">
              {live.valid
                ? <span className="font-semibold text-emerald-300">All groups are valid. You can declare!</span>
                : <span className="text-slate-200">
                    Still need: {[live.pureCount < 1 && "a pure sequence", live.sequenceCount < 2 && "2 sequences", live.groupResults.some((r) => !r.valid) && "every group valid"].filter(Boolean).join(", ")}
                    {handPoints !== null && <> · Points in hand: <strong>{handPoints}</strong></>}
                  </span>}
            </p>
          )}

          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {canDiscard && selected && <button onClick={() => discard()} className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-semibold">Discard selected</button>}
            <button onClick={sortBySuit} className="rounded-lg bg-white/10 px-4 py-2 text-sm">Sort by suit</button>
            {state.settings?.allowDrops !== false && <button disabled={!myTurn} onClick={drop} className="rounded-lg bg-white/10 px-4 py-2 text-sm">Drop</button>}
            <button disabled={!canDiscard || !selected} title="Draw a card, tap the card to finish with, then Declare" onClick={openDeclare} className="rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-ink">Declare</button>
          </div>
          </>)}
        </div>
      )}

      <DeclarationModal
        open={modal}
        result={declaration}
        finishCard={byId.get(selected)}
        maxPoints={Number(state.settings?.maximumPoints || 80)}
        onClose={() => setModal(false)}
        onDeclare={declare}
      />
    </section>
  );
}
