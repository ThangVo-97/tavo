import { describe, expect, it } from "vitest";
import { addDays, fmtDate, fmtDay, fmtPhone, money, moneyShort, weekdaysText } from "./format";

describe("định dạng", () => {
  it("tiền, ngày, SĐT", () => {
    expect(money(1250000)).toBe("1.250.000đ");
    expect(money(null)).toBe("--");
    expect(moneyShort(889_513_000)).toBe("889,5 tr");
    expect(fmtDate("2027-01-31")).toBe("31/01/2027");
    expect(fmtDay("2027-01-31")).toBe("Chủ nhật, 31/01");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(fmtPhone("0912345678")).toBe("0912 345 678");
    expect(weekdaysText([1, 2, 3, 4, 5, 6, 7])).toBe("Hằng ngày");
    expect(weekdaysText([6, 7])).toBe("T7, CN");
  });
});
