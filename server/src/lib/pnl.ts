/** Lãi lỗ một chuyến. Doanh thu là tiền đã thu trừ tiền đã hoàn; chi phí gồm khoản ghi cho chuyến và tiền công tổ lái. */
export type TripMoney = { revenue: number; crewPay: number; expenses: number; profit: number };

export function tripMoney(bookings: { paidAmount: number; refunded: number }[], crewPay: number[], expenses: { amount: number }[]): TripMoney {
  const revenue = bookings.reduce((s, b) => s + b.paidAmount - b.refunded, 0);
  const pay = crewPay.reduce((s, x) => s + x, 0);
  const exp = expenses.reduce((s, e) => s + e.amount, 0);
  return { revenue, crewPay: pay, expenses: exp, profit: revenue - pay - exp };
}

/** Cộng dồn theo khóa (tuyến, xe…). */
export function sumBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => TripMoney & { trips?: number }) {
  const m = new Map<string, TripMoney & { trips: number }>();
  for (const r of rows) {
    const k = key(r);
    const v = val(r);
    const cur = m.get(k) ?? { revenue: 0, crewPay: 0, expenses: 0, profit: 0, trips: 0 };
    cur.revenue += v.revenue;
    cur.crewPay += v.crewPay;
    cur.expenses += v.expenses;
    cur.profit += v.profit;
    cur.trips += v.trips ?? 1;
    m.set(k, cur);
  }
  return m;
}
