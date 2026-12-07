import { motion } from "framer-motion";

const suitGlyph = { H: "♥", D: "♦", S: "♠", C: "♣" };
const isRed = (suit) => suit === "H" || suit === "D";

export function CardBack({ className = "" }) {
  return (
    <div className={`card-face rounded-lg border-2 border-white bg-[repeating-linear-gradient(45deg,#7f1d1d_0_6px,#991b1b_6px_12px)] shadow-lg ${className}`} />
  );
}

// A playing card face. `wild` marks cards of the wild-joker rank.
export default function Card({ card, selected = false, isNew = false, wild = false, onClick, className = "" }) {
  if (!card) return <div className={`card-face rounded-lg border-2 border-dashed border-white/25 ${className}`} />;

  const face = card.printedJoker ? (
    <div className="flex h-full flex-col items-center justify-center text-purple-700">
      <span className="text-2xl leading-none sm:text-3xl">★</span>
      <span className="mt-1 text-[0.55rem] font-bold tracking-widest sm:text-[0.65rem]">JOKER</span>
    </div>
  ) : (
    <div className={`relative h-full ${isRed(card.suit) ? "text-red-600" : "text-slate-900"}`}>
      <div className="absolute left-1 top-0.5 flex flex-col items-center leading-none">
        <span className="text-sm font-bold sm:text-base">{card.rank}</span>
        <span className="text-xs sm:text-sm">{suitGlyph[card.suit]}</span>
      </div>
      <span className="absolute inset-0 grid place-items-center text-3xl sm:text-4xl">{suitGlyph[card.suit]}</span>
      <div className="absolute bottom-0.5 right-1 flex rotate-180 flex-col items-center leading-none">
        <span className="text-sm font-bold sm:text-base">{card.rank}</span>
        <span className="text-xs sm:text-sm">{suitGlyph[card.suit]}</span>
      </div>
    </div>
  );

  return (
    <motion.div
      layout
      layoutId={card.id}
      onClick={onClick}
      animate={{ y: selected ? -18 : 0 }}
      transition={{ type: "spring", stiffness: 500, damping: 35 }}
      className={`card-face relative cursor-pointer select-none rounded-lg border border-slate-300 bg-white shadow-[0_2px_6px_rgba(0,0,0,0.45)] ${selected ? "ring-4 ring-gold" : isNew ? "ring-4 ring-sky-400" : ""} ${className}`}
    >
      {face}
      {wild && !card.printedJoker && (
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-purple-700 px-1.5 text-[0.55rem] font-bold text-white">JOKER</span>
      )}
      {isNew && !selected && (
        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-sky-500 px-1.5 text-[0.55rem] font-bold text-white">NEW</span>
      )}
    </motion.div>
  );
}
