/**
 * Lãi lỗ một chuyến. Doanh thu là tiền đã thu trừ tiền đã hoàn; chi phí gồm khoản ghi cho chuyến, tiền công tổ lái
 * và hoa hồng cộng tác viên.
 */
export type TripMoney = { revenue: number; crewPay: number; commission: number; expenses: number; profit: number };

export function tripMoney(bookings: { paidAmount: number; refunded: number }[], crewPay: number[], expenses: { amount: number }[], commission = 0): TripMoney {
  const revenue = bookings.reduce((s, b) => s + b.paidAmount - b.refunded, 0);
  const pay = crewPay.reduce((s, x) => s + x, 0);
  const exp = expenses.reduce((s, e) => s + e.amount, 0);
  return { revenue, crewPay: pay, commission, expenses: exp, profit: revenue - pay - commission - exp };
}

/** Hoa hồng cộng tác viên đã phát sinh: ghế còn hiệu lực của lượt đặt đã thu tiền. */
export function earnedCommission(bookings: { status: string; tickets: { active: boolean; commission: number }[] }[]): number {
  return bookings.filter((b) => b.status === "PAID").reduce((s, b) => s + b.tickets.filter((t) => t.active).reduce((x, t) => x + t.commission, 0), 0);
}

/** Cộng dồn theo khóa (tuyến, xe…). */
export function sumBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => TripMoney & { trips?: number }) {
  const m = new Map<string, TripMoney & { trips: number }>();
  for (const r of rows) {
    const k = key(r);
    const v = val(r);
    const cur = m.get(k) ?? { revenue: 0, crewPay: 0, commission: 0, expenses: 0, profit: 0, trips: 0 };
    cur.revenue += v.revenue;
    cur.crewPay += v.crewPay;
    cur.commission += v.commission;
    cur.expenses += v.expenses;
    cur.profit += v.profit;
    cur.trips += v.trips ?? 1;
    m.set(k, cur);
  }
  return m;
}
