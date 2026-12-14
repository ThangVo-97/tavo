import express, { Router, type Request } from "express";
import { z } from "zod";
import { requirePerm } from "../middleware/auth.js";
import { dateSchema, vnDate } from "../lib/time.js";
import * as bookings from "../services/bookings.service.js";
import * as finance from "../services/finance.service.js";
import * as fleet from "../services/fleet.service.js";
import * as parcels from "../services/parcels.service.js";
import * as partners from "../services/partners.service.js";
import * as routes from "../services/routes.service.js";
import * as settings from "../services/settings.service.js";
import * as staff from "../services/staff.service.js";
import * as trips from "../services/trips.service.js";

/** Khu vực quản lý (/api/admin), đã qua requireStaff. Mỗi nhóm route kiểm tra quyền riêng. */
export const adminRouter = Router();
const id = (req: Request, k = "id") => Number(req.params[k]);
const org = (req: Request) => req.user!.orgId;

// ---------- tổng quan ----------
adminRouter.get("/dashboard", async (req, res) => {
  res.json({ ...(await finance.dashboard(org(req))), expiring: await settings.expiring(org(req)) });
});

// ---------- nhân viên ----------
adminRouter.get("/staff", requirePerm("staff"), async (req, res) => res.json(await staff.list(org(req))));
adminRouter.post("/staff", requirePerm("staff"), async (req, res) => res.status(201).json(await staff.create(req.user!, staff.staffInput.parse(req.body))));
adminRouter.patch("/staff/:id", requirePerm("staff"), async (req, res) => res.json(await staff.update(req.user!, id(req), staff.staffPatch.parse(req.body))));
adminRouter.get("/crew", async (req, res) => res.json(await staff.crewOptions(org(req))));

// ---------- sơ đồ ghế, xe ----------
adminRouter.get("/layouts", async (req, res) => res.json(await fleet.layouts(org(req))));
adminRouter.post("/layouts", requirePerm("fleet"), async (req, res) => {
  const input = "preset" in (req.body ?? {}) ? fleet.presetInput.parse(req.body) : fleet.layoutInput.parse(req.body);
  res.status(201).json(await fleet.createLayout(req.user!, input));
});
adminRouter.put("/layouts/:id", requirePerm("fleet"), async (req, res) => res.json(await fleet.updateLayout(req.user!, id(req), fleet.layoutInput.parse(req.body))));
adminRouter.delete("/layouts/:id", requirePerm("fleet"), async (req, res) => res.json(await fleet.removeLayout(req.user!, id(req))));
adminRouter.get("/vehicles", async (req, res) => res.json(await fleet.vehicles(org(req))));
adminRouter.post("/vehicles", requirePerm("fleet"), async (req, res) => res.status(201).json(await fleet.createVehicle(req.user!, fleet.vehicleInput.parse(req.body))));
adminRouter.patch("/vehicles/:id", requirePerm("fleet"), async (req, res) => res.json(await fleet.updateVehicle(req.user!, id(req), fleet.vehiclePatch.parse(req.body))));
adminRouter.delete("/vehicles/:id", requirePerm("fleet"), async (req, res) => res.json(await fleet.removeVehicle(req.user!, id(req))));

// ---------- tuyến, lịch chạy ----------
adminRouter.get("/routes", async (req, res) => res.json(await routes.list(org(req))));
adminRouter.post("/routes", requirePerm("fleet"), async (req, res) => res.status(201).json(await routes.create(req.user!, routes.routeInput.parse(req.body))));
adminRouter.put("/routes/:id", requirePerm("fleet"), async (req, res) => res.json(await routes.update(req.user!, id(req), routes.routeInput.parse(req.body))));
adminRouter.post("/schedules", requirePerm("fleet"), async (req, res) => res.status(201).json(await routes.createSchedule(req.user!, routes.scheduleInput.parse(req.body))));
adminRouter.patch("/schedules/:id", requirePerm("fleet"), async (req, res) => res.json(await routes.updateSchedule(req.user!, id(req), routes.schedulePatch.parse(req.body))));

