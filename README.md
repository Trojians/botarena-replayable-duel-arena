# BotArena

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Trojians/botarena-replayable-duel-arena/rank.svg)
![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/Trojians/botarena-replayable-duel-arena/reward.svg)
![license](https://img.shields.io/badge/license-MIT-blue)
![offline](https://img.shields.io/badge/offline-static%20files-success)

Entered in [Build BotArena: a replayable duel arena for autonomous bots](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) on make.fun.

Autonomous bot strategies compete in sealed-bid delivery duels you can
watch live, replay move by move from the seed, and diff between bot
versions on identical tasks. Same seed + same bots = exactly the same
duel log, every time — the log carries a short hash so you can prove it.

![Live duel: Taktik vs Sprint on seed 424242, both sealed bids revealed](screenshots/1-arena-live-duel.jpg)

## Open the app

Open `game/index.html` in desktop Chrome — that is all. The app is
plain static files (HTML + classic scripts, no build step, no
libraries, no network requests), so it also works from `file://`.
Or serve it:

```sh
node serve.ts          # then open http://localhost:8080
```

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity
  units** and pays at most **8–28 points** (its ceiling).
- Each bot starts every leg with **24 capacity**.
- On every order both bots see the order size, the ceiling and their
  own remaining capacity, and submit one hidden integer bid, or pass.
- A bid is valid only if it is **above the bot's cost (3 points per
  unit)**, **not above the ceiling**, and the bot has enough capacity.
- The **lowest valid bid wins**; on equal bids the fixed seat priority
  (seat 0) decides. The winner spends the capacity and earns
  **bid − cost**.
- The same order sequence is played twice with the **seats swapped**.
  Higher total over both legs wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause
   and step forward/back through all 60 orders with both bids, the
   winner, capacity left and running score visible. The 60-cell strip
   shows both legs at a glance and jumps to any order.
2. **Replay** — open any finished duel from its seed and step through
   every order, with a plain-language reason why each order was won or
   lost, the seed and the duel-log hash on screen.
3. **Leaderboard** — round-robin of all six built-in bots (each pair,
   both seat orders, fixed seed set): wins, draws, losses, league
   points (3 per win, 1 per draw) and average score.
4. **Version comparison** — run version X and version Y against the
   same three opponents on the same seeds; see the points difference
   and the list of orders whose result flipped, each one click away
   from its replay.
5. **Developer** — the bot interface, JSON export/import of a full
   duel log (hash-verified on import), and a paste-your-own-bot box.

## Built-in bots (deterministic)

**Sprint** bids low to win volume · **Marge** bids for margin ·
**Taktik** adapts to remaining capacity and orders left ·
**Zufall-fix** bids seeded pseudo-random · **Reserve** hoards capacity
and snipes late · **Kalkül** prices by margin per capacity unit.
Plus **Taktik v2** and **Sprint v2** variants for the comparison screen.

## The bot interface

A bot is a JavaScript function that receives the visible state and
returns a bid or pass:

```js
function bid(state) {
  // state = { orderIndex, ordersLeft, size, ceiling,
  //           cost, capacity, rng }
  if (state.capacity < state.size) return null;   // pass
  if (state.ceiling <= state.cost) return null;   // no valid bid exists
  return state.cost + 2;                          // integer bid
}
```

`rng()` is a seeded random in [0, 1) — use it instead of
`Math.random`, or your duel stops being replayable. Invalid bids
(at/below cost, above the ceiling, non-integer, more than your
capacity) are recorded with their reason and cannot win the order.

**Add a bot:** append an entry to `game/src/bots.js` —
`{ id, name, color, blurb, league, bid }`. It appears in every
selector immediately, and in the leaderboard if `league: true`.
Or paste a `bid` function on the Developer screen to try one live.

## Determinism

Orders and each bot's private random stream derive only from the seed
(xmur3 + mulberry32, 32-bit integer ops only), so the same seed and
the same two bots always produce a byte-identical duel log. The
replay screen shows the seed and a short cyrb53 hash of the canonical
log; imported logs are hash-checked before they replay.

## Layout

- `game/` — the app (`index.html` + `src/engine.js` rules/determinism,
  `src/bots.js` built-in bots, `src/app.js` the five screens)
- `screenshots/` — real renders of the app (1280×480)
- `main.ts` — Node 22 program that hands the entry in (copies `game/`
  and `screenshots/` to `/output` and writes `dossier.json`)
- `vendor/makefun-game.ts` — vendored make.fun dossier library, unchanged
- `serve.ts` — tiny local static server for play-testing

MIT licensed. An original app: its own idea, code and names.
