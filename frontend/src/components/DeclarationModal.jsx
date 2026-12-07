import Card from "./Card";

// Confirm a declaration: the finish card goes down, the other 13 cards are checked.
export default function DeclarationModal({ open, result, finishCard, maxPoints = 80, onClose, onDeclare }) {
  if (!open) return null;
  const missing = result && [
    result.pureCount < 1 && "a pure sequence",
    result.sequenceCount < 2 && "2 sequences",
    result.groupResults?.some((r) => !r.valid) && "every group valid"
  ].filter(Boolean).join(", ");

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#12231a] p-5 shadow-2xl">
        <h2 className="text-lg font-semibold">Declare and finish the round?</h2>
        <div className="mt-4 flex items-center gap-4">
          <Card card={finishCard} />
          <p className="text-sm text-slate-300">This card goes down as your finish card. Your other 13 cards are shown to the table.</p>
        </div>
        {!result ? (
          <p className="mt-4 text-sm text-slate-300">Checking your hand…</p>
        ) : result.valid ? (
          <p className="mt-4 rounded-lg bg-emerald-500/20 px-3 py-2 text-sm text-emerald-200">Your 13 cards are complete. Declare to win the round!</p>
        ) : (
          <p className="mt-4 rounded-lg bg-rose-500/20 px-3 py-2 text-sm text-rose-200">
            Not complete yet. Still need: {missing}. Declaring now is a wrong declaration and costs you {maxPoints} points.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button className="rounded-lg bg-white/10 px-4 py-2" onClick={onClose}>Keep playing</button>
          <button className={`rounded-lg px-4 py-2 font-semibold ${result?.valid ? "bg-gold text-ink" : "bg-rose-600 text-white"}`} disabled={!result} onClick={onDeclare}>
            {result?.valid ? "Declare" : "Declare anyway"}
          </button>
        </div>
      </div>
    </div>
  );
}