// ---------- chuyến, điều xe ----------
const dayQuery = z.object({ date: dateSchema.default(() => vnDate()) });
adminRouter.get("/trips", async (req, res) => res.json(await trips.board(org(req), dayQuery.parse(req.query).date)));
adminRouter.get("/availability", requirePerm("tickets"), async (req, res) => res.json(await trips.availability(org(req), trips.availabilityQuery.parse(req.query))));
adminRouter.post("/trips/plan", requirePerm("dispatch"), async (req, res) => res.json(await trips.plan(org(req), trips.planInput.parse(req.body))));
adminRouter.post("/trips/bulk", requirePerm("dispatch"), async (req, res) => res.status(201).json(await trips.createMany(req.user!, trips.bulkInput.parse(req.body))));
adminRouter.post("/trips", requirePerm("dispatch"), async (req, res) => res.status(201).json(await trips.createExtra(req.user!, trips.extraTripInput.parse(req.body))));
adminRouter.get("/busy", requirePerm("dispatch"), async (req, res) => res.json(await trips.busyFor(org(req), trips.busyQuery.parse(req.query))));
adminRouter.get("/trips/:id", async (req, res) => res.json(await trips.detail(org(req), id(req))));
adminRouter.patch("/trips/:id", requirePerm("dispatch"), async (req, res) => res.json(await trips.update(req.user!, id(req), trips.tripPatch.parse(req.body))));
adminRouter.post("/trips/:id/status", requirePerm("dispatch"), async (req, res) => res.json(await trips.setStatus(req.user!, id(req), trips.statusInput.parse(req.body).status)));
adminRouter.get("/trips/:id/alternatives", requirePerm("tickets"), async (req, res) => res.json(await trips.alternatives(org(req), id(req))));
adminRouter.get("/trips/:id/seats", async (req, res) => res.json(await bookings.seatMap(org(req), id(req))));
adminRouter.get("/trips/:id/bookings", async (req, res) => res.json(await bookings.ofTrip(org(req), id(req))));

// ---------- bán vé ----------
adminRouter.get("/bookings", requirePerm("tickets"), async (req, res) => res.json(await bookings.search(org(req), bookings.searchQuery.parse(req.query).q)));
// ---------- hàng gửi theo xe ----------
adminRouter.get("/parcels", requirePerm("tickets"), async (req, res) => res.json(await parcels.ofDay(org(req), parcels.listQuery.parse(req.query).date)));
adminRouter.get("/parcels/search", requirePerm("tickets"), async (req, res) => res.json(await parcels.search(org(req), parcels.searchQuery.parse(req.query).q)));
adminRouter.get("/trips/:id/parcels", async (req, res) => res.json(await parcels.ofTrip(org(req), id(req))));
adminRouter.post("/parcels", requirePerm("tickets"), async (req, res) => res.status(201).json(await parcels.create(req.user!, parcels.parcelInput.parse(req.body))));
adminRouter.post("/parcels/:id/pay", requirePerm("tickets"), async (req, res) => res.json(await parcels.pay(req.user!, id(req), parcels.payInput.parse(req.body).method)));
adminRouter.post("/parcels/:id/deliver", requirePerm("tickets"), async (req, res) => res.json(await parcels.deliver(req.user!, id(req), parcels.deliverInput.parse(req.body).method)));
adminRouter.post("/parcels/:id/cancel", requirePerm("tickets"), async (req, res) => res.json(await parcels.cancel(req.user!, id(req))));
adminRouter.post("/parcels/:id/move", requirePerm("tickets"), async (req, res) => res.json(await parcels.move(req.user!, id(req), parcels.moveInput.parse(req.body).tripId)));

