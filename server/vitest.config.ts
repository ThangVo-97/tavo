import { defineConfig } from "vitest/config";

// Database test riêng, không đụng dữ liệu dev.
const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://tavo:tavo@localhost:5436/tavo_test?schema=public";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: { DATABASE_URL: TEST_DB, JWT_SECRET: "test-secret", TZ: "Asia/Ho_Chi_Minh" },
    globalSetup: "./test/globalSetup.ts",
    fileParallelism: false,
  },
});
