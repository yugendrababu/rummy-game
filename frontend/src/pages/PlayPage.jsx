import { useState } from "react";

// One screen to get into a game: nickname (first time only) + game code.
export default function PlayPage({ api, socket, user, setUser, sessionId, setSessionId, setState }) {
  const [nickname, setNickname] = useState("");
  const [adult, setAdult] = useState(false);
  const [code, setCode] = useState(sessionId || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function join(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const player = user || await api("/users", { method: "POST", body: JSON.stringify({ nickname, adult }) });
      if (!user) setUser(player);
      const res = await new Promise((resolve) => socket.emit("player:join", { sessionId: code, userId: player.id, token: player.token }, resolve));
      if (!res?.ok) throw new Error(res?.error || "Unable to join");
      setSessionId(res.state.id);
      setState(res.state);
    } catch (err) {
      // A saved player the server no longer knows: ask for a name again.
      if (err.message.startsWith("Player login expired")) {
        switchPlayer();
        setError("Please enter your name again.");
      } else {
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  function switchPlayer() {
    localStorage.removeItem("user");
    setUser(null);
  }

  const input = "rounded bg-white/10 px-3 py-3 text-lg outline-none ring-1 ring-white/10 focus:ring-gold";

  return (
    <section className="mx-auto grid max-w-md gap-4 p-4">
      <h2 className="text-2xl font-semibold">{user ? "Join a game" : "Register and join"}</h2>
      <form onSubmit={join} className="grid gap-4 rounded border border-white/10 bg-black/20 p-4">
        {user ? (
          <div className="grid gap-2 text-sm text-slate-300">
            <p>Playing as <strong className="text-white">{user.nickname}</strong></p>
            <button type="button" onClick={switchPlayer} className="rounded border border-white/20 px-3 py-2 text-white hover:bg-white/10">
              New player? Register here
            </button>
          </div>
        ) : (
          <>
            <label className="grid gap-1 text-sm">
              <span className="text-slate-300">Your name at the table</span>
              <input className={input} value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="e.g. Ravi" minLength={2} maxLength={30} required autoFocus />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required className="h-5 w-5" />
              <span>I am 18 or older</span>
            </label>
          </>
        )}
        <label className="grid gap-1 text-sm">
          <span className="text-slate-300">Game code from the host</span>
          <input className={`${input} text-center font-mono text-2xl uppercase tracking-[0.4em]`} value={code} onChange={(e) => setCode(e.target.value.trim().toUpperCase())} placeholder="ABCD" maxLength={8} required autoFocus={Boolean(user)} />
        </label>
        {error && <p className="rounded bg-rose-500/20 px-3 py-2 text-sm text-rose-200">{error}</p>}
        <button disabled={busy} className="rounded bg-gold px-4 py-3 text-lg font-semibold text-ink disabled:opacity-60">{busy ? "Joining..." : "Join game"}</button>
      </form>
    </section>
  );
}
