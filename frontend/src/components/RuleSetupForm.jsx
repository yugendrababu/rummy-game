import { useState } from "react";

export default function RuleSetupForm({ onCreate }) {
  const [settings, setSettings] = useState({
    numberOfPlayers: 2,
    numberOfRounds: 1,
    pointsSystem: "points",
    numberOfDecks: 2,
    jokerRules: "printed-and-wild",
    wildJokerVisibility: "open",
    allowDrops: "yes",
    firstDrop: 20,
    middleDrop: 40,
    maximumPoints: 80,
    hurryAfterSeconds: 60
  });

  const update = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate({
          ...settings,
          numberOfPlayers: Number(settings.numberOfPlayers),
          numberOfRounds: Number(settings.numberOfRounds),
          numberOfDecks: Number(settings.numberOfDecks),
          maximumPoints: Number(settings.maximumPoints),
          hurryAfterSeconds: Number(settings.hurryAfterSeconds),
          allowDrops: settings.allowDrops === "yes",
          dropRules: { firstDrop: Number(settings.firstDrop), middleDrop: Number(settings.middleDrop) }
        });
      }}
    >
      {[
        ["numberOfPlayers", "Players"],
        ["numberOfRounds", "Rounds"],
        ["numberOfDecks", "Decks"],
        ["maximumPoints", "Maximum points"],
        ...(settings.allowDrops === "yes" ? [["firstDrop", "First drop points"], ["middleDrop", "Middle drop points"]] : []),
        ["hurryAfterSeconds", "Show \"please play\" after (seconds, 10 to 120)", 10, 120]
      ].map(([key, label, min = 0, max]) => (
        <label key={key} className="grid gap-1 text-sm">
          <span className="text-slate-300">{label}</span>
          <input className="rounded bg-white/10 px-3 py-2 text-white outline-none ring-1 ring-white/10 focus:ring-gold" type="number" min={min} max={max} value={settings[key]} onChange={(e) => update(key, e.target.value)} />
        </label>
      ))}
      <label className="grid gap-1 text-sm">
        <span className="text-slate-300">Points system</span>
        <select className="rounded bg-white/10 px-3 py-2 text-white outline-none ring-1 ring-white/10" value={settings.pointsSystem} onChange={(e) => update("pointsSystem", e.target.value)}>
          <option value="points">Points rummy</option>
          <option value="round-ledger">Round ledger only</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-slate-300">Joker rules</span>
        <select className="rounded bg-white/10 px-3 py-2 text-white outline-none ring-1 ring-white/10" value={settings.jokerRules} onChange={(e) => update("jokerRules", e.target.value)}>
          <option value="printed-and-wild">Printed + wild joker</option>
          <option value="wild-only">Wild joker only</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-slate-300">Wild joker card</span>
        <select className="rounded bg-white/10 px-3 py-2 text-white outline-none ring-1 ring-white/10" value={settings.wildJokerVisibility} onChange={(e) => update("wildJokerVisibility", e.target.value)}>
          <option value="open">Open: everyone sees it from the start</option>
          <option value="closed">Closed: each player sees it after making a pure sequence</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-slate-300">Drops</span>
        <select className="rounded bg-white/10 px-3 py-2 text-white outline-none ring-1 ring-white/10" value={settings.allowDrops} onChange={(e) => update("allowDrops", e.target.value)}>
          <option value="yes">Allowed</option>
          <option value="no">Not allowed: everyone plays to the end</option>
        </select>
      </label>
      <button className="rounded bg-gold px-4 py-2 font-semibold text-ink md:col-span-2">Create Game</button>
    </form>
  );
}
