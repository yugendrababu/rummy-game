import { API_BASE } from "../api";
import { useEffect, useState } from "react";
import RoundsTable from "../components/RoundsTable";

export default function LedgerPage({ api, socket, sessionId }) {
  const [ledger, setLedger] = useState(null);
  const [error, setError] = useState("");

  // Load now, and again whenever a round ends.
  useEffect(() => {
    if (!sessionId) return undefined;
    const load = () => api(`/ledger/${sessionId}`).then(setLedger).catch((err) => setError(err.message));
    load();
    socket.on("ledger:update", load);
    return () => socket.off("ledger:update", load);
  }, [sessionId]);

  const scores = ledger?.scores || [];
  const names = [...new Set(scores.map((r) => r.nickname))];
  const rounds = [...new Set(scores.map((r) => r.round_number))].map((round) => ({
    round,
    at: scores.find((r) => r.round_number === round)?.ended_at,
    points: Object.fromEntries(scores.filter((r) => r.round_number === round).map((r) => [r.nickname, r.points]))
  }));

  if (!sessionId) return <section className="p-4 text-slate-300">Create or join a game to view its ledger.</section>;

  return (
    <section className="grid gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Ledger</h2>
        <div className="flex flex-wrap gap-2">
          {["csv", "pdf", "xlsx"].map((type) => (
            <a key={type} className="rounded bg-gold px-3 py-2 text-sm font-semibold text-ink" href={`${API_BASE}/api/ledger/${sessionId}/export/${type}`}>
              Export {type.toUpperCase()}
            </a>
          ))}
        </div>
      </div>
      {error && <p className="rounded bg-rose-500/20 px-3 py-2 text-sm text-rose-200">{error}</p>}
      <p className="text-sm text-slate-300">
        Game {sessionId} · {ledger?.session?.status === "ended" ? "finished" : "in progress"} · lowest total after all rounds wins
      </p>
      <RoundsTable
        players={names.map((n) => ({ key: n, name: n }))}
        rounds={rounds}
        totalRounds={ledger?.session?.numberOfRounds}
        ended={ledger?.session?.status === "ended"}
        startedAt={ledger?.session?.createdAt}
        endedAt={ledger?.session?.endedAt}
      />
      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Details</h3>
      <div className="overflow-x-auto rounded border border-white/10 bg-black/20">
        <table className="w-full min-w-[42rem] text-left text-sm">
          <thead className="bg-white/10 text-slate-300">
            <tr>
              <th className="p-3">Round</th>
              <th className="p-3">Player</th>
              <th className="p-3">Points</th>
              <th className="p-3">Reason</th>
              <th className="p-3">Dropped</th>
              <th className="p-3">Wrong Declare</th>
            </tr>
          </thead>
          <tbody>
            {(ledger?.scores || []).map((row, index) => (
              <tr key={index} className="border-t border-white/10">
                <td className="p-3">{row.round_number}</td>
                <td className="p-3">{row.nickname}</td>
                <td className="p-3">{row.points}</td>
                <td className="p-3">{row.reason}</td>
                <td className="p-3">{row.dropped ? "Yes" : "No"}</td>
                <td className="p-3">{row.wrong_declaration ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
