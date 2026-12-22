// duel-log-export-import-json.js — export a full duel log as JSON and import
// one back. Import re-runs the duel from its seed and bots and checks the
// hash, so a tampered or stale log is caught instead of silently replayed.

import { runDuel, hashDuelLog } from './duel-engine-sealed-bid.js';
import { botById } from './bot-interface-and-builtin-bots.js';

export function exportDuelLogJson(duel) {
  return JSON.stringify({
    app: 'botarena',
    logVersion: 1,
    seed: duel.seed,
    bots: duel.botIds,
    hash: duel.hash,
    totals: duel.totals,
    winner: duel.winnerId,
    orders: duel.orders.map((o) => ({ size: o.size, ceiling: o.ceiling })),
    legs: duel.legs.map((leg) => ({
      leg: leg.leg,
      seats: leg.seatBotIds,
      entries: leg.entries.map((e) => ({
        order: e.orderIndex,
        size: e.size,
        ceiling: e.ceiling,
        bids: e.bids,
        winnerSeat: e.winnerSeat,
        reason: e.reason,
        profit: e.profit,
        capacityAfter: e.capacityAfter,
        scoreAfter: e.scoreAfter,
      })),
    })),
  }, null, 2);
}

export function importDuelLogJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  if (!data || data.app !== 'botarena' || !Array.isArray(data.bots) || data.bots.length !== 2) {
    throw new Error('Not a BotArena duel log (missing app/bots fields).');
  }
  const [botA, botB] = data.bots.map(botById);
  if (!botA || !botB) throw new Error(`Unknown bot id in log: ${data.bots.join(', ')}`);
  if (!Number.isInteger(data.seed)) throw new Error('Log seed is not an integer.');
  const duel = runDuel(botA, botB, data.seed);
  if (data.hash && data.hash !== duel.hash) {
    throw new Error(`Hash mismatch: log says #${data.hash}, re-running seed ${data.seed} gives #${duel.hash}. The log was edited or the bots changed.`);
  }
  if (hashDuelLog(duel) !== duel.hash) throw new Error('Internal hash check failed.');
  return duel;
}
