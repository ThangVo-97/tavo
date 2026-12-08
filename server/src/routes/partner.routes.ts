import { Router, type Request } from "express";
import * as partners from "../services/partners.service.js";

/** App cộng tác viên (/api/partner), đã qua requirePartner. Chỉ thấy vé mình đặt, ghế người khác chỉ biết đã có người. */
export const partnerRouter = Router();
const n = (req: Request, k = "id") => Number(req.params[k]);

partnerRouter.get("/me", async (req, res) => res.json(await partners.me(req.user!)));
partnerRouter.get("/trips", async (req, res) => res.json(await partners.trips(req.user!, partners.dayQuery.parse(req.query).date)));
partnerRouter.get("/trips/:id/seats", async (req, res) => res.json(await partners.seats(req.user!, n(req))));
partnerRouter.get("/bookings", async (req, res) => res.json(await partners.myBookings(req.user!)));
partnerRouter.post("/bookings", async (req, res) => res.status(201).json(await partners.book(req.user!, partners.partnerBookInput.parse(req.body))));
partnerRouter.post("/bookings/:id/cancel", async (req, res) => res.json(await partners.cancel(req.user!, n(req))));
