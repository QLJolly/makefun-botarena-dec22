// leaderboard-round-robin.js — every built-in bot against every other, each
// pair in both seat orders over a fixed seed set. League points: 3/1/0.

import { runDuel } from './duel-engine-sealed-bid.js';

export const LEADERBOARD_SEEDS = [11, 42, 97, 1234];

export function runRoundRobinLeaderboard(bots, seeds = LEADERBOARD_SEEDS) {
  const table = new Map(bots.map((bot) => [bot.id, {
    bot, played: 0, won: 0, drawn: 0, lost: 0, points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      // Both seat orders: A listed first, then B listed first, same seeds.
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        for (const seed of seeds) {
          const duel = runDuel(first, second, seed);
          duels.push(duel);
          for (const bot of [first, second]) {
            const row = table.get(bot.id);
            const other = bot === first ? second : first;
            row.played += 1;
            row.scoreFor += duel.totals[bot.id];
            row.scoreAgainst += duel.totals[other.id];
            if (duel.draw) { row.drawn += 1; row.points += 1; }
            else if (duel.winnerId === bot.id) { row.won += 1; row.points += 3; }
            else { row.lost += 1; }
          }
        }
      }
    }
  }
  const rows = [...table.values()].map((row) => ({
    ...row,
    avgScore: row.played ? row.scoreFor / row.played : 0,
  }));
  rows.sort((a, b) =>
    b.points - a.points || b.avgScore - a.avgScore || a.bot.name.localeCompare(b.bot.name));
  return { rows, duels, seeds };
}
