import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5180,
    host: true, // mở được bằng điện thoại cùng wifi (app tài xế)
    proxy: { "/api": process.env.API_PROXY ?? "http://localhost:4100" },
  },
});
