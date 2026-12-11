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
driverRouter.post("/trips/:tripId/walkup", async (req, res) => res.status(201).json(await driver.walkUp(req.user!, n(req, "tripId"), driver.walkUpInput.parse(req.body))));
driverRouter.post("/trips/:tripId/tickets/:ticketId/noshow", async (req, res) => {
  res.json(await driver.setNoShow(req.user!, n(req, "tripId"), n(req, "ticketId"), driver.noShowInput.parse(req.body).noShow));
});
driverRouter.post("/trips/:tripId/tickets/:ticketId/seat", async (req, res) => {
  res.json(await driver.changeSeat(req.user!, n(req, "tripId"), n(req, "ticketId"), driver.seatInput.parse(req.body).seat));
});
driverRouter.post("/trips/:tripId/incidents", async (req, res) => res.status(201).json(await driver.reportIncident(req.user!, n(req, "tripId"), driver.incidentInput.parse(req.body))));
driverRouter.post("/trips/:tripId/incidents/:id/resolve", async (req, res) => res.json(await driver.resolveIncident(req.user!, n(req, "tripId"), n(req, "id"))));
driverRouter.post("/trips/:tripId/parcels", async (req, res) => res.status(201).json(await driver.takeParcel(req.user!, n(req, "tripId"), driver.parcelInput.parse(req.body))));
driverRouter.post("/trips/:tripId/parcels/load-all", async (req, res) => res.json(await driver.loadAllParcels(req.user!, n(req, "tripId"))));
driverRouter.post("/trips/:tripId/board-all", async (req, res) => res.json(await driver.boardAll(req.user!, n(req, "tripId"), driver.boardAllInput.parse(req.body).ticketIds)));
driverRouter.post("/trips/:tripId/parcels/:id/load", async (req, res) => res.json(await driver.loadParcel(req.user!, n(req, "tripId"), n(req, "id"), driver.parcelLoadInput.parse(req.body).loaded)));
driverRouter.post("/trips/:tripId/parcels/:id/deliver", async (req, res) => res.json(await driver.deliverParcel(req.user!, n(req, "tripId"), n(req, "id"))));
driverRouter.delete("/trips/:tripId/expenses/:id", async (req, res) => res.json(await driver.removeExpense(req.user!, n(req, "tripId"), n(req, "id"))));
