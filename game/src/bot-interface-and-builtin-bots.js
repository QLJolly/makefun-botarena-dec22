// bot-interface-and-builtin-bots.js — the bot interface and the six built-in bots.
//
// BOT INTERFACE: a bot is an object { id, name, tagline, bid(visibleState) }.
// bid() receives ONLY what a bot may see on one order and returns one hidden
// integer bid, or null to pass:
//   visibleState = {
//     orderIndex,   // 0..29 within this leg
//     ordersTotal,  // always 30
//     ordersLeft,   // orders remaining in this leg, including this one
//     size,         // capacity units this order needs, 1..5
//     ceiling,      // most points the order pays, 8..28
//     costPerUnit,  // always 3
//     cost,         // 3 * size; a valid bid must be above this
//     ownCapacity,  // your capacity left this leg (starts at 24)
//     seat,         // 0 = left (wins ties), 1 = right
//     leg,          // 0 or 1; seats swap between legs
//     rng,          // seeded PRNG () -> [0,1); use it, never the unseeded global RNG,
//                   // so the same seed always replays the same duel
//   }
// A bid counts only if cost < bid <= ceiling and ownCapacity >= size.
// Lowest valid bid wins; equal bids go to seat 0. Winner earns bid - cost.
// To add a bot: write one object like the ones below and add it to BUILTIN_BOTS.

function headroom(state) {
  return state.ceiling - state.cost; // most profit this order can pay
}
function canServe(state) {
  return state.ownCapacity >= state.size && headroom(state) > 0;
}
function clampBid(state, wanted) {
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(wanted)));
}

// Sprint — bids a whisker over cost to win volume; capacity is the limit.
export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  tagline: 'Low bids, wins volume',
  bid(state) {
    if (!canServe(state)) return null;
    return clampBid(state, state.cost + Math.max(2, state.size));
  },
};

// Marge — bids for margin per unit and walks away from thin orders.
export const margeBot = {
  id: 'marge',
  name: 'Marge',
  tagline: 'Margin first, passes thin orders',
  bid(state) {
    if (!canServe(state)) return null;
    if (headroom(state) < state.size) return null; // under 1 point per unit
    return clampBid(state, state.cost + Math.ceil(state.size * 1.8));
  },
};

// Taktik v1 — the old fixed rule: always ask half the headroom. Kept so the
// version comparison can measure v2 against it on identical seeds.
export const taktikV1Bot = {
  id: 'taktik-v1',
  name: 'Taktik v1',
  tagline: 'Fixed rule: half the headroom',
  bid(state) {
    if (!canServe(state)) return null;
    if (headroom(state) < state.size) return null;
    return clampBid(state, state.cost + Math.ceil(headroom(state) / 2));
  },
};

// Taktik v2 — adapts to capacity versus orders left: selective while capacity
// is scarce relative to the orders still coming, hungry when capacity would
// otherwise expire unused at the end of the leg.
export const taktikBot = {
  id: 'taktik',
  name: 'Taktik',
  tagline: 'Adapts to capacity & orders left (v2)',
  bid(state) {
    if (!canServe(state)) return null;
    const room = headroom(state);
    const density = room / state.size; // best profit per capacity unit
    // Capacity we could still spend if we won average orders from here on.
    const spendable = Math.min(state.ownCapacity, state.ordersLeft * 3);
    const surplus = state.ownCapacity - spendable; // capacity at risk of expiring
    const late = state.ordersLeft <= 6;
    if (!late && density < 0.8 && surplus <= 0) return null; // save scarce capacity
    // Shade: ask a bigger share of the headroom when capacity is scarce,
    // a smaller share (bid lower, win more) when it must be spent.
    let share = 0.55;
    if (surplus > 4 || late) share = 0.18;
    else if (surplus > 0) share = 0.32;
    else if (state.ownCapacity <= state.ordersLeft * 0.7) share = 0.72;
    if (density >= 2.4) share = Math.min(share + 0.15, 0.8); // rich order, still ask
    return clampBid(state, state.cost + Math.max(1, Math.ceil(room * share)));
  },
};

// Zufall-fix — seeded pseudo-random bids; "fix" because state.rng is seeded,
// so every replay of the same seed rolls exactly the same numbers.
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'Seeded random bids, replayable',
  bid(state) {
    if (!canServe(state)) return null;
    if (state.rng() < 0.15) return null;
    return clampBid(state, state.cost + 1 + Math.floor(state.rng() * headroom(state)));
  },
};

// Dichte — value-density hunter: only spends capacity where the ceiling pays
// well per unit, then bids firmly to actually take those orders.
export const dichteBot = {
  id: 'dichte',
  name: 'Dichte',
  tagline: 'Only rich profit-per-unit orders',
  bid(state) {
    if (!canServe(state)) return null;
    const density = headroom(state) / state.size;
    const desperate = state.ordersLeft <= 4 && state.ownCapacity >= state.size * 2;
    if (density < 1.6 && !desperate) return null;
    return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * 0.4)));
  },
};

// Tresor — capacity hoarder: sits out the early orders unless one is rich,
// then spends the vault down aggressively in the last third of the leg.
export const tresorBot = {
  id: 'tresor',
  name: 'Tresor',
  tagline: 'Hoards capacity, spends late',
  bid(state) {
    if (!canServe(state)) return null;
    const density = headroom(state) / state.size;
    if (state.orderIndex < 12 && density < 2.2) return null;
    if (state.orderIndex < 20 && density < 1.2) return null;
    const share = state.ordersLeft <= 8 ? 0.12 : 0.3;
    return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * share)));
  },
};

// The league roster. Taktik v1 is not in the league; it exists for comparison.
export const BUILTIN_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot, dichteBot, tresorBot];

export function botById(id) {
  return [...BUILTIN_BOTS, taktikV1Bot].find((bot) => bot.id === id) ?? null;
}
