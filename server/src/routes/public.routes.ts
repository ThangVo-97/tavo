import { Router } from "express";
import * as pub from "../services/public.service.js";

/** Trang đặt vé của khách, không cần đăng nhập. */
export const publicRouter = Router();

publicRouter.get("/:slug", async (req, res) => res.json(await pub.info(req.params.slug)));
publicRouter.get("/:slug/trips", async (req, res) => res.json(await pub.search(req.params.slug, pub.searchQuery.parse(req.query))));
publicRouter.get("/:slug/trips/:tripId", async (req, res) => res.json(await pub.seats(req.params.slug, Number(req.params.tripId))));
publicRouter.post("/:slug/bookings", async (req, res) => res.status(201).json(await pub.hold(req.params.slug, pub.holdInput.parse(req.body), req.ip ?? "?")));
