// duel-engine-sealed-bid.js — the deterministic BotArena duel engine.
// A duel is 30 sealed-bid delivery orders played twice (60 orders): leg 1 seats
// bot A left / bot B right, leg 2 swaps the seats, each leg starting both bots
// at 24 capacity. Same seed + same bots always produce the identical log.

export const ORDERS_PER_LEG = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 0; // fixed: the left seat (seat 1) wins equal bids

// mulberry32: small seeded PRNG, identical in every browser and in Node.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel, drawn only from the seed: size 1-5, ceiling 8-28.
export function generateOrders(seed) {
  const rng = mulberry32(seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_LEG; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21),
    });
  }
  return orders;
}

// Why a bid does or does not count. Returns null when the bid is valid.
export function bidProblem(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return 'pass';
  if (!Number.isInteger(bid)) return 'not an integer';
  if (capacityLeft < order.size) return 'not enough capacity';
  if (bid <= COST_PER_UNIT * order.size) return 'at or below cost';
  if (bid > order.ceiling) return 'above the ceiling';
  return null;
}

// One playing of the order sequence. seatBots[0] sits left and holds the fixed
// tie priority; seatBots[1] sits right. Bots only ever see their visible state.
export function runLeg(orders, seatBots, seed, leg) {
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  // Each seat gets its own seeded stream, so a random bot stays deterministic
  // and the stream follows the seat when the bots swap sides in leg 2.
  const streams = [0, 1].map((seat) =>
    mulberry32((seed ^ Math.imul(leg + 1, 0x9e3779b9) ^ Math.imul(seat + 1, 0x85ebca6b)) >>> 0));
  const entries = [];

  for (const order of orders) {
    const bids = [null, null];
    const problems = [null, null];
    for (let seat = 0; seat < 2; seat++) {
      const visibleState = {
        orderIndex: order.index,
        ordersTotal: ORDERS_PER_LEG,
        ordersLeft: ORDERS_PER_LEG - order.index,
        size: order.size,
        ceiling: order.ceiling,
        costPerUnit: COST_PER_UNIT,
        cost: COST_PER_UNIT * order.size,
        ownCapacity: capacity[seat],
        seat,
        leg,
        rng: streams[seat],
      };
      let bid = null;
      try {
        bid = seatBots[seat].bid(visibleState);
      } catch {
        bid = null; // a crashing bot passes; the duel log stays complete
      }
      bids[seat] = bid === undefined ? null : bid;
      problems[seat] = bidProblem(bids[seat], order, capacity[seat]);
    }

    const valid = problems.map((p) => p === null);
    let winnerSeat = null;
    let reason;
    if (valid[0] && valid[1]) {
      if (bids[0] === bids[1]) {
        winnerSeat = TIE_PRIORITY_SEAT;
        reason = 'tie-seat-priority';
      } else {
        winnerSeat = bids[0] < bids[1] ? 0 : 1;
        reason = 'lowest-valid-bid';
      }
    } else if (valid[0] || valid[1]) {
      winnerSeat = valid[0] ? 0 : 1;
      reason = 'only-valid-bid';
    } else {
      reason = 'no-valid-bid';
    }

    let profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - COST_PER_UNIT * order.size;
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }

    entries.push({
      leg,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: COST_PER_UNIT * order.size,
      bids,
      problems,
      valid,
      winnerSeat,
      reason,
      profit,
      capacityAfter: [...capacity],
      scoreAfter: [...score],
    });
  }
  return { leg, seatBotIds: seatBots.map((b) => b.id), entries, seatScores: [...score] };
}

// Full duel: the same 30 orders twice, seats swapped, capacity reset per leg.
// Totals are per bot (not per seat); higher total wins, equal totals draw.
export function runDuel(botA, botB, seed) {
  if (botA.id === botB.id) {
    // Totals are keyed by bot id, so a bot cannot duel itself; the UI picks
    // a different opponent instead of silently corrupting the score.
    throw new Error(`A bot cannot duel itself (${botA.id} vs ${botB.id}).`);
  }
  const orders = generateOrders(seed);
  const legs = [
    runLeg(orders, [botA, botB], seed, 0),
    runLeg(orders, [botB, botA], seed, 1),
  ];
  const totals = {
    [botA.id]: legs[0].seatScores[0] + legs[1].seatScores[1],
    [botB.id]: legs[0].seatScores[1] + legs[1].seatScores[0],
  };
  const winnerId = totals[botA.id] === totals[botB.id]
    ? null
    : totals[botA.id] > totals[botB.id] ? botA.id : botB.id;
  const duel = {
    seed,
    botIds: [botA.id, botB.id],
    orders,
    legs,
    totals,
    winnerId,
    draw: winnerId === null,
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

// Canonical JSON of everything that decides the result — the hashed form.
export function canonicalDuelLog(duel) {
  return JSON.stringify({
    seed: duel.seed,
    bots: duel.botIds,
    orders: duel.orders.map((o) => [o.size, o.ceiling]),
    legs: duel.legs.map((leg) => leg.entries.map((e) => [
      e.bids[0], e.bids[1], e.winnerSeat, e.profit,
      e.capacityAfter[0], e.capacityAfter[1], e.scoreAfter[0], e.scoreAfter[1],
    ])),
    totals: duel.botIds.map((id) => duel.totals[id]),
  });
}

// FNV-1a 32-bit over the canonical log: the short hash shown beside the seed.
export function hashDuelLog(duel) {
  const text = canonicalDuelLog(duel);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Human sentence for the replay screen: why this order went the way it did.
export function explainOrder(entry, seatNames) {
  const [left, right] = seatNames;
  const bidText = (seat) => entry.bids[seat] === null
    ? `${seatNames[seat]} passed`
    : `${seatNames[seat]} bid ${entry.bids[seat]}${entry.valid[seat] ? '' : ` (invalid: ${entry.problems[seat]})`}`;
  if (entry.reason === 'no-valid-bid') {
    return `No valid bid — ${bidText(0)}, ${bidText(1)}. Cost is ${entry.cost} against a ceiling of ${entry.ceiling}, so the order goes to nobody and no capacity is spent.`;
  }
  const winner = seatNames[entry.winnerSeat];
  const loserSeat = 1 - entry.winnerSeat;
  if (entry.reason === 'tie-seat-priority') {
    return `Both bid ${entry.bids[0]}. Equal bids go to the fixed seat priority — seat 1 (left, ${left}) — so ${winner} wins the tie, spends ${entry.size} capacity and earns ${entry.bids[entry.winnerSeat]} − ${entry.cost} = +${entry.profit}. ${right} keeps its capacity.`;
  }
  if (entry.reason === 'only-valid-bid') {
    return `${bidText(loserSeat)}, so ${winner}'s ${entry.bids[entry.winnerSeat]} is the only valid bid. ${winner} spends ${entry.size} capacity and earns ${entry.bids[entry.winnerSeat]} − ${entry.cost} = +${entry.profit}.`;
  }
  return `Lowest valid bid wins: ${winner} bid ${entry.bids[entry.winnerSeat]} against ${entry.bids[loserSeat]}. ${winner} spends ${entry.size} capacity and earns ${entry.bids[entry.winnerSeat]} − ${entry.cost} = +${entry.profit}; ${seatNames[loserSeat]} bid too high and keeps its capacity.`;
}
