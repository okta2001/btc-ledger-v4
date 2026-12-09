# Strategy — fastest core confirmation, 2% account brake (v4)

The score is final BTC × (1 − worst drawdown), so every percent of
drawdown taxes the whole final balance. This bot protects the
multiplier first and chases upside second, with deliberately low
turnover: each round trip costs 0.6% in fees, which a 15-minute
signal rarely earns back.

## Allocation

- **Core: ETH, 65% of holdings.** Of the three assets, ETH has the
  lowest volatility against BTC. It participates when alts strengthen
  against BTC and falls least when BTC dominance rises.
- **Satellite: 35%** in whichever of SOL or RAY shows the stronger
  12-candle (3-hour) trend when its gate opens; only one satellite
  position at a time, and the weaker of the two may not enter while
  the other leads it by more than 0.3 percentage points.

## Entry gates

- ETH core: 4-candle (1-hour) return at least +0.5% and close at or
  above its EMA8. The core is the low-volatility sleeve, so it
  confirms on the shortest window and enters genuine alt strength
  earliest.
- Satellite: 12-candle (3-hour) return at least +0.5% and close at
  or above its EMA8 — the high-beta sleeve keeps the longer
  confirmation.

Until a gate opens the bot holds BTC, so the equity peak the
drawdown is measured from is never spent on an unproven move.

## Exits

- a 5% trailing stop from the asset's peak close since entry, or
- a 12-candle return below −5% (a collapse, not noise; the account
  brake below does the fast protecting).

After an exit, a 24-candle (6-hour) cooldown applies before that
asset can be re-bought through its gate again.

## Account brake

The bot mirrors the ledger (cash, quantities, pending fills at the
next candle's open, the 0.3% fee, orders cancelled by a missing
candle) to estimate its own equity. If estimated equity falls 2.0%
below its peak, everything is sold and the bot never trades again:
past that point, protecting the (1 − drawdown) multiplier is worth
more than any recovery it might miss.

Buy percentages are capped at the cash actually free, so an order is
never rejected for overspending after the other sleeve has moved.
