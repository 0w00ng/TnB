import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/server/**", "**/*.sqlite*"] },
    proxy: { "/api/treasury": "http://localhost:4000" },
    host: "0.0.0.0",
    port: 5173,
  },
});
