function selectWildJoker(cards) {
  const natural = cards.find((card) => !card.printedJoker);
  if (!natural) throw new Error("Cannot select wild joker from printed jokers only");
  return natural;
}

function isJoker(card, wildJoker) {
  if (!card) return false;
  return card.printedJoker || (wildJoker && !card.printedJoker && card.rank === wildJoker.rank);
}

module.exports = { selectWildJoker, isJoker };
