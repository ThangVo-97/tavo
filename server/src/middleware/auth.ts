import type { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/db.js";
import { can, isCrew, isPartner, isStaff, PERM_LABEL, type Perm } from "../lib/roles.js";
import { readSession, SESSION_COOKIE } from "../lib/session.js";

/** Đọc phiên, gắn req.user nếu tài khoản còn hoạt động. */
export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  const s = readSession(req.cookies?.[SESSION_COOKIE]);
  if (s) {
    const u = await prisma.user.findUnique({ where: { id: s.uid } });
    if (u?.active) req.user = u;
  }
  next();
}

/** Mọi tài khoản đã đăng nhập. */
export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  next();
}

/** Khu vực quản lý: có ít nhất một vai trò khác tài xế, phụ xe. */
export function requireStaff(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  if (!isStaff(req.user.roles)) return res.status(403).json({ error: "Tài khoản tài xế chỉ dùng app tài xế" });
  next();
}

/** App tài xế: có vai trò tài xế hoặc phụ xe. */
export function requireCrew(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  if (!isCrew(req.user.roles)) return res.status(403).json({ error: "Trang này dành cho tài xế, phụ xe" });
  next();
}

/** App cộng tác viên (/api/partner): tài khoản vai trò cộng tác viên. */
export function requirePartner(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Bạn cần đăng nhập" });
  if (!isPartner(req.user.roles)) return res.status(403).json({ error: "Trang này dành cho cộng tác viên" });
  next();
}

export const requirePerm = (p: Perm) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || !can(req.user.roles, p)) return res.status(403).json({ error: `Bạn chưa có quyền: ${PERM_LABEL[p]}` });
  next();
};
