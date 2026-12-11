import json
import os
import sys
from datetime import datetime, timedelta, timezone
from statistics import mean

import MetaTrader5 as mt5

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_OUT = os.path.join(BASE, "docs", "data", "data.json")
SNAP_FILE = os.path.join(BASE, "exporter", "snapshots.csv")
LOCAL_CONFIG = os.path.join(BASE, "exporter", "local_config.json")

HISTORY_DAYS = 730
MAX_CURVE_POINTS = 1000
MAX_TRADE_ROWS = 100

DEAL_TYPE_BALANCE = 2
ENTRY_IN = 0
ENTRY_OUT = (1, 2, 3)


def dt(ts):
    return datetime.fromtimestamp(ts)


def iso(ts):
    return dt(ts).strftime("%Y-%m-%d %H:%M:%S")





def build(acc, deals, positions, now, cfg=None):
    cfg = cfg or {}
    deals = sorted(deals, key=lambda d: d.time)
    deposits = 0.0
    balance = 0.0
    peak = 0.0
    max_dd = 0.0
    month_pnl = {}
    trades = {}
    buckets = {}

    span_days = (now - dt(deals[0].time)).days if deals else 0
    bucket_fmt = "%Y-%m-%d %H:00" if span_days <= 45 else "%Y-%m-%d"
    month_deps = {}

    for d in deals:
        when = dt(d.time)
        net = d.profit + d.commission + d.swap
        if d.type == DEAL_TYPE_BALANCE:
            deposits += d.profit
            balance += d.profit
        else:
            balance += net
            month_pnl[when.strftime("%Y-%m")] = month_pnl.get(when.strftime("%Y-%m"), 0.0) + net
        month_deps[when.strftime("%Y-%m")] = deposits

        if deposits > 0:
            buckets[when.strftime(bucket_fmt)] = balance / deposits * 100.0
        if balance > peak:
            peak = balance
        if peak > 0:
            max_dd = max(max_dd, (peak - min(balance, peak)) / peak)

        if d.type != DEAL_TYPE_BALANCE:
            t = trades.get(d.position_id)
            if t is None:
                t = trades[d.position_id] = {
                    "symbol": d.symbol,
                    "side": "buy" if d.type == mt5.DEAL_TYPE_BUY else "sell",
                    "volume": 0.0,
                    "open_time": None,
                    "open_price": None,
                    "close_time": None,
                    "close_price": None,
                    "pnl": 0.0,
                }
            if d.entry == ENTRY_IN and t["open_time"] is None:
                t["open_time"] = d.time
                t["open_price"] = d.price
                t["volume"] = d.volume
            elif d.entry in ENTRY_OUT:
                t["close_time"] = max(t["close_time"] or d.time, d.time)
                t["close_price"] = d.price
                t["pnl"] += net

    closed = sorted(
        (t for t in trades.values() if t["close_time"] is not None),
        key=lambda t: t["close_time"],
    )

    floating = acc.equity - acc.balance
    equity_now = acc.equity
    max_dd = max(max_dd, (peak - equity_now) / peak) if peak > 0 else max_dd
    cur_dd = (peak - equity_now) / peak if peak > 0 else 0.0

    curve = [{"d": k, "v": round(v, 2)} for k, v in sorted(buckets.items())]
    now_key = now.strftime(bucket_fmt)
    now_val = round(equity_now / max(deposits, 1e-9) * 100.0, 2)
    if curve and curve[-1]["d"] == now_key:
        curve[-1]["v"] = now_val
    else:
        curve.append({"d": now_key, "v": now_val})
    if len(curve) > MAX_CURVE_POINTS:
        step = (len(curve) - 1) / (MAX_CURVE_POINTS - 1)
        curve = [curve[round(i * step)] for i in range(MAX_CURVE_POINTS)]

    wins = [t["pnl"] for t in closed if t["pnl"] >= 0]
    losses = [t["pnl"] for t in closed if t["pnl"] < 0]
    gross_w = sum(wins)
    gross_l = -sum(losses)

    holds = [
        (t["close_time"] - t["open_time"]) / 60.0
        for t in closed
        if t["open_time"] and t["close_time"]
    ]

    streak_type, streak_n = "", 0
    for t in reversed(closed):
        side = "win" if t["pnl"] >= 0 else "loss"
        if not streak_type:
            streak_type, streak_n = side, 1
        elif streak_type == side:
            streak_n += 1
        else:
            break

    max_cw = max_cl = cw = cl = 0
    for t in closed:
        if t["pnl"] >= 0:
            cw += 1
            cl = 0
            max_cw = max(max_cw, cw)
        else:
            cl += 1
            cw = 0
            max_cl = max(max_cl, cl)

    monthly = [
        {"m": m, "pct": round(month_pnl[m] / month_deps[m] * 100.0, 2)}
        for m in sorted(month_pnl)
    ]

    daily_map = {}
    for t in closed:
        day = dt(t["open_time"] if t["open_time"] else t["close_time"]).strftime("%Y-%m-%d")
        row = daily_map.setdefault(day, {"pnl": 0.0, "lots": 0.0, "n": 0})
        row["pnl"] += t["pnl"]
        row["lots"] += t["volume"] or 0.0
        row["n"] += 1
    daily = [
        {"d": day, "pnl": round(r["pnl"], 2), "lots": round(r["lots"], 2), "n": r["n"]}
        for day, r in sorted(daily_map.items())
    ][-90:]

    pos_rows = [
        {
            "symbol": p.symbol,
            "side": "buy" if p.type == mt5.POSITION_TYPE_BUY else "sell",
            "volume": p.volume,
            "open_price": p.price_open,
            "current": p.price_current,
            "sl": p.sl if p.sl else None,
            "tp": p.tp if p.tp else None,
            "pnl": round(p.profit, 2),
            "open_time": iso(p.time),
        }
        for p in positions
    ]

    trade_rows = [
        {
            "symbol": t["symbol"],
            "side": t["side"],
            "volume": t["volume"] or None,
            "open_time": iso(t["open_time"]) if t["open_time"] else None,
            "open_price": t["open_price"],
            "close_time": iso(t["close_time"]),
            "close_price": t["close_price"],
            "pnl": round(t["pnl"], 2),
            "hold_min": round((t["close_time"] - t["open_time"]) / 60.0, 1) if t["open_time"] else None,
        }
        for t in closed[-MAX_TRADE_ROWS:]
    ]
    trade_rows.reverse()

    return {
        "generated_at": now.strftime("%Y-%m-%d %H:%M:%S"),
        "account": {
            "type": "real" if acc.trade_mode == mt5.ACCOUNT_TRADE_MODE_REAL else "demo",
            "broker": acc.company,
            "server": acc.server,
            "currency": acc.currency,
            "leverage": acc.leverage,
            "balance": round(acc.balance, 2),
            "equity": round(equity_now, 2),
        },
        "investor": (
            {"server": acc.server, "login": str(acc.login), "password": cfg.get("investor_password")}
            if cfg.get("investor_password")
            else None
        ),
        "metrics": {
            "return_pct": round((equity_now / deposits - 1.0) * 100.0, 2) if deposits > 0 else None,
            "floating_pct": round(floating / deposits * 100.0, 3) if deposits > 0 else None,
            "drawdown_pct": round(cur_dd * 100.0, 2),
            "max_drawdown_pct": round(max_dd * 100.0, 2),
            "win_rate": round(len(wins) / len(closed) * 100.0, 2) if closed else None,
            "profit_factor": round(gross_w / gross_l, 2) if gross_l > 0 else None,
            "trades": len(closed),
            "avg_hold_min": round(mean(holds), 1) if holds else None,
            "avg_win": round(gross_w / len(wins), 2) if wins else None,
            "avg_loss": round(-gross_l / len(losses), 2) if losses else None,
            "largest_win": round(max(wins), 2) if wins else None,
            "largest_loss": round(min(losses), 2) if losses else None,
            "max_consec_wins": max_cw,
            "max_consec_losses": max_cl,
            "streak": {"type": streak_type, "count": streak_n},
        },
        "equity_curve": curve,
        "monthly": monthly,
        "daily": daily,
        "positions": pos_rows,
        "trades": trade_rows,
    }


