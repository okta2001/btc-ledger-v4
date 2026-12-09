# BTC Ledger v4

Defensive core/satellite bot for the make.fun BTC Ledger competition
(ETH/SOL/RAY quoted in BTC, 15-minute candles, score = final BTC ×
(1 − worst drawdown)).

- ETH core 65%, gate: 4-candle return ≥ +0.5% and close ≥ EMA8.
- Satellite 35% in the stronger of SOL/RAY, gate: 12-candle return
  ≥ +0.5% and close ≥ EMA8; one satellite at a time.
- Exits: 5% trailing stop or 12-candle return below −5%; 24-candle
  re-entry cooldown.
- Account brake: equity 2.0% below peak sells everything for good.

See STRATEGY.md for the reasoning. `main.ts` speaks the line
protocol on stdin/stdout (Node 22, no dependencies).
