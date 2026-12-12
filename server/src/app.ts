import express from "express";
import cookieParser from "cookie-parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadUser, requireCrew, requirePartner, requireStaff, requireUser } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { adminRouter } from "./routes/admin.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { driverRouter } from "./routes/driver.routes.js";
import { notificationsRouter } from "./routes/notifications.routes.js";
import { partnerRouter } from "./routes/partner.routes.js";
import { publicRouter } from "./routes/public.routes.js";
import * as pub from "./services/public.service.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(loadUser);

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/public", publicRouter);
  app.get("/api/tickets/:code", async (req, res) => res.json(await pub.lookup(String(req.params.code), pub.lookupQuery.parse(req.query).phone)));
  app.use("/api/admin", requireStaff, adminRouter);
  app.use("/api/driver", requireCrew, driverRouter);
  app.use("/api/partner", requirePartner, partnerRouter);
  app.use("/api/notifications", requireUser, notificationsRouter);
  app.use("/api", (_req, res) => res.status(404).json({ error: "Không tìm thấy" }));

  if (process.env.NODE_ENV === "production") {
    const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
    app.use(express.static(dist));
    app.get("/{*any}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  app.use(errorHandler);
  return app;
}
