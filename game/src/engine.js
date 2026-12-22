// BotArena engine — deterministic sealed-bid delivery duels.
//
// Rules (exactly as briefed): a duel is 30 delivery orders. Each order
// needs 1-5 capacity units and pays at most 8-28 points (its ceiling).
// Each bot starts every leg with 24 capacity. On each order both bots
// see the order size, the ceiling and their own remaining capacity, and
// submit one hidden integer bid or pass. A bid is valid only if it is
// above the bot's cost (3 points per capacity unit), not above the
// ceiling, and the bot has enough capacity left. The lowest valid bid
// wins; on equal bids the fixed seat priority (seat 0) decides. The
// winner spends the capacity and earns bid minus cost. The same order
// sequence is then played again with the seats swapped; the higher
// total score over both legs wins the duel, equal totals are a draw.
//
// Determinism: orders and every bot's private random stream derive only
// from the seed, so the same seed and the same two bots always produce
// exactly the same duel log, byte for byte. The log carries a short
// hash of its canonical JSON so a replay can be verified at a glance.
(function (global) {
  'use strict';

  var ORDERS_PER_DUEL = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;

  // --- seeded randomness -------------------------------------------------
  // xmur3 string hash -> mulberry32 stream. Small, fast, identical in
  // every JS engine (only 32-bit integer ops), which is what makes the
  // duel log reproducible across machines and browsers.
  function seedHash(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }
  function rngFromSeed(seedText) {
    var next = seedHash(String(seedText));
    var a = next();
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- orders ------------------------------------------------------------
  // The 30 orders of a duel, drawn only from the seed: size 1-5 units,
  // ceiling 8-28 points. Some orders are unwinnable by design (ceiling
  // at or below cost); passing them is part of the game.
  function ordersForSeed(seed) {
    var rng = rngFromSeed('botarena/orders/' + seed);
    var orders = [];
    for (var i = 0; i < ORDERS_PER_DUEL; i++) {
      orders.push({
        size: 1 + Math.floor(rng() * 5),
        ceiling: 8 + Math.floor(rng() * 21),
      });
    }
    return orders;
  }

  // --- one leg -----------------------------------------------------------
  // seat0Bot holds the tie-break priority in this leg. Bots are called
  // with only what they may see: the order, their own capacity, how many
  // orders remain, and a private seeded rng() in [0,1).
  function playLeg(seed, legIndex, botA, botB, orders) {
    var seat0IsA = legIndex === 0;
    var cap = { A: START_CAPACITY, B: START_CAPACITY };
    var score = { A: 0, B: 0 };
    var events = [];
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      var cost = COST_PER_UNIT * order.size;
      var bids = {};
      ['A', 'B'].forEach(function (side) {
        var bot = side === 'A' ? botA : botB;
        var state = {
          orderIndex: i,
          ordersLeft: orders.length - i,
          size: order.size,
          ceiling: order.ceiling,
          cost: cost,
          capacity: cap[side],
          rng: rngFromSeed('botarena/bot/' + seed + '/' + legIndex + '/' + bot.id + '/' + i),
        };
        var raw = null;
        try { raw = bot.bid(state); } catch (err) { raw = null; }
        bids[side] = judgeBid(raw, order, cost, cap[side]);
      });
      var verdict = decideWinner(bids, seat0IsA ? 'A' : 'B');
      var profit = 0;
      if (verdict.winner) {
        profit = bids[verdict.winner].bid - cost;
        cap[verdict.winner] -= order.size;
        score[verdict.winner] += profit;
      }
      events.push({
        i: i, size: order.size, ceiling: order.ceiling, cost: cost,
        bidA: bids.A.bid, bidB: bids.B.bid,
        validA: bids.A.valid, validB: bids.B.valid,
        noteA: bids.A.note, noteB: bids.B.note,
        winner: verdict.winner, reason: verdict.reason, profit: profit,
        capA: cap.A, capB: cap.B, scoreA: score.A, scoreB: score.B,
      });
    }
    return {
      leg: legIndex + 1,
      seat0: seat0IsA ? botA.id : botB.id,
      seat1: seat0IsA ? botB.id : botA.id,
      events: events, scoreA: score.A, scoreB: score.B,
      capLeftA: cap.A, capLeftB: cap.B,
    };
  }

  // A bid is valid only if it is an integer above cost, not above the
  // ceiling, and the bot still has the capacity. Anything else — pass,
  // a non-integer, a bid at or below cost — is recorded with its reason
  // and cannot win the order.
  function judgeBid(raw, order, cost, capacity) {
    if (raw === null || raw === undefined || raw === 'pass') {
      return { bid: null, valid: false, note: 'pass' };
    }
    if (typeof raw !== 'number' || !isFinite(raw) || Math.floor(raw) !== raw) {
      return { bid: null, valid: false, note: 'not an integer bid' };
    }
    if (capacity < order.size) return { bid: raw, valid: false, note: 'not enough capacity' };
    if (raw <= cost) return { bid: raw, valid: false, note: 'at or below cost ' + cost };
    if (raw > order.ceiling) return { bid: raw, valid: false, note: 'above ceiling ' + order.ceiling };
    return { bid: raw, valid: true, note: '' };
  }

  // Lowest valid bid wins; equal valid bids go to the seat-0 bot.
  function decideWinner(bids, seat0Side) {
    var a = bids.A, b = bids.B;
    if (!a.valid && !b.valid) return { winner: null, reason: 'no valid bid — order unfilled' };
    if (a.valid && !b.valid) return { winner: 'A', reason: 'only valid bid' };
    if (!a.valid && b.valid) return { winner: 'B', reason: 'only valid bid' };
    if (a.bid < b.bid) return { winner: 'A', reason: 'lowest valid bid (' + a.bid + ' < ' + b.bid + ')' };
    if (b.bid < a.bid) return { winner: 'B', reason: 'lowest valid bid (' + b.bid + ' < ' + a.bid + ')' };
    return { winner: seat0Side, reason: 'equal bids ' + a.bid + ' — seat priority decides' };
  }

  // --- a full duel -------------------------------------------------------
  // Both legs over the same 30 orders, seats swapped for leg 2, capacity
  // reset to 24 each leg. Returns the complete duel log with its hash.
  function runDuel(seed, botA, botB) {
    var orders = ordersForSeed(seed);
    var leg1 = playLeg(seed, 0, botA, botB, orders);
    var leg2 = playLeg(seed, 1, botA, botB, orders);
    var totalA = leg1.scoreA + leg2.scoreA;
    var totalB = leg1.scoreB + leg2.scoreB;
    var log = {
      app: 'botarena', version: 1, seed: String(seed),
      botA: botA.id, botB: botB.id,
      rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
      orders: orders, legs: [leg1, leg2],
      totalA: totalA, totalB: totalB,
      winner: totalA > totalB ? 'A' : totalB > totalA ? 'B' : 'draw',
    };
    log.hash = hashLog(log);
    return log;
  }

  // Short hash of the canonical duel log (cyrb53, hex). The hash field
  // itself is excluded; key order is fixed by construction above, so
  // the same duel always hashes the same.
  function hashLog(log) {
    var copy = {};
    Object.keys(log).forEach(function (k) { if (k !== 'hash') copy[k] = log[k]; });
    var text = JSON.stringify(copy);
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    var hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    return hex.slice(0, 12);
  }

  // --- leaderboard -------------------------------------------------------
  // Round-robin: every pair, both seat orders, over a fixed seed set.
  // League points 3 per win, 1 per draw; average score is the mean duel
  // total. Fully deterministic — the table never changes between visits.
  function runLeague(bots, seeds) {
    var table = {};
    bots.forEach(function (bot) {
      table[bot.id] = { id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreSum: 0, avgScore: 0 };
    });
    var duels = [];
    for (var i = 0; i < bots.length; i++) {
      for (var j = i + 1; j < bots.length; j++) {
        seeds.forEach(function (seed) {
          [[bots[i], bots[j]], [bots[j], bots[i]]].forEach(function (pair) {
            var log = runDuel(seed, pair[0], pair[1]);
            duels.push(log);
            var ra = table[pair[0].id], rb = table[pair[1].id];
            ra.played++; rb.played++;
            ra.scoreSum += log.totalA; rb.scoreSum += log.totalB;
            if (log.winner === 'A') { ra.wins++; rb.losses++; ra.points += 3; }
            else if (log.winner === 'B') { rb.wins++; ra.losses++; rb.points += 3; }
            else { ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; }
          });
        });
      }
    }
    var rows = Object.keys(table).map(function (id) {
      var r = table[id];
      r.avgScore = r.played ? Math.round((r.scoreSum / r.played) * 10) / 10 : 0;
      return r;
    }).sort(function (x, y) {
      return y.points - x.points || y.avgScore - x.avgScore || (x.name < y.name ? -1 : 1);
    });
    return { rows: rows, duels: duels };
  }

  // --- version comparison --------------------------------------------------
  // Version X and version Y face the same opponents on the same seeds
  // (both seat orders). Reports each version's totals and every order
  // whose outcome changed between the two versions — the orders a
  // developer actually wants to replay after tweaking a bot.
  function compareVersions(botX, botY, opponents, seeds) {
    var matches = [], changed = [];
    var totals = { xScore: 0, yScore: 0, xWins: 0, yWins: 0, draws: 0, duels: 0 };
    opponents.forEach(function (opp) {
      var m = { opponent: opp.id, opponentName: opp.name, xScore: 0, yScore: 0, xWins: 0, yWins: 0, draws: 0 };
      seeds.forEach(function (seed) {
        [false, true].forEach(function (swapped) {
          var logX = swapped ? runDuel(seed, opp, botX) : runDuel(seed, botX, opp);
          var logY = swapped ? runDuel(seed, opp, botY) : runDuel(seed, botY, opp);
          var xTotal = swapped ? logX.totalB : logX.totalA;
          var yTotal = swapped ? logY.totalB : logY.totalA;
          m.xScore += xTotal; m.yScore += yTotal;
          totals.xScore += xTotal; totals.yScore += yTotal; totals.duels++;
          if (xTotal > (swapped ? logX.totalA : logX.totalB)) { m.xWins++; totals.xWins++; }
          else if (xTotal < (swapped ? logX.totalA : logX.totalB)) { /* loss */ }
          else { m.draws++; totals.draws++; }
          if (yTotal > (swapped ? logY.totalA : logY.totalB)) { m.yWins++; totals.yWins++; }
          for (var leg = 0; leg < 2; leg++) {
            for (var i = 0; i < ORDERS_PER_DUEL; i++) {
              var ex = logX.legs[leg].events[i], ey = logY.legs[leg].events[i];
              var xSide = swapped ? 'B' : 'A';
              var xWon = ex.winner === xSide, yWon = ey.winner === xSide;
              var xBid = swapped ? ex.bidB : ex.bidA, yBid = swapped ? ey.bidB : ey.bidA;
              if (xWon && yWon && ex.profit !== ey.profit) totals.profitOnlyChanges = (totals.profitOnlyChanges || 0) + 1;
              if (xWon !== yWon) {
                changed.push({
                  opponent: opp.name, seed: String(seed), leg: leg + 1, order: i + 1,
                  size: ex.size, ceiling: ex.ceiling,
                  xBid: xBid, yBid: yBid,
                  xResult: xWon ? 'won +' + ex.profit : 'lost',
                  yResult: yWon ? 'won +' + ey.profit : 'lost',
                });
              }
            }
          }
        });
      });
      matches.push(m);
    });
    return { matches: matches, totals: totals, changed: changed };
  }

  var api = {
    ORDERS_PER_DUEL: ORDERS_PER_DUEL, START_CAPACITY: START_CAPACITY, COST_PER_UNIT: COST_PER_UNIT,
    rngFromSeed: rngFromSeed, ordersForSeed: ordersForSeed, judgeBid: judgeBid,
    decideWinner: decideWinner, runDuel: runDuel, hashLog: hashLog,
    runLeague: runLeague, compareVersions: compareVersions,
  };
  global.BotArenaEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
