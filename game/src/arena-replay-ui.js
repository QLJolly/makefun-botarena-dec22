// arena-replay-ui.js — BotArena screens: live arena, replay with why-won/lost,
// round-robin leaderboard, version comparison, developer page. Every number
// on screen comes from runDuel(); stepping only moves a cursor over the log.

import { runDuel, explainOrder, START_CAPACITY, ORDERS_PER_LEG } from './duel-engine-sealed-bid.js';
import { BUILTIN_BOTS, taktikBot, taktikV1Bot, botById } from './bot-interface-and-builtin-bots.js';
import { runRoundRobinLeaderboard, LEADERBOARD_SEEDS } from './leaderboard-round-robin.js';
import { compareBotVersions, COMPARISON_SEEDS } from './version-comparison.js';
import { exportDuelLogJson, importDuelLogJson } from './duel-log-export-import-json.js';

const params = new URLSearchParams(location.search);
const shotSeed = Number.parseInt(params.get('seed') ?? '42', 10) || 42;

const state = {
  tab: 'arena',
  arena: null,   // { botA, botB, seed, duel, cursor, timer }
  replay: null,  // same shape, cursor = orders revealed
  leaderboard: null,
  comparison: null,
  devStatus: '',
  devStatusOk: true,
};

function newSession(botAId, botBId, seed, cursor) {
  const botA = botById(botAId);
  // A bot cannot duel itself (totals are keyed by id): fall back to the
  // next roster bot so the selects never produce a corrupt duel.
  const botB = botBId === botAId
    ? BUILTIN_BOTS[(BUILTIN_BOTS.findIndex((b) => b.id === botAId) + 1) % BUILTIN_BOTS.length]
    : botById(botBId);
  return { botA, botB, seed, duel: runDuel(botA, botB, seed), cursor, timer: null };
}

// Flatten the two legs into one 60-entry list, each entry annotated with the
// bot ids in each seat so the UI never confuses seat scores with bot scores.
function flatEntries(duel) {
  const out = [];
  for (const leg of duel.legs) {
    for (const entry of leg.entries) out.push({ ...entry, seatBotIds: leg.seatBotIds });
  }
  return out;
}

// Bot totals and current-leg capacity after `cursor` revealed orders.
function standingsAt(session, cursor) {
  const { duel, botA, botB } = session;
  const entries = flatEntries(duel);
  const totals = { [botA.id]: 0, [botB.id]: 0 };
  const capacity = { [botA.id]: START_CAPACITY, [botB.id]: START_CAPACITY };
  for (let i = 0; i < cursor; i++) {
    const e = entries[i];
    if (e.winnerSeat !== null) totals[e.seatBotIds[e.winnerSeat]] += e.profit;
    if (i === ORDERS_PER_LEG) { // leg 2 starts: capacity resets for both
      capacity[botA.id] = START_CAPACITY;
      capacity[botB.id] = START_CAPACITY;
    }
    capacity[e.seatBotIds[0]] = e.capacityAfter[0];
    capacity[e.seatBotIds[1]] = e.capacityAfter[1];
  }
  return { totals, capacity, entries };
}

// Cumulative score race, one point per order, for the sparkline.
function scoreSeries(session) {
  const { duel, botA, botB } = session;
  const a = [0];
  const b = [0];
  for (const e of flatEntries(duel)) {
    let da = 0;
    let db = 0;
    if (e.winnerSeat !== null) {
      if (e.seatBotIds[e.winnerSeat] === botA.id) da = e.profit; else db = e.profit;
    }
    a.push(a[a.length - 1] + da);
    b.push(b[b.length - 1] + db);
  }
  return { a, b };
}

