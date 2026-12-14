import { Router } from "express";
import * as pub from "../services/public.service.js";

/** Trang đặt vé của khách, không cần đăng nhập. */
export const publicRouter = Router();

publicRouter.get("/:slug", async (req, res) => res.json(await pub.info(req.params.slug)));
publicRouter.get("/:slug/photos/:id", async (req, res) => {
  const p = await pub.photo(req.params.slug, Number(req.params.id));
  // mỗi id là một ảnh không bao giờ sửa (đổi ảnh = thêm ảnh mới) nên cache lâu được
  res.set({ "Content-Type": p.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" }).send(p.data);
});
publicRouter.get("/:slug/trips", async (req, res) => res.json(await pub.search(req.params.slug, pub.searchQuery.parse(req.query))));
publicRouter.get("/:slug/trips/:tripId", async (req, res) => res.json(await pub.seats(req.params.slug, Number(req.params.tripId))));
publicRouter.post("/:slug/bookings", async (req, res) => res.status(201).json(await pub.hold(req.params.slug, pub.holdInput.parse(req.body), req.ip ?? "?")));
