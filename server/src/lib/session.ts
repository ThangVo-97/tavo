import type { Response } from "express";
import type { User } from "@prisma/client";
import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET ?? "dev-secret";
export const SESSION_COOKIE = "tavo_session";

/** Phiên chỉ lưu id tài khoản; vai trò và trạng thái khóa đọc lại từ database mỗi request. */
export type SessionToken = { uid: number };

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export function setSession(res: Response, uid: number) {
  const token = jwt.sign({ uid } satisfies SessionToken, SECRET, { expiresIn: "30d" });
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 30 * 86_400_000 });
}

export const clearSession = (res: Response) => res.clearCookie(SESSION_COOKIE);

export function readSession(token: string | undefined): SessionToken | null {
  if (!token) return null;
  try {
    const p = jwt.verify(token, SECRET) as SessionToken;
    return typeof p.uid === "number" ? p : null;
  } catch {
    return null;
  }
}
