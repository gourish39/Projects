"""
Backtest of the eToro momentum + mean-reversion day trading strategy.

Strategy rules (5-min bars, London-NY overlap 13:00-17:00 UTC):
  Entry (long):  EMA50 > EMA200  AND  MACD histogram crosses above 0
                 AND  RSI pulled back to 40-55 zone then bouncing up
  Entry (short): EMA50 < EMA200  AND  MACD histogram crosses below 0
                 AND  RSI pulled back to 45-60 zone then bouncing down
  Stop-loss:     1 × ATR(14) from entry
  Take-profit:   2 × ATR(14) from entry
  Trail:         move stop to break-even once 1R profit is reached
  Risk per trade: 1% of current equity
  Max 3 open positions simultaneously
"""

import warnings
import pandas as pd
import numpy as np
from datetime import datetime, timedelta, timezone
from indicators import rsi, macd, ema, atr

warnings.filterwarnings("ignore")


# ── configuration ────────────────────────────────────────────────────────────

# Synthetic market parameters  (mu=annual drift, sigma=annual vol, s0=start price)
SYMBOLS = {
    "EUR/USD": dict(mu=0.02,  sigma=0.07,  s0=1.0850),
    "BTC/USD": dict(mu=0.60,  sigma=0.80,  s0=42_000),
    "ETH/USD": dict(mu=0.50,  sigma=0.90,  s0=2_200),
}
BARS_PER_DAY = 48          # 5-min bars in the 4-hour London-NY overlap
TRADING_DAYS = 252         # 1 year
INITIAL_EQUITY = 10_000
RISK_PER_TRADE = 0.01
ATR_PERIOD = 14
SL_ATR_MULT = 1.0
TP_ATR_MULT = 2.0

START = (datetime.now(timezone.utc) - timedelta(days=365)).strftime("%Y-%m-%d")
END   = datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ── synthetic OHLCV ──────────────────────────────────────────────────────────

