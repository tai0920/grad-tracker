import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// base 使用相對路徑，部署到 https://<user>.github.io/<repo>/ 時不必另外設定
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  test: { environment: "node" },
});