function sparkline(session, width, height) {
  const { a, b } = scoreSeries(session);
  const max = Math.max(10, ...a, ...b);
  const x = (i) => (i / 60) * (width - 16) + 8;
  const y = (v) => height - 8 - (v / max) * (height - 26);
  const line = (s, from, to) => s.slice(from, to + 1)
    .map((v, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const cur = session.cursor;
  // Revealed orders draw solid; the unrevealed future stays faint so the
  // live duel does not spoil its own ending.
  return `<svg width="${width}" height="${height}" role="img" aria-label="score race chart">
    <line x1="${x(30)}" y1="6" x2="${x(30)}" y2="${height - 8}" stroke="#39466e" stroke-dasharray="4 4"/>
    <text x="${x(15)}" y="15" fill="#93a1c4" font-size="12" text-anchor="middle" font-weight="700">LEG 1</text>
    <text x="${x(45)}" y="15" fill="#93a1c4" font-size="12" text-anchor="middle" font-weight="700">LEG 2 · SEATS SWAPPED</text>
    <path d="${line(a, cur, 60)}" fill="none" stroke="#22d3ee" stroke-width="2" opacity=".22" stroke-dasharray="3 5"/>
    <path d="${line(b, cur, 60)}" fill="none" stroke="#fb7185" stroke-width="2" opacity=".22" stroke-dasharray="3 5"/>
    <path d="${line(a, 0, cur)}" fill="none" stroke="#22d3ee" stroke-width="3" stroke-linejoin="round"/>
    <path d="${line(b, 0, cur)}" fill="none" stroke="#fb7185" stroke-width="3" stroke-linejoin="round"/>
    <line x1="${x(cur)}" y1="20" x2="${x(cur)}" y2="${height - 8}" stroke="#e8edfb" stroke-width="1.5" opacity=".65"/>
    <circle cx="${x(cur)}" cy="${y(a[cur])}" r="5" fill="#22d3ee" stroke="#0a0f1e" stroke-width="2"/>
    <circle cx="${x(cur)}" cy="${y(b[cur])}" r="5" fill="#fb7185" stroke="#0a0f1e" stroke-width="2"/>
    <text x="10" y="15" fill="#22d3ee" font-size="14" font-weight="800">— ${session.botA.name} ${a[cur]}</text>
    <text x="10" y="34" fill="#fb7185" font-size="14" font-weight="800">— ${session.botB.name} ${b[cur]}</text>
  </svg>`;
}

function botOptions(selectedId) {
  return BUILTIN_BOTS.map((bot) =>
    `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${bot.name}</option>`).join('');
}

function plateHtml(session, controlsHtml) {
  return `<div class="plate">
    <div class="big mono"><small>SEED</small><span class="seednum">${session.seed}</span></div>
    <div class="big mono"><small>DUEL-LOG HASH</small><span class="hashnum">#${session.duel.hash}</span></div>
    <div class="spacer"></div>
    <div class="controls">${controlsHtml}</div>
  </div>`;
}

function capacityBar(left) {
  let cells = '';
  for (let i = 0; i < START_CAPACITY; i++) cells += `<i class="${i < left ? 'on' : ''}"></i>`;
  return `<div class="capbar">${cells}</div>`;
}

// One bot card. Colour follows the bot (bot A cyan, bot B rose) across the
// seat swap; `seat` is only where the bot sits in the leg on screen.
function botCardHtml(session, bot, side, seat, entry, totals, capacity) {
  const bid = entry ? entry.bids[seat] : null;
  const won = entry && entry.winnerSeat === seat;
  const badge = !entry ? '<span class="badge none">SEALED</span>'
    : won ? `<span class="badge won">WON +${entry.profit}</span>`
    : entry.winnerSeat === null ? '<span class="badge none">NO WINNER</span>'
    : '<span class="badge lost">LOST</span>';
  const bidText = !entry ? '•••' : bid === null ? 'PASS' : String(bid);
  const invalid = entry && bid !== null && !entry.valid[seat]
    ? `<div style="color:var(--rose);font-size:13px;font-weight:700">invalid: ${entry.problems[seat]}</div>` : '';
  return `<div class="card botcard ${side}">
    <div class="seat">SEAT ${seat + 1}${seat === 0 ? ' · TIE PRIORITY' : ''}</div>
    <div class="botname">${bot.name}</div>
    <div class="botstyle">${bot.tagline}</div>
    <div class="scoreline"><div class="score">${totals[bot.id]}</div><div class="scorelabel">POINTS<br>SO FAR</div></div>
    <div class="caplabel"><span>CAPACITY LEFT (THIS LEG)</span><span>${capacity[bot.id]} / ${START_CAPACITY}</span></div>
    ${capacityBar(capacity[bot.id])}
    <div class="bidbox"><div><div class="bl">SEALED BID REVEALED</div>${invalid}</div>
      <div class="bidval">${bidText}</div>${badge}</div>
  </div>`;
}

function orderCardHtml(session, entry, cursor) {
  const order = entry ?? session.duel.orders[0];
  const leg = entry ? entry.leg : 0;
  const idx = entry ? entry.orderIndex : 0;
  let pips = '';
  for (let i = 0; i < 5; i++) pips += `<i class="${i < order.size ? 'on' : ''}"></i>`;
  let verdict;
  if (!entry) {
    verdict = `Bids are sealed. Step forward to reveal order 1.<div class="why">Lowest valid bid wins · equal bids go to seat 1 (left) · winner earns bid − cost.</div>`;
  } else if (entry.winnerSeat === null) {
    verdict = `No valid bid — order unfilled.<div class="why">${explainOrder(entry, seatNames(session, entry))}</div>`;
  } else {
    const winner = botById(entry.seatBotIds[entry.winnerSeat]);
    verdict = `${winner.name} takes it for ${entry.bids[entry.winnerSeat]} <span style="color:var(--green)">(+${entry.profit})</span>
      <div class="why">${shortReason(session, entry)}</div>`;
  }
  const done = cursor >= 60;
  const finalNote = done
    ? `<div style="margin-top:6px;font-size:17px;font-weight:800;color:var(--amber)">${finalResultText(session)}</div>` : '';
  const next = !done && cursor > 0
    ? session.duel.orders[cursor % ORDERS_PER_LEG] : null;
  const nextNote = next
    ? `<div style="margin-top:8px;color:var(--muted);font-size:14px">Next order: size <b style="color:var(--ink)">${next.size}</b> · ceiling <b style="color:var(--amber)">${next.ceiling}</b> · bids sealed</div>` : '';
  return `<div class="card ordercard">
    <div class="ordermeta">LEG ${leg + 1} OF 2 · ORDER ${idx + 1} / ${ORDERS_PER_LEG} · ${cursor} / 60 REVEALED</div>
    <div class="pips">${pips}</div>
    <div class="ordernums">
      <div><div class="n">${order.size}</div><div class="l">CAPACITY NEEDED</div></div>
      <div><div class="n" style="color:var(--amber)">${order.ceiling}</div><div class="l">PRICE CEILING</div></div>
      <div><div class="n">${order.size * 3}</div><div class="l">COST (3 / UNIT)</div></div>
    </div>
    <div class="verdict">${verdict}</div>${finalNote}${nextNote}
  </div>`;
}

function seatNames(session, entry) {
  return entry.seatBotIds.map((id) => botById(id).name);
}

function shortReason(session, entry) {
  const names = seatNames(session, entry);
  if (entry.reason === 'tie-seat-priority') {
    return `Equal bids ${entry.bids[0]} = ${entry.bids[1]} → fixed seat priority: seat 1 (left, ${names[0]}) wins the tie.`;
  }
  if (entry.reason === 'only-valid-bid') {
    const loser = 1 - entry.winnerSeat;
    return entry.bids[loser] === null
      ? `${names[loser]} passed, so this is the only valid bid.`
      : `${names[loser]}'s bid was invalid (${entry.problems[loser]}), so this is the only valid bid.`;
  }
  return `Lowest valid bid wins: ${entry.bids[entry.winnerSeat]} beats ${entry.bids[1 - entry.winnerSeat]}.`;
}

function finalResultText(session) {
  const { duel, botA, botB } = session;
  if (duel.draw) return `FULL TIME — DRAW ${duel.totals[botA.id]} : ${duel.totals[botB.id]}`;
  const winner = botById(duel.winnerId);
  return `FULL TIME — ${winner.name} WINS ${duel.totals[botA.id]} : ${duel.totals[botB.id]}`;
}

function orderStripHtml(session) {
  const entries = flatEntries(session.duel);
  let cells = '';
  entries.forEach((e, i) => {
    const cls = i >= session.cursor ? '' : e.winnerSeat === null ? 'none'
      : e.seatBotIds[e.winnerSeat] === session.botA.id ? 'a' : 'b';
    const cur = i === session.cursor - 1 ? ' cur' : '';
    const brk = i === ORDERS_PER_LEG ? ' legbreak' : '';
    cells += `<i class="${cls}${cur}${brk}" title="Leg ${e.leg + 1} order ${e.orderIndex + 1}"></i>`;
  });
  return `<div class="strip">${cells}</div>
    <div style="color:var(--muted);font-size:13px;margin-top:5px">
      <span style="color:var(--cyan)">■</span> ${session.botA.name} won ·
      <span style="color:var(--rose)">■</span> ${session.botB.name} won ·
      <span style="color:#39466e">■</span> no valid bid · gap = seat swap</div>`;
}

function recentLogHtml(session) {
  const entries = flatEntries(session.duel).slice(0, session.cursor).slice(-4).reverse();
  if (!entries.length) return '<div class="logline">No orders revealed yet.</div>';
  return entries.map((e) => {
    const names = seatNames(session, e);
    const winner = e.winnerSeat === null ? 'nobody'
      : `<b class="${e.seatBotIds[e.winnerSeat] === session.botA.id ? 'a' : 'b'}">${names[e.winnerSeat]}</b> +${e.profit}`;
    const bid = (s) => (e.bids[s] === null ? 'pass' : e.bids[s]);
    return `<div class="logline">Leg ${e.leg + 1} · #${e.orderIndex + 1} size ${e.size} ceiling ${e.ceiling} —
      ${names[0]} ${bid(0)} vs ${names[1]} ${bid(1)} → ${winner}</div>`;
  }).join('');
}

// ---------- Arena screen ----------
function renderArena() {
  const s = state.arena;
  const { totals, capacity, entries } = standingsAt(s, s.cursor);
  const entry = s.cursor > 0 ? entries[s.cursor - 1] : null;
  const leg = entry ? entry.leg : 0;
  const seatBots = s.duel.legs[leg].seatBotIds.map(botById);
  const controls = `
    <select id="arena-a" aria-label="Bot A">${botOptions(s.botA.id)}</select>
    <span style="color:var(--muted);font-weight:800">VS</span>
    <select id="arena-b" aria-label="Bot B">${botOptions(s.botB.id)}</select>
    <input id="arena-seed" type="number" value="${s.seed}" aria-label="Seed">
    <button class="act" id="arena-new">New duel</button>
    <button class="act" id="arena-back" ${s.cursor === 0 ? 'disabled' : ''}>◀ Step</button>
    <button class="act primary" id="arena-play">${s.timer ? '❚❚ Pause' : '▶ Play'}</button>
    <button class="act" id="arena-fwd" ${s.cursor >= 60 ? 'disabled' : ''}>Step ▶</button>`;
  return `
    ${plateHtml(s, controls)}
    <div class="grid3">
      ${botCardHtml(s, seatBots[0], seatBots[0].id === s.botA.id ? 'left' : 'right', 0, entry, totals, capacity)}
      ${orderCardHtml(s, entry, s.cursor)}
      ${botCardHtml(s, seatBots[1], seatBots[1].id === s.botA.id ? 'left' : 'right', 1, entry, totals, capacity)}
    </div>
    <div class="bottom">
      <div class="card"><div class="paneltitle">SCORE RACE — CUMULATIVE POINTS OVER 60 ORDERS</div>
        ${sparkline(s, 660, 128)}</div>
      <div class="card"><div class="paneltitle">ORDERS &amp; LATEST REVEALS</div>
        ${orderStripHtml(s)}<div style="margin-top:8px">${recentLogHtml(s)}</div></div>
    </div>`;
}

// ---------- Replay screen ----------
function renderReplay() {
  const s = state.replay;
  const entries = flatEntries(s.duel);
  const entry = s.cursor > 0 ? entries[s.cursor - 1] : null;
  const controls = `
    <select id="replay-a" aria-label="Bot A">${botOptions(s.botA.id)}</select>
    <span style="color:var(--muted);font-weight:800">VS</span>
    <select id="replay-b" aria-label="Bot B">${botOptions(s.botB.id)}</select>
    <input id="replay-seed" type="number" value="${s.seed}" aria-label="Seed">
    <button class="act" id="replay-open">Open replay</button>
    <button class="act" id="replay-back" ${s.cursor === 0 ? 'disabled' : ''}>◀</button>
    <input id="replay-range" type="range" min="0" max="60" value="${s.cursor}" aria-label="Order">
    <button class="act" id="replay-fwd" ${s.cursor >= 60 ? 'disabled' : ''}>▶</button>`;
  const why = entry
    ? `<div class="ordermeta">LEG ${entry.leg + 1} · ORDER ${entry.orderIndex + 1} / ${ORDERS_PER_LEG} — SIZE ${entry.size}, CEILING ${entry.ceiling}, COST ${entry.cost}</div>
       <div class="whybox" style="margin-top:10px">${explainOrder(entry, seatNames(s, entry))}</div>
       <table style="margin-top:12px">
         <tr><th>SEAT</th><th>BOT</th><th>BID</th><th>CAPACITY AFTER</th><th>LEG SCORE</th></tr>
         ${[0, 1].map((seat) => `<tr>
           <td>${seat + 1}${seat === 0 ? ' (tie priority)' : ''}</td>
           <td><b>${seatNames(s, entry)[seat]}</b></td>
           <td>${entry.bids[seat] === null ? 'pass' : entry.bids[seat]}${entry.valid[seat] ? '' : ` <span style="color:var(--rose)">invalid</span>`}</td>
           <td>${entry.capacityAfter[seat]} / ${START_CAPACITY}</td>
           <td>${entry.scoreAfter[seat]}</td></tr>`).join('')}
       </table>
       <div class="sub" style="margin-top:10px">Same seed + same bots always rebuild this exact log — that is what the hash above fingerprints.</div>`
    : '<div class="whybox">Step forward to walk the finished duel order by order.</div>';
  const rows = entries.map((e, i) => {
    const names = seatNames(s, e);
    const dot = e.winnerSeat === null ? '#39466e'
      : e.seatBotIds[e.winnerSeat] === s.botA.id ? 'var(--cyan)' : 'var(--rose)';
    const bid = (seat) => (e.bids[seat] === null ? 'pass' : e.bids[seat]);
    return `<div class="orow${i === s.cursor - 1 ? ' cur' : ''}" data-step="${i + 1}" style="cursor:pointer">
      <span class="dot" style="background:${dot}"></span>
      <span class="mono" style="color:var(--muted)">L${e.leg + 1}·${String(e.orderIndex + 1).padStart(2, '0')}</span>
      <span>size ${e.size} · ceil ${e.ceiling}</span>
      <span>${names[0]} <b>${bid(0)}</b> vs ${names[1]} <b>${bid(1)}</b></span>
      <span style="margin-left:auto">${e.winnerSeat === null ? 'no winner' : `${names[e.winnerSeat]} +${e.profit}`}</span>
    </div>`;
  }).join('');
  return `
    ${plateHtml(s, controls)}
    <div class="split">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <h2 class="screen">Why this order went that way</h2>
          <span class="mono" style="color:var(--amber);font-weight:800">${s.cursor} / 60</span>
        </div>
        <div style="margin-top:8px">${why}</div>
        <div style="margin-top:14px;font-size:18px;font-weight:800;color:var(--amber)">${finalResultText(s)}</div>
      </div>
      <div class="card">
        <div class="paneltitle">FULL DUEL LOG — CLICK ANY ORDER TO JUMP THERE</div>
        <div class="scrollbox" id="replay-list" style="max-height:452px">${rows}</div>
      </div>
    </div>`;
}

// ---------- Leaderboard screen ----------
function renderLeaderboard() {
  if (!state.leaderboard) state.leaderboard = runRoundRobinLeaderboard(BUILTIN_BOTS);
  const { rows } = state.leaderboard;
  const maxPts = Math.max(...rows.map((r) => r.points));
  const body = rows.map((r, i) => `<tr>
    <td class="rank">${i + 1}</td>
    <td><b style="font-size:21px">${r.bot.name}</b><div class="sub" style="font-size:13.5px">${r.bot.tagline}</div></td>
    <td>${r.played}</td><td style="color:var(--green);font-weight:700">${r.won}</td>
    <td>${r.drawn}</td><td style="color:var(--rose)">${r.lost}</td>
    <td><b style="font-size:22px">${r.points}</b></td>
    <td><div class="ptsbar"><i style="width:${(r.points / maxPts) * 100}%"></i></div></td>
    <td><b>${r.avgScore.toFixed(1)}</b></td>
    <td class="sub">${r.scoreFor} : ${r.scoreAgainst}</td>
  </tr>`).join('');
  return `
    <div style="display:flex;align-items:baseline;gap:18px">
      <h2 class="screen">Leaderboard — round-robin league</h2>
      <span class="sub">every pair, both seat orders, seeds ${LEADERBOARD_SEEDS.join(' · ')} · 3 pts win / 1 draw · each duel = 30 orders × 2 legs</span>
    </div>
    <div class="card" style="margin-top:12px;padding:6px 18px">
      <table>
        <tr><th>#</th><th>BOT</th><th>PLAYED</th><th>W</th><th>D</th><th>L</th><th>POINTS</th><th></th><th>AVG SCORE</th><th>FOR : AGAINST</th></tr>
        ${body}
      </table>
    </div>
    <div class="devstrip"><b style="letter-spacing:.14em;color:var(--muted)">HOW TO READ IT</b>
      <span>Points rank the league; average score shows scoring power. A bot can top the average yet lose head-to-heads —
      check the version comparison before shipping a change. Fixed seeds make this table bit-for-bit reproducible.</span></div>`;
}

// ---------- Version comparison screen ----------
function renderCompare() {
  if (!state.comparison) {
    const opponents = ['sprint', 'marge', 'dichte'].map(botById);
    state.comparison = compareBotVersions(taktikV1Bot, taktikBot, opponents);
  }
  const c = state.comparison;
  const rows = c.perOpponent.map(({ opponent, x, y }) => `<tr>
    <td><b>${opponent.name}</b></td>
    <td>${x.won}W ${x.drawn}D ${x.lost}L · avg ${x.avgScore.toFixed(1)}</td>
    <td>${y.won}W ${y.drawn}D ${y.lost}L · avg ${y.avgScore.toFixed(1)}</td>
    <td style="color:${y.avgScore >= x.avgScore ? 'var(--green)' : 'var(--rose)'};font-weight:800">
      ${y.avgScore >= x.avgScore ? '+' : ''}${(y.avgScore - x.avgScore).toFixed(1)} / duel</td>
  </tr>`).join('');
  const changed = c.changedOrders.slice(0, 40).map(({ opponent, seed, before, after }) => {
    const fmt = (o, name) => o.heroWon ? `${name} won +${o.heroProfit}` : o.oppWon ? `${opponent.name} won` : 'no winner';
    return `<div class="orow">
      <span class="mono" style="color:var(--muted)">seed ${seed} L${before.leg + 1}·${String(before.orderIndex + 1).padStart(2, '0')}</span>
      <span>vs ${opponent.name} · size ${before.size} ceil ${before.ceiling}</span>
      <span>v1 bid ${before.heroBid ?? 'pass'} → ${fmt(before, 'v1')}</span>
      <span style="margin-left:auto">v2 bid ${after.heroBid ?? 'pass'} → <b>${fmt(after, 'v2')}</b></span>
    </div>`;
  }).join('');
  return `
    <div style="display:flex;align-items:baseline;gap:18px">
      <h2 class="screen">Version comparison — Taktik v1 → v2</h2>
      <span class="sub">same 3 opponents, same seeds ${COMPARISON_SEEDS.join(' · ')}, both legs of every duel</span>
    </div>
    <div class="split" style="grid-template-columns:1.1fr 1fr">
      <div>
        <div class="card" style="display:flex;gap:26px;align-items:center">
          <div><div class="paneltitle">V1 FIXED RULE</div>
            <div style="font-size:30px;font-weight:800">${c.x.won}W ${c.x.drawn}D ${c.x.lost}L</div>
            <div class="sub">avg ${c.x.avgScore.toFixed(1)} pts / duel</div></div>
          <div style="font-size:30px;color:var(--muted)">→</div>
          <div><div class="paneltitle">V2 ADAPTIVE</div>
            <div style="font-size:30px;font-weight:800;color:var(--cyan)">${c.y.won}W ${c.y.drawn}D ${c.y.lost}L</div>
            <div class="sub">avg ${c.y.avgScore.toFixed(1)} pts / duel</div></div>
          <div style="margin-left:auto;text-align:right">
            <div class="diffbig">${c.avgScoreDiff >= 0 ? '+' : ''}${c.avgScoreDiff.toFixed(1)}</div>
            <div class="sub">avg points / duel<br>(${c.totalScoreDiff >= 0 ? '+' : ''}${c.totalScoreDiff} total over ${c.y.played} duels)</div></div>
        </div>
        <div class="card" style="margin-top:12px;padding:4px 18px">
          <table><tr><th>OPPONENT</th><th>TAKTIK V1</th><th>TAKTIK V2</th><th>DIFF</th></tr>${rows}</table>
        </div>
      </div>
      <div class="card">
        <div class="paneltitle">ORDERS WHERE THE RESULT CHANGED — ${c.changedOrders.length} OF ${c.y.played * 60}</div>
        <div class="scrollbox" style="max-height:356px">${changed}</div>
      </div>
    </div>
    <div class="devstrip"><b style="letter-spacing:.14em;color:var(--muted)">DEVELOPER</b>
      <span>A bot is one function: <code>bid(visibleState) → integer | null</code> — it sees size, ceiling, own capacity,
      orders left and a seeded <code>rng</code>. Full duel logs export/import as JSON on the Developer tab;
      import re-runs the seed and verifies the log hash.</span></div>`;
}

// ---------- Developer screen ----------
function renderDeveloper() {
  const s = state.arena;
  return `
    <div style="display:flex;align-items:baseline;gap:18px">
      <h2 class="screen">Developer page — write a bot, move duel logs</h2>
      <span class="sub">current arena duel: ${s.botA.name} vs ${s.botB.name}, seed ${s.seed}, hash #${s.duel.hash}</span>
    </div>
    <div class="devgrid">
      <div class="card">
        <div class="paneltitle">BOT INTERFACE — bid(visibleState) RETURNS A BID OR null (PASS)</div>
        <pre class="code">// visibleState: { orderIndex, ordersTotal: 30, ordersLeft,
//   size (1-5), ceiling (8-28), costPerUnit: 3, cost,
//   ownCapacity (starts 24), seat (0 wins ties), leg,
//   rng }  // seeded PRNG — never the unseeded global RNG
// Valid iff cost &lt; bid &lt;= ceiling and capacity &gt;= size.
// Lowest valid bid wins; winner earns bid - cost.

export const myBot = {
  id: 'my-bot', name: 'MyBot', tagline: '…',
  bid(state) {
    if (state.ownCapacity &lt; state.size) return null;
    const room = state.ceiling - state.cost;
    if (room &lt;= 0) return null;
    return state.cost + Math.ceil(room * 0.35);
  },
};
// Add it to BUILTIN_BOTS in
// src/bot-interface-and-builtin-bots.js and it joins
// the arena, replay, leaderboard and comparisons.</pre>
      </div>
      <div class="card">
        <div class="paneltitle">EXPORT — FULL DUEL LOG AS JSON (COPY / SAVE)</div>
        <textarea id="dev-export" readonly>${exportDuelLogJson(s.duel)}</textarea>
        <div class="paneltitle" style="margin-top:12px">IMPORT — PASTE A LOG; IT IS RE-RUN AND HASH-CHECKED</div>
        <textarea id="dev-import" placeholder="Paste an exported BotArena duel log JSON here…"></textarea>
        <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
          <button class="act primary" id="dev-import-btn">Import &amp; open in replay</button>
          <button class="act" id="dev-copy-btn">Copy export</button>
        </div>
        <div class="status ${state.devStatusOk ? 'ok' : 'err'}">${state.devStatus}</div>
      </div>
    </div>`;
}

// ---------- Shell / wiring ----------
const TABS = [
  ['arena', 'Arena'], ['replay', 'Replay'], ['leaderboard', 'Leaderboard'],
  ['compare', 'Version compare'], ['developer', 'Developer'],
];
const RENDER = {
  arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard,
  compare: renderCompare, developer: renderDeveloper,
};

function render() {
  document.getElementById('tabs').innerHTML = TABS.map(([id, label]) =>
    `<button data-tab="${id}" class="${state.tab === id ? 'active' : ''}">${label}</button>`).join('');
  document.getElementById('app').innerHTML = RENDER[state.tab]();
  wire();
  const list = document.getElementById('replay-list');
  const cur = list?.querySelector('.orow.cur');
  if (cur) list.scrollTop = Math.max(0, cur.offsetTop - list.clientHeight / 2);
}

function stopPlay() {
  if (state.arena.timer) { clearInterval(state.arena.timer); state.arena.timer = null; }
}

function wire() {
  document.querySelectorAll('#tabs button').forEach((btn) => {
    btn.onclick = () => { state.tab = btn.dataset.tab; render(); };
  });
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  const val = (id) => document.getElementById(id)?.value;

  on('arena-new', () => {
    stopPlay();
    state.arena = newSession(val('arena-a'), val('arena-b'),
      Number.parseInt(val('arena-seed'), 10) || 0, 0);
    render();
  });
  on('arena-back', () => { stopPlay(); state.arena.cursor = Math.max(0, state.arena.cursor - 1); render(); });
  on('arena-fwd', () => { stopPlay(); state.arena.cursor = Math.min(60, state.arena.cursor + 1); render(); });
  on('arena-play', () => {
    const s = state.arena;
    if (s.timer) { stopPlay(); render(); return; }
    if (s.cursor >= 60) s.cursor = 0;
    s.timer = setInterval(() => {
      s.cursor = Math.min(60, s.cursor + 1);
      if (s.cursor >= 60) stopPlay();
      if (state.tab === 'arena') render();
    }, 650);
    render();
  });

  on('replay-open', () => {
    state.replay = newSession(val('replay-a'), val('replay-b'),
      Number.parseInt(val('replay-seed'), 10) || 0, 0);
    render();
  });
  on('replay-back', () => { state.replay.cursor = Math.max(0, state.replay.cursor - 1); render(); });
  on('replay-fwd', () => { state.replay.cursor = Math.min(60, state.replay.cursor + 1); render(); });
  const range = document.getElementById('replay-range');
  if (range) range.oninput = () => { state.replay.cursor = Number(range.value); render(); };
  document.querySelectorAll('#replay-list .orow').forEach((row) => {
    row.onclick = () => { state.replay.cursor = Number(row.dataset.step); render(); };
  });

  on('dev-copy-btn', async () => {
    const text = document.getElementById('dev-export').value;
    try { await navigator.clipboard.writeText(text); state.devStatus = 'Export copied to clipboard.'; state.devStatusOk = true; }
    catch { state.devStatus = 'Clipboard unavailable — select the export text and copy manually.'; state.devStatusOk = false; }
    render();
  });
  on('dev-import-btn', () => {
    try {
      const duel = importDuelLogJson(document.getElementById('dev-import').value);
      state.replay = {
        botA: botById(duel.botIds[0]), botB: botById(duel.botIds[1]),
        seed: duel.seed, duel, cursor: 60, timer: null,
      };
      state.devStatus = `Imported and hash-verified (#${duel.hash}). Opening in replay…`;
      state.devStatusOk = true;
      state.tab = 'replay';
    } catch (err) {
      state.devStatus = err.message;
      state.devStatusOk = false;
    }
    render();
  });
}

// Deep links for screenshots: ?shot=arena|replay|leaderboard|compare&seed=42
// render one deterministic state (arena mid-duel, replay on a tie-break order).
function initFromParams() {
  const shot = params.get('shot');
  const arenaCursor = Number.parseInt(params.get('step') ?? '38', 10);
  state.arena = newSession('taktik', 'marge', shotSeed, Math.min(60, Math.max(0, arenaCursor)));
  state.replay = newSession('taktik', 'marge', shotSeed, 0);
  const entries = flatEntries(state.replay.duel);
  const tieAt = entries.findIndex((e) => e.reason === 'tie-seat-priority');
  state.replay.cursor = tieAt >= 0 ? tieAt + 1 : 43;
  if (shot && RENDER[shot]) state.tab = shot;
  render();
}

initFromParams();
