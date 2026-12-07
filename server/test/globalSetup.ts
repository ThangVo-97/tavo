import { execSync } from "node:child_process";

/** Tạo database test (nếu chưa có) và chạy migration trước khi chạy test. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://tavo:tavo@localhost:5436/tavo_test?schema=public";
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
