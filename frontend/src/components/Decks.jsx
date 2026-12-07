import Card, { CardBack } from "./Card";

// Closed deck (with the wild joker tucked under it, as at a real table) and the open pile.
export default function Decks({ state, canDraw, canDiscard, onDrawClosed, onDrawOpen, onDiscard }) {
  const glow = "ring-4 ring-gold ring-offset-2 ring-offset-table animate-pulse";
  return (
    <div className="flex items-end justify-center gap-16 sm:gap-24">
      <div className="text-center">
        <div className="relative">
          {state?.wildJoker && (
            <div className="absolute left-8 top-3 rotate-90 sm:left-10" title="Wild joker">
              <Card card={state.wildJoker} />
            </div>
          )}
          {state?.wildJokerHidden && (
            <div className="absolute left-8 top-3 rotate-90 sm:left-10" title="Closed wild joker">
              <CardBack />
            </div>
          )}
          <button type="button" onClick={onDrawClosed} disabled={!canDraw} className="relative block disabled:opacity-100">
            <CardBack className="absolute left-1 top-1" />
            <CardBack className={`relative ${canDraw ? glow : ""}`} />
          </button>
        </div>
        <span className="mt-2 block text-xs text-slate-200">Deck ({state?.closedCount || 0})</span>
        {state?.wildJoker && <span className="block text-xs text-purple-200">Wild: every {state.wildJoker.rank}</span>}
        {state?.wildJokerHidden && <span className="block max-w-[9rem] text-xs text-purple-200">Wild joker closed: make a pure sequence to see it</span>}
      </div>

      <div className="text-center">
        <button
          type="button"
          onClick={() => (canDiscard ? onDiscard() : onDrawOpen())}
          disabled={!canDraw && !canDiscard}
          onDragOver={(e) => canDiscard && e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (canDiscard) onDiscard(e.dataTransfer.getData("text/card")); }}
          className={`block rounded-lg disabled:opacity-100 ${canDraw && state?.openTop ? glow : ""} ${canDiscard ? "outline-dashed outline-4 outline-offset-4 outline-rose-300" : ""}`}
        >
          <Card card={state?.openTop} />
        </button>
        <span className="mt-2 block text-xs text-slate-200">{canDiscard ? "Discard here" : "Open pile"}</span>
      </div>
    </div>
  );
}
