function dealCards(deck, playerIds, cardsPerPlayer = 13) {
  const hands = Object.fromEntries(playerIds.map((id) => [id, []]));
  const stock = [...deck];
  for (let i = 0; i < cardsPerPlayer; i += 1) {
    for (const playerId of playerIds) {
      const card = stock.shift();
      if (!card) throw new Error("Not enough cards to deal");
      hands[playerId].push(card);
    }
  }
  const firstOpen = stock.shift();
  return { hands, closedDeck: stock, openPile: firstOpen ? [firstOpen] : [] };
}

module.exports = { dealCards };
