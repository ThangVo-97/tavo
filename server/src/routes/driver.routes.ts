import { Router, type Request } from "express";
import * as driver from "../services/driver.service.js";

/** App tài xế (/api/driver), đã qua requireCrew. Chỉ chuyến mình chạy. */
export const driverRouter = Router();
const n = (req: Request, k: string) => Number(req.params[k]);

driverRouter.get("/trips", async (req, res) => res.json(await driver.myTrips(req.user!)));
driverRouter.get("/trips/:tripId", async (req, res) => res.json(await driver.manifest(req.user!, n(req, "tripId"))));
driverRouter.post("/trips/:tripId/status", async (req, res) => res.json(await driver.setStatus(req.user!, n(req, "tripId"), driver.crewStatusInput.parse(req.body).status)));
driverRouter.post("/trips/:tripId/tickets/:ticketId/board", async (req, res) => {
  res.json(await driver.board(req.user!, n(req, "tripId"), n(req, "ticketId"), driver.boardInput.parse(req.body).boarded));
});
driverRouter.post("/trips/:tripId/bookings/:bookingId/collect", async (req, res) => res.json(await driver.collect(req.user!, n(req, "tripId"), n(req, "bookingId"))));
driverRouter.post("/trips/:tripId/expenses", async (req, res) => res.status(201).json(await driver.addExpense(req.user!, n(req, "tripId"), driver.crewExpenseInput.parse(req.body))));
driverRouter.delete("/trips/:tripId/expenses/:id", async (req, res) => res.json(await driver.removeExpense(req.user!, n(req, "tripId"), n(req, "id"))));
