// Headless engine tests: node tests/engine.test.mjs
import assert from 'node:assert/strict';
import { runDuel, generateOrders, hashDuelLog, ORDERS_PER_LEG, START_CAPACITY } from '../game/src/duel-engine-sealed-bid.js';
import { BUILTIN_BOTS, taktikBot, margeBot, botById } from '../game/src/bot-interface-and-builtin-bots.js';
import { runRoundRobinLeaderboard } from '../game/src/leaderboard-round-robin.js';
import { compareBotVersions } from '../game/src/version-comparison.js';
import { exportDuelLogJson, importDuelLogJson } from '../game/src/duel-log-export-import-json.js';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// Determinism: same seed + bots => identical hash and identical log.
const d1 = runDuel(taktikBot, margeBot, 42);
const d2 = runDuel(taktikBot, margeBot, 42);
ok(d1.hash === d2.hash, 'same seed twice gives identical hash');
ok(JSON.stringify(d1.legs) === JSON.stringify(d2.legs), 'same seed twice gives identical legs');
ok(runDuel(taktikBot, margeBot, 43).hash !== d1.hash, 'different seed gives different hash');
ok(hashDuelLog(d1) === d1.hash, 'hash recomputes from the log');

// Orders in range; seat-swap legs both present, capacity reset per leg.
const orders = generateOrders(42);
ok(orders.length === ORDERS_PER_LEG, '30 orders per leg');
ok(orders.every((o) => o.size >= 1 && o.size <= 5 && o.ceiling >= 8 && o.ceiling <= 28), 'order ranges');
ok(d1.legs.length === 2 && d1.legs[0].entries.length === 30 && d1.legs[1].entries.length === 30, '60 orders over two legs');
ok(d1.legs[0].seatBotIds.join() === 'taktik,marge' && d1.legs[1].seatBotIds.join() === 'marge,taktik', 'seats swapped in leg 2');
ok(JSON.stringify(d1.legs[0].entries.map((e) => [e.size, e.ceiling])) ===
   JSON.stringify(d1.legs[1].entries.map((e) => [e.size, e.ceiling])), 'same order sequence both legs');

// Rules over every pairing and several seeds.
for (const a of BUILTIN_BOTS) {
  for (const b of BUILTIN_BOTS) {
    if (a === b) continue;
    for (const seed of [1, 7, 42, 99, 2026]) {
      const duel = runDuel(a, b, seed);
      for (const leg of duel.legs) {
        const spent = [0, 0];
        for (const e of leg.entries) {
          ok(e.capacityAfter.every((c) => c >= 0 && c <= START_CAPACITY), 'capacity never negative');
          e.bids.forEach((bid, seat) => {
            if (e.valid[seat]) {
              ok(Number.isInteger(bid) && bid > e.cost && bid <= e.ceiling, 'valid bid in range');
            }
          });
          if (e.winnerSeat !== null) {
            ok(e.profit === e.bids[e.winnerSeat] - e.cost, 'winner profit = bid - cost');
            ok(e.valid[e.winnerSeat], 'winner bid was valid');
            spent[e.winnerSeat] += e.size;
            const loser = 1 - e.winnerSeat;
            if (e.valid[loser]) ok(e.bids[e.winnerSeat] <= e.bids[loser], 'winner bid is lowest valid');
            if (e.valid[loser] && e.bids[0] === e.bids[1]) ok(e.winnerSeat === 0, 'tie goes to seat 0');
          } else {
            ok(!e.valid[0] && !e.valid[1] && e.profit === 0, 'no winner only when no valid bid');
          }
        }
        ok(spent[0] <= START_CAPACITY && spent[1] <= START_CAPACITY, 'capacity spent within budget');
      }
      const totalA = duel.legs[0].seatScores[0] + duel.legs[1].seatScores[1];
      const totalB = duel.legs[0].seatScores[1] + duel.legs[1].seatScores[0];
      ok(duel.totals[a.id] === totalA && duel.totals[b.id] === totalB, 'totals are per bot across legs');
      ok(duel.draw === (totalA === totalB), 'equal totals draw');
    }
  }
}

// Leaderboard consistency.
const lb = runRoundRobinLeaderboard(BUILTIN_BOTS);
const sumW = lb.rows.reduce((s, r) => s + r.won, 0);
const sumL = lb.rows.reduce((s, r) => s + r.lost, 0);
ok(sumW === sumL, 'leaderboard sum W = sum L');
ok(lb.rows.every((r) => r.played === r.won + r.drawn + r.lost), 'played = W+D+L');
ok(lb.rows.every((r) => r.points === 3 * r.won + r.drawn), 'points = 3W + D');
ok(lb.duels.length === 15 * 2 * 4, 'each pair both seat orders over 4 seeds');

// Version comparison runs and finds changed orders.
const cmp = compareBotVersions(botById('taktik-v1'), taktikBot,
  ['sprint', 'marge', 'dichte'].map(botById));
ok(cmp.x.played === 15 && cmp.y.played === 15, 'comparison plays 15 duels each');
ok(cmp.changedOrders.length > 0, 'comparison lists changed orders');
ok(Math.abs(cmp.avgScoreDiff - (cmp.y.avgScore - cmp.x.avgScore)) < 1e-9, 'diff consistent');

// Export/import round-trip reproduces the hash; tampering is caught.
const json = exportDuelLogJson(d1);
const back = importDuelLogJson(json);
ok(back.hash === d1.hash && back.totals.taktik === d1.totals.taktik, 'export/import round-trip');
assert.throws(() => importDuelLogJson(json.replace(d1.hash, 'deadbeef')), /Hash mismatch/);
checks++;
assert.throws(() => importDuelLogJson('{"app":"other"}'), /Not a BotArena/);
checks++;
assert.throws(() => runDuel(taktikBot, taktikBot, 42), /cannot duel itself/);
checks++;

console.log(`ALL TESTS PASSED (${checks} checks)`);
console.log(`example: Taktik vs Marge seed 42 -> ${d1.totals.taktik}:${d1.totals.marge}, hash #${d1.hash}`);
console.log('leaderboard:', lb.rows.map((r) => `${r.bot.name} ${r.points}pts`).join(' · '));
