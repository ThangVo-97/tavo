import { Router } from "express";
import { clearSession, setSession } from "../lib/session.js";
import * as auth from "../services/auth.service.js";

export const authRouter = Router();

authRouter.post("/login", async (req, res) => {
  const u = await auth.login(auth.loginInput.parse(req.body));
  setSession(res, u.id);
  res.json(await auth.me(u));
});
authRouter.post("/logout", (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});
authRouter.get("/me", async (req, res) => {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  res.json(await auth.me(req.user));
});
authRouter.post("/password", async (req, res) => {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  res.json(await auth.changePassword(req.user, auth.passwordInput.parse(req.body)));
});
