const { isJoker } = require("./joker");

function nonJokers(cards, wildJoker) {
  return cards.filter((card) => !isJoker(card, wildJoker));
}

function isPureSequence(cards, wildJoker) {
  // Wild-rank cards count at their face value here; only printed jokers spoil a pure sequence.
  if (cards.length < 3 || cards.some((card) => card.printedJoker)) return false;
  const suit = cards[0].suit;
  if (suit === "JOKER" || cards.some((card) => card.suit !== suit)) return false;
  return hasConsecutiveRanks(cards.map((card) => card.sort));
}

function hasConsecutiveRanks(values) {
  const unique = [...new Set(values)].sort((a, b) => a - b);
  if (unique.length !== values.length) return false;
  const normal = unique.every((value, index) => index === 0 || value === unique[index - 1] + 1);
  if (normal) return true;
  const aceHigh = unique.map((value) => (value === 1 ? 14 : value)).sort((a, b) => a - b);
  return aceHigh.every((value, index) => index === 0 || value === aceHigh[index - 1] + 1);
}

function isImpureSequence(cards, wildJoker) {
  if (cards.length < 3) return false;
  if (isPureSequence(cards, wildJoker)) return true;
  const natural = nonJokers(cards, wildJoker);
  if (natural.length < 1) return false;
  const suit = natural[0].suit;
  if (suit === "JOKER" || natural.some((card) => card.suit !== suit)) return false;
  return canFillSequence(natural.map((card) => card.sort), cards.length);
}

function canFillSequence(values, totalLength) {
  const unique = [...new Set(values)];
  if (unique.length !== values.length) return false;
  const attempts = [
    unique.sort((a, b) => a - b),
    unique.map((value) => (value === 1 ? 14 : value)).sort((a, b) => a - b)
  ];
  return attempts.some((sorted) => {
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    return max - min + 1 <= totalLength;
  });
}

function isSet(cards, wildJoker) {
  if (cards.length < 3 || cards.length > 4) return false;
  const natural = nonJokers(cards, wildJoker);
  if (natural.length === 0) return true;
  const rank = natural[0].rank;
  const suits = new Set(natural.map((card) => card.suit));
  return natural.every((card) => card.rank === rank) && suits.size === natural.length;
}

function validateGroup(cards, wildJoker) {
  const pureSequence = isPureSequence(cards, wildJoker);
  const impureSequence = !pureSequence && isImpureSequence(cards, wildJoker);
  const set = !pureSequence && !impureSequence && isSet(cards, wildJoker);
  return {
    valid: pureSequence || impureSequence || set,
    pureSequence,
    impureSequence,
    set,
    points: cards.reduce((sum, card) => sum + (isJoker(card, wildJoker) ? 0 : card.value), 0)
  };
}

function validateDeclaration(groups, wildJoker) {
  const groupResults = groups.map((group) => validateGroup(group, wildJoker));
  const validGroups = groupResults.every((result) => result.valid);
  const sequenceCount = groupResults.filter((result) => result.pureSequence || result.impureSequence).length;
  const pureCount = groupResults.filter((result) => result.pureSequence).length;
  const valid = validGroups && sequenceCount >= 2 && pureCount >= 1;
  return {
    valid,
    reason: valid ? "Valid declaration" : "Declaration needs all valid groups, at least 2 sequences, and at least 1 pure sequence.",
    groupResults,
    sequenceCount,
    pureCount
  };
}

module.exports = {
  isPureSequence,
  isImpureSequence,
  isSet,
  validateGroup,
  validateDeclaration
};