def generate_ohlcv(mu: float, sigma: float, s0: float,
                   n_days: int = TRADING_DAYS,
                   bars_per_day: int = BARS_PER_DAY,
                   seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n = n_days * bars_per_day
    dt = 1 / (252 * bars_per_day)

    returns = (mu - 0.5 * sigma ** 2) * dt + sigma * np.sqrt(dt) * rng.standard_normal(n)
    close = s0 * np.exp(np.cumsum(returns))

    noise = sigma * np.sqrt(dt) * s0
    high  = close + np.abs(rng.normal(0, noise * 0.6, n))
    low   = close - np.abs(rng.normal(0, noise * 0.6, n))
    open_ = np.roll(close, 1); open_[0] = s0
    volume = rng.integers(100, 10_000, n).astype(float)

    # build a date index with only London-NY hours (13-17 UTC)
    base = datetime(datetime.now().year - 1, 1, 2, 13, 0, tzinfo=timezone.utc)
    times = []
    day = 0
    while len(times) < n:
        for bar in range(bars_per_day):
            times.append(base + timedelta(days=day, minutes=bar * 5))
        day += 1
        if day % 7 in (5, 6):   # skip weekends
            day += 2 - (day % 7 - 5)

    return pd.DataFrame({
        "open": open_, "high": high, "low": low,
        "close": close, "volume": volume,
    }, index=pd.DatetimeIndex(times[:n]))


# ── signals ───────────────────────────────────────────────────────────────────

def build_signals(df: pd.DataFrame) -> pd.DataFrame:
    close = df["close"]
    high, low = df["high"], df["low"]

    df["ema50"] = ema(close, 50)
    df["ema200"] = ema(close, 200)
    df["rsi"] = rsi(close, 14)
    df["macd"], df["macd_sig"], df["macd_hist"] = macd(close)
    df["atr"] = atr(high, low, close, ATR_PERIOD)

    # trend
    df["bull"] = df["ema50"] > df["ema200"]
    df["bear"] = df["ema50"] < df["ema200"]

    # MACD histogram cross
    hist = df["macd_hist"]
    df["macd_cross_up"] = (hist > 0) & (hist.shift(1) <= 0)
    df["macd_cross_dn"] = (hist < 0) & (hist.shift(1) >= 0)

    # RSI pullback-then-bounce
    r = df["rsi"]
    df["rsi_bounce_up"] = (r > 45) & (r.shift(1) <= 45)
    df["rsi_bounce_dn"] = (r < 55) & (r.shift(1) >= 55)

    df["long_signal"] = df["bull"] & df["macd_cross_up"] & df["rsi_bounce_up"]
    df["short_signal"] = df["bear"] & df["macd_cross_dn"] & df["rsi_bounce_dn"]

    return df.dropna()


# ── backtest engine ───────────────────────────────────────────────────────────

class Trade:
    __slots__ = ["direction", "entry", "sl", "tp", "be_moved",
                 "size", "entry_time", "exit_time", "exit_price", "pnl"]

    def __init__(self, direction, entry, sl, tp, size, entry_time):
        self.direction = direction
        self.entry = entry
        self.sl = sl
        self.tp = tp
        self.be_moved = False
        self.size = size
        self.entry_time = entry_time
        self.exit_time = None
        self.exit_price = None
        self.pnl = None

    def update_be(self):
        if self.be_moved:
            return
        if self.direction == "long":
            if None:
                pass
        self.be_moved = True


def run_backtest(df: pd.DataFrame, symbol: str):
    equity = INITIAL_EQUITY
    open_trades: list[Trade] = []
    closed_trades: list[Trade] = []
    equity_curve = []

    for ts, row in df.iterrows():
        price = row["close"]
        atr_val = row["atr"]

        # update open trades
        still_open = []
        for t in open_trades:
            hit_sl = hit_tp = False
            if t.direction == "long":
                # trail to BE once 1R in profit
                if not t.be_moved and price >= t.entry + (t.tp - t.entry) / 2:
                    t.sl = t.entry
                    t.be_moved = True
                if row["low"] <= t.sl:
                    hit_sl = True
                    t.exit_price = t.sl
                elif row["high"] >= t.tp:
                    hit_tp = True
                    t.exit_price = t.tp
            else:  # short
                if not t.be_moved and price <= t.entry - (t.entry - t.tp) / 2:
                    t.sl = t.entry
                    t.be_moved = True
                if row["high"] >= t.sl:
                    hit_sl = True
                    t.exit_price = t.sl
                elif row["low"] <= t.tp:
                    hit_tp = True
                    t.exit_price = t.tp

            if hit_sl or hit_tp:
                t.exit_time = ts
                if t.direction == "long":
                    t.pnl = (t.exit_price - t.entry) * t.size
                else:
                    t.pnl = (t.entry - t.exit_price) * t.size
                equity += t.pnl
                closed_trades.append(t)
            else:
                still_open.append(t)

        open_trades = still_open
        equity_curve.append({"time": ts, "equity": equity})

        # new entries (max 3 open)
        if len(open_trades) < 3 and atr_val > 0:
            risk_amount = equity * RISK_PER_TRADE
            if row["long_signal"]:
                sl = price - SL_ATR_MULT * atr_val
                tp = price + TP_ATR_MULT * atr_val
                size = risk_amount / (price - sl)
                open_trades.append(Trade("long", price, sl, tp, size, ts))
            elif row["short_signal"]:
                sl = price + SL_ATR_MULT * atr_val
                tp = price - TP_ATR_MULT * atr_val
                size = risk_amount / (sl - price)
                open_trades.append(Trade("short", price, sl, tp, size, ts))

    # force-close remaining trades at last price
    last_price = df["close"].iloc[-1]
    last_ts = df.index[-1]
    for t in open_trades:
        t.exit_time = last_ts
        t.exit_price = last_price
        if t.direction == "long":
            t.pnl = (last_price - t.entry) * t.size
        else:
            t.pnl = (t.entry - last_price) * t.size
        equity += t.pnl
        closed_trades.append(t)

    return closed_trades, pd.DataFrame(equity_curve).set_index("time")


# ── metrics ───────────────────────────────────────────────────────────────────

def metrics(trades: list[Trade], equity_curve: pd.DataFrame, symbol: str):
    if not trades:
        print(f"\n{symbol}: no trades generated.")
        return

    pnls = np.array([t.pnl for t in trades])
    wins = pnls[pnls > 0]
    losses = pnls[pnls <= 0]

    total_return = (equity_curve["equity"].iloc[-1] - INITIAL_EQUITY) / INITIAL_EQUITY * 100
    win_rate = len(wins) / len(trades) * 100
    avg_win = wins.mean() if len(wins) else 0
    avg_loss = losses.mean() if len(losses) else 0
    profit_factor = wins.sum() / abs(losses.sum()) if losses.sum() != 0 else float("inf")

    eq = equity_curve["equity"]
    roll_max = eq.cummax()
    drawdown = (eq - roll_max) / roll_max * 100
    max_dd = drawdown.min()

    sharpe = 0.0
    if len(pnls) > 1:
        sharpe = pnls.mean() / (pnls.std() + 1e-9) * np.sqrt(252)

    print(f"\n{'='*55}")
    print(f"  {symbol}  |  {len(trades)} trades  |  {START} → {END}")
    print(f"{'='*55}")
    print(f"  Total return      : {total_return:+.2f}%")
    print(f"  Final equity      : ${equity_curve['equity'].iloc[-1]:,.2f}")
    print(f"  Win rate          : {win_rate:.1f}%")
    print(f"  Profit factor     : {profit_factor:.2f}")
    print(f"  Avg win / loss    : ${avg_win:,.2f} / ${avg_loss:,.2f}")
    print(f"  Max drawdown      : {max_dd:.2f}%")
    print(f"  Sharpe (annualised): {sharpe:.2f}")
    print(f"{'='*55}")


# ── main ──────────────────────────────────────────────────────────────────────

def main():
    print(f"Backtest period: {START} → {END}  ({TRADING_DAYS} trading days, 5-min bars)\n")
    for symbol, params in SYMBOLS.items():
        print(f"Generating synthetic data for {symbol}...", end=" ", flush=True)
        df = generate_ohlcv(**params)
        print(f"{len(df)} bars")

        df = build_signals(df)
        trades, eq_curve = run_backtest(df, symbol)
        metrics(trades, eq_curve, symbol)


if __name__ == "__main__":
    main()
