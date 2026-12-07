// Ledger sheet: game date/time, player names (winner circled), one row of points per round, then totals.
// Lowest total wins once the game is over (all rounds played, or stopped by the host).
// players: [{ key, name }], rounds: [{ round, at?, points: { [key]: number } }]

// SQLite gives "YYYY-MM-DD HH:MM:SS" in UTC; the game sends ISO strings.
const toDate = (s) => (s ? new Date(/T/.test(s) ? s : `${s.replace(" ", "T")}Z`) : null);
const fmtDate = (s) => toDate(s)?.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) ?? "";
const fmtTime = (s) => toDate(s)?.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) ?? "";

export default function RoundsTable({ players = [], rounds = [], totalRounds, ended = false, startedAt, endedAt }) {
  const totals = Object.fromEntries(players.map((p) => [p.key, rounds.reduce((s, r) => s + (r.points[p.key] ?? 0), 0)]));
  const low = Math.min(...Object.values(totals));
  const winners = ended && rounds.length ? players.filter((p) => totals[p.key] === low) : [];
  const isWinner = (p) => winners.some((w) => w.key === p.key);
  const firstAt = startedAt || rounds[0]?.at;
  const lastAt = endedAt || rounds.at(-1)?.at;

  return (
    <div className="grid gap-2">
      {winners.length > 0 && (
        <p className="rounded bg-gold px-3 py-2 text-center font-semibold text-ink">
          🏆 {winners.length === 1 ? `${winners[0].name} wins` : `Tie: ${winners.map((w) => w.name).join(" & ")} win`} with {low} points (lowest after {rounds.length} round{rounds.length === 1 ? "" : "s"})
        </p>
      )}
      <div className="overflow-x-auto rounded border border-white/10 bg-black/30">
        <table className="w-full text-left text-sm">
          <thead>
            {firstAt && (
              <tr className="bg-white/5 text-slate-300">
                <th colSpan={players.length + 1} className="p-2 font-normal">
                  📅 {fmtDate(firstAt)} · {fmtTime(firstAt)}{lastAt && lastAt !== firstAt ? ` – ${fmtTime(lastAt)}` : ""}
                </th>
              </tr>
            )}
            <tr className="bg-white/10 text-slate-200">
              <th className="p-2">Round</th>
              {players.map((p) => (
                <th key={p.key} className="p-2 text-right">
                  <span className={isWinner(p) ? "inline-block rounded-full px-2 py-0.5 text-gold ring-2 ring-gold" : ""} title={isWinner(p) ? "Winner" : undefined}>
                    {p.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rounds.map((r) => (
              <tr key={r.round} className="border-t border-white/10">
                <td className="p-2">
                  {r.round}
                  {r.at && <span className="ml-2 text-xs text-slate-400">{fmtTime(r.at)}</span>}
                </td>
                {players.map((p) => <td key={p.key} className={`p-2 text-right ${r.points[p.key] === 0 ? "text-emerald-300" : ""}`}>{r.points[p.key] ?? "–"}</td>)}
              </tr>
            ))}
            {!rounds.length && <tr><td className="p-2 text-slate-400" colSpan={players.length + 1}>No rounds played yet.</td></tr>}
          </tbody>
          <tfoot className="border-t-2 border-white/20 font-semibold">
            <tr>
              <td className="p-2">Total{totalRounds ? ` (${rounds.length}/${totalRounds})` : ""}</td>
              {players.map((p) => <td key={p.key} className={`p-2 text-right ${isWinner(p) ? "text-gold" : ""}`}>{totals[p.key]}{isWinner(p) ? " 🏆" : ""}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