adminRouter.get("/holds", requirePerm("tickets"), async (req, res) => res.json(await bookings.holds(org(req))));
adminRouter.get("/customers/:phone", requirePerm("tickets"), async (req, res) => res.json(await bookings.customer(org(req), String(req.params.phone))));
adminRouter.post("/bookings", requirePerm("tickets"), async (req, res) => res.status(201).json(await bookings.create(req.user!, bookings.bookingInput.parse(req.body))));
adminRouter.get("/bookings/:id", requirePerm("tickets"), async (req, res) => res.json(await bookings.get(org(req), id(req))));
adminRouter.patch("/bookings/:id", requirePerm("tickets"), async (req, res) => res.json(await bookings.updateInfo(req.user!, id(req), bookings.infoInput.parse(req.body))));
adminRouter.post("/bookings/:id/pay", requirePerm("tickets"), async (req, res) => res.json(await bookings.pay(req.user!, id(req), bookings.payInput.parse(req.body).method)));
adminRouter.post("/bookings/:id/confirm", requirePerm("tickets"), async (req, res) => res.json(await bookings.confirm(req.user!, id(req))));
adminRouter.post("/bookings/:id/cancel", requirePerm("tickets"), async (req, res) => res.json(await bookings.cancel(req.user!, id(req), bookings.cancelInput.parse(req.body))));
adminRouter.post("/bookings/:id/move", requirePerm("tickets"), async (req, res) => res.json(await bookings.move(req.user!, id(req), bookings.moveInput.parse(req.body))));
adminRouter.post("/tickets/:id/board", requirePerm("tickets"), async (req, res) => {
  res.json(await bookings.setBoarded(org(req), id(req), z.object({ boarded: z.boolean() }).parse(req.body).boarded));
});

// ---------- cộng tác viên ----------
adminRouter.get("/partners/options", requirePerm("tickets"), async (req, res) => res.json(await partners.options(org(req))));
adminRouter.get("/partners", requirePerm("partners"), async (req, res) => res.json(await partners.list(org(req))));
adminRouter.get("/partners/:id", requirePerm("partners"), async (req, res) => res.json(await partners.detail(org(req), id(req))));
adminRouter.post("/partners", requirePerm("partners"), async (req, res) => res.status(201).json(await partners.create(req.user!, partners.partnerInput.parse(req.body))));
adminRouter.patch("/partners/:id", requirePerm("partners"), async (req, res) => res.json(await partners.update(req.user!, id(req), partners.partnerPatch.parse(req.body))));
adminRouter.post("/partners/:id/payouts", requirePerm("finance"), async (req, res) => res.status(201).json(await partners.payout(req.user!, id(req), partners.payoutInput.parse(req.body))));

// ---------- thu chi ----------
adminRouter.get("/expenses", requirePerm("expenses"), async (req, res) => res.json(await finance.expenses(org(req), finance.listQuery.parse(req.query))));
adminRouter.post("/expenses", requirePerm("expenses"), async (req, res) => res.status(201).json(await finance.createExpense(req.user!, finance.expenseInput.parse(req.body))));
adminRouter.patch("/expenses/:id", requirePerm("expenses"), async (req, res) => res.json(await finance.updateExpense(req.user!, id(req), finance.expensePatch.parse(req.body))));
adminRouter.delete("/expenses/:id", requirePerm("expenses"), async (req, res) => res.json(await finance.removeExpense(req.user!, id(req))));
adminRouter.get("/report", requirePerm("finance"), async (req, res) => res.json(await finance.report(org(req), finance.reportQuery.parse(req.query))));

// ---------- cài đặt ----------
adminRouter.get("/settings", requirePerm("settings"), async (req, res) => res.json(await settings.get(org(req))));
adminRouter.put("/settings", requirePerm("settings"), async (req, res) => res.json(await settings.update(req.user!, settings.orgInput.parse(req.body))));
// ảnh gửi thẳng dạng nhị phân (máy khách đã thu nhỏ); loại ảnh kiểm tra lại từ nội dung file
const photoBody = express.raw({ type: () => true, limit: settings.MAX_PHOTO_BYTES + 1 });
adminRouter.post("/settings/photos", requirePerm("settings"), photoBody, async (req, res) => {
  res.status(201).json(await settings.addPhoto(req.user!, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)));
});
adminRouter.post("/settings/photos/:id/cover", requirePerm("settings"), async (req, res) => res.json(await settings.coverPhoto(req.user!, id(req))));
adminRouter.delete("/settings/photos/:id", requirePerm("settings"), async (req, res) => res.json(await settings.removePhoto(req.user!, id(req))));
adminRouter.get("/logs", requirePerm("settings"), async (req, res) => res.json(await settings.logs(org(req))));
