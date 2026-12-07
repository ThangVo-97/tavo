import { execSync } from "node:child_process";
import { E2E_DB } from "../playwright.config";

export default function setup() {
  const env = { ...process.env, DATABASE_URL: E2E_DB };
  execSync("npx prisma migrate deploy", { cwd: "server", env, stdio: "pipe" });
  execSync("npm run seed", { cwd: "server", env, stdio: "pipe" });
}
