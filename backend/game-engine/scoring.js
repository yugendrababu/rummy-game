const { validateGroup } = require("./validator");
const { isJoker } = require("./joker");

function cardPoints(cards, wildJoker) {
  return cards.reduce((sum, card) => sum + (isJoker(card, wildJoker) ? 0 : card.value), 0);
}

function scoreHand(groups, wildJoker, maxPoints = 80) {
  const results = groups.map((group) => ({ group, result: validateGroup(group, wildJoker) }));
  const hasPure = results.some(({ result }) => result.pureSequence);
  if (!hasPure) {
    return Math.min(maxPoints, cardPoints(groups.flat(), wildJoker));
  }
  // Sets and impure sequences only count as melds once there are 2 sequences; before that only the pure sequence is safe.
  const sequences = results.filter(({ result }) => result.pureSequence || result.impureSequence).length;
  const counted = results.filter(({ result }) => (sequences >= 2 ? !result.valid : !result.pureSequence)).flatMap(({ group }) => group);
  return Math.min(maxPoints, cardPoints(counted, wildJoker));
}

function dropPenalty(kind, rules = {}) {
  if (kind === "first") return Number(rules.firstDrop ?? 20);
  return Number(rules.middleDrop ?? 40);
}

module.exports = { cardPoints, scoreHand, dropPenalty };
