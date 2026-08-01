"""
Portfolio Rebalance Calculator

Given a portfolio's current holdings and target allocation percentages,
compute how much of each asset to buy or sell to bring the portfolio
back in line with the target allocation.

Usage:
    python portfolio_rebalance.py                # runs with example data
    python portfolio_rebalance.py holdings.json   # runs with your own data

The JSON file should look like:
{
    "holdings": {"Stocks": 6000, "Bonds": 2000, "Cash": 2000},
    "targets": {"Stocks": 0.60, "Bonds": 0.30, "Cash": 0.10}
}
"""

import json
import sys

EXAMPLE_HOLDINGS = {
    "Stocks": 7500.0,
    "Bonds": 1500.0,
    "Cash": 1000.0,
}

EXAMPLE_TARGETS = {
    "Stocks": 0.60,
    "Bonds": 0.30,
    "Cash": 0.10,
}


def load_portfolio(path):
    with open(path) as f:
        data = json.load(f)
    return data["holdings"], data["targets"]


def compute_rebalance(holdings, targets):
    if round(sum(targets.values()), 6) != 1.0:
        raise ValueError("Target allocations must sum to 1.0 (100%)")

    total_value = sum(holdings.values())
    assets = sorted(set(holdings) | set(targets))

    rows = []
    for asset in assets:
        current_value = holdings.get(asset, 0.0)
        target_pct = targets.get(asset, 0.0)
        target_value = total_value * target_pct
        delta = target_value - current_value
        rows.append({
            "asset": asset,
            "current_value": current_value,
            "current_pct": (current_value / total_value) if total_value else 0.0,
            "target_pct": target_pct,
            "target_value": target_value,
            "delta": delta,
        })
    return total_value, rows


def print_report(total_value, rows):
    print(f"Total portfolio value: {total_value:,.2f}\n")
    header = f"{'Asset':<12}{'Current':>12}{'Current %':>12}{'Target %':>12}{'Action':>16}"
    print(header)
    print("-" * len(header))
    for row in rows:
        if row["delta"] > 0.005:
            action = f"BUY {row['delta']:,.2f}"
        elif row["delta"] < -0.005:
            action = f"SELL {-row['delta']:,.2f}"
        else:
            action = "HOLD"
        print(
            f"{row['asset']:<12}"
            f"{row['current_value']:>12,.2f}"
            f"{row['current_pct'] * 100:>11.1f}%"
            f"{row['target_pct'] * 100:>11.1f}%"
            f"{action:>16}"
        )


def main():
    if len(sys.argv) > 1:
        holdings, targets = load_portfolio(sys.argv[1])
    else:
        holdings, targets = EXAMPLE_HOLDINGS, EXAMPLE_TARGETS

    total_value, rows = compute_rebalance(holdings, targets)
    print_report(total_value, rows)


if __name__ == "__main__":
    main()
