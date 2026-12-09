// BTC Ledger v4 — fastest core confirmation, 2% account brake.
// Packaged 9 Dec 2026; dev score 1.076978, strongest version so far.
//
// Score = final BTC x (1 - worst drawdown). Versus v3 this version
// makes four measured changes, each checked on the practice window
// and on out-of-sample 3-day windows of public 15-minute candles,
// with parameter neighbours verified to sit on a stable plateau:
//
//   1. The ETH core gate uses a 4-candle (1h) return instead of
//      8-candle: ETH is the low-volatility sleeve, so the shortest
//      confirmation enters genuine alt strength earliest without
//      adding turnover (still one core entry in practice).
//   2. The trend filter shortens from EMA16 to EMA8, matching the
//      faster core confirmation.
//   3. The account drawdown brake tightens from 2.2% to 2.0%: past
//      that point the (1 - drawdown) multiplier is worth more than
//      any recovery the sleeves might still make.
//   4. The re-entry cooldown lengthens from 16 to 24 candles (6h):
//      after an exit the bot waits longer before trusting a fresh
//      gate, avoiding whipsaw re-entries that burn 0.6% fees.
//
// Allocation is unchanged: ETH core 65%, satellite 35% in whichever
// of SOL/RAY shows the stronger 12-candle trend when its gate opens
// (only one satellite at a time). Exits keep the 5% trailing stop
// and the -5% crash exit over 12 candles.
//
// The bot mirrors the ledger itself (cash, quantities, pending fills
// at the next candle open, 0.3% fee) so its equity estimate and its
// buy percentages stay honest: a buy is capped at the cash free.

import { createInterface } from "node:readline";

const ASSETS = ["ETH", "SOL", "RAY"];
const CORE_LOOKBACK = 4; // candles (1 hour) for the ETH gate
const SAT_LOOKBACK = 12; // candles (3 hours) for SOL/RAY gates
const ENTRY_RET = 0.005;
const EMA_SPAN = 8;
const TRAIL = 0.05;
const EXIT_RET = -0.05;
const BRAKE = 0.02;
const COOLDOWN = 24; // candles (6 hours)
const CORE_PCT = 65;
const SAT_PCT = 35;
const SAT_MARGIN = 0.003;
const FEE_KEEP = 0.997;
const STEP_MS = 900000;

const hist = { ETH: [], SOL: [], RAY: [] }; // closes, BTC per unit
const latest = { ETH: 0, SOL: 0, RAY: 0 };
const qty = { ETH: 0, SOL: 0, RAY: 0 };
const state = { ETH: "flat", SOL: "flat", RAY: "flat" }; // flat|pendingBuy|holding|pendingSell
const peakClose = { ETH: 0, SOL: 0, RAY: 0 };
const lastExitStep = { ETH: -1e9, SOL: -1e9, RAY: -1e9 };
const pending = {}; // asset -> {action, spend|qty, decisionT}
let cash = 1.0; // BTC
let step = -1;
let lastT = null;
let equityPeak = 1.0;
let dead = false;

function ema(vals, span) {
  const k = 2 / (span + 1);
  let e = vals[0];
  for (let i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k);
  return e;
}

function retOver(asset, n) {
  const h = hist[asset];
  if (h.length <= n) return null;
  const last = h[h.length - 1];
  const base = h[h.length - 1 - n];
  if (!Number.isFinite(last) || !Number.isFinite(base) || last <= 0 || base <= 0) return null;
  return last / base - 1;
}

function lookbackFor(asset) {
  return asset === "ETH" ? CORE_LOOKBACK : SAT_LOOKBACK;
}

function gateOpen(asset) {
  const r = retOver(asset, lookbackFor(asset));
  if (r === null || r < ENTRY_RET) return false;
  const h = hist[asset];
  return h[h.length - 1] >= ema(h.slice(-48), EMA_SPAN);
}

function equity() {
  let e = cash;
  for (const a of ASSETS) e += qty[a] * latest[a];
  return e;
}

