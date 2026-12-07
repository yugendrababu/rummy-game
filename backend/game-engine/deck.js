const SUITS = ["S", "H", "D", "C"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function rankValue(rank) {
  if (rank === "A") return 1;
  if (["J", "Q", "K"].includes(rank)) return 10;
  return Number(rank);
}

function sortValue(rank) {
  if (rank === "A") return 1;
  if (rank === "J") return 11;
  if (rank === "Q") return 12;
  if (rank === "K") return 13;
  return Number(rank);
}

function createDeck(deckCount = 2) {
  const cards = [];
  for (let deck = 1; deck <= deckCount; deck += 1) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({
          id: `${deck}-${suit}-${rank}`,
          deck,
          suit,
          rank,
          value: rankValue(rank),
          sort: sortValue(rank),
          printedJoker: false
        });
      }
    }
    cards.push({ id: `${deck}-PJ-1`, deck, suit: "JOKER", rank: "PJ", value: 0, sort: 0, printedJoker: true });
    cards.push({ id: `${deck}-PJ-2`, deck, suit: "JOKER", rank: "PJ", value: 0, sort: 0, printedJoker: true });
  }
  return cards;
}

module.exports = { SUITS, RANKS, createDeck, rankValue, sortValue };
