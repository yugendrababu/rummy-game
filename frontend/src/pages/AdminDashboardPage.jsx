import { useEffect, useState } from "react";
import RuleSetupForm from "../components/RuleSetupForm";
import RoundsTable from "../components/RoundsTable";
import NewGameForm from "../components/NewGameForm";

export default function AdminDashboardPage({ api, socket, setSessionId, state, setState, setView, setIsHost }) {
  const [password, setPassword] = useState("");
  const [authed, setAuthed] = useState(Boolean(localStorage.getItem("adminToken")));
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");

  // A server restart forgets admin tokens: send the host back to the login form.
  function handleError(message) {
    if (message === "Admin login required") {
      localStorage.removeItem("adminToken");
      setAuthed(false);
      setIsHost(false);
    }
    setError(message);
  }

  useEffect(() => {
    if (authed) api("/users").then(setUsers).catch((err) => handleError(err.message));
  }, [authed]);

  async function login(event) {
    event.preventDefault();
    try {
      const res = await api("/auth/admin/login", { method: "POST", body: JSON.stringify({ password }) });
      localStorage.setItem("adminToken", res.token);
      setError("");
      setAuthed(true);
      setIsHost(true);
    } catch (err) {
      setError(err.message);
    }
  }

  function create(settings) {
    socket.emit("game:create", { ...settings, adminToken: localStorage.getItem("adminToken") }, (res) => {
      if (!res?.ok) return handleError(res?.error || "Unable to create game");
      setSessionId(res.gameId);
      setState(res.state);
      setView("admin");
    });
  }

  function control(event) {
    socket.emit(event, { sessionId: state?.id, adminToken: localStorage.getItem("adminToken") }, (res) => {
      if (!res?.ok) handleError(res?.error || "Command failed");
    });
  }

  const requiredPlayers = Number(state?.settings?.numberOfPlayers || 0);
  const joinedPlayers = state?.players?.length || 0;
  const joinUrl = state?.id ? `${window.location.origin}?session=${state.id}` : "";
  // "localhost" only works on this PC: offer the PC's network addresses for phones.
  const onThisPcOnly = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const [lan, setLan] = useState([]);
  useEffect(() => {
    if (onThisPcOnly) api("/health").then((r) => setLan(r.lan || [])).catch(() => {});
  }, []);

  if (!authed) {
    return (
      <section className="mx-auto max-w-md p-4">
        <form onSubmit={login} className="grid gap-3 rounded border border-white/10 bg-black/20 p-4">
          <h2 className="text-xl font-semibold">Admin Login</h2>
          <input className="rounded bg-white/10 px-3 py-2 outline-none ring-1 ring-white/10" type="password" aria-label="Host password" placeholder="Host password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="rounded bg-rose-500/20 px-3 py-2 text-sm text-rose-200">{error}</p>}
          <button className="rounded bg-gold px-4 py-2 font-semibold text-ink">Login</button>
        </form>
      </section>
    );
  }

  return (
    <section className="grid gap-4 p-4 xl:grid-cols-[1fr_24rem]">
      <div className="grid gap-4">
        <div className="rounded border border-white/10 bg-black/20 p-4">
          <h2 className="mb-3 text-xl font-semibold">Game Setup</h2>
          <RuleSetupForm onCreate={create} />
          {state?.id && (
            <div className="mt-3 grid gap-2 rounded bg-white/10 px-3 py-3 text-sm">
              <p className="text-slate-300">Tell players this game code:</p>
              <p className="font-mono text-5xl font-bold tracking-[0.3em] text-gold">{state.id}</p>
              <p>Players joined: <strong>{joinedPlayers}/{requiredPlayers}</strong></p>
              {onThisPcOnly && lan.length > 0 ? (
                <div className="grid gap-1 text-slate-300">
                  <p>Phones on the same Wi-Fi open one of these links:</p>
                  {lan.map((n) => (
                    <p key={n.address} className="break-all font-mono text-white">
                      http://{n.address}:{window.location.port}/?session={state.id} <span className="font-sans text-xs text-slate-400">({n.name})</span>
                    </p>
                  ))}
                </div>
              ) : (
                <p className="break-all text-slate-300">Or share this link: {joinUrl}</p>
              )}
              <p className="text-slate-300">To play yourself too, open <strong>Play</strong>.</p>
            </div>
          )}
        </div>
        <div className="rounded border border-white/10 bg-black/20 p-4">
          <h2 className="mb-3 text-xl font-semibold">Host Controls</h2>
          <div className="flex flex-wrap gap-2">
            <button disabled={!state?.id || joinedPlayers < 2} onClick={() => control("game:start")} className="rounded bg-gold px-3 py-2 font-semibold text-ink">Start / Deal Cards</button>
            <button disabled={!state?.id} onClick={() => control("game:pause")} className="rounded bg-white/10 px-3 py-2">Pause/Resume</button>
            <button disabled={!state?.id} onClick={() => control("game:reset")} className="rounded bg-white/10 px-3 py-2">Reset</button>
            <button disabled={!state?.id} onClick={() => control("game:end")} className="rounded bg-rose-600 px-3 py-2">End</button>
          </div>
          {state?.status === "ended" && (
            <div className="mt-3 text-sm">
              <NewGameForm socket={socket} sessionId={state.id} defaultRounds={state.settings?.numberOfRounds} onError={handleError} />
            </div>
          )}
          {error && <p className="mt-3 rounded bg-rose-500/20 px-3 py-2 text-sm text-rose-200">{error}</p>}
          {state?.id && (
            <p className="mt-3 rounded bg-emerald-500/15 px-3 py-2 text-sm text-emerald-100">
              Cards are dealt only after the required players join and the host starts the game. Each player sees only their own 13 cards on the Play page.
            </p>
          )}
        </div>
        <div className="rounded border border-white/10 bg-black/20 p-4">
          <h2 className="mb-3 text-xl font-semibold">Registered Users</h2>
          <div className="grid gap-2">
            {users.map((user) => (
              <div key={user.id} className="rounded bg-white/5 px-3 py-2 text-sm">
                {[user.nickname, user.name, user.mobile, user.address].filter(Boolean).join(" · ")}
              </div>
            ))}
          </div>
        </div>
      </div>
      <aside className="grid gap-4 content-start">
        <div className="rounded border border-white/10 bg-black/20 p-4">
          <h2 className="mb-2 text-xl font-semibold">Active Game</h2>
          <p className="text-sm text-slate-300">Status: {state?.status || "No game"}</p>
          <p className="text-sm text-slate-300">Round: {state?.roundNumber || 0}</p>
          <p className="text-sm text-slate-300">Players: {joinedPlayers}/{requiredPlayers || "-"}</p>
        </div>
        {state?.players?.length > 0 && (
          <RoundsTable
            players={state.players.map((p) => ({ key: p.userId, name: p.nickname }))}
            rounds={state.history || []}
            totalRounds={state.settings?.numberOfRounds}
            ended={state.status === "ended"}
          />
        )}
        {state?.players?.length > 0 && (
          <div className="rounded border border-white/10 bg-black/20 p-4">
            <h2 className="mb-2 text-xl font-semibold">Seating Order</h2>
            <div className="grid gap-2">
              {state.players.map((player) => (
                <div key={player.userId} className="rounded bg-white/5 px-3 py-2 text-sm">
                  Seat {player.seatOrder}: {player.nickname} · {player.connected ? "connected" : "disconnected"} · {player.cardCount} cards
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </section>
  );
}
