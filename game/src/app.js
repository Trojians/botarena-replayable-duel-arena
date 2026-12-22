// BotArena app — five screens over one deterministic engine:
// Arena (live duel, play/pause/step), Replay (any duel from its seed,
// with the reason every order was won or lost), Leaderboard (round-robin
// of all built-in bots, both seat orders), Version comparison (X vs Y
// against the same three opponents on the same seeds, changed orders
// listed), Developer (bot interface, duel-log JSON export/import, and a
// paste-your-own-bot box). No network, no storage: the seed is the save.
(function () {
  'use strict';
  var E = window.BotArenaEngine, B = window.BotArenaBots;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

  var customBots = [];
  function allBots() { return B.BOTS.concat(customBots); }
  function botById(id) {
    var all = allBots();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return all[0];
  }
  function botOptions(selected, leagueOnly) {
    return allBots().filter(function (b) { return !leagueOnly || b.league; })
      .map(function (b) {
        return '<option value="' + b.id + '"' + (b.id === selected ? ' selected' : '') + '>' + esc(b.name) + '</option>';
      }).join('');
  }

  // ---- shared duel view --------------------------------------------------
  // A duel is 60 steps: leg 1 orders 1-30, then leg 2 (seats swapped).
  // step = how many orders have been revealed (0..60).
  function eventAt(log, step) { // the last revealed event, or null at step 0
    if (step <= 0) return null;
    var leg = step <= 30 ? 0 : 1;
    return { leg: leg, ev: log.legs[leg].events[(step - 1) % 30] };
  }
  function botCard(bot, side, log, step) {
    var at = eventAt(log, step);
    var ev = at && at.ev;
    var bid = ev ? (side === 'A' ? ev.bidA : ev.bidB) : null;
    var note = ev ? (side === 'A' ? ev.noteA : ev.noteB) : '';
    var cap = ev ? (side === 'A' ? ev.capA : ev.capB) : E.START_CAPACITY;
    var score = ev ? (side === 'A' ? ev.scoreA : ev.scoreB) : 0;
    var leg = at ? at.leg : 0;
    var seat0 = (leg === 0) === (side === 'A');
    var isWinner = ev && ev.winner === side;
    var bidHtml = !ev ? '<div class="bid pass">—</div>'
      : bid === null ? '<div class="bid pass">PASS</div>'
      : '<div class="bid">' + bid + '</div>';
    return '<div class="botcard' + (isWinner ? ' winner' : '') + '" style="--c:' + bot.color + '">' +
      '<div class="botname">' + esc(bot.name) +
      '<span class="seat' + (seat0 ? ' pri' : '') + '">' + (seat0 ? 'SEAT 0 · tie priority' : 'SEAT 1') + '</span></div>' +
      '<div class="blurb">' + esc(bot.blurb || '') + '</div>' +
      '<div class="bidrow"><span class="bidlabel">sealed bid</span>' + bidHtml +
      (note ? '<span class="bidnote">' + esc(note) + '</span>' : '') +
      (isWinner ? '<span class="bidnote" style="color:var(--green)">wins +' + ev.profit + '</span>' : '') + '</div>' +
      '<div class="capline"><span>capacity left</span><span class="mono">' + cap + ' / ' + E.START_CAPACITY + '</span></div>' +
      '<div class="meter"><i style="width:' + (cap / E.START_CAPACITY * 100) + '%"></i></div>' +
      '<div class="scoreline"><span>leg ' + (leg + 1) + ' score</span><b>' + score + '</b></div></div>';
  }
  function orderCard(log, step) {
    var at = eventAt(log, step);
    if (!at) {
      var first = log.orders[0];
      return '<div class="ordercard"><div class="orderno">READY — 30 ORDERS, TWO LEGS</div>' +
        '<div class="units">' + units(first.size) + '</div>' +
        '<div class="verdict">Press play or step forward<small>Both bots bid blind on every order. Lowest valid bid wins; seat 0 breaks ties.</small></div></div>';
    }
    var ev = at.ev;
    var winnerBot = ev.winner ? botById(ev.winner === 'A' ? log.botA : log.botB) : null;
    var verdict = ev.winner
      ? esc(winnerBot.name) + ' takes order ' + (ev.i + 1) + ' · +' + ev.profit + ' pts'
      : 'Order ' + (ev.i + 1) + ' unfilled';
    return '<div class="ordercard"><div class="orderno">LEG ' + (at.leg + 1) + ' · ORDER ' + (ev.i + 1) + ' / 30</div>' +
      '<div class="units">' + units(ev.size) + '</div>' +
      '<div class="orderfacts">' +
      '<div><b>' + ev.size + '</b><span>units</span></div>' +
      '<div><b>' + ev.ceiling + '</b><span>ceiling</span></div>' +
      '<div><b>' + ev.cost + '</b><span>cost 3/unit</span></div></div>' +
      '<div class="verdict">' + verdict + '<small>' + esc(ev.reason) +
      (ev.winner ? ' · profit = bid − cost = ' + (ev.winner === 'A' ? ev.bidA : ev.bidB) + ' − ' + ev.cost : '') +
      '</small></div></div>';
  }
  function units(size) {
    var s = '';
    for (var i = 0; i < 5; i++) s += '<span class="' + (i < size ? 'u' : 'off') + '">▮</span>';
    return s;
  }
  function strip(log, step, onJump) {
    var html = '<div class="strip">';
    for (var leg = 0; leg < 2; leg++) {
      html += '<div class="striprow"><span class="leglabel">LEG ' + (leg + 1) +
        (leg === 0 ? ' · A seat 0' : ' · B seat 0') + '</span>';
      for (var i = 0; i < 30; i++) {
        var ev = log.legs[leg].events[i];
        var idx = leg * 30 + i + 1;
        var cls = idx <= step ? (ev.winner === 'A' ? 'a' : ev.winner === 'B' ? 'b' : 'none') : '';
        var label = idx <= step ? (ev.winner || '·') : (i + 1);
        html += '<button class="cell ' + cls + (idx === step ? ' cur' : '') + '" data-jump="' + idx +
          '" title="Leg ' + (leg + 1) + ' order ' + (i + 1) + ': size ' + ev.size + ', ceiling ' + ev.ceiling +
          (idx <= step ? ', bids ' + fmtBid(ev.bidA) + ' / ' + fmtBid(ev.bidB) + ', ' + ev.reason : '') + '">' + label + '</button>';
      }
      html += '</div>';
    }
    var a = botById(log.botA), b = botById(log.botB);
    var runA = 0, runB = 0;
    for (var s = 1; s <= step; s++) {
      var e2 = log.legs[s <= 30 ? 0 : 1].events[(s - 1) % 30];
      if (e2.winner === 'A') runA += e2.profit;
      if (e2.winner === 'B') runB += e2.profit;
    }
    html += '<div class="totals"><span>' + esc(a.name) + ' running total <b>' + runA + '</b></span>' +
      '<span>' + (step >= 60 ? duelResultText(log) : 'step ' + step + ' of 60 — leg 2 swaps the seats, capacity resets to 24') + '</span>' +
      '<span>' + esc(b.name) + ' running total <b>' + runB + '</b></span></div></div>';
    return html;
  }
  function fmtBid(bid) { return bid === null ? 'pass' : String(bid); }
  function duelResultText(log) {
    if (log.winner === 'draw') return 'DRAW ' + log.totalA + ' : ' + log.totalB;
    var w = botById(log.winner === 'A' ? log.botA : log.botB);
    return esc(w.name) + ' WINS THE DUEL ' + Math.max(log.totalA, log.totalB) + ' : ' + Math.min(log.totalA, log.totalB);
  }
  function seedPill(log) {
    $('#seedpill').innerHTML = 'seed <b>' + esc(log.seed) + '</b> · duel-log hash <span class="hash">' + log.hash + '</span><br>' +
      esc(botById(log.botA).name) + ' vs ' + esc(botById(log.botB).name) + ' · replayable from the seed alone';
  }
  function wireStrip(root, setStep) {
    root.querySelectorAll('[data-jump]').forEach(function (cell) {
      cell.addEventListener('click', function () { setStep(Number(cell.dataset.jump)); });
    });
  }

  // ---- Arena -------------------------------------------------------------
  var arena = { a: 'taktik', b: 'sprint', seed: '424242', step: 0, playing: false, timer: null, speed: 700, log: null };
  function arenaLog() { arena.log = E.runDuel(arena.seed, botById(arena.a), botById(arena.b)); return arena.log; }
  function renderArena() {
    var log = arena.log || arenaLog();
    seedPill(log);
    var root = $('#screen-arena');
    root.innerHTML =
      '<div class="controls"><label>Bot A</label><select id="ar-a">' + botOptions(arena.a) + '</select>' +
      '<span class="muted"><b>vs</b></span><label>Bot B</label><select id="ar-b">' + botOptions(arena.b) + '</select>' +
      '<label>Seed</label><input type="text" id="ar-seed" value="' + esc(arena.seed) + '" size="10" class="mono">' +
      '<button id="ar-new" class="primary">New duel</button><button id="ar-random">Random seed</button>' +
      '<span class="spacer"></span>' +
      '<button id="ar-back" title="Step back (←)">⏮ Step</button>' +
      '<button id="ar-play" class="primary">' + (arena.playing ? '⏸ Pause' : '▶ Play') + '</button>' +
      '<button id="ar-fwd" title="Step forward (→)">Step ⏭</button>' +
      '<select id="ar-speed">' + [1200, 700, 350, 120].map(function (ms) {
        return '<option value="' + ms + '"' + (ms === arena.speed ? ' selected' : '') + '>' +
          (ms === 1200 ? 'slow' : ms === 700 ? 'normal' : ms === 350 ? 'fast' : 'turbo') + '</option>';
      }).join('') + '</select>' +
      '<span class="progress">' + arena.step + ' / 60</span></div>' +
      '<div class="stage">' + botCard(botById(arena.a), 'A', log, arena.step) +
      orderCard(log, arena.step) + botCard(botById(arena.b), 'B', log, arena.step) + '</div>' +
      strip(log, arena.step) +
      '<p class="muted small" style="margin:8px 2px 0">Seed <b class="mono">' + esc(log.seed) + '</b> · duel-log hash <b class="mono" style="color:var(--teal)">' + log.hash + '</b>' +
      ' — open this exact duel any time on the Replay screen. Keys: <span class="kbd">space</span> play/pause, <span class="kbd">←</span><span class="kbd">→</span> step.</p>';
    $('#ar-a').addEventListener('change', function (e) { arena.a = e.target.value; resetArena(); });
    $('#ar-b').addEventListener('change', function (e) { arena.b = e.target.value; resetArena(); });
    $('#ar-new').addEventListener('click', function () { arena.seed = $('#ar-seed').value.trim() || '1'; resetArena(); });
    $('#ar-random').addEventListener('click', function () {
      arena.seed = String(Math.floor(Math.random() * 900000) + 100000); resetArena();
    });
    $('#ar-play').addEventListener('click', togglePlay);
    $('#ar-fwd').addEventListener('click', function () { setArenaStep(arena.step + 1); });
    $('#ar-back').addEventListener('click', function () { setArenaStep(arena.step - 1); });
    $('#ar-speed').addEventListener('change', function (e) {
      arena.speed = Number(e.target.value); if (arena.playing) { stopPlay(); togglePlay(); }
    });
    wireStrip(root, setArenaStep);
  }
  function resetArena() { stopPlay(); arena.step = 0; arenaLog(); renderArena(); }
  function setArenaStep(n) { arena.step = Math.max(0, Math.min(60, n)); if (arena.step >= 60) stopPlay(); renderArena(); }
  function stopPlay() { arena.playing = false; if (arena.timer) { clearInterval(arena.timer); arena.timer = null; } }
  function togglePlay() {
    if (arena.playing) { stopPlay(); renderArena(); return; }
    if (arena.step >= 60) arena.step = 0;
    arena.playing = true;
    arena.timer = setInterval(function () {
      if (arena.step >= 60) { stopPlay(); renderArena(); return; }
      arena.step++; renderArena();
    }, arena.speed);
    renderArena();
  }

  // ---- Replay ------------------------------------------------------------
  var replay = { a: 'taktik', b: 'sprint', seed: '424242', step: 37, log: null, imported: null };
  function replayLog() {
    replay.log = replay.imported || E.runDuel(replay.seed, botById(replay.a), botById(replay.b));
    return replay.log;
  }
  function whyText(log, step) {
    var at = eventAt(log, step);
    if (!at) return 'Step forward to walk the duel order by order. Every order explains itself here.';
    var ev = at.ev, a = botById(log.botA), b = botById(log.botB);
    var head = '<b>Leg ' + (at.leg + 1) + ', order ' + (ev.i + 1) + '</b> — size ' + ev.size +
      ', ceiling ' + ev.ceiling + ', cost ' + ev.cost + '. ' +
      esc(a.name) + ' bid <b>' + fmtBid(ev.bidA) + '</b>' + (ev.noteA && ev.bidA !== null ? ' (' + esc(ev.noteA) + ')' : '') +
      ', ' + esc(b.name) + ' bid <b>' + fmtBid(ev.bidB) + '</b>' + (ev.noteB && ev.bidB !== null ? ' (' + esc(ev.noteB) + ')' : '') + '. ';
    if (!ev.winner) return head + 'No valid bid, so the order goes unfilled and nobody spends capacity.';
    var w = ev.winner === 'A' ? a : b;
    return head + '<b>' + esc(w.name) + '</b> wins it: ' + esc(ev.reason) +
      '. Profit ' + (ev.winner === 'A' ? ev.bidA : ev.bidB) + ' − ' + ev.cost + ' = <b>+' + ev.profit +
      '</b>, capacity spent ' + ev.size + ' (left: ' + esc(a.name) + ' ' + ev.capA + ', ' + esc(b.name) + ' ' + ev.capB + ').';
  }
  function renderReplay() {
    var log = replayLog();
    seedPill(log);
    var a = botById(log.botA), b = botById(log.botB);
    var rows = '';
    for (var leg = 0; leg < 2; leg++) {
      for (var i = 0; i < 30; i++) {
        var ev = log.legs[leg].events[i], idx = leg * 30 + i + 1;
        var wname = ev.winner ? (ev.winner === 'A' ? a.name : b.name) : '—';
        rows += '<div class="evrow' + (idx === replay.step ? ' cur' : '') + '" data-jump="' + idx + '">' +
          '<span>L' + (leg + 1) + ' #' + (i + 1) + '</span><span>size ' + ev.size + ' ceil ' + ev.ceiling + '</span>' +
          '<span>' + fmtBid(ev.bidA) + ' vs ' + fmtBid(ev.bidB) + '</span>' +
          '<span class="w">' + esc(wname) + (ev.winner ? ' +' + ev.profit : '') + '</span>' +
          '<span class="muted">' + ev.scoreA + ':' + ev.scoreB + '</span></div>';
      }
    }
    $('#screen-replay').innerHTML =
      '<div class="controls"><label>Bot A</label><select id="rp-a">' + botOptions(replay.a) + '</select>' +
      '<span class="muted"><b>vs</b></span><label>Bot B</label><select id="rp-b">' + botOptions(replay.b) + '</select>' +
      '<label>Seed</label><input type="text" id="rp-seed" value="' + esc(replay.seed) + '" size="10" class="mono">' +
      '<button id="rp-open" class="primary">Open replay</button>' +
      (replay.imported ? '<span class="muted small">showing imported duel log</span>' : '') +
      '<span class="spacer"></span><button id="rp-back">⏮ Step</button><button id="rp-fwd">Step ⏭</button>' +
      '<input type="range" id="rp-range" min="0" max="60" value="' + replay.step + '">' +
      '<span class="progress">' + replay.step + ' / 60</span></div>' +
      '<div class="split"><div>' +
      '<div class="stage" style="grid-template-columns:1fr 300px 1fr">' +
      botCard(a, 'A', log, replay.step) + orderCard(log, replay.step) + botCard(b, 'B', log, replay.step) + '</div>' +
      '<div class="panel" style="margin-top:10px"><h3>Why this order went the way it did</h3>' +
      '<div class="why">' + whyText(log, replay.step) + '</div>' +
      '<p class="muted small" style="margin:8px 0 0">Seed <b class="mono">' + esc(log.seed) + '</b> · duel-log hash <b class="mono" style="color:var(--teal)">' + log.hash + '</b>' +
      ' · final ' + log.totalA + ' : ' + log.totalB + ' — ' + duelResultText(log) +
      '. Re-running this seed with these bots reproduces this log exactly; the hash proves it.</p></div></div>' +
      '<div class="panel"><h3>All 60 orders — click to jump</h3><div class="scroll tall" id="rp-list">' + rows + '</div></div></div>';
    $('#rp-open').addEventListener('click', function () {
      replay.a = $('#rp-a').value; replay.b = $('#rp-b').value;
      replay.seed = $('#rp-seed').value.trim() || '1'; replay.imported = null; replay.step = 0; renderReplay();
    });
    $('#rp-back').addEventListener('click', function () { setReplayStep(replay.step - 1); });
    $('#rp-fwd').addEventListener('click', function () { setReplayStep(replay.step + 1); });
    $('#rp-range').addEventListener('input', function (e) { setReplayStep(Number(e.target.value)); });
    wireStrip($('#screen-replay'), setReplayStep);
    var list = $('#rp-list'), cur = $('#rp-list .cur');
    if (list && cur) list.scrollTop = Math.max(0, cur.offsetTop - list.clientHeight / 2);
  }
  function setReplayStep(n) { replay.step = Math.max(0, Math.min(60, n)); renderReplay(); }
  function openReplay(a, b, seed, step) {
    replay.a = a; replay.b = b; replay.seed = String(seed); replay.imported = null;
    replay.step = step || 0; showScreen('replay');
  }

  // ---- Leaderboard -------------------------------------------------------
  var LEAGUE_SEEDS = [11, 22, 33];
  function renderLeague() {
    var bots = B.BOTS.filter(function (b) { return b.league; });
    var league = E.runLeague(bots, LEAGUE_SEEDS);
    var rows = league.rows.map(function (r, i) {
      var bot = botById(r.id);
      return '<tr' + (i === 0 ? ' class="leader"' : '') + '><td>' + (i + 1) + '. <span class="dot" style="background:' +
        bot.color + '"></span><b>' + esc(r.name) + '</b></td><td>' + r.played + '</td><td>' + r.wins + '</td><td>' +
        r.draws + '</td><td>' + r.losses + '</td><td><b>' + r.points + '</b></td><td>' + r.avgScore.toFixed(1) + '</td>' +
        '<td><button data-watch="' + r.id + '">watch vs leader</button></td></tr>';
    }).join('');
    var cards = bots.map(function (bot) {
      return '<p class="small" style="margin:0 0 7px"><span class="dot" style="background:' + bot.color + '"></span>' +
        '<b>' + esc(bot.name) + '</b> — <span class="muted">' + esc(bot.blurb) + '</span></p>';
    }).join('');
    $('#screen-league').innerHTML =
      '<div class="split"><div class="panel"><h3>Round-robin leaderboard — all built-in bots, both seat orders</h3>' +
      '<table><tr><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th><th></th></tr>' +
      rows + '</table>' +
      '<p class="muted small">Every pair meets on seeds ' + LEAGUE_SEEDS.join(', ') + ' in both seat orders — ' +
      league.duels.length + ' duels, each 30 orders × 2 legs. League points: 3 per win, 1 per draw. ' +
      'Average score is the mean duel total. The whole table is deterministic: it is recomputed from the seeds on every visit and never changes.</p></div>' +
      '<div class="panel"><h3>The six league bots</h3>' + cards +
      '<p class="muted small">Plus two version variants (Taktik v2, Sprint v2) that sit out the league and exist for the comparison screen.</p></div></div>';
    $('#screen-league').querySelectorAll('[data-watch]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var leader = league.rows[0].id;
        var id = btn.dataset.watch === leader ? league.rows[1].id : btn.dataset.watch;
        arena.a = leader; arena.b = id; arena.seed = String(LEAGUE_SEEDS[0]); resetArena(); showScreen('arena');
      });
    });
  }

  // ---- Version comparison --------------------------------------------------
  var compare = { x: 'taktik', y: 'taktik-v2', opps: ['sprint', 'marge', 'zufall-fix'], seeds: '101, 202, 303', result: null };
  function renderCompare() {
    if (!compare.result) runCompare();
    var r = compare.result, t = r.totals;
    var x = botById(compare.x), y = botById(compare.y);
    var diff = t.yScore - t.xScore;
    var matchRows = r.matches.map(function (m) {
      var d = m.yScore - m.xScore;
      return '<tr><td><b>' + esc(m.opponentName) + '</b></td><td>' + m.xScore + '</td><td>' + m.yScore + '</td>' +
        '<td style="color:' + (d > 0 ? 'var(--green)' : d < 0 ? 'var(--red)' : 'inherit') + '"><b>' + (d > 0 ? '+' : '') + d + '</b></td>' +
        '<td>' + m.xWins + ' / ' + m.yWins + '</td></tr>';
    }).join('');
    var changedRows = r.changed.slice(0, 120).map(function (c) {
      return '<tr><td>' + esc(c.opponent) + '</td><td class="mono">' + esc(c.seed) + '</td><td>L' + c.leg + ' #' + c.order +
        '</td><td>' + c.size + 'u / ceil ' + c.ceiling + '</td><td>' + fmtBid(c.xBid) + ' → ' + esc(c.xResult) +
        '</td><td>' + fmtBid(c.yBid) + ' → ' + esc(c.yResult) + '</td>' +
        '<td><button data-replay-changed="' + esc(c.opponent) + '|' + esc(c.seed) + '|' + ((c.leg - 1) * 30 + c.order) + '">replay</button></td></tr>';
    }).join('');
    $('#screen-compare').innerHTML =
      '<div class="controls"><label>Version X</label><select id="cp-x">' + botOptions(compare.x) + '</select>' +
      '<label>Version Y</label><select id="cp-y">' + botOptions(compare.y) + '</select>' +
      '<label>Opponents</label>' + [0, 1, 2].map(function (i) {
        return '<select id="cp-opp' + i + '">' + botOptions(compare.opps[i], true) + '</select>';
      }).join('') +
      '<label>Seeds</label><input type="text" id="cp-seeds" value="' + esc(compare.seeds) + '" size="14" class="mono">' +
      '<button id="cp-run" class="primary">Run comparison</button></div>' +
      '<div class="vsgrid">' +
      '<div class="panel"><div class="muted small">VERSION X</div><b style="font-size:19px">' + esc(x.name) + '</b>' +
      '<div class="bigscore">' + t.xScore + '</div><div class="muted small">total points · ' + t.xWins + ' duel wins of ' + t.duels + '</div></div>' +
      '<div class="diff">Y − X<br><span style="color:' + (diff > 0 ? 'var(--green)' : diff < 0 ? 'var(--red)' : 'inherit') + '">' +
      (diff > 0 ? '+' : '') + diff + ' pts</span><br><span class="muted small">same opponents,<br>same seeds, both seats</span></div>' +
      '<div class="panel"><div class="muted small">VERSION Y</div><b style="font-size:19px">' + esc(y.name) + '</b>' +
      '<div class="bigscore">' + t.yScore + '</div><div class="muted small">total points · ' + t.yWins + ' duel wins of ' + t.duels + '</div></div></div>' +
      '<div class="split" style="grid-template-columns:430px 1fr"><div class="panel"><h3>Per opponent (identical tasks for X and Y)</h3>' +
      '<table><tr><th>Opponent</th><th>X pts</th><th>Y pts</th><th>Diff</th><th>Duels won X / Y</th></tr>' + matchRows + '</table>' +
      '<p class="muted small">' + r.changed.length + ' orders flipped winner between versions' +
      (t.profitOnlyChanges ? '; another ' + t.profitOnlyChanges + ' were won by both at a different profit' : '') +
      '. The flipped orders are the ones worth replaying before you ship Y.</p></div>' +
      '<div class="panel"><h3>Orders where the result changed (' + r.changed.length + ')</h3>' +
      '<div class="scroll"><table style="font-size:12.5px"><tr><th>Vs</th><th>Seed</th><th>Order</th><th>Task</th><th>X</th><th>Y</th><th></th></tr>' +
      (changedRows || '<tr><td colspan="7" class="muted">No order flipped — the versions behave identically on these tasks.</td></tr>') +
      '</table></div></div></div>';
    $('#cp-run').addEventListener('click', function () {
      compare.x = $('#cp-x').value; compare.y = $('#cp-y').value;
      compare.opps = [0, 1, 2].map(function (i) { return $('#cp-opp' + i).value; });
      compare.seeds = $('#cp-seeds').value; runCompare(); renderCompare();
    });
    $('#screen-compare').querySelectorAll('[data-replay-changed]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var parts = btn.dataset.replayChanged.split('|');
        var opp = allBots().filter(function (b) { return b.name === parts[0]; })[0];
        openReplay(compare.y, opp ? opp.id : 'sprint', parts[1], Number(parts[2]));
      });
    });
  }
  function runCompare() {
    var seeds = compare.seeds.split(/[,\s]+/).filter(Boolean);
    if (!seeds.length) seeds = ['101'];
    compare.result = E.compareVersions(botById(compare.x), botById(compare.y),
      compare.opps.map(botById), seeds);
  }

  // ---- Developer -----------------------------------------------------------
  function renderDev() {
    var log = arena.log || arenaLog();
    $('#screen-dev').innerHTML =
      '<div class="split"><div class="panel"><h3>The bot interface</h3>' +
      '<p class="small" style="margin-top:0">A bot is a JavaScript function that receives the visible state of one order and returns a bid or pass. It never sees the opponent\'s bid or capacity — that is the sealed part.</p>' +
      '<pre>function bid(state) {\n' +
      '  // state = { orderIndex, ordersLeft, size, ceiling,\n' +
      '  //           cost, capacity, rng }\n' +
      '  // return an integer bid, or null to pass\n' +
      '  if (state.capacity &lt; state.size) return null;\n' +
      '  if (state.ceiling &lt;= state.cost) return null;\n' +
      '  return state.cost + 2; // cheap and cheerful\n' +
      '}</pre>' +
      '<table><tr><th>Field</th><th>Meaning</th></tr>' +
      '<tr><td class="mono">size</td><td>capacity units this order needs (1–5)</td></tr>' +
      '<tr><td class="mono">ceiling</td><td>most points the order pays (8–28); bids above it are invalid</td></tr>' +
      '<tr><td class="mono">cost</td><td>your cost, 3 × size; bids at or below it are invalid</td></tr>' +
      '<tr><td class="mono">capacity</td><td>your remaining capacity this leg (starts at 24)</td></tr>' +
      '<tr><td class="mono">ordersLeft</td><td>orders remaining in this leg, including this one</td></tr>' +
      '<tr><td class="mono">rng()</td><td>seeded random in [0,1) — use this, never Math.random, or your duel stops being replayable</td></tr></table>' +
      '<p class="muted small">To add a bot permanently, append an entry to <span class="mono">game/src/bots.js</span> ' +
      '({ id, name, color, blurb, league, bid }) — it appears in every selector, and in the league if <span class="mono">league: true</span>. ' +
      'Or try one right now:</p>' +
      '<div class="controls" style="margin:0"><label>Name</label><input type="text" id="dv-name" value="MyBot" size="10">' +
      '<button id="dv-register" class="primary">Register bot</button><span class="muted small" id="dv-msg"></span></div>' +
      '<textarea id="dv-code" rows="5">function bid(state) {\n  var margin = state.ceiling - state.cost;\n  if (margin < 3 || state.capacity < state.size) return null;\n  return state.cost + Math.max(1, Math.round(margin * 0.3));\n}</textarea></div>' +
      '<div class="panel"><h3>Duel log — JSON export / import</h3>' +
      '<p class="small" style="margin-top:0">The full log of the current Arena duel (seed <b class="mono">' + esc(log.seed) +
      '</b>, hash <b class="mono" style="color:var(--teal)">' + log.hash + '</b>): every order, both bids, winner, reason, capacity and score after each order.</p>' +
      '<div class="controls" style="margin:0 0 8px"><button id="dv-export" class="primary">Export current duel</button>' +
      '<button id="dv-download">Download .json</button><button id="dv-import">Import &amp; replay</button>' +
      '<span class="muted small" id="dv-io-msg"></span></div>' +
      '<textarea id="dv-json" rows="13" placeholder="Export fills this box. Paste a duel log here and choose Import &amp; replay to step through it."></textarea></div></div>';
    $('#dv-export').addEventListener('click', function () {
      $('#dv-json').value = JSON.stringify(arena.log || arenaLog(), null, 1);
      $('#dv-io-msg').textContent = 'exported — hash ' + (arena.log || arenaLog()).hash;
    });
    $('#dv-download').addEventListener('click', function () {
      var l = arena.log || arenaLog();
      var blob = new Blob([JSON.stringify(l, null, 1)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'botarena-duel-' + l.seed + '-' + l.hash + '.json';
      a.click(); URL.revokeObjectURL(a.href);
    });
    $('#dv-import').addEventListener('click', function () {
      try {
        var parsed = JSON.parse($('#dv-json').value);
        if (!parsed || parsed.app !== 'botarena' || !parsed.legs || parsed.legs.length !== 2) throw new Error('not a BotArena duel log');
        if (E.hashLog(parsed) !== parsed.hash) throw new Error('hash mismatch — log was altered');
        replay.imported = parsed; replay.a = parsed.botA; replay.b = parsed.botB;
        replay.seed = parsed.seed; replay.step = 0; showScreen('replay');
      } catch (err) { $('#dv-io-msg').textContent = 'import failed: ' + err.message; }
    });
    $('#dv-register').addEventListener('click', function () {
      try {
        var name = $('#dv-name').value.trim() || 'MyBot';
        var fn = new Function($('#dv-code').value + '\nreturn bid;')();
        if (typeof fn !== 'function') throw new Error('code must define function bid(state)');
        var id = 'custom-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        customBots = customBots.filter(function (b) { return b.id !== id; });
        customBots.push({ id: id, name: name, color: '#ffa657', league: false,
          blurb: 'Your pasted bot — registered for this session.', bid: fn });
        arena.b = id; resetArena();
        $('#dv-msg').textContent = name + ' registered — it is Bot B in the Arena now.';
      } catch (err) { $('#dv-msg').textContent = 'could not register: ' + err.message; }
    });
  }

  // ---- shell ---------------------------------------------------------------
  var renderers = { arena: renderArena, replay: renderReplay, league: renderLeague, compare: renderCompare, dev: renderDev };
  function showScreen(name) {
    document.querySelectorAll('#tabs button').forEach(function (btn) {
      btn.classList.toggle('on', btn.dataset.screen === name);
    });
    document.querySelectorAll('.screen').forEach(function (s) {
      s.classList.toggle('on', s.id === 'screen-' + name);
    });
    if (name !== 'arena') stopPlay();
    renderers[name]();
  }
  document.querySelectorAll('#tabs button').forEach(function (btn) {
    btn.addEventListener('click', function () { showScreen(btn.dataset.screen); });
  });
  document.addEventListener('keydown', function (e) {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    var onArena = $('#screen-arena').classList.contains('on');
    var onReplay = $('#screen-replay').classList.contains('on');
    if (e.key === ' ' && onArena) { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowRight' && onArena) setArenaStep(arena.step + 1);
    if (e.key === 'ArrowLeft' && onArena) setArenaStep(arena.step - 1);
    if (e.key === 'ArrowRight' && onReplay) setReplayStep(replay.step + 1);
    if (e.key === 'ArrowLeft' && onReplay) setReplayStep(replay.step - 1);
  });

  // Screenshot poses (?shot=arena|replay|league|compare) — fixed seed and
  // step so the shipped screenshots are real, reproducible app states.
  var shot = new URLSearchParams(location.search).get('shot');
  if (shot === 'replay') { replay.step = 37; showScreen('replay'); }
  else if (shot === 'league') showScreen('league');
  else if (shot === 'compare') showScreen('compare');
  else { arena.step = shot === 'arena' ? 14 : 0; showScreen('arena'); }
  window.__botarena = { engine: E, bots: B, arena: arena, replay: replay, compare: compare };
})();
