import { defineConfig, devices } from "@playwright/test";

// Database riêng cho e2e: migrate + seed lại mỗi lần chạy (e2e/globalSetup.ts). Server cổng 4300, web cổng 5300.
export const E2E_DB = "postgresql://tavo:tavo@localhost:5436/tavo_e2e?schema=public";

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/globalSetup.ts",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://localhost:5300", locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", ...devices["iPhone 13"], defaultBrowserType: "chromium" },
  webServer: [
    { command: "npm run dev -w server", env: { DATABASE_URL: E2E_DB, PORT: "4300", JWT_SECRET: "e2e" }, url: "http://localhost:4300/api/health", reuseExistingServer: false },
    { command: "npm run dev -w web -- --port 5300 --strictPort", env: { API_PROXY: "http://localhost:4300" }, url: "http://localhost:5300", reuseExistingServer: false },
  ],
});
