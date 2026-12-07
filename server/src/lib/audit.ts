import type { Prisma } from "@prisma/client";
import { prisma } from "./db.js";

/** Ghi nhật ký thao tác. Truyền tx để rollback cùng thao tác. */
export function audit(orgId: number, userId: number | null, action: string, summary: string, tx: Prisma.TransactionClient = prisma) {
  return tx.auditLog.create({ data: { orgId, userId, action, summary } });
}
