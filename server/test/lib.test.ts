import { describe, expect, it } from "vitest";
import { findConflicts, weeklyClash } from "../src/lib/conflicts.js";
import { tripMoney } from "../src/lib/pnl.js";
import { buildSeats, cellsProblem, PRESETS } from "../src/lib/seats.js";
import { addDays, atVn, isoWeekday, monthRange, vnDate, vnTime } from "../src/lib/time.js";
import { imageInfo } from "../src/lib/image.js";
import { failLimiter, normalizePhone, personName } from "../src/lib/util.js";

describe("sơ đồ ghế", () => {
  it("mẫu có đúng số chỗ", () => {
    const n = (k: keyof typeof PRESETS) => buildSeats(PRESETS[k].floors, PRESETS[k].cells()).length;
    expect([n("sleeper40"), n("sleeper34"), n("limo22"), n("seat29"), n("seat45"), n("limo9")]).toEqual([40, 34, 22, 29, 45, 9]);
  });
  it("đánh mã theo tầng, một tầng không có chữ", () => {
    expect(buildSeats(2, [{ floor: 2, row: 0, col: 0 }, { floor: 1, row: 0, col: 1 }, { floor: 1, row: 0, col: 0 }]).map((s) => s.code)).toEqual(["A01", "A02", "B01"]);
    expect(buildSeats(1, [{ floor: 1, row: 0, col: 0 }]).map((s) => s.code)).toEqual(["01"]);
  });
  it("báo ô ngoài khung, trùng ô", () => {
    expect(cellsProblem(1, 2, 2, [{ floor: 1, row: 2, col: 0 }])).toMatch(/ngoài khung/);
    expect(cellsProblem(1, 2, 2, [{ floor: 1, row: 0, col: 0 }, { floor: 1, row: 0, col: 0 }])).toMatch(/trùng/);
    expect(cellsProblem(1, 2, 2, [])).toMatch(/ít nhất/);
  });
});

describe("giờ Việt Nam", () => {
  it("chuyển ngày giờ", () => {
    const d = atVn("2027-01-31", "23:30");
    expect(d.toISOString()).toBe("2027-01-31T16:30:00.000Z");
    expect(vnDate(d)).toBe("2027-01-31");
    expect(vnTime(d)).toBe("23:30");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(isoWeekday("2027-01-31")).toBe(7);
    expect(monthRange("2028-02")).toEqual(["2028-02-01", "2028-02-29"]);
  });
});

describe("trùng lịch", () => {
  it("giờ chạy cố định trong tuần: chồng giờ, quay đầu, chuyến đêm Chủ nhật sang thứ Hai", () => {
    const all = [1, 2, 3, 4, 5, 6, 7];
    // 07:30 chạy 11 giờ tới 18:30; 19:00 cùng ngày chỉ cách 30 phút: vừa đủ quay đầu
    expect(weeklyClash({ departTime: "07:30", weekdays: all, minutes: 660 }, { departTime: "19:00", weekdays: all, minutes: 660 })).toBe(null);
    expect(weeklyClash({ departTime: "07:30", weekdays: all, minutes: 660 }, { departTime: "18:45", weekdays: all, minutes: 660 })).toBe(1);
    // khác ngày chạy thì không chồng
    expect(weeklyClash({ departTime: "08:00", weekdays: [1, 3, 5], minutes: 300 }, { departTime: "08:00", weekdays: [2, 4, 6], minutes: 300 })).toBe(null);
    // 22:00 Chủ nhật chạy tới sáng thứ Hai, chồng chuyến 06:00 thứ Hai
    expect(weeklyClash({ departTime: "06:00", weekdays: [1], minutes: 120 }, { departTime: "22:00", weekdays: [7], minutes: 600 })).toBe(1);
  });

  const slot = (id: number, from: string, to: string, vehicleId: number | null, crewIds: number[]) => ({ id, departAt: new Date(from), arriveAt: new Date(to), vehicleId, crewIds, label: `#${id}` });
  it("cùng xe chồng giờ, tính cả 30 phút quay đầu", () => {
    const s = [slot(1, "2027-01-01T00:00Z", "2027-01-01T05:00Z", 7, []), slot(2, "2027-01-01T05:20Z", "2027-01-01T09:00Z", 7, [])];
    const c = findConflicts(s, new Set([1, 2]), new Map(), new Map([[7, "51B"]]));
    expect(c.get(1)).toEqual(["51B trùng giờ với chuyến #2"]);
  });
  it("không trùng khi đủ thời gian quay đầu; cùng tài xế thì báo", () => {
    const s = [slot(1, "2027-01-01T00:00Z", "2027-01-01T05:00Z", 7, [3]), slot(2, "2027-01-01T05:30Z", "2027-01-01T09:00Z", 7, []), slot(3, "2027-01-01T04:00Z", "2027-01-01T06:00Z", 8, [3])];
    const c = findConflicts(s, new Set([1, 2, 3]), new Map([[3, "Tài"]]), new Map());
    expect(c.get(2)).toBeUndefined();
    expect(c.get(3)).toEqual(["Tài trùng giờ với chuyến #1"]);
  });
});

describe("khác", () => {
  it("lãi lỗ chuyến", () => {
    expect(tripMoney([{ paidAmount: 500, refunded: 100 }, { paidAmount: 300, refunded: 0 }], [50, 30], [{ amount: 200 }])).toEqual({ revenue: 700, crewPay: 80, commission: 0, expenses: 200, profit: 420 });
  });
  it("chuẩn hóa SĐT, tên", () => {
    expect(normalizePhone("+84 912 345 678")).toBe("0912345678");
    expect(normalizePhone("12345")).toBeNull();
    expect(personName("  nguyễn  văn AN ")).toBe("Nguyễn Văn An");
  });
});

describe("khóa đăng nhập sai nhiều lần", () => {
  it("chỉ tính lần sai; đúng thì xóa đếm", () => {
    const l = failLimiter(3, 60_000);
    for (let i = 0; i < 20; i++) expect(l.blocked("a")).toBe(false); // đăng nhập đúng nhiều lần không bị khóa
    l.fail("a"); l.fail("a");
    expect(l.blocked("a")).toBe(false);
    l.reset("a"); // đúng mật khẩu
    l.fail("a"); l.fail("a"); l.fail("a");
    expect(l.blocked("a")).toBe(true);
    expect(l.blocked("b")).toBe(false);
  });
});

describe("đọc kích thước ảnh", () => {
  it("JPEG (bỏ qua đoạn APP0), WebP lossy, lossless; file khác thì null", () => {
    const app0 = [0xff, 0xe0, 0, 16, ...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0];
    const sof0 = [0xff, 0xc0, 0, 17, 8, 0x04, 0x38, 0x07, 0x80, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
    expect(imageInfo(Buffer.from([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]))).toEqual({ mime: "image/jpeg", width: 1920, height: 1080 });

    const riff = (kind: string, body: number[]) => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP" + kind), Buffer.alloc(4), Buffer.from(body), Buffer.alloc(8)]);
    // VP8: 3 byte khung, 3 byte mã khởi đầu rồi rộng, cao 14 bit
    expect(imageInfo(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x07, 0x38, 0x04]))).toEqual({ mime: "image/webp", width: 1920, height: 1080 });
    const v = (1919) | (1079 << 14);
    expect(imageInfo(riff("VP8L", [0x2f, v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]))).toEqual({ mime: "image/webp", width: 1920, height: 1080 });

    expect(imageInfo(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(imageInfo(Buffer.from("GIF89a....................."))).toBeNull();
  });
});
