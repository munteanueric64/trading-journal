"""Generates samples/mt5/ReportHistory-sample.xlsx: a fully synthetic MT5 Trade History Report.

Reproduces the layout of a real MT5 export (header block, Positions / Orders / Deals sections,
balance block, Results) with invented account, names and prices. Requires: pip install openpyxl
Run from the repository root: python samples/mt5/generate_sample.py
"""

from pathlib import Path

from openpyxl import Workbook

OUT = Path(__file__).with_name("ReportHistory-sample.xlsx")

# (position, symbol, type, volume, open time, open price, sl, tp, close time, close price, commission, swap, profit)
POSITIONS = [
    (1001, "EURUSD", "sell", "0.5", "2026.09.28 17:06:32", 1.10000, 1.10100, None, "2026.09.28 17:36:46", 1.09900, -2.0, 0.0, 50.0),
    (1002, "EURUSD", "sell", "0.5", "2026.09.28 17:31:02", 1.10050, 1.10150, None, "2026.09.28 17:40:10", 1.10100, -2.0, 0.0, -25.0),
    (1003, "NAS100", "buy", "0.1", "2026.10.07 16:17:28", 20000.00, None, None, "2026.10.08 10:05:00", 20050.00, 0.0, -0.35, 5.0),
    (1004, "SP500", "sell", "0.2", "2026.10.30 16:40:00", 6000.00, 6010.00, 5980.00, "2026.10.30 16:55:12", 6005.50, 0.0, 0.0, -1.1),
    (1005, "BTCUSD", "buy", "0.01", "2026.11.14 02:10:06", 90000.00, None, None, "2026.11.14 02:16:15", 90500.00, -0.54, 0.0, 5.0),
    (1006, "EURUSD", "buy", "0.3", "2026.12.08 12:35:04", 1.09500, 1.09300, 1.09800, "2026.12.08 13:34:39", 1.09800, -1.2, 0.0, 90.0),
    (1007, "DAX40", "sell", "1", "2026.12.09 10:00:00", 19000.00, 19015.00, None, "2026.12.09 10:20:00", 19012.40, 0.0, 0.0, -14.52),
]
INITIAL_DEPOSIT = 5000.0
PAYOUT = (-50.0, "2026.12.10 09:00:00")

wb = Workbook()
ws = wb.active
ws.title = "Sheet1"
row = 1


def put(values, cols="ABCDEFGHIJKLMNOP"):
    """Writes {column letter: value} into the current row and advances."""
    global row
    for col, value in values.items():
        assert col in cols
        if value is not None:
            ws[f"{col}{row}"] = value
    row += 1


put({"A": "Trade History Report"})
put({"A": "Name:", "D": "Demo Trader"})
put({"A": "Account:", "D": "10000001 (USD, ExampleBroker-Server, demo, Hedge)"})
put({"A": "Company:", "D": "Example Broker Ltd"})
put({"A": "Date:", "D": "2026.12.14 12:00"})

put({"A": "Positions"})
put(dict(zip("ABCDEFGHIJKLM", ["Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "Price", "Commission", "Swap", "Profit"])))
for p in POSITIONS:
    pos, sym, typ, vol, ot, op, sl, tp, ct, cp, comm, swap, profit = p
    put(dict(zip("ABCDEFGHIJKLM", [ot, pos, sym, typ, vol, op, sl, tp, ct, cp, comm, swap, profit])))

put({"A": "Orders"})
put(dict(zip("ABCDEFGHIJL", ["Open Time", "Order", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "State", "Comment"])))
order_id = 2000
orders = []
for p in POSITIONS:
    pos, sym, typ, vol, ot, op, sl, tp, ct, cp, *_ = p
    orders.append((ot, pos, sym, typ, f"{vol} / {vol}", "market", sl, tp, ot, "filled", None))
    order_id += 1
    orders.append((ct, order_id, sym, "buy" if typ == "sell" else "sell", f"{vol} / {vol}", "market", None, None, ct, "filled", None))
orders.append(("2026.11.20 10:00:00", 2999, "EURUSD", "buy limit", "0.5 / 0", 1.09, 1.088, None, "2026.11.20 10:05:00", "canceled", None))
orders.sort(key=lambda o: o[0])
for o in orders:
    put(dict(zip("ABCDEFGHIJL", o)))

put({"A": "Deals"})
put(dict(zip("ABCDEFGHIJKLMN", ["Time", "Deal", "Symbol", "Type", "Direction", "Volume", "Price", "Order", "Commission", "Fee", "Swap", "Profit", "Balance", "Comment"])))
balance = INITIAL_DEPOSIT
deals = [("2026.09.28 09:00:00", "balance", None, None, None, None, None, 0.0, 0.0, 0.0, INITIAL_DEPOSIT, "INITIAL_DEPOSIT")]
for p in POSITIONS:
    pos, sym, typ, vol, ot, op, sl, tp, ct, cp, comm, swap, profit = p
    entry_comm = comm if sym != "BTCUSD" else comm / 2
    exit_comm = 0.0 if sym != "BTCUSD" else comm / 2
    deals.append((ot, typ, sym, "in", vol, op, pos, entry_comm, 0.0, 0.0, 0.0, None))
    deals.append((ct, "buy" if typ == "sell" else "sell", sym, "out", vol, cp, pos + 1000, exit_comm, 0.0, swap, profit, None))
deals.append((PAYOUT[1], "balance", None, None, None, None, None, 0.0, 0.0, 0.0, PAYOUT[0], "Payout"))
deals.sort(key=lambda d: d[0])
deal_id = 3000
totals = [0.0, 0.0, 0.0, 0.0]
for d in deals:
    time, typ, sym, direction, vol, price, order, comm, fee, swap, profit, comment = d
    deal_id += 1
    balance = round(balance + comm + fee + swap + profit, 2) if deal_id > 3001 else balance
    totals = [totals[0] + comm, totals[1] + fee, totals[2] + swap, totals[3] + profit]
    put(dict(zip("ABCDEFGHIJKLMN", [time, deal_id, sym, typ, direction, vol, price, order, comm, fee, swap, profit, balance, comment])))
put({"I": round(totals[0], 2), "J": round(totals[1], 2), "K": round(totals[2], 2), "L": round(totals[3], 2), "M": balance})
put({"A": "Balance:", "D": balance, "G": "Free Margin:", "J": balance})
put({"A": "Credit Facility:", "D": 0.0, "G": "Margin:", "J": 0.0})
put({"A": "Floating P/L:", "D": 0.0, "G": "Margin Level:", "J": 0.0})
put({"A": "Equity:", "D": balance})
row += 2

results = [p[10] + p[11] + p[12] for p in POSITIONS]
net = round(sum(results), 2)
gross_profit = round(sum(r for r in results if r > 0), 2)
gross_loss = round(sum(r for r in results if r < 0), 2)
put({"A": "Results"})
put({"A": "Total Net Profit:", "D": net, "E": "Gross Profit:", "H": gross_profit, "I": "Gross Loss:", "L": gross_loss})
put({"A": "Profit Factor:", "D": round(gross_profit / -gross_loss, 6), "E": "Expected Payoff:", "H": round(net / len(results), 6)})
put({"A": "Total Trades:", "D": float(len(results)), "E": "Short Trades (won %):", "H": "4 (25.00%)", "I": "Long Trades (won %):", "L": "3 (100.00%)"})

wb.save(OUT)
print(f"wrote {OUT}: positions={len(POSITIONS)} net={net} balance={balance}")
