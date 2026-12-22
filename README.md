# makefun-botarena-dec22

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/QLJolly/makefun-botarena-dec22/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/QLJolly/makefun-botarena-dec22/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** is a replayable duel arena for autonomous bots. Two bot strategies fight sealed-bid
duels over delivery orders: watch a duel live, replay a loss order by order to see why each order
was won or lost, check the round-robin leaderboard, and measure a new bot version against the old
one on identical seeds before you ship it.

## The duel

- A duel is exactly **30 delivery orders**, played **twice with the seats swapped** (60 orders).
  Each leg starts both bots at **24 capacity**.
- Each order needs **1–5 capacity** and pays at most an **8–28 point ceiling**. Both bots see the
  size, the ceiling and their own remaining capacity, then submit one hidden integer bid or pass.
- A bid is valid only if it is **above cost (3 points per capacity unit)**, **not above the
  ceiling**, and the bot has enough capacity. The **lowest valid bid wins**; equal bids go to the
  fixed seat priority (**seat 1, left**). The winner spends the capacity and earns **bid − cost**.
  An order with no valid bid goes to nobody.
- Higher total over both legs wins; equal totals draw. Everything is deterministic: the same seed
  and the same two bots always produce the identical duel log, fingerprinted by the short
  **duel-log hash** shown next to the seed on the Arena and Replay screens.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play, pause, step forward/back order by order with
   both bids revealed, capacity bars, running scores and a score-race chart.
2. **Replay** — open any finished duel from its seed, step or click through all 60 orders, and read
   why each order was won or lost (including tie-breaks).
3. **Leaderboard** — round-robin of all six built-in bots, each pair in both seat orders over a
   fixed seed set, with W/D/L, league points (3 per win, 1 per draw) and average score.
4. **Version comparison** — Taktik v1 vs Taktik v2 against the same three opponents on the same
   seeds, with the score difference and every order whose result changed.
5. **Developer** — the bot interface, plus JSON export/import of a full duel log. Import re-runs
   the duel from its seed and verifies the log hash, so edited logs are caught.

Built-in bots: **Sprint** (low bids, wins volume), **Marge** (margin first), **Taktik** (adapts to
capacity and orders left), **Zufall-fix** (seeded pseudo-random), **Dichte** (only rich
profit-per-unit orders) and **Tresor** (hoards capacity, spends late).

## Run it

The app is plain static files with no build step and no network requests. Serve `game/` with any
static server and open it in a desktop browser:

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080
```

Deep links render deterministic states, e.g. `?shot=arena&seed=42`, `?shot=replay&seed=42`,
`?shot=leaderboard`, `?shot=compare`.

To produce the submission output (`game/`, `screenshots/`, `dossier.json`) exactly as the grader
does:

```sh
mkdir -p out && node main.ts out
```

Engine tests (determinism, seat swap, capacity, bid validity, leaderboard totals, export/import):

```sh
node tests/engine.test.mjs
```

## Bot interface

A bot is a JavaScript object whose `bid` function receives only the visible state and returns one
hidden integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot',
  name: 'MyBot',
  tagline: 'What this bot does',
  bid(state) {
    // state: { orderIndex, ordersTotal: 30, ordersLeft, size (1-5),
    //          ceiling (8-28), costPerUnit: 3, cost, ownCapacity,
    //          seat (0 wins ties), leg, rng }
    // Use state.rng (seeded), never Math.random, so replays stay exact.
    if (state.ownCapacity < state.size) return null;
    const room = state.ceiling - state.cost;
    if (room <= 0) return null;
    return state.cost + Math.ceil(room * 0.35);
  },
};
```

## How to add a bot

1. Write your bot object in `game/src/bot-interface-and-builtin-bots.js`, following the interface
   documented at the top of that file.
2. Add it to the `BUILTIN_BOTS` roster in the same file.
3. Reload the app — your bot immediately appears in the Arena and Replay pickers, the
   round-robin leaderboard and the version comparisons. No other wiring is needed.

## Layout

- `game/index.html` — page shell and styles
- `game/src/duel-engine-sealed-bid.js` — deterministic engine, order generation, log hash, explanations
- `game/src/bot-interface-and-builtin-bots.js` — bot interface and the six built-in bots
- `game/src/leaderboard-round-robin.js` — league table
- `game/src/version-comparison.js` — v1 vs v2 on identical seeds
- `game/src/duel-log-export-import-json.js` — JSON log export/import with hash verification
- `game/src/arena-replay-ui.js` — the five screens
- `main.ts` — writes `game/`, `screenshots/` and `dossier.json` to the output directory
- `tests/engine.test.mjs` — headless engine tests

---

<sub>Entered on [make.fun](https://make.fun/?ref=qjsvexkp&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
