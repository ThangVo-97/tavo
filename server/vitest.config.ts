import { defineConfig } from "vitest/config";

// Database test riêng, không đụng dữ liệu dev.
const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgresql://tavo:tavo@localhost:5436/tavo_test?schema=public";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // VAPID rỗng: test không gửi thông báo đẩy thật (chỉ có chuông)
    env: { DATABASE_URL: TEST_DB, JWT_SECRET: "test-secret", TZ: "Asia/Ho_Chi_Minh", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "" },
    globalSetup: "./test/globalSetup.ts",
    fileParallelism: false,
  },
});
