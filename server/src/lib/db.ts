import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