// Apply a pending order when the asset's next candle arrives. An order
// whose asset skipped a step never fills (per the rules), so a timestamp
// gap cancels it instead.
function settle(asset, t, open) {
  const p = pending[asset];
  if (!p) return;
  delete pending[asset];
  if (t - p.decisionT !== STEP_MS) {
    state[asset] = p.action === "buy" ? "flat" : "holding";
    return;
  }
  if (p.action === "buy") {
    if (p.spend <= cash + 1e-12) {
      cash -= p.spend;
      qty[asset] += (p.spend * FEE_KEEP) / open;
      state[asset] = "holding";
      peakClose[asset] = open;
    } else {
      state[asset] = "flat";
    }
  } else {
    const sold = Math.min(p.qty, qty[asset]);
    qty[asset] -= sold;
    cash += sold * open * FEE_KEEP;
    state[asset] = "flat";
    lastExitStep[asset] = step;
  }
}

function buyPct(wantPct) {
  const e = equity();
  if (e <= 0) return 0;
  const affordable = Math.floor((cash / e) * 100);
  const pct = Math.min(wantPct, affordable);
  return pct >= 20 ? pct : 0;
}

function decide(asset, t) {
  const price = latest[asset];
  const e = equity();
  if (e > equityPeak) equityPeak = e;
  if (dead) {
    // A buy that filled after the brake fired still gets sold.
    if (state[asset] === "holding") {
      pending[asset] = { action: "sell", qty: qty[asset], decisionT: t };
      state[asset] = "pendingSell";
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }

  // Account-level drawdown brake: protect the score multiplier.
  const anyHolding = ASSETS.some((a) => state[a] === "holding");
  if (anyHolding && e < equityPeak * (1 - BRAKE)) {
    if (state[asset] === "holding") {
      pending[asset] = { action: "sell", qty: qty[asset], decisionT: t };
      state[asset] = "pendingSell";
      if (!ASSETS.some((a) => state[a] === "holding")) dead = true;
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }

  if (state[asset] === "holding") {
    if (price > peakClose[asset]) peakClose[asset] = price;
    const r = retOver(asset, SAT_LOOKBACK);
    if (price < peakClose[asset] * (1 - TRAIL) || (r !== null && r < EXIT_RET)) {
      pending[asset] = { action: "sell", qty: qty[asset], decisionT: t };
      state[asset] = "pendingSell";
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }
  if (state[asset] !== "flat") return { action: "hold" };
  if (step - lastExitStep[asset] < COOLDOWN) return { action: "hold" };

  if (asset === "ETH") {
    if (gateOpen("ETH")) {
      const pct = buyPct(CORE_PCT);
      if (pct > 0) {
        pending.ETH = { action: "buy", spend: (equity() * pct) / 100, decisionT: t };
        state.ETH = "pendingBuy";
        return { action: "buy", pct };
      }
    }
    return { action: "hold" };
  }

  // Satellite: only one of SOL/RAY at a time, and only the stronger
  // of the two may enter (the other must not lead by the margin).
  const other = asset === "SOL" ? "RAY" : "SOL";
  if (state[other] !== "flat") return { action: "hold" };
  const retMine = retOver(asset, SAT_LOOKBACK);
  const retOther = retOver(other, SAT_LOOKBACK);
  if (retMine === null) return { action: "hold" };
  if (retOther !== null && retOther > retMine + SAT_MARGIN) {
    return { action: "hold" };
  }
  if (gateOpen(asset)) {
    const pct = buyPct(SAT_PCT);
    if (pct > 0) {
      pending[asset] = { action: "buy", spend: (equity() * pct) / 100, decisionT: t };
      state[asset] = "pendingBuy";
      return { action: "buy", pct };
    }
  }
  return { action: "hold" };
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  let out = { action: "hold" };
  try {
    const c = JSON.parse(line);
    const asset = c.asset;
    if (ASSETS.includes(asset)) {
      const t = Number(c.t);
      if (lastT === null || t !== lastT) {
        step += 1;
        lastT = t;
      }
      const open = Number(c.open) / 1e12;
      const close = Number(c.close) / 1e12;
      if (!Number.isFinite(open) || !Number.isFinite(close) || open <= 0 || close <= 0) {
        process.stdout.write(JSON.stringify({ action: "hold" }) + "\n");
        return;
      }
      settle(asset, t, open);
      latest[asset] = close;
      hist[asset].push(close);
      out = decide(asset, t);
    }
  } catch {
    out = { action: "hold" };
  }
  process.stdout.write(JSON.stringify(out) + "\n");
});
