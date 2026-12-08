import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { HttpError } from "../lib/db.js";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) {
    // thông báo tiếng Việt tự viết thì đã đủ nghĩa, không kèm tên trường; thông báo mặc định của Zod thì giữ tên trường để dò lỗi
    const detail = [...new Set(err.issues.map((i) => (/[^\u0020-\u007e]/.test(i.message) ? i.message : `${i.path.join(".")} ${i.message}`.trim())))].join("; ");
    return res.status(400).json({ error: `Dữ liệu không hợp lệ: ${detail}` });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2025") return res.status(404).json({ error: "Không tìm thấy dữ liệu" });
    if (err.code === "P2002") return res.status(409).json({ error: "Dữ liệu bị trùng" });
  }
  console.error(err);
  res.status(500).json({ error: "Lỗi máy chủ" });
}