def main():
    cfg = {}
    if os.path.exists(LOCAL_CONFIG):
        with open(LOCAL_CONFIG, encoding="utf-8") as f:
            cfg = json.load(f)
    terminal_path = cfg.get("terminal_path")
    if terminal_path:
        ok = mt5.initialize(path=terminal_path)
    else:
        ok = mt5.initialize()
    if not ok:
        sys.exit(f"MT5 initialize failed: {mt5.last_error()}")
    try:
        acc = mt5.account_info()
        if acc is None:
            sys.exit("MT5 account_info is None (terminal not logged in?)")
        now = datetime.now()
        deals = mt5.history_deals_get(now - timedelta(days=HISTORY_DAYS), now + timedelta(days=1)) or ()
        positions = mt5.positions_get() or ()
        data = build(acc, deals, positions, now, cfg)

        os.makedirs(os.path.dirname(DATA_OUT), exist_ok=True)
        with open(DATA_OUT, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        with open(SNAP_FILE, "a", encoding="utf-8") as f:
            f.write(f"{now.isoformat(timespec='seconds')},{acc.balance:.2f},{acc.equity:.2f}\n")
        print(
            f"ok: {acc.login} equity={acc.equity:.2f} deals={len(deals)} "
            f"closed={data['metrics']['trades']} open={len(positions)} "
            f"pf={data['metrics']['profit_factor']} dd={data['metrics']['max_drawdown_pct']}%"
        )
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
