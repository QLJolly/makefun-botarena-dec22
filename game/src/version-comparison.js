// version-comparison.js — bot version X vs version Y against the same three
// opponents on the same seeds, with every order whose result changed listed.

import { runDuel } from './duel-engine-sealed-bid.js';

export const COMPARISON_SEEDS = [42, 7, 99, 123, 2026];

// Flatten a duel to per-order outcomes from the hero bot's point of view, so
// the v1 run and the v2 run line up order by order (same seeds, same orders).
function heroOutcomes(duel, heroId) {
  const out = [];
  for (const leg of duel.legs) {
    const heroSeat = leg.seatBotIds.indexOf(heroId);
    for (const entry of leg.entries) {
      out.push({
        leg: leg.leg,
        orderIndex: entry.orderIndex,
        size: entry.size,
        ceiling: entry.ceiling,
        heroBid: entry.bids[heroSeat],
        oppBid: entry.bids[1 - heroSeat],
        heroWon: entry.winnerSeat === heroSeat,
        oppWon: entry.winnerSeat === 1 - heroSeat,
        heroProfit: entry.winnerSeat === heroSeat ? entry.profit : 0,
      });
    }
  }
  return out;
}

function summarise(duels, heroId) {
  const s = { played: duels.length, won: 0, drawn: 0, lost: 0, totalScore: 0 };
  for (const duel of duels) {
    s.totalScore += duel.totals[heroId];
    if (duel.draw) s.drawn += 1;
    else if (duel.winnerId === heroId) s.won += 1;
    else s.lost += 1;
  }
  s.avgScore = s.played ? s.totalScore / s.played : 0;
  return s;
}

export function compareBotVersions(versionX, versionY, opponents, seeds = COMPARISON_SEEDS) {
  const perOpponent = [];
  const changedOrders = [];
  const allX = [];
  const allY = [];

  for (const opponent of opponents) {
    const duelsX = seeds.map((seed) => runDuel(versionX, opponent, seed));
    const duelsY = seeds.map((seed) => runDuel(versionY, opponent, seed));
    allX.push(...duelsX);
    allY.push(...duelsY);
    perOpponent.push({
      opponent,
      x: summarise(duelsX, versionX.id),
      y: summarise(duelsY, versionY.id),
    });
    seeds.forEach((seed, k) => {
      const before = heroOutcomes(duelsX[k], versionX.id);
      const after = heroOutcomes(duelsY[k], versionY.id);
      before.forEach((b, idx) => {
        const a = after[idx];
        if (b.heroWon !== a.heroWon || b.oppWon !== a.oppWon || b.heroProfit !== a.heroProfit) {
          changedOrders.push({ opponent, seed, before: b, after: a });
        }
      });
    });
  }

  const x = summarise(allX, versionX.id);
  const y = summarise(allY, versionY.id);
  return {
    versionX, versionY, opponents, seeds, perOpponent, changedOrders,
    x, y,
    avgScoreDiff: y.avgScore - x.avgScore,
    totalScoreDiff: y.totalScore - x.totalScore,
  };
}
