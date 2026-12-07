import { useState } from "react";

// Host-only: after a game ends, start a fresh one with the same players and rules. Everyone's screen follows.
export default function NewGameForm({ socket, sessionId, defaultRounds = 1, onError }) {
  const [rounds, setRounds] = useState(defaultRounds);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        socket.emit("game:rematch", { sessionId, numberOfRounds: Number(rounds), adminToken: localStorage.getItem("adminToken") }, (res) => {
          if (!res?.ok) onError?.(res?.error || "Could not start a new game");
        });
      }}
    >
      <label className="flex items-center gap-1 text-slate-300">
        Rounds
        <input type="number" min="1" max="50" required value={rounds} onChange={(e) => setRounds(e.target.value)} className="w-16 rounded bg-white/10 px-2 py-1 text-white" />
      </label>
      <button className="rounded bg-gold px-3 py-1 font-semibold text-ink">New game, same players</button>
    </form>
  );
}
