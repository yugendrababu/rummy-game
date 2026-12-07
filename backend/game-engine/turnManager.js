function nextActiveIndex(players, currentIndex) {
  if (!players.length) return 0;
  for (let offset = 1; offset <= players.length; offset += 1) {
    const index = (currentIndex + offset) % players.length;
    if (!players[index].dropped) return index;
  }
  return currentIndex;
}

function activePlayers(players) {
  return players.filter((player) => !player.dropped);
}

module.exports = { nextActiveIndex, activePlayers };
