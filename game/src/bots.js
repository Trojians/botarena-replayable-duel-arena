// BotArena built-in bots. Every bot is a plain object with a bid(state)
// function; state is exactly what a bot may see on an order:
//   { orderIndex, ordersLeft, size, ceiling, cost, capacity, rng }
// Return an integer bid above cost and at or below the ceiling, or null
// to pass. All six league bots (and the two version variants used by
// the comparison screen) are deterministic: the only randomness any of
// them touches is state.rng, which the engine seeds from the duel seed.
(function (global) {
  'use strict';

  // Clamp a desired bid into the valid window, or pass when no valid
  // bid exists (ceiling at/below cost, or not enough capacity left).
  function clampBid(state, want) {
    if (state.capacity < state.size) return null;
    if (state.ceiling <= state.cost) return null;
    return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(want)));
  }

  var BOTS = [
    {
      id: 'sprint', name: 'Sprint', color: '#ffb02e', league: true,
      blurb: 'Bids low to win volume — cost + 1 or 2, takes almost every order it can carry.',
      bid: function (s) { return clampBid(s, s.cost + (s.size >= 4 ? 2 : 1)); },
    },
    {
      id: 'marge', name: 'Marge', color: '#39d0c4', league: true,
      blurb: 'Bids for margin — halfway to the ceiling, and passes thin orders entirely.',
      bid: function (s) {
        if (s.ceiling - s.cost < 5) return null;
        return clampBid(s, s.cost + (s.ceiling - s.cost) * 0.55);
      },
    },
    {
      id: 'taktik', name: 'Taktik', color: '#7ee787', league: true, version: 'v1',
      blurb: 'Adapts to remaining capacity and orders left — spends capacity where the margin per unit is best.',
      bid: function (s) {
        var margin = s.ceiling - s.cost;
        if (margin < 2) return null;
        var pressure = s.capacity / Math.max(1, s.ordersLeft); // capacity per remaining order
        var share = pressure > 1.1 ? 0.18 : pressure > 0.7 ? 0.34 : 0.55;
        if (margin / s.size < 1.2 && s.ordersLeft > 6) return null; // save room for better orders
        return clampBid(s, s.cost + margin * share);
      },
    },
    {
      id: 'zufall-fix', name: 'Zufall-fix', color: '#f778ba', league: true,
      blurb: 'Seeded pseudo-random bids across the whole valid window — same seed, same bids, every time.',
      bid: function (s) {
        if (s.rng() < 0.12) return null;
        return clampBid(s, s.cost + 1 + s.rng() * (s.ceiling - s.cost - 1));
      },
    },
    {
      id: 'reserve', name: 'Reserve', color: '#a5d6ff', league: true,
      blurb: 'Hoards capacity early, then snipes the late orders cheap once rivals are spent.',
      bid: function (s) {
        var late = s.ordersLeft <= 10;
        if (!late && s.ceiling - s.cost < 9) return null;
        return clampBid(s, s.cost + (late ? 1 : (s.ceiling - s.cost) * 0.4));
      },
    },
    {
      id: 'kalkuel', name: 'Kalkül', color: '#d2a8ff', league: true,
      blurb: 'Prices by margin per capacity unit: aggressive on rich small orders, absent on poor big ones.',
      bid: function (s) {
        var perUnit = (s.ceiling - s.cost) / s.size;
        if (perUnit < 1.6) return null;
        var share = perUnit > 4 ? 0.22 : perUnit > 2.6 ? 0.38 : 0.6;
        return clampBid(s, s.cost + (s.ceiling - s.cost) * share);
      },
    },
    // Version variants: not in the league, they exist so the comparison
    // screen can diff a bot against its own next iteration.
    {
      id: 'taktik-v2', name: 'Taktik v2', color: '#56d364', league: false, version: 'v2',
      blurb: 'Taktik retuned: bids a touch lower across the board and is pickier about thin orders early.',
      bid: function (s) {
        var margin = s.ceiling - s.cost;
        if (margin < 2) return null;
        var pressure = s.capacity / Math.max(1, s.ordersLeft);
        var share = pressure > 1.1 ? 0.15 : pressure > 0.7 ? 0.3 : 0.5;
        if (margin / s.size < 1.4 && s.ordersLeft > 8) return null;
        return clampBid(s, s.cost + margin * share);
      },
    },
    {
      id: 'sprint-v2', name: 'Sprint v2', color: '#f0883e', league: false, version: 'v2',
      blurb: 'Sprint retuned: still cheap, but skips size-5 orders whose ceiling barely clears cost.',
      bid: function (s) {
        if (s.size === 5 && s.ceiling - s.cost < 4) return null;
        return clampBid(s, s.cost + (s.size >= 4 ? 2 : 1));
      },
    },
  ];

  function botById(id) {
    for (var i = 0; i < BOTS.length; i++) if (BOTS[i].id === id) return BOTS[i];
    return null;
  }

  global.BotArenaBots = { BOTS: BOTS, botById: botById, clampBid: clampBid };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.BotArenaBots;
})(typeof window !== 'undefined' ? window : globalThis);
