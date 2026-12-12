import { Router } from "express";
import * as notify from "../services/notify.service.js";

/** Thông báo (/api/notifications), mọi tài khoản đã đăng nhập: chuông trong app và bật / tắt thông báo đẩy trên máy. */
export const notificationsRouter = Router();

notificationsRouter.get("/", async (req, res) => res.json(await notify.list(req.user!)));
notificationsRouter.post("/read", async (req, res) => res.json(await notify.markRead(req.user!, notify.readInput.parse(req.body ?? {}).ids)));
notificationsRouter.get("/push-key", (_req, res) => res.json({ key: notify.pushKey() }));
notificationsRouter.post("/push", async (req, res) => res.json(await notify.subscribe(req.user!, notify.subscribeInput.parse(req.body))));
notificationsRouter.post("/push/remove", async (req, res) => res.json(await notify.unsubscribe(req.user!, notify.unsubscribeInput.parse(req.body).endpoint)));
